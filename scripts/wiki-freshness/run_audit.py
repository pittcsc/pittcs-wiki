"""Publish a maintainer report from the checked-out Wiki in GitHub Actions."""

import json
import os
import subprocess
import sys
from collections import Counter
from pathlib import Path

from check_wiki import SCOPES

KINDS = {
    "broken-link": "Broken links",
    "past-cycle": "Past application cycles",
    "unchecked": "Could not verify",
}


def main() -> int:
    report_dir = Path(sys.argv[1])
    checker = Path(__file__).with_name("check_wiki.py")
    completed = subprocess.run(
        [sys.executable, str(checker), ".", "--published", "--format", "json"],
        capture_output=True, text=True, check=False,
    )
    if completed.returncode not in {0, 1, 2} or not completed.stdout:
        sys.stderr.write(completed.stderr)
        return 1

    report = json.loads(completed.stdout)
    (report_dir / "report.json").write_text(completed.stdout, encoding="utf-8")
    counts = Counter(finding["kind"] for finding in report["findings"])
    verified = report["http_outcomes"].get("ok", 0)
    summary = [
        "## Wiki freshness",
        "",
        f"Audited {len(report['guides'])} guides and checked {report['distinct_http_links']} URLs.",
        "",
        *(f"- {label} — {counts[kind]}" for kind, label in KINDS.items()),
        "",
        "Download the wiki-freshness artifact for guide paths, line numbers, and findings.",
    ]
    if not verified:
        summary.extend(["", "No link checks succeeded. Check the runner's network access."])
    scopes = {scope for guide in report["guides"] for scope in guide["scopes"]}
    if SCOPES.keys() - scopes:
        summary.extend(["", "The audit did not find guides in every configured area."])
        verified = 0

    markdown = "\n".join(summary) + "\n"
    print(markdown)
    if path := os.getenv("GITHUB_STEP_SUMMARY"):
        with open(path, "a", encoding="utf-8") as output:
            output.write(markdown)
    return 0 if verified else 1


if __name__ == "__main__":
    sys.exit(main())
