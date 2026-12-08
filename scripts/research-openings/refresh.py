"""Build a snapshot of published Pitt undergraduate research invitations."""

import json
import re
import sys
from argparse import ArgumentParser
from datetime import datetime
from html import unescape
from html.parser import HTMLParser
from http.client import HTTPException
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import quote, urljoin, urlsplit
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

SCI_URL = "https://www.sci.pitt.edu/research/undergraduate-research-opportunities"
ADMT_URL = "https://labrinidis.com/faq/"
SNAPSHOT = Path(__file__).resolve().parents[2] / "data" / "research-openings.json"
PACIFIC = ZoneInfo("America/Los_Angeles")
EMAIL = re.compile(r"\b[\w.+%-]+@[\w.-]+\.[a-z]{2,}\b", re.I)
MONTH = r"(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)"
DATE = rf"(?:\d{{4}}-\d{{2}}-\d{{2}}|\d{{1,2}}/\d{{1,2}}/\d{{4}}|{MONTH}\.?\s+\d{{1,2}},?\s+\d{{4}})"
ROW = re.compile(r"<dt\b[^>]*>(.*?)</dt>\s*<dd\b[^>]*>(.*?)</dd>", re.I | re.S)
FIELD = re.compile(r"<strong\b[^>]*>(.*?)</strong>(.*?)(?=<strong\b|$)", re.I | re.S)


class Text(HTMLParser):
    def __init__(self, fragment):
        super().__init__()
        self.parts = []
        self.feed(fragment)
        self.close()

    def handle_starttag(self, tag, attrs):
        if tag in {"p", "br", "li", "dt", "dd", "h2", "h3", "h4"}:
            self.parts.append(" ")

    def handle_data(self, data):
        self.parts.append(data)

    def cleaned(self):
        return " ".join(EMAIL.sub("the faculty contact", "".join(self.parts)).split())


def text(fragment):
    return Text(fragment).cleaned()


def fetch(url):
    request = Request(url, headers={"User-Agent": "PittResearchBoard/1.0"})
    with urlopen(request, timeout=15) as response:
        body = response.read(2_000_001)
        if len(body) > 2_000_000:
            raise ValueError("Source page exceeded the expected size.")
        return body.decode(response.headers.get_content_charset() or "utf-8")


def parse_date(value):
    for pattern in ("%Y-%m-%d", "%m/%d/%Y", "%B %d %Y", "%b %d %Y"):
        try:
            return datetime.strptime(value.replace(",", "").replace(".", ""), pattern).date()
        except ValueError:
            continue
    return None


def funding_options(value):
    result = []
    if re.search(r"\b(?:for pay|paid)\b", value, re.I) and not re.search(
        r"\b(?:not paid|no (?:pay|paid))\b", value, re.I
    ):
        label = "Paid"
        if re.search(r"\bdepending on\b|\bif funded\b", value, re.I):
            label = "Paid if funded"
        elif re.search(r"\bsometimes\b", value, re.I):
            label = "Sometimes paid"
        result.append({"kind": "paid", "label": label})
    if re.search(r"\b(?:for credit|academic credit)\b", value, re.I):
        result.append({"kind": "credit", "label": "For credit"})
    if re.search(r"\bvolunteer\b", value, re.I):
        result.append({"kind": "volunteer", "label": "Volunteer"})
    return result


def clip(value, limit):
    if len(value) <= limit:
        return value
    return value[:limit].rsplit(" ", 1)[0].rstrip(",;:") + "…"


def form_link(fragment):
    for href, label in re.findall(r"""<a\b[^>]*href=["']([^"']+)["'][^>]*>(.*?)</a>""",
                                  fragment, re.I | re.S):
        url = urljoin(SCI_URL, unescape(href))
        parts = urlsplit(url)
        if parts.scheme != "https" or parts.username or parts.password:
            continue
        if parts.netloc == "forms.gle" or (
            parts.netloc == "docs.google.com" and parts.path.startswith("/forms/")
        ) or (
            parts.hostname
            and parts.hostname.endswith(".pitt.edu")
            and re.search(r"\b(?:form|apply|application)\b", text(label), re.I)
        ):
            return url
    return None


def parse_sci(page, checked_at):
    markup = re.search(
        r"""<dl\b[^>]*class=["'][^"']*\bckeditor-accordion\b[^"']*["'][^>]*>(.*?)</dl>""",
        page, re.I | re.S,
    )
    if not markup:
        raise ValueError("Pitt's directory listing structure changed.")
    directory = markup[1]
    rows = ROW.findall(directory)
    if not rows or len(rows) != len(re.findall(r"<dt\b", directory, re.I)):
        raise ValueError("Pitt's directory contained incomplete listing rows.")
    updated = re.search(rf"\b(?:last )?updated on\s+({DATE})", text(page[:markup.start()]), re.I)
    published = parse_date(updated[1]) if updated else None
    listings = {}
    for heading, body in rows:
        heading = text(heading)
        match = re.fullmatch(r"(?:Dr\.\s+)?([^,]+),\s+(Department of [^,]+)(?:,\s*(.+))?", heading)
        if not match:
            raise ValueError("A directory listing could not be identified.")
        faculty, department, lab = match.groups()
        if department == "Department of Radiology":
            continue
        fields = {text(label).rstrip(":").lower(): value for label, value in FIELD.findall(body)}
        if not {"students can expect", "positions", "looking for"}.issubset(fields):
            raise ValueError("A directory listing is missing its published details.")
        description = text(fields["students can expect"])
        application_fragment = fields.get("if interested", "")
        application = text(application_fragment).lstrip(": ")
        deadline_text = " ".join(text(fields.get(label, "")) for label in ("deadline", "application deadline"))
        deadline = None
        date_text = re.search(rf"\b(?:apply by|applications? (?:close|due)|deadline(?: is)?)\s*:?\s*({DATE})",
                              application, re.I)
        day = parse_date(text(date_text[1]) if date_text else deadline_text.strip())
        if day:
            deadline = {"kind": "upcoming", "date": day.isoformat()}
        elif re.search(r"\balways available\b|\brolling (?:basis|applications?)\b",
                       f"{description} {application}", re.I):
            deadline = {"kind": "rolling", "label": "Ongoing inquiries"}
        if faculty in listings:
            raise ValueError("Pitt's directory contained a duplicate faculty listing.")
        listings[faculty] = {
            "name": lab or faculty,
            "faculty": faculty,
            "department": department.removeprefix("Department of ").replace("/Department of ", " and "),
            "description": clip(description, 250),
            "topics": [text(fields.get("keywords", "")).lstrip(": ")],
            "funding": funding_options(text(fields["positions"])),
            "deadline": deadline,
            "application": clip(application, 200) or "See the directory for application instructions.",
            "applyUrl": form_link(application_fragment),
            "source": SCI_URL + "#:~:text=" + quote(faculty),
            "checkedAt": checked_at,
        }
    if not listings:
        raise ValueError("Pitt's directory contained no recognized SCI listings.")
    return {
        "directoryUpdatedAt": published.isoformat() if published else None,
        "directoryCheckedAt": checked_at,
        "opportunities": list(listings.values()),
    }


def parse_admt(page, checked_at):
    content = text(page)
    question = "Can I join your research group?"
    if question not in content:
        raise ValueError("The ADMT FAQ no longer has the expected research question.")
    answer = content.split(question, 1)[1][:420]
    if not re.match(r"\s*Yes!.*?\bundergraduate students?\b.*?\bUniversity of Pittsburgh\b", answer, re.I):
        return None
    return {
        "name": "Advanced Data Management Technologies Lab",
        "faculty": "Alexandros Labrinidis",
        "department": "Computer Science",
        "description": "Explore research in data management or data science.",
        "topics": ["databases", "ADMT", "data management", "data science"],
        "funding": [],
        "deadline": {"kind": "rolling", "label": "Ongoing inquiries"},
        "application": "Read the lab FAQ for instructions on joining the group.",
        "source": ADMT_URL,
        "checkedAt": checked_at,
    }


def atomic_publish(snapshot, destination):
    temporary = None
    try:
        with NamedTemporaryFile(mode="w", encoding="utf-8", dir=destination.parent,
                                prefix=".snapshot-", delete=False) as handle:
            temporary = Path(handle.name)
            json.dump(snapshot, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
        temporary.replace(destination)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def refresh(destination=SNAPSHOT):
    checked_at = datetime.now(PACIFIC).date().isoformat()
    snapshot = parse_sci(fetch(SCI_URL), checked_at)
    try:
        admt = parse_admt(fetch(ADMT_URL), checked_at)
    except (OSError, ValueError, HTTPException) as error:
        print(f"Skipping the ADMT listing for this refresh. {error}", file=sys.stderr)
        admt = None
    if admt:
        snapshot["opportunities"].append(admt)
    atomic_publish(snapshot, destination)
    return len(snapshot["opportunities"])


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=SNAPSHOT)
    args = parser.parse_args()
    try:
        count = refresh(args.output)
    except (OSError, ValueError) as error:
        print(f"Research refresh failed. Previous data kept. {error}", file=sys.stderr)
        raise SystemExit(1) from None
    print(f"Refreshed {count} research listings.")
