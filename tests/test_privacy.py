"""Generic privacy and local-path hygiene checks for the repository.

Uses ONLY generic regex patterns, runtime Path.home(), and optional local-only
denylist inputs (env PRIVACY_DENYLIST or gitignored .privacy-denylist.local).
"""

import os
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

SKIP_DIRS = {".git", "__pycache__", "node_modules", "out", ".wrangler"}
TEXT_SUFFIXES = {
    ".md", ".html", ".css", ".js", ".mjs", ".py", ".sql", ".json",
    ".yml", ".yaml", ".toml", ".example", ".txt", ""
}

GENERIC_PATTERNS = [
    ("local_unix_home", re.compile(r"/(?:home|Users)/[A-Za-z0-9._-]+/")),
    ("workspace_path", re.compile(r"/workspace/")),
    ("private_key_block", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("aws_access_key", re.compile(r"AKIA[0-9A-Z]{16}")),
    ("github_pat", re.compile(r"gh[pousr]_[A-Za-z0-9]{30,}")),
    ("email_address", re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")),
    ("cn_mobile", re.compile(r"(?<!\d)1[3-9]\d{9}(?!\d)")),
]


def load_optional_denylist() -> list[str]:
    terms: list[str] = []
    env_raw = os.environ.get("PRIVACY_DENYLIST", "")
    for item in env_raw.split(","):
        s = item.strip()
        if s:
            terms.append(s)

    local_file = ROOT / ".privacy-denylist.local"
    if local_file.is_file():
        for line in local_file.read_text(encoding="utf-8").splitlines():
            s = line.strip()
            if s and not s.startswith("#"):
                terms.append(s)

    home_str = str(Path.home())
    if home_str and home_str not in ("/", "/root"):
        terms.append(home_str)
    return terms


class PrivacyHygieneTests(unittest.TestCase):
    def test_no_sensitive_paths_secrets_or_pii(self) -> None:
        denylist = load_optional_denylist()
        findings: list[str] = []

        for path in ROOT.rglob("*"):
            if any(part in SKIP_DIRS for part in path.parts):
                continue
            if not path.is_file():
                continue
            if path.name == ".privacy-denylist.local":
                continue
            if path.suffix.lower() not in TEXT_SUFFIXES:
                continue

            rel = path.relative_to(ROOT).as_posix()
            try:
                text = path.read_text(encoding="utf-8")
            except UnicodeDecodeError:
                continue

            for label, pattern in GENERIC_PATTERNS:
                if rel == "tests/test_privacy.py":
                    continue
                if rel in ("tests/test_worker.mjs", "tests/test_server.py") and label == "cn_mobile":
                    continue
                if pattern.search(text):
                    findings.append(f"{rel}: matched {label}")

            for term in denylist:
                if term in text:
                    findings.append(f"{rel}: matched denylist term")

        self.assertEqual(findings, [], "Privacy hygiene violations:\n" + "\n".join(findings))


if __name__ == "__main__":
    unittest.main()
