import json
import re
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import build_template  # noqa: E402


class TemplateBuilderAndSiteTests(unittest.TestCase):
    def test_examples_build_cleanly_offline(self) -> None:
        for example_name in ("evergrande-zh.json", "fictional-startup.json"):
            spec = json.loads((ROOT / "examples" / example_name).read_text(encoding="utf-8"))
            with tempfile.TemporaryDirectory() as tmpdir:
                out = Path(tmpdir) / "out.html"
                rc = build_template.main(["--spec", str(ROOT / "examples" / example_name), "--html", str(out)])
                self.assertEqual(rc, 0)
                content = out.read_text(encoding="utf-8")
                self.assertIn(spec["disclaimer"], content)
                self.assertNotIn("https://cdn.", content)
                self.assertNotIn("fonts.googleapis.com", content)
                self.assertNotIn(".innerHTML", content)

    def test_missing_or_weak_disclaimer_rejected(self) -> None:
        base = json.loads((ROOT / "examples" / "fictional-startup.json").read_text(encoding="utf-8"))
        base["disclaimer"] = "All rights reserved"
        with self.assertRaises(ValueError):
            build_template.validate_spec(base)

    def test_pii_fields_rejected(self) -> None:
        base = json.loads((ROOT / "examples" / "fictional-startup.json").read_text(encoding="utf-8"))
        base["collect_phone"] = True
        with self.assertRaises(ValueError):
            build_template.validate_spec(base)

    def test_xss_escaped_in_generated_html(self) -> None:
        spec = json.loads((ROOT / "examples" / "fictional-startup.json").read_text(encoding="utf-8"))
        spec["title"] = '</title><script>window.__xss=1</script>'
        spec["reveal_punchline"] = '<img src=x onerror=window.__xss=2>'
        rendered = build_template.render_standalone_html(spec)
        self.assertNotIn("<script>window.__xss=1</script>", rendered)
        self.assertNotIn("<img src=x onerror=window.__xss=2>", rendered)
        self.assertIn("\\u003cimg src=x onerror=window.__xss=2\\u003e", rendered)

    def test_site_has_zero_external_cdns_and_zero_innerhtml(self) -> None:
        site_dir = ROOT / "site"
        cdn_re = re.compile(r"https?://(cdn\.|unpkg\.com|jsdelivr\.net|fonts\.googleapis\.com|cdnjs\.)", re.I)
        for path in site_dir.glob("*"):
            if path.suffix not in {".html", ".css", ".js"}:
                continue
            text = path.read_text(encoding="utf-8")
            self.assertIsNone(cdn_re.search(text), f"External CDN found in {path.name}")
            if path.suffix == ".js":
                self.assertNotIn(".innerHTML", text, f"innerHTML sink found in {path.name}")

    def test_config_points_to_live_worker_endpoint(self) -> None:
        cfg = (ROOT / "site" / "config.js").read_text(encoding="utf-8")
        cfg_json = json.loads((ROOT / "site" / "config.json").read_text(encoding="utf-8"))
        endpoint = cfg_json["statsEndpoint"]
        # Live cumulative leaderboard backend (Cloudflare Worker + D1)
        self.assertEqual(endpoint, "https://debt-dividend-stats.debt-dividend-api.workers.dev")
        self.assertTrue(endpoint.startswith("https://"))
        self.assertIn('statsEndpoint: "' + endpoint + '"', cfg)
        self.assertFalse(cfg_json["enableLocalDebugStats"])

    def test_static_fallback_kept_when_stats_endpoint_cleared(self) -> None:
        client = (ROOT / "site" / "stats-client.js").read_text(encoding="utf-8")
        app_js = (ROOT / "site" / "app.js").read_text(encoding="utf-8")
        # Empty / non-http statsEndpoint must still mean honest static/local mode
        self.assertIn('if (!raw || !/^https?:\\/\\//i.test(raw)) return "";', client)
        self.assertIn('if (!raw || !/^https?:\\/\\//i.test(raw)) return "";', app_js)
        self.assertIn("window.location.origin", app_js)
        # Worker leaderboard shape ("rows") accepted alongside local server shape ("entries")
        self.assertIn("Array.isArray(res.rows)", app_js)
        index_html = (ROOT / "site" / "index.html").read_text(encoding="utf-8")
        self.assertNotIn('id="gh-auth-row"', index_html)
        self.assertNotIn("GitHub 登录", index_html)
        self.assertNotIn("GitHub 登录", app_js)
        self.assertNotIn("authEnabled", app_js)


    def test_evergrande_four_row_ledger_reconciles_100_percent(self) -> None:
        data_js = (ROOT / "site" / "data.js").read_text(encoding="utf-8")
        amounts = [float(x) for x in re.findall(r"amountBillions:\s*([0-9.]+)", data_js)]
        shares = [float(x) for x in re.findall(r"sharePct:\s*([0-9.]+)", data_js)]
        self.assertEqual(len(amounts), 4)
        self.assertEqual(len(shares), 4)
        self.assertAlmostEqual(sum(amounts), 2388.20, places=2)
        self.assertAlmostEqual(sum(shares), 100.00, places=2)


    def test_v4_stage1_copy_and_no_old_headline(self) -> None:
        index_html = (ROOT / "site" / "index.html").read_text(encoding="utf-8")
        data_js = (ROOT / "site" / "data.js").read_text(encoding="utf-8")
        self.assertIn("每人一份，2026 圣诞特别配股", index_html)
        self.assertIn("每人一份，2026 圣诞特别配股", data_js)
        self.assertIn("拆封领取", data_js)
        self.assertIn("请先填写姓名后再领取", data_js)
        self.assertNotIn("★ 点 Star 并拆封领取", data_js)
        self.assertNotIn("跳过 Star，直接拆封", data_js)
        self.assertNotIn("中国人有自己的马斯克，送股票", index_html)
        self.assertNotIn("中国人有自己的马斯克，送股票", data_js)
        self.assertNotIn("Our very own Musk", data_js)


    def test_v7_pure_black_chinese_unwrap_and_locked_bilibili(self) -> None:
        index_html = (ROOT / "site" / "index.html").read_text(encoding="utf-8")
        styles_css = (ROOT / "site" / "styles.css").read_text(encoding="utf-8")
        data_js = (ROOT / "site" / "data.js").read_text(encoding="utf-8")
        audio_js = (ROOT / "site" / "audio.js").read_text(encoding="utf-8")
        app_js = (ROOT / "site" / "app.js").read_text(encoding="utf-8")
        cfg_json = json.loads((ROOT / "site" / "config.json").read_text(encoding="utf-8"))

        # Pure black #0B0D11 + pure Chinese, zero theme/lang toggles
        self.assertIn("#0B0D11", styles_css)
        self.assertNotIn("btn-theme", index_html)
        self.assertNotIn("btn-lang", index_html)
        self.assertNotIn("浅色", index_html)
        self.assertNotIn("暗色", index_html)
        self.assertIn("每人一份，2026 圣诞特别配股", index_html)
        self.assertIn("拆封领取", index_html)
        self.assertIn('id="btn-claim"', index_html)
        self.assertIn("请先填写姓名后再领取", index_html)
        self.assertIn('id="nickname-input"', index_html)
        self.assertNotIn("btn-skip-claim", index_html)
        self.assertNotIn("跳过 Star", index_html)
        self.assertNotIn("★ 点 Star 并拆封领取", index_html)
        self.assertNotIn("去 GitHub 点个 Star ↗", index_html)
        self.assertNotIn("btn-star-claim", index_html)
        self.assertIn("tier-honor-row", index_html)
        self.assertIn('id="btn-reset" class="reset-btn" type="button" hidden', index_html)
        self.assertNotIn("本地数据库", app_js)
        self.assertIn("已锁定每人仅限领取一次", app_js)
        self.assertIn("每人只能领取一次", data_js)
        self.assertIn("localStorage", (ROOT / "site" / "storage.js").read_text(encoding="utf-8"))

        # Leaderboard appears BEFORE SpaceX comparison & HKEX ledger
        self.assertLess(index_html.index("leaderboard-section"), index_html.index("filings-section"))
        self.assertIn("负债榜 · 比谁领到得多", index_html)
        self.assertIn('id="lb-marquee"', index_html)
        self.assertIn('id="lb-total-people"', index_html)
        self.assertIn('id="lb-total-amount"', index_html)
        self.assertIn("is-flowing", styles_css)
        self.assertIn("lbFlow", styles_css)

        # Locked Bilibili BV1sTgo6cE9t @ t=12 with &muted=0&t= and zero leftover BV1wSu26ZEFf
        self.assertEqual(cfg_json["bilibiliBvid"], "BV1sTgo6cE9t")
        self.assertEqual(cfg_json["bilibiliClimaxStartSec"], 12)
        self.assertTrue(cfg_json["bilibiliClimaxVerified"])
        self.assertIn("&muted=0&high_quality=1&danmaku=0&t=", app_js)
        self.assertNotIn("BV1wSu26ZEFf", index_html)
        self.assertNotIn("BV1wSu26ZEFf", data_js)
        self.assertNotIn("BV1wSu26ZEFf", audio_js)
        self.assertNotIn("BV1wSu26ZEFf", app_js)

        # Zero eager <iframe> in initial static HTML & zero audio binaries
        self.assertNotIn("<iframe", index_html)
        self.assertIn("transitionToStage2", audio_js)
        self.assertIn("playVinylBrake", audio_js)
        audio_exts = {".mp3", ".wav", ".m4a", ".ogg", ".flac", ".aac"}
        found_audio = [p for p in ROOT.rglob("*") if p.is_file() and p.suffix.lower() in audio_exts]
        self.assertEqual(found_audio, [], f"Audio binaries forbidden: {found_audio}")

if __name__ == "__main__":
    unittest.main()
