#!/usr/bin/env python3
"""Zero-dependency local HTTP + SQLite backend for debt-dividend.

Bound STRICTLY to 127.0.0.1 (never 0.0.0.0 by default).
Serves site/ static assets, same-origin JSON APIs, and the local /admin dashboard.
"""

from __future__ import annotations

import argparse
import hashlib
import hmac
import json
import mimetypes
import os
import random
import re
import secrets
import sqlite3
import sys
import threading
from datetime import datetime, timezone
from http import cookies
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

ROOT_DIR = Path(__file__).resolve().parent.parent
SITE_DIR = ROOT_DIR / "site"
SERVER_DIR = Path(__file__).resolve().parent
DEFAULT_DATA_DIR = SERVER_DIR / "data"
DEFAULT_DB_PATH = DEFAULT_DATA_DIR / "debt_dividend.db"
ADMIN_HTML_PATH = SERVER_DIR / "admin.html"

VALID_EVENTS = {"page_view", "star_click", "skip_click", "share_download"}
VALID_MODES = {"0-14", "0-15", "all"}
VALID_PERK_RE = re.compile(r"^[a-z0-9-]{2,40}$", re.IGNORECASE)
FORBIDDEN_PII_KEYS = {
    "name",
    "realname",
    "fullname",
    "phone",
    "mobile",
    "idcard",
    "idnumber",
    "email",
    "bankcard",
    "cardnumber",
    "address",
    "ssn",
}
MAX_BODY_BYTES = 4096

# Playful tiers anchored around the 0-14 public reference (~¥11,225)
TIERS = (
    ("jackpot", 5000000, "天选大冤种 · 高倍暴击", "Chosen Bagholder"),
    ("limited", 1800000, "限量接盘位", "Limited VIP Seat"),
    ("decent", 600000, "体面均摊员", "Dignified Sharer"),
    ("passerby", 300000, "路过分摊员", "Passing Contributor"),
    ("micro", 0, "赛博小债主", "Cyber Micro-Bearer"),
)


def classify_tier(amount_fen: int) -> tuple[str, str, str]:
    for tier_id, threshold, zh, en in TIERS:
        if amount_fen >= threshold:
            return tier_id, zh, en
    return "micro", "赛博小债主", "Cyber Micro-Bearer"


def draw_weighted_amount_fen(rng: random.Random) -> int:
    """Draw dramatic random liability variance in fen (¥1,500.00 to ¥88,888.88)."""
    roll = rng.random()
    if roll < 0.10:
        # Critical high-roll: ¥50,000.00 – ¥88,888.88
        return rng.randint(5000000, 8888888)
    if roll < 0.28:
        # High tier: ¥18,000.01 – ¥49,999.99
        return rng.randint(1800001, 4999999)
    if roll < 0.74:
        # Core regular band: ¥6,000.00 – ¥15,000.00
        return rng.randint(600000, 1500000)
    # Light regular band: ¥1,500.00 – ¥5,999.99
    return rng.randint(150000, 599999)


def format_serial(seq: int) -> str:
    return f"EG-2026-{seq:05d}"


def sha256_hex(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def sanitize_alias(raw: Any) -> str:
    if not isinstance(raw, str):
        return ""
    cleaned = re.sub(r"[\r\n\t]+", " ", raw).strip()
    return cleaned[:12]


def load_or_create_salt(db_path: Path) -> str:
    salt_path = db_path.parent / ".salt"
    db_path.parent.mkdir(parents=True, exist_ok=True)
    if salt_path.is_file():
        val = salt_path.read_text(encoding="utf-8").strip()
        if len(val) >= 16:
            return val
    fresh = secrets.token_hex(32)
    salt_path.write_text(fresh + "\n", encoding="utf-8")
    try:
        os.chmod(salt_path, 0o600)
    except OSError:
        pass
    return fresh


class DebtDividendStore:
    def __init__(self, db_path: Path, salt: str | None = None) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.salt = salt or load_or_create_salt(self.db_path)
        self._lock = threading.Lock()
        self._rng = random.SystemRandom()
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=15.0, isolation_level=None)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        return conn

    def _init_db(self) -> None:
        with self._lock:
            conn = self._connect()
            try:
                conn.executescript(
                    """
                    CREATE TABLE IF NOT EXISTS counters (
                        key TEXT PRIMARY KEY,
                        value INTEGER NOT NULL DEFAULT 0
                    );

                    CREATE TABLE IF NOT EXISTS claims (
                        seq INTEGER PRIMARY KEY AUTOINCREMENT,
                        serial TEXT NOT NULL UNIQUE,
                        visitor_cookie_hash TEXT UNIQUE,
                        client_token_hash TEXT UNIQUE,
                        ip_hash TEXT NOT NULL,
                        nickname TEXT NOT NULL DEFAULT '',
                        amount_fen INTEGER NOT NULL UNIQUE CHECK(amount_fen > 0),
                        tier_id TEXT NOT NULL,
                        mode TEXT NOT NULL,
                        perk_id TEXT NOT NULL,
                        claim_via TEXT NOT NULL DEFAULT 'star',
                        created_at TEXT NOT NULL
                    );

                    CREATE INDEX IF NOT EXISTS idx_claims_amount ON claims(amount_fen DESC);
                    CREATE INDEX IF NOT EXISTS idx_claims_created ON claims(created_at DESC);
                    """
                )
            finally:
                conn.close()

    def hash_secret_value(self, namespace: str, raw: str) -> str:
        return sha256_hex(f"{self.salt}:{namespace}:{raw}")

    def hash_ip_daily(self, raw_ip: str) -> str:
        utc_day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        return sha256_hex(f"{self.salt}:ip:{utc_day}:{raw_ip or '127.0.0.1'}")[:32]

    def _row_to_claim(self, row: sqlite3.Row) -> dict[str, Any]:
        tier_id, tier_zh, tier_en = classify_tier(int(row["amount_fen"]))
        return {
            "seq": int(row["seq"]),
            "serial": row["serial"],
            "nickname": row["nickname"] or "",
            "amountFen": int(row["amount_fen"]),
            "amountYuan": round(int(row["amount_fen"]) / 100.0, 2),
            "tierId": tier_id,
            "tierZh": tier_zh,
            "tierEn": tier_en,
            "modeId": row["mode"],
            "perkId": row["perk_id"],
            "claimVia": row["claim_via"],
            "claimedAt": row["created_at"],
            "source": "live",
        }

    def _get_stats_unlocked(self, conn: sqlite3.Connection) -> dict[str, Any]:
        rows = conn.execute("SELECT key, value FROM counters").fetchall()
        counts = {
            "page_view": 0,
            "star_click": 0,
            "skip_click": 0,
            "share_download": 0,
        }
        for r in rows:
            if r["key"] in counts:
                counts[r["key"]] = int(r["value"])
        total_claims = int(conn.execute("SELECT COUNT(*) AS c FROM claims").fetchone()["c"])
        pv = counts["page_view"]
        sc = counts["star_click"]
        sk = counts["skip_click"]
        total_clicks = sc + sk
        claim_ctr = round(total_clicks / pv, 4) if pv > 0 else 0.0
        star_rate = round(sc / total_clicks, 4) if total_clicks > 0 else 0.0
        return {
            "pageViews": pv,
            "starClicks": sc,
            "skipClicks": sk,
            "claimClicks": total_clicks,
            "shareDownloads": counts["share_download"],
            "totalClaims": total_claims,
            "claimCtr": claim_ctr,
            "ctr": claim_ctr,
            "starRate": star_rate,
            "mode": "live",
        }

    def record_event(self, event_name: str) -> dict[str, Any]:
        if event_name not in VALID_EVENTS:
            raise ValueError("Invalid event type")
        with self._lock:
            conn = self._connect()
            try:
                conn.execute("BEGIN IMMEDIATE")
                conn.execute(
                    "INSERT INTO counters (key, value) VALUES (?, 1) "
                    "ON CONFLICT(key) DO UPDATE SET value = value + 1",
                    (event_name,),
                )
                stats = self._get_stats_unlocked(conn)
                conn.execute("COMMIT")
                return stats
            except Exception:
                conn.execute("ROLLBACK")
                raise
            finally:
                conn.close()

    def get_stats(self) -> dict[str, Any]:
        with self._lock:
            conn = self._connect()
            try:
                return self._get_stats_unlocked(conn)
            finally:
                conn.close()

    def find_claim(
        self, cookie_token: str | None, client_token: str | None
    ) -> dict[str, Any] | None:
        c_hash = self.hash_secret_value("cookie", cookie_token) if cookie_token else None
        t_hash = self.hash_secret_value("token", client_token) if client_token else None
        if not c_hash and not t_hash:
            return None
        with self._lock:
            conn = self._connect()
            try:
                row = None
                if c_hash:
                    row = conn.execute(
                        "SELECT * FROM claims WHERE visitor_cookie_hash = ?", (c_hash,)
                    ).fetchone()
                if row is None and t_hash:
                    row = conn.execute(
                        "SELECT * FROM claims WHERE client_token_hash = ?", (t_hash,)
                    ).fetchone()
                return self._row_to_claim(row) if row else None
            finally:
                conn.close()

    def claim(
        self,
        cookie_token: str,
        client_token: str | None,
        raw_ip: str,
        mode: str,
        perk_id: str,
        nickname: str,
        claim_via: str,
    ) -> dict[str, Any]:
        c_hash = self.hash_secret_value("cookie", cookie_token)
        t_hash = self.hash_secret_value("token", client_token) if client_token else None
        ip_hash = self.hash_ip_daily(raw_ip)
        safe_mode = mode if mode in VALID_MODES else "0-14"
        safe_perk = perk_id if VALID_PERK_RE.match(perk_id or "") else "mineral-water"
        safe_nick = sanitize_alias(nickname)
        safe_via = "skip" if claim_via == "skip" else "star"

        with self._lock:
            conn = self._connect()
            try:
                conn.execute("BEGIN IMMEDIATE")

                existing = conn.execute(
                    "SELECT * FROM claims WHERE visitor_cookie_hash = ?", (c_hash,)
                ).fetchone()
                if existing is None and t_hash:
                    existing = conn.execute(
                        "SELECT * FROM claims WHERE client_token_hash = ?", (t_hash,)
                    ).fetchone()

                if existing is not None:
                    # Link new cookie/token hash if one side was cleared, keeping the exact original claim
                    if c_hash and not existing["visitor_cookie_hash"]:
                        conn.execute(
                            "UPDATE claims SET visitor_cookie_hash = ? WHERE seq = ?",
                            (c_hash, existing["seq"]),
                        )
                    stats = self._get_stats_unlocked(conn)
                    conn.execute("COMMIT")
                    return {
                        "alreadyClaimed": True,
                        "claim": self._row_to_claim(existing),
                        "stats": stats,
                    }

                next_seq_row = conn.execute(
                    "SELECT COALESCE(MAX(seq), 0) + 1 AS next_seq FROM claims"
                ).fetchone()
                next_seq = int(next_seq_row["next_seq"])
                serial = format_serial(next_seq)
                now_iso = datetime.now(timezone.utc).isoformat()

                # Collision-retried unique virtual amount_fen
                inserted_row = None
                for _ in range(32):
                    candidate_fen = draw_weighted_amount_fen(self._rng)
                    tier_id, _, _ = classify_tier(candidate_fen)
                    try:
                        conn.execute(
                            """
                            INSERT INTO claims (
                                seq, serial, visitor_cookie_hash, client_token_hash,
                                ip_hash, nickname, amount_fen, tier_id, mode, perk_id,
                                claim_via, created_at
                            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                            """,
                            (
                                next_seq,
                                serial,
                                c_hash,
                                t_hash,
                                ip_hash,
                                safe_nick,
                                candidate_fen,
                                tier_id,
                                safe_mode,
                                safe_perk,
                                safe_via,
                                now_iso,
                            ),
                        )
                        inserted_row = conn.execute(
                            "SELECT * FROM claims WHERE seq = ?", (next_seq,)
                        ).fetchone()
                        break
                    except sqlite3.IntegrityError:
                        continue

                if inserted_row is None:
                    raise RuntimeError("Could not allocate unique virtual liability amount")

                stats = self._get_stats_unlocked(conn)
                conn.execute("COMMIT")
                return {
                    "alreadyClaimed": False,
                    "claim": self._row_to_claim(inserted_row),
                    "stats": stats,
                }
            except Exception:
                conn.execute("ROLLBACK")
                raise
            finally:
                conn.close()

    def get_leaderboard(
        self, cookie_token: str | None, client_token: str | None, limit: int = 20
    ) -> dict[str, Any]:
        c_hash = self.hash_secret_value("cookie", cookie_token) if cookie_token else None
        t_hash = self.hash_secret_value("token", client_token) if client_token else None
        with self._lock:
            conn = self._connect()
            try:
                total_claims = int(
                    conn.execute("SELECT COUNT(*) AS c FROM claims").fetchone()["c"]
                )
                top_rows = conn.execute(
                    "SELECT * FROM claims ORDER BY amount_fen DESC, seq ASC LIMIT ?",
                    (limit,),
                ).fetchall()

                my_row = None
                if c_hash:
                    my_row = conn.execute(
                        "SELECT * FROM claims WHERE visitor_cookie_hash = ?", (c_hash,)
                    ).fetchone()
                if my_row is None and t_hash:
                    my_row = conn.execute(
                        "SELECT * FROM claims WHERE client_token_hash = ?", (t_hash,)
                    ).fetchone()

                my_seq = int(my_row["seq"]) if my_row else None
                my_rank = None
                if my_row is not None:
                    higher = conn.execute(
                        "SELECT COUNT(*) AS c FROM claims WHERE amount_fen > ? OR (amount_fen = ? AND seq < ?)",
                        (my_row["amount_fen"], my_row["amount_fen"], my_row["seq"]),
                    ).fetchone()["c"]
                    my_rank = int(higher) + 1

                entries = []
                for idx, r in enumerate(top_rows, start=1):
                    item = self._row_to_claim(r)
                    item["rank"] = idx
                    item["isMe"] = my_seq is not None and item["seq"] == my_seq
                    entries.append(item)

                return {
                    "entries": entries,
                    "myRank": my_rank,
                    "mySerial": my_row["serial"] if my_row else None,
                    "totalClaims": total_claims,
                    "mode": "live",
                }
            finally:
                conn.close()

    def get_admin_overview(self, limit: int = 50) -> dict[str, Any]:
        with self._lock:
            conn = self._connect()
            try:
                stats = self._get_stats_unlocked(conn)
                recent_rows = conn.execute(
                    "SELECT * FROM claims ORDER BY seq DESC LIMIT ?", (limit,)
                ).fetchall()
                recent = [self._row_to_claim(r) for r in recent_rows]
                return {"stats": stats, "recentClaims": recent}
            finally:
                conn.close()

    def reset_all(self) -> None:
        with self._lock:
            conn = self._connect()
            try:
                conn.execute("BEGIN IMMEDIATE")
                conn.execute("DELETE FROM counters")
                conn.execute("DELETE FROM claims")
                conn.execute("DELETE FROM sqlite_sequence WHERE name = 'claims'")
                conn.execute("COMMIT")
            except Exception:
                conn.execute("ROLLBACK")
                raise
            finally:
                conn.close()


def make_handler(store: DebtDividendStore, admin_token: str = ""):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format: str, *args: Any) -> None:
            # Quiet structured log to stderr
            sys.stderr.write(f"[debt-dividend] {self.address_string()} - {format % args}\n")

        def _get_cookie(self, name: str) -> str | None:
            raw = self.headers.get("Cookie", "")
            if not raw:
                return None
            jar = cookies.SimpleCookie()
            try:
                jar.load(raw)
            except cookies.CookieError:
                return None
            morsel = jar.get(name)
            return morsel.value if morsel else None

        def _send_json(
            self,
            payload: dict[str, Any],
            status: int = 200,
            set_cookie_val: str | None = None,
        ) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            if set_cookie_val:
                self.send_header(
                    "Set-Cookie",
                    f"dd_vid={set_cookie_val}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax",
                )
            self.end_headers()
            self.wfile.write(body)

        def _send_file(self, file_path: Path) -> None:
            if not file_path.is_file():
                self._send_json({"error": "Not Found"}, 404)
                return
            data = file_path.read_bytes()
            ctype, _ = mimetypes.guess_type(str(file_path))
            if not ctype:
                ctype = "application/octet-stream"
            if ctype.startswith(("text/", "application/javascript", "application/json")):
                ctype += "; charset=utf-8"
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _read_json(self) -> tuple[dict[str, Any] | None, tuple[str, int] | None]:
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                return None, ("Invalid Content-Length", 400)
            if length > MAX_BODY_BYTES:
                return None, ("Payload too large", 413)
            raw = self.rfile.read(length) if length > 0 else b"{}"
            if len(raw) > MAX_BODY_BYTES:
                return None, ("Payload too large", 413)
            try:
                parsed = json.loads(raw.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                return None, ("Invalid JSON body", 400)
            if not isinstance(parsed, dict):
                return None, ("JSON body must be an object", 400)
            for k in parsed.keys():
                if str(k).lower() in FORBIDDEN_PII_KEYS:
                    return None, ("PII fields are strictly rejected", 400)
            return parsed, None

        def _check_admin_auth(self, query: str) -> bool:
            if not admin_token:
                return True
            hdr = self.headers.get("X-Admin-Token", "")
            if hdr and hmac.compare_digest(hdr, admin_token):
                return True
            for part in query.split("&"):
                if part.startswith("token="):
                    val = part[len("token=") :]
                    if hmac.compare_digest(val, admin_token):
                        return True
            return False

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path

            if path == "/api/stats":
                self._send_json(store.get_stats())
                return

            if path == "/api/me":
                cookie_val = self._get_cookie("dd_vid")
                client_token = self.headers.get("X-Client-Token", "").strip() or None
                claim = store.find_claim(cookie_val, client_token)
                stats = store.get_stats()
                self._send_json({"claimed": claim is not None, "claim": claim, "stats": stats})
                return

            if path == "/api/leaderboard":
                cookie_val = self._get_cookie("dd_vid")
                client_token = self.headers.get("X-Client-Token", "").strip() or None
                self._send_json(store.get_leaderboard(cookie_val, client_token))
                return

            if path == "/admin":
                if not self._check_admin_auth(parsed.query):
                    self._send_json({"error": "Admin token required"}, 401)
                    return
                self._send_file(ADMIN_HTML_PATH)
                return

            if path == "/admin/api/overview":
                if not self._check_admin_auth(parsed.query):
                    self._send_json({"error": "Admin token required"}, 401)
                    return
                self._send_json(store.get_admin_overview())
                return

            # Static site serving
            rel = "index.html" if path in ("", "/") else path.lstrip("/")
            candidate = (SITE_DIR / rel).resolve()
            try:
                candidate.relative_to(SITE_DIR.resolve())
            except ValueError:
                self._send_json({"error": "Forbidden"}, 403)
                return
            self._send_file(candidate)

        def do_POST(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path

            if path == "/api/event":
                data, err = self._read_json()
                if err:
                    self._send_json({"error": err[0]}, err[1])
                    return
                ev = data.get("event") if data else None
                if not isinstance(ev, str) or ev not in VALID_EVENTS:
                    self._send_json({"error": "Invalid event type"}, 400)
                    return
                stats = store.record_event(ev)
                self._send_json({"ok": True, "stats": stats})
                return

            if path == "/api/claim":
                data, err = self._read_json()
                if err:
                    self._send_json({"error": err[0]}, err[1])
                    return
                cookie_val = self._get_cookie("dd_vid")
                new_cookie = None
                if not cookie_val or len(cookie_val) < 16:
                    cookie_val = secrets.token_hex(24)
                    new_cookie = cookie_val

                client_token = None
                if data and isinstance(data.get("clientToken"), str) and len(data["clientToken"]) >= 8:
                    client_token = data["clientToken"][:128]

                raw_ip = self.client_address[0] if self.client_address else "127.0.0.1"
                result = store.claim(
                    cookie_token=cookie_val,
                    client_token=client_token,
                    raw_ip=raw_ip,
                    mode=str(data.get("mode", "0-14")) if data else "0-14",
                    perk_id=str(data.get("perkId", "mineral-water")) if data else "mineral-water",
                    nickname=str(data.get("nickname", "")) if data else "",
                    claim_via=str(data.get("claimVia", "star")) if data else "star",
                )
                self._send_json(result, 200, set_cookie_val=new_cookie)
                return

            if path == "/admin/api/reset":
                if not self._check_admin_auth(parsed.query):
                    self._send_json({"error": "Admin token required"}, 401)
                    return
                data, err = self._read_json()
                if err or not data or data.get("confirm") is not True:
                    self._send_json({"error": "Explicit confirm:true required"}, 400)
                    return
                store.reset_all()
                self._send_json({"ok": True, "stats": store.get_stats()})
                return

            self._send_json({"error": "Not Found"}, 404)

    return Handler


def create_server(port: int, db_path: Path, admin_token: str = "") -> ThreadingHTTPServer:
    store = DebtDividendStore(db_path=db_path)
    handler = make_handler(store, admin_token=admin_token)
    return ThreadingHTTPServer(("127.0.0.1", port), handler)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Run the local 127.0.0.1 debt-dividend server + /admin dashboard."
    )
    parser.add_argument("--port", type=int, default=8787, help="Local port (default: 8787)")
    parser.add_argument(
        "--db",
        type=str,
        default=str(DEFAULT_DB_PATH),
        help="SQLite DB path (default: server/data/debt_dividend.db)",
    )
    args = parser.parse_args(argv)
    admin_token = os.environ.get("ADMIN_TOKEN", "").strip()
    httpd = create_server(args.port, Path(args.db), admin_token=admin_token)
    print(f"debt-dividend local server listening on http://127.0.0.1:{args.port}/")
    print(f"Local analytics dashboard:           http://127.0.0.1:{args.port}/admin")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping local server...")
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
