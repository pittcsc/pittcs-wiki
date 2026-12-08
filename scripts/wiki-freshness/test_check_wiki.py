import io
import unittest
from datetime import date
from email.message import Message
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch
from urllib.error import HTTPError, URLError

from application_cycles import past_cycles
from check_wiki import WIKI, audit, http_result


class GuideAuditTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.args = SimpleNamespace(
            checkout=self.root, guide=[], as_of=date(2026, 12, 8),
            site=WIKI, workers=1, timeout=1, published=False,
        )

    def add_guide(self, filename, content):
        path = self.root / filename
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")

    def test_checks_the_three_scopes_and_keeps_unverified_status_separate(self):
        self.add_guide(
            "data/guides/academics/advising.md",
            "---\ntitle: Advising\n---\n\n# Advising\n"
            "[TA guide](/guides/academics/how-to-be-a-ta#applications) and "
            "[old worksheet](./removed-guide.md).\n"
            "[University portal](https://pitt.edu/portal)\n",
        )
        self.add_guide(
            "data/guides/academics/how-to-be-a-ta.mdx",
            "# How to be a TA\n\n## Applications\n\n"
            "Apply by **October 10, 2025**.\n\n"
            "[Apply](https://pitt.edu/portal)\n\n"
            "[Apply](https://pitt.edu/applications/fall-2025)\n",
        )
        self.add_guide(
            "data/guides/careers/zero-to-offer.md",
            "# Zero to Offer\n\n[Recruiting resource][old]\n\n"
            '[old]: https://example.org/gone "Expired"\n',
        )
        self.add_guide(
            "data/guides/unrelated.md",
            "# Other\n\n[Ignore](https://example.org/elsewhere)\n",
        )
        results = {
            "https://pitt.edu/portal": ("unchecked", "HTTP 403"),
            "https://example.org/gone": ("broken-link", "HTTP 410"),
            "https://pitt.edu/applications/fall-2025": ("ok", ""),
        }
        with patch("check_wiki.http_result", side_effect=lambda url, _: results[url]) as fetch:
            result = audit(self.args)
        self.assertEqual({s for guide in result["guides"] for s in guide["scopes"]},
                         {"advising", "teaching-assistants", "recruiting"})
        self.assertEqual(result["distinct_http_links"], 3)
        self.assertEqual(result["http_outcomes"], {"broken-link": 1, "ok": 1, "unchecked": 1})
        self.assertEqual(fetch.call_count, 3)
        actual = {
            (Path(row["guide"]).stem, row["kind"], row["line"], row["target"])
            for row in result["findings"]
        }
        self.assertEqual(actual, {
            ("advising", "broken-link", 6, "./removed-guide.md"),
            ("advising", "unchecked", 7, "https://pitt.edu/portal"),
            ("how-to-be-a-ta", "past-cycle", 5, "October 10, 2025"),
            ("how-to-be-a-ta", "unchecked", 7, "https://pitt.edu/portal"),
            ("how-to-be-a-ta", "past-cycle", 9, "https://pitt.edu/applications/fall-2025"),
            ("zero-to-offer", "broken-link", 3, "https://example.org/gone"),
        })
        self.assertEqual(len(result["findings"]), 6)

    def test_ignores_historical_examples_future_dates_and_code(self):
        self.add_guide(
            "data/guides/recruiting.md",
            "# Recruiting\n\nAn example application form for Spring 2025.\n\n"
            "The application deadline for Spring 2027 is June 1, 2027.\n\n"
            "```md\nApply by December 6, 2025.\n```\n\n"
            "Writing portfolio examples published in Summer 2023.\n",
        )
        self.args.guide = ["data/guides/recruiting.md"]
        self.assertEqual(audit(self.args)["findings"], [])

    def test_checks_explicit_cycle_parameters_and_numeric_deadlines(self):
        self.add_guide(
            "data/guides/recruiting.md",
            "# Recruiting\n\n"
            "Applications close 12/15/2025.\n\n"
            "[Apply](https://pitt.edu/apply?term=Fall+2025&year=2025)\n\n"
            "[Apply](https://pitt.edu/apply?deadline=12%2F15%2F2025)\n\n"
            "[Apply](https://pitt.edu/apply?term=Spring+2027&id=2025-02-01)\n\n"
            "[Previously used application form](https://pitt.edu/apply?year=2024)\n\n"
            "[Report](https://pitt.edu/report?year=2025)\n",
        )
        self.args.guide = ["data/guides/recruiting.md"]
        with patch("check_wiki.http_result", return_value=("ok", "")):
            findings = audit(self.args)["findings"]
        self.assertEqual({row["line"] for row in findings}, {3, 5, 7})
        self.assertEqual(
            {row["detail"] for row in findings if row["line"] == 5},
            {
                "Application link points to a past cycle (2025).",
                "Application link points to a past cycle (Fall 2025).",
            },
        )
        self.assertTrue(all(row["kind"] == "past-cycle" for row in findings))

    def test_empty_checkout_cannot_look_clean(self):
        result = audit(self.args)
        self.assertEqual(result["guides"], [])
        self.assertEqual({row["target"] for row in result["findings"]},
                         {"advising", "teaching-assistants", "recruiting"})
        self.assertTrue(all(row["kind"] == "unchecked" for row in result["findings"]))

    def test_short_paths_are_discovered_when_used_in_the_guides(self):
        for path, title in {
            "academics/uta.md": "How to be a Teaching Assistant",
            "academics/scheduling.md": "Scheduling Classes",
            "academics/prospective/freshman.md": "Incoming Freshmen",
            "academics/bsms.md": "Pitt BS + MS Program",
            "zero-to-offer/overview.md": "Overview",
            "career/freshman-sophomore-opportunities.md": "List of Freshman/Sophomore Job Opportunities",
            "career/trading.md": "A Brief Introduction to Trading",
        }.items():
            self.add_guide(f"data/guides/{path}", f"# {title}\n")
        self.assertEqual(len(audit(self.args)["guides"]), 7)

    def test_checks_rendered_related_links_and_accepts_guide_route_extensions(self):
        self.add_guide(
            "data/guides/academics/scheduling.mdx",
            "---\ntitle: Scheduling Classes\nrelated:\n"
            '  [\n    "TA Guide",\n    "/guides/academics/uta.md",\n'
            '    "Apply",\n    "https://example.org/applications/spring-2025",\n  ]\n---\n\n'
            "# Scheduling Classes\n",
        )
        self.add_guide("data/guides/academics/uta.md", "# How to be a TA\n")
        with patch("check_wiki.http_result", return_value=("broken-link", "HTTP 404")) as fetch:
            findings = audit(self.args)["findings"]
        fetch.assert_called_once_with("https://example.org/applications/spring-2025", 1)
        self.assertEqual(
            [(row["kind"], row["line"]) for row in findings if row["guide"]],
            [("broken-link", 8), ("past-cycle", 8)],
        )

    def test_published_links_preserve_trailing_slash(self):
        self.add_guide("data/guides/academics/scheduling.mdx",
                       "# Scheduling Classes\n\n[TA Guide](/guides/academics/uta/)\n")
        self.add_guide("data/guides/academics/uta.md", "# How to be a TA\n")
        self.args.published = True
        with patch("check_wiki.http_result", return_value=("broken-link", "HTTP 404")) as fetch:
            findings = audit(self.args)["findings"]
        fetch.assert_called_once_with(f"{WIKI}/guides/academics/uta/", 1)
        self.assertIn(("broken-link", 3), {(row["kind"], row["line"]) for row in findings})


class DateTests(unittest.TestCase):
    def test_term_month_explicit_day_and_academic_year_cutoffs(self):
        self.assertEqual(past_cycles("Spring 2026", date(2026, 5, 31)), [])
        self.assertEqual(past_cycles("Spring 2026", date(2026, 6, 1)), ["Spring 2026"])
        self.assertEqual(past_cycles("Feb. 2026", date(2026, 2, 28)), [])
        self.assertEqual(past_cycles("Feb. 2026", date(2026, 3, 1)), ["Feb. 2026"])
        self.assertEqual(past_cycles("Feb 29, 2024", date(2024, 3, 1)), ["Feb 29, 2024"])
        self.assertEqual(past_cycles("2025–26 academic year", date(2026, 8, 1)),
                         ["2025–26 academic year"])
        self.assertEqual(past_cycles("2025-02-29", date(2026, 1, 1)), [])
        self.assertEqual(past_cycles("2/29/2025", date(2026, 1, 1)), [])
        self.assertEqual(past_cycles("12/15/2025", date(2025, 12, 15)), [])
        self.assertEqual(past_cycles("2025 recruiting cycle", date(2026, 1, 1)),
                         ["2025 recruiting cycle"])


class StatusTests(unittest.TestCase):
    def test_only_a_definitive_origin_error_is_a_broken_link(self):
        url = "https://public.example/path"
        for status, expected in [(404, "broken-link"), (410, "broken-link"),
                                 (403, "unchecked"), (503, "unchecked")]:
            with self.subTest(status=status), patch(
                "check_wiki.urlopen", side_effect=HTTPError(url, status, "", Message(), io.BytesIO()),
            ):
                self.assertEqual(http_result(url, 1)[0], expected)
        gateway_headers = Message()
        gateway_headers["Proxy-Status"] = "proxy.example; error=http_request_denied"
        with patch(
            "check_wiki.urlopen", side_effect=HTTPError(url, 404, "", gateway_headers, io.BytesIO()),
        ):
            self.assertEqual(http_result(url, 1)[0], "unchecked")
        with patch("check_wiki.urlopen", side_effect=URLError("DNS failed")):
            self.assertEqual(http_result(url, 1)[0], "unchecked")


if __name__ == "__main__":
    unittest.main()
