# Wiki freshness checks

The weekly [Wiki freshness workflow](https://github.com/pittcsc/pittcs-wiki/actions/workflows/wiki-freshness.yml)
checks advising, teaching-assistant, and recruiting guides.
Open a run to see the totals and download the `wiki-freshness` artifact.
Its JSON report includes the guide path, line number, destination, and reason for each finding. HTTP checks connect directly to public addresses and validate each redirect before following it.

- **Broken links** are missing relative Markdown destinations or public URLs that return HTTP 404 or 410.
- **Past application cycles** flag a dated deadline or application link for an editor to review.
- **Could not verify** covers restricted pages, unavailable sources, and anchors the checker could not confirm.

To run the check locally, use Python 3.12 or later. From the repository root:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r scripts/wiki-freshness/requirements.txt
.venv/bin/python scripts/wiki-freshness/check_wiki.py . --published
```

Add `--guide` with a path relative to the repository root to audit a specific guide.
The checker exits with 0 for a clean audit, 1 for broken links or past application cycles,
and 2 for unchecked findings or an invalid invocation.
The scheduled workflow uploads reports for editorial findings and fails if it cannot cover every area or complete any successful HTTP checks.
