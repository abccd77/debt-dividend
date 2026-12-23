import http.cookiejar
import json
import sqlite3
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "server"))

import app as server_app  # noqa: E402


class LocalServerTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self._tmp.name) / "test.db"
        self.httpd = server_app.create_server(0, self.db_path, admin_token="")
        self.port = self.httpd.server_address[1]
        self.base = f"http://127.0.0.1:{self.port}"
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()
        self._tmp.cleanup()

    def _opener(self):
        jar = http.cookiejar.CookieJar()
        return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar)), jar

    def _req(self, opener, method: str, path: str, body=None, headers=None):
        data = json.dumps(body).encode("utf-8") if body is not None else None
        hdrs = {"Content-Type": "application/json"} if body is not None else {}
        if headers:
            hdrs.update(headers)
        req = urllib.request.Request(self.base + path, data=data, headers=hdrs, method=method)
        try:
            with opener.open(req) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read().decode("utf-8"))


    def _req_raw(self, opener, method: str, path: str) -> tuple[int, str]:
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", method=method)
        with opener.open(req, timeout=5) as resp:
            return resp.status, resp.read().decode("utf-8")

    def test_events_ctr_and_star_rate(self) -> None:
        op, _ = self._opener()
        for _ in range(4):
            st, _ = self._req(op, "POST", "/api/event", {"event": "page_view"})
            self.assertEqual(st, 200)
        self._req(op, "POST", "/api/event", {"event": "star_click"})
        self._req(op, "POST", "/api/event", {"event": "star_click"})
        self._req(op, "POST", "/api/event", {"event": "skip_click"})
        self._req(op, "POST", "/api/event", {"event": "share_download"})

        st, stats = self._req(op, "GET", "/api/stats")
        self.assertEqual(st, 200)
        self.assertEqual(stats["pageViews"], 4)
        self.assertEqual(stats["starClicks"], 2)
        self.assertEqual(stats["skipClicks"], 1)
        self.assertEqual(stats["shareDownloads"], 1)
        self.assertEqual(stats["claimCtr"], 0.75)
        self.assertEqual(stats["starRate"], 0.6667)

        bad_st, _ = self._req(op, "POST", "/api/event", {"event": "invalid_ev"})
        self.assertEqual(bad_st, 400)

    def test_atomic_serials_unique_amounts_cookie_dedup_and_leaderboard(self) -> None:
        op_a, _ = self._opener()
        op_b, _ = self._opener()
        op_c, _ = self._opener()

        # Visitor A claims
        st1, r1 = self._req(
            op_a,
            "POST",
            "/api/claim",
            {"clientToken": "tok-a-1111111111", "mode": "0-14", "perkId": "mineral-water", "nickname": "星夜拆箱客", "claimVia": "star"},
        )
        self.assertEqual(st1, 200)
        self.assertFalse(r1["alreadyClaimed"])
        self.assertEqual(r1["claim"]["serial"], "EG-2026-00001")

        # Visitor A clears localStorage (new clientToken!) but keeps HttpOnly cookie -> MUST still dedup!
        st1_dup, r1_dup = self._req(
            op_a,
            "POST",
            "/api/claim",
            {"clientToken": "tok-a-new-999999", "mode": "0-15", "perkId": "ppt-coupon", "nickname": "改名测试", "claimVia": "skip"},
        )
        self.assertEqual(st1_dup, 200)
        self.assertTrue(r1_dup["alreadyClaimed"])
        self.assertEqual(r1_dup["claim"]["serial"], "EG-2026-00001")
        self.assertEqual(r1_dup["claim"]["amountFen"], r1["claim"]["amountFen"])

        # GET /api/me for Visitor A returns locked claim even without clientToken header
        st_me, me = self._req(op_a, "GET", "/api/me")
        self.assertEqual(st_me, 200)
        self.assertTrue(me["claimed"])
        self.assertEqual(me["claim"]["serial"], "EG-2026-00001")

        # Visitors B & C claim
        _, r2 = self._req(
            op_b,
            "POST",
            "/api/claim",
            {"clientToken": "tok-b-2222222222", "mode": "0-14", "perkId": "ppt-coupon", "nickname": "麋鹿锦鲤", "claimVia": "skip"},
        )
        _, r3 = self._req(
            op_c,
            "POST",
            "/api/claim",
            {"clientToken": "tok-c-3333333333", "mode": "all", "perkId": "paper-island", "nickname": "雪夜小股东", "claimVia": "star"},
        )
        self.assertEqual(r2["claim"]["serial"], "EG-2026-00002")
        self.assertEqual(r3["claim"]["serial"], "EG-2026-00003")

        # All 3 drawn amounts strictly unique & positive
        amounts = {r1["claim"]["amountFen"], r2["claim"]["amountFen"], r3["claim"]["amountFen"]}
        self.assertEqual(len(amounts), 3)
        self.assertTrue(all(a > 0 for a in amounts))

        # Leaderboard ranks accurately & marks Visitor A
        st_lb, lb = self._req(op_a, "GET", "/api/leaderboard")
        self.assertEqual(st_lb, 200)
        self.assertEqual(lb["totalClaims"], 3)
        self.assertEqual(len(lb["entries"]), 3)
        self.assertTrue(any(e["isMe"] and e["serial"] == "EG-2026-00001" for e in lb["entries"]))
        self.assertIsNotNone(lb["myRank"])
        # Sorted descending by amountFen
        lb_amts = [e["amountFen"] for e in lb["entries"]]
        self.assertEqual(lb_amts, sorted(lb_amts, reverse=True))

        # Zero raw IP stored anywhere in SQLite
        conn = sqlite3.connect(str(self.db_path))
        rows = conn.execute("SELECT ip_hash FROM claims").fetchall()
        conn.close()
        for (ip_hash,) in rows:
            self.assertNotIn("127.0.0.1", ip_hash)
            self.assertEqual(len(ip_hash), 32)

    def test_pii_rejected_with_400(self) -> None:
        op, _ = self._opener()
        st, _ = self._req(
            op,
            "POST",
            "/api/claim",
            {"clientToken": "tok-pii-12345678", "phone": "13800138000", "mode": "0-14", "perkId": "ppt-coupon"},
        )
        self.assertEqual(st, 400)



    def test_admin_uses_utc8_beijing_time(self) -> None:
        opener = urllib.request.build_opener()
        status, raw = self._req_raw(opener, "GET", "/admin")
        self.assertEqual(status, 200)
        self.assertIn("UTC+8", raw)
        self.assertIn("Asia/Shanghai", raw)
        self.assertIn("跳过 Star", raw)
        self.assertNotIn("忍痛拒绝", raw)

if __name__ == "__main__":
    unittest.main()
