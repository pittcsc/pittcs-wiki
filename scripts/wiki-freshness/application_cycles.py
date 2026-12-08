"""Recognize explicit dates in application instructions."""

import calendar
import re
from datetime import date
from urllib.parse import parse_qsl, unquote, urlsplit

APPLICATION_TEXT = re.compile(
    r"\b(?:apply|applications?|applicants?|deadlines?|recruit(?:ing|ment)|hiring|"
    r"(?:enroll|enrol|registr)\w* (?:deadline|(?:window|form|period)s?)|"
    r"sign[ -]?ups?)\b",
    re.IGNORECASE,
)
HISTORICAL_TEXT = re.compile(
    r"\b(?:example|formerly|previous(?:ly)?|past cycles?|in prior years?|"
    r"last updated|historical|archive[d]?|published|last year's)\b",
    re.IGNORECASE,
)
BARE_LINK = re.compile(r"https?://[^\s<>]+", re.IGNORECASE)

MONTHS = {
    name.lower(): number
    for sequence in (calendar.month_name, calendar.month_abbr)
    for number, name in enumerate(sequence)
    if number
}
MONTHS["sept"] = 9
MONTH_PATTERN = "|".join(sorted(MONTHS, key=len, reverse=True))
YEAR = r"20\d{2}"
TERM_ENDS = {
    "spring": (5, 31),
    "summer": (8, 31),
    "fall": (12, 31),
    "autumn": (12, 31),
    "winter": (12, 31),
}

DATED_PHRASE = re.compile(
    rf"\b(?:(?P<iso>{YEAR}-\d{{2}}-\d{{2}})|"
    rf"(?P<numeric_month>\d{{1,2}})/(?P<numeric_day>\d{{1,2}})/(?P<numeric_year>{YEAR})|"
    rf"(?P<month>{MONTH_PATTERN})\.?[ ,-]+"
    rf"(?:(?P<day>\d{{1,2}})(?:st|nd|rd|th)?[ ,\-]+)?(?P<month_year>{YEAR})|"
    rf"(?P<term>spring|summer|fall|autumn|winter)[ -]+(?P<term_year>{YEAR})|"
    rf"(?P<start_year>{YEAR})[ ]*[-–—/][ ]*(?P<end_year>{YEAR}|\d{{2}})"
    rf"(?:\s+academic year)?)(?!-\d)\b",
    re.IGNORECASE,
)
NAMED_YEAR = re.compile(
    rf"\b(?:(?P<leading>{YEAR})\s+(?:application|hiring|recruiting)\s+(?:cycle|season)|"
    rf"(?:application|hiring|recruiting)\s+(?:cycle|season)\s*(?:for\s+|[:—-]\s*)?"
    rf"(?P<trailing>{YEAR}))\b",
    re.IGNORECASE,
)
CYCLE_PARAMETERS = {"cycle", "term", "semester", "season", "year", "deadline"}


def end_of_phrase(match: re.Match[str]) -> date | None:
    try:
        if match["iso"]:
            return date.fromisoformat(match["iso"])
        if match["numeric_year"]:
            return date(
                int(match["numeric_year"]),
                int(match["numeric_month"]),
                int(match["numeric_day"]),
            )
        if match["month"]:
            year = int(match["month_year"])
            month = MONTHS[match["month"].lower()]
            day = int(match["day"]) if match["day"] else calendar.monthrange(year, month)[1]
            return date(year, month, day)
        if match["term"]:
            year = int(match["term_year"])
            month, day = TERM_ENDS[match["term"].lower()]
            # Winter cohorts can span January and February of the following year.
            if match["term"].lower() == "winter":
                return date(year + 1, 3, 31)
            return date(year, month, day)
        start_year = int(match["start_year"])
        end_year = int(match["end_year"])
        if end_year < 100:
            end_year += 2000
        if end_year == start_year + 1:
            return date(end_year, 7, 31)
    except ValueError:
        return None
    return None


def past_cycles(text: str, as_of: date) -> list[str]:
    matches = []
    occupied = []
    for match in DATED_PHRASE.finditer(text):
        occupied.append(match.span())
        last_day = end_of_phrase(match)
        if last_day and last_day < as_of:
            matches.append((match.start(), match[0]))
    for match in NAMED_YEAR.finditer(text):
        if any(start <= match.start() < end for start, end in occupied):
            continue
        year = int(match["leading"] or match["trailing"])
        if date(year, 12, 31) < as_of:
            matches.append((match.start(), match[0]))
    return list(dict.fromkeys(value for _, value in sorted(matches)))


def dated_application_url(url: str, text: str, heading: str, as_of: date) -> list[str]:
    if HISTORICAL_TEXT.search(text) or HISTORICAL_TEXT.search(heading):
        return []
    target = urlsplit(url)
    words = re.sub(r"[_/]+", " ", unquote(target.path))
    # Preserve date separators while converting URL slugs to readable phrases.
    words = re.sub(r"(?<=[a-z])-(?=[a-z])", " ", words, flags=re.IGNORECASE)
    words = re.sub(r"(?<=\d)-(?=[a-z])", " ", words, flags=re.IGNORECASE)
    direct_context = APPLICATION_TEXT.search(text) or APPLICATION_TEXT.search(words)
    if not (direct_context or APPLICATION_TEXT.search(heading)):
        return []

    matches = past_cycles(words, as_of)
    if not direct_context:
        return matches
    for parameter, value in parse_qsl(target.query):
        parameter = parameter.casefold()
        value = value.strip()
        if parameter in {"year", "cycle"} and re.fullmatch(YEAR, value):
            if date(int(value), 12, 31) < as_of:
                matches.append(value)
        elif parameter in CYCLE_PARAMETERS:
            matches.extend(past_cycles(value, as_of))
    return list(dict.fromkeys(matches))
