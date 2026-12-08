import io
import json
import unittest
from contextlib import redirect_stderr
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from urllib.error import URLError

from refresh import ADMT_URL, parse_sci, refresh

FAQ = """<h3>Can I join your research group?</h3>
<p>Yes! If you are an undergraduate student at the University of Pittsburgh.</p>"""


def directory(faculty="Avery Example", terms="for pay, for credit"):
    return f"""<p>This list was updated on December 1, 2026.</p>
<dl class="ckeditor-accordion">
  <dt>Dr. {faculty}, Department of Computer Science, Example Lab</dt>
  <dd>
    <p><strong>Keywords:</strong> databases</p>
    <p><strong>Students can expect:</strong> Build a prototype.</p>
    <p><strong>Positions:</strong> {terms}</p>
    <p><strong>Looking for:</strong> Seniors</p>
    <p><strong>If interested:</strong> Apply by December 15, 2026.
       <a href="https://forms.gle/example">Open the form</a>.</p>
  </dd>
</dl>"""


class RefreshTests(unittest.TestCase):
    def test_directory_extracts_source_fields(self):
        result = parse_sci(directory(), "2026-12-08")
        self.assertEqual(result["directoryUpdatedAt"], "2026-12-01")
        (row,) = result["opportunities"]
        self.assertEqual(row["deadline"]["date"], "2026-12-15")
        self.assertEqual([item["kind"] for item in row["funding"]], ["paid", "credit"])
        self.assertEqual(row["applyUrl"], "https://forms.gle/example")
        self.assertEqual(row["checkedAt"], "2026-12-08")

    def test_refresh_replaces_departed_listings_and_preserves_snapshot_on_failure(self):
        with TemporaryDirectory() as working:
            path = Path(working) / "snapshot.json"
            for faculty, terms in (("First Example", "for pay"), ("Second Example", "not paid, volunteer")):
                with patch("refresh.fetch", side_effect=lambda url: FAQ if url == ADMT_URL else directory(faculty, terms)):
                    self.assertEqual(refresh(path), 2)
            valid = path.read_bytes()
            rows = json.loads(valid)["opportunities"]
            self.assertEqual([row["faculty"] for row in rows], ["Second Example", "Alexandros Labrinidis"])
            self.assertEqual(rows[0]["funding"], [{"kind": "volunteer", "label": "Volunteer"}])
            with patch("refresh.fetch", return_value="<p>Source unavailable</p>"):
                with self.assertRaises(ValueError):
                    refresh(path)
            self.assertEqual(path.read_bytes(), valid)

    def test_admt_outage_keeps_the_successful_directory_refresh(self):
        with TemporaryDirectory() as working:
            path = Path(working) / "snapshot.json"
            with patch("refresh.fetch", side_effect=[directory(), FAQ]):
                self.assertEqual(refresh(path), 2)

            with (
                patch("refresh.fetch", side_effect=[directory("Current Faculty"), URLError("unavailable")]),
                redirect_stderr(io.StringIO()) as stderr,
            ):
                self.assertEqual(refresh(path), 1)

            (row,) = json.loads(path.read_bytes())["opportunities"]
            self.assertEqual(row["faculty"], "Current Faculty")
            self.assertIn("Skipping the ADMT listing", stderr.getvalue())
