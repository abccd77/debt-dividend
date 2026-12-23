#!/usr/bin/env python3
"""Zero-dependency CLI builder for custom Gift-Box Twist satirical certificate pages.

Validates mandatory satire disclaimers, blocks PII-collection fields, escapes all
untrusted strings, and emits a standalone offline HTML page with:
- Stage 1: Sealed Gift Box bait + unwrap transition
- Stage 2: Commemorative parody certificate + single-claim browser lock (?demo=1 reset)
- Client-side Canvas 2D HD PNG card exporter with embedded disclaimer
"""

from __future__ import annotations

import argparse
import html
import json
import re
import sys
from pathlib import Path
from typing import Any

REQUIRED_STR_FIELDS = (
    "title",
    "bait_headline",
    "reveal_punchline",
    "parody_amount",
    "disclaimer",
)

FORBIDDEN_PII_KEYS = {
    "collect_phone",
    "collect_email",
    "collect_id",
    "collect_name",
    "collect_bank_card",
    "collect_address",
    "phone",
    "mobile",
    "email",
    "id_number",
    "id_card",
    "bank_card",
    "real_name",
    "ssn",
}

SATIRE_CUE_RE = re.compile(
    r"(虚构|讽刺|整活|演示|非真实|parody|satir|fictional|demo only|not a real)",
    re.IGNORECASE,
)


def validate_spec(spec: Any) -> dict[str, Any]:
    if not isinstance(spec, dict):
        raise ValueError("Spec must be a JSON object.")

    for key in spec.keys():
        if str(key).lower() in FORBIDDEN_PII_KEYS:
            raise ValueError(f"Forbidden PII field rejected: {key!r}")

    for field in REQUIRED_STR_FIELDS:
        val = spec.get(field)
        if not isinstance(val, str) or not val.strip():
            raise ValueError(f"Missing or empty required string field: {field!r}")

    disclaimer = spec["disclaimer"].strip()
    if len(disclaimer) < 10 or not SATIRE_CUE_RE.search(disclaimer):
        raise ValueError(
            "Disclaimer must clearly state the page is fictional/parody/satirical."
        )

    perks = spec.get("perks", [])
    if not isinstance(perks, list) or not all(isinstance(p, str) and p.strip() for p in perks):
        raise ValueError("Field 'perks' must be a list of non-empty strings.")
    if not perks:
        perks = ["Fictional Gag Souvenir × 1"]

    return {
        "lang": str(spec.get("lang") or "zh-CN").strip(),
        "title": spec["title"].strip(),
        "bait_eyebrow": str(spec.get("bait_eyebrow") or "MYSTERY GIFT BOX").strip(),
        "bait_headline": spec["bait_headline"].strip(),
        "bait_cta": str(spec.get("bait_cta") or "Unwrap Gift").strip(),
        "reveal_eyebrow": str(spec.get("reveal_eyebrow") or "UNWRAPPED · PARODY EDITION").strip(),
        "reveal_punchline": spec["reveal_punchline"].strip(),
        "benchmark_label": str(spec.get("benchmark_label") or "Benchmark").strip(),
        "benchmark_value": str(spec.get("benchmark_value") or "+$303.54").strip(),
        "parody_label": str(spec.get("parody_label") or "Satirical Allocation").strip(),
        "parody_amount": spec["parody_amount"].strip(),
        "formula_note": str(spec.get("formula_note") or "").strip(),
        "serial_prefix": re.sub(r"[^A-Za-z0-9_-]", "", str(spec.get("serial_prefix") or "PARODY-2026"))[:20]
        or "PARODY-2026",
        "perks": [p.strip() for p in perks],
        "disclaimer": disclaimer,
    }


def safe_json_for_script(obj: Any) -> str:
    """Serialize JSON safely for embedding inside a <script> tag."""
    bs = chr(92)
    return (
        json.dumps(obj, ensure_ascii=False)
        .replace("<", bs + "u003c")
        .replace(">", bs + "u003e")
        .replace("&", bs + "u0026")
        .replace("\u2028", bs + "u2028")
        .replace("\u2029", bs + "u2029")
    )

def render_standalone_html(spec: dict[str, Any]) -> str:
    clean = validate_spec(spec)
    escaped_title = html.escape(clean["title"])
    escaped_lang = html.escape(clean["lang"])
    escaped_disclaimer = html.escape(clean["disclaimer"])
    spec_json = safe_json_for_script(clean)

    return f"""<!doctype html>
<html lang="{escaped_lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{escaped_title}</title>
  <style>
    :root {{
      --bg: #080b14;
      --card: rgba(16, 19, 29, 0.88);
      --gold: #e6c88a;
      --gold-light: #f6e4bc;
      --text: #f7f4ec;
      --muted: #98a3b8;
      --sans: "Noto Sans CJK SC", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
      --serif: "Noto Serif CJK SC", "Songti SC", Georgia, serif;
      --mono: ui-monospace, "SF Mono", Menlo, monospace;
    }}
    * {{ box-sizing: border-box; }}
    html, body {{
      margin: 0; padding: 0; min-height: 100%; overflow-x: hidden;
      background: radial-gradient(circle at 50% 15%, #161d31 0%, var(--bg) 68%);
      color: var(--text); font-family: var(--sans);
    }}
    .wrap {{ max-width: 780px; margin: 0 auto; padding: 28px 18px 44px; }}
    .panel {{
      background: var(--card); border: 1px solid rgba(230, 200, 138, 0.34);
      border-radius: 24px; padding: 28px 24px; text-align: center;
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.56);
    }}
    .eyebrow {{
      display: inline-block; font-size: 12px; letter-spacing: 0.08em;
      padding: 4px 12px; border-radius: 999px;
      background: rgba(230, 200, 138, 0.14); color: var(--gold-light);
      border: 1px solid rgba(230, 200, 138, 0.35);
    }}
    h1 {{ font-family: var(--serif); font-size: clamp(24px, 4vw, 34px); margin: 14px 0 10px; }}
    .gift-btn {{
      margin: 18px auto 20px; width: 148px; height: 140px; border-radius: 20px;
      border: 1.5px solid rgba(246, 228, 188, 0.55);
      background: linear-gradient(155deg, #212636, #0f121b);
      color: var(--gold-light); font-size: 46px; cursor: pointer;
      display: grid; place-items: center;
      box-shadow: 0 18px 40px rgba(0, 0, 0, 0.5);
      transition: transform 0.25s ease;
    }}
    .gift-btn:hover {{ transform: translateY(-4px) scale(1.03); }}
    .cta {{
      border: 0; border-radius: 14px; padding: 13px 26px; font-weight: 700;
      font-size: 15px; cursor: pointer; color: #161108;
      background: linear-gradient(135deg, #f6e4bc, #cfa55b);
    }}
    .ghost {{
      border: 1px solid rgba(255, 255, 255, 0.2); border-radius: 12px;
      padding: 11px 18px; background: rgba(255, 255, 255, 0.06);
      color: var(--text); font-weight: 600; cursor: pointer;
    }}
    .compare {{
      display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px; margin: 18px 0; text-align: left;
    }}
    .box {{
      padding: 14px 16px; border-radius: 14px;
      background: rgba(255, 255, 255, 0.035);
      border: 1px solid rgba(230, 200, 138, 0.24);
    }}
    .box-label {{ font-size: 12px; color: var(--muted); display: block; margin-bottom: 6px; }}
    .box-val {{ font-family: var(--mono); font-size: 26px; font-weight: 700; color: var(--gold-light); }}
    .meta {{ font-family: var(--mono); font-size: 13px; color: var(--muted); margin: 12px 0; }}
    .perk {{
      margin: 14px 0; padding: 12px 14px; border-radius: 12px;
      background: rgba(230, 200, 138, 0.09); border: 1px solid rgba(230, 200, 138, 0.28);
      color: var(--gold-light); font-weight: 600;
    }}
    canvas {{ width: 100%; max-width: 680px; height: auto; border-radius: 12px; margin: 14px auto; display: block; }}
    .actions {{ display: flex; flex-wrap: wrap; gap: 10px; justify-content: center; margin-top: 12px; }}
    .disclaimer {{
      margin-top: 18px; padding: 10px 12px; border-radius: 10px;
      background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(230, 200, 138, 0.22);
      font-size: 12px; color: #dbc69c; text-align: center;
    }}
    @media (max-width: 640px) {{ .compare {{ grid-template-columns: 1fr; }} }}
  </style>
</head>
<body>
  <main class="wrap">
    <section class="panel" id="stage-sealed">
      <span class="eyebrow" id="bait-eyebrow"></span>
      <h1 id="bait-headline"></h1>
      <button type="button" class="gift-btn" id="gift-trigger" aria-label="Unwrap">🎁</button>
      <div><button type="button" class="cta" id="cta-trigger"></button></div>
      <div class="disclaimer">{escaped_disclaimer}</div>
    </section>

    <section class="panel" id="stage-revealed" hidden>
      <span class="eyebrow" id="reveal-eyebrow"></span>
      <h1 id="reveal-punchline"></h1>
      <div class="compare">
        <div class="box">
          <span class="box-label" id="bench-label"></span>
          <strong class="box-val" id="bench-val"></strong>
        </div>
        <div class="box">
          <span class="box-label" id="parody-label"></span>
          <strong class="box-val" id="parody-val"></strong>
        </div>
      </div>
      <div class="meta" id="meta-line"></div>
      <div class="perk" id="perk-line"></div>
      <canvas id="card-canvas" width="1200" height="675"></canvas>
      <div class="actions">
        <button type="button" class="cta" id="btn-download">Download HD PNG</button>
        <button type="button" class="ghost" id="btn-reset" hidden>Re-wrap Demo</button>
      </div>
      <div class="disclaimer" id="reveal-disclaimer">{escaped_disclaimer}</div>
    </section>
  </main>
  <script>
    (function () {{
      "use strict";
      const SPEC = {spec_json};
      const KEY = "parody_cert_claim_" + SPEC.serial_prefix;
      const isDemo = new URLSearchParams(window.location.search).get("demo") === "1";

      function $(id) {{ return document.getElementById(id); }}

      function loadClaim() {{
        try {{
          const raw = localStorage.getItem(KEY);
          return raw ? JSON.parse(raw) : null;
        }} catch (_) {{ return null; }}
      }}

      function saveClaim(rec) {{
        try {{ localStorage.setItem(KEY, JSON.stringify(rec)); }} catch (_) {{}}
      }}

      function drawCard(rec) {{
        const canvas = $("card-canvas");
        const ctx = canvas.getContext("2d");
        const W = 1200, H = 675;
        ctx.fillStyle = "#0a0d16";
        ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = "#e6c88a";
        ctx.lineWidth = 3;
        ctx.strokeRect(28, 28, W - 56, H - 56);

        ctx.textAlign = "center";
        ctx.fillStyle = "#f6e4bc";
        ctx.font = "600 18px sans-serif";
        ctx.fillText("❄  " + SPEC.reveal_eyebrow + "  ❄", W / 2, 86);

        ctx.fillStyle = "#f7f4ec";
        ctx.font = "700 36px serif";
        ctx.fillText(SPEC.reveal_punchline, W / 2, 152);

        ctx.fillStyle = "#e6c88a";
        ctx.font = "700 92px monospace";
        ctx.fillText(SPEC.parody_amount, W / 2, 290);

        ctx.fillStyle = "#cfd6e3";
        ctx.font = "500 20px sans-serif";
        ctx.fillText(SPEC.parody_label + (SPEC.formula_note ? " · " + SPEC.formula_note : ""), W / 2, 360);

        ctx.fillStyle = "#f6e4bc";
        ctx.font = "600 22px monospace";
        ctx.fillText("SERIAL: " + rec.serial + "   |   PERK: " + rec.perk, W / 2, 438);

        ctx.fillStyle = "#dbc69c";
        ctx.font = "600 17px sans-serif";
        ctx.fillText(SPEC.disclaimer, W / 2, H - 68);
      }}

      function showRevealed(rec) {{
        $("stage-sealed").hidden = true;
        $("stage-revealed").hidden = false;
        $("reveal-eyebrow").textContent = SPEC.reveal_eyebrow;
        $("reveal-punchline").textContent = SPEC.reveal_punchline;
        $("bench-label").textContent = SPEC.benchmark_label;
        $("bench-val").textContent = SPEC.benchmark_value;
        $("parody-label").textContent = SPEC.parody_label;
        $("parody-val").textContent = SPEC.parody_amount;
        $("meta-line").textContent = rec.serial + (SPEC.formula_note ? " · " + SPEC.formula_note : "");
        $("perk-line").textContent = rec.perk;
        $("btn-reset").hidden = !isDemo;
        drawCard(rec);
      }}

      function unwrap() {{
        const suffix = Math.random().toString(16).slice(2, 6).toUpperCase();
        const perk = SPEC.perks[Math.floor(Math.random() * SPEC.perks.length)];
        const rec = {{ serial: SPEC.serial_prefix + "-DEMO-" + suffix, perk: perk }};
        saveClaim(rec);
        showRevealed(rec);
      }}

      $("bait-eyebrow").textContent = SPEC.bait_eyebrow;
      $("bait-headline").textContent = SPEC.bait_headline;
      $("cta-trigger").textContent = SPEC.bait_cta;
      $("gift-trigger").addEventListener("click", unwrap);
      $("cta-trigger").addEventListener("click", unwrap);
      $("btn-download").addEventListener("click", function () {{
        const a = document.createElement("a");
        a.download = SPEC.serial_prefix.toLowerCase() + "-card.png";
        a.href = $("card-canvas").toDataURL("image/png");
        a.click();
      }});
      $("btn-reset").addEventListener("click", function () {{
        if (!isDemo) return;
        try {{ localStorage.removeItem(KEY); }} catch (_) {{}}
        $("stage-revealed").hidden = true;
        $("stage-sealed").hidden = false;
      }});

      const existing = loadClaim();
      if (existing) showRevealed(existing);
    }})();
  </script>
</body>
</html>
"""


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Build a standalone offline Gift-Box Twist satirical certificate HTML page."
    )
    parser.add_argument("--spec", required=True, help="Path to JSON spec file")
    parser.add_argument("--html", required=True, help="Output HTML file path")
    args = parser.parse_args(argv)

    spec_path = Path(args.spec)
    out_path = Path(args.html)

    raw = json.loads(spec_path.read_text(encoding="utf-8"))
    rendered = render_standalone_html(raw)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(rendered, encoding="utf-8")
    print(f"Built standalone parody certificate: {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
