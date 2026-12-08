#!/usr/bin/env python3
"""Check selected Markdown/MDX guides in a Pitt CS Wiki checkout."""

import argparse
import json
import os
import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, field
from datetime import date, datetime
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import unquote, urldefrag, urljoin, urlsplit
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

from markdown_it import MarkdownIt
from yaml import SafeLoader, YAMLError, compose
from yaml.nodes import MappingNode, ScalarNode, SequenceNode

from application_cycles import (
    APPLICATION_TEXT,
    BARE_LINK,
    HISTORICAL_TEXT,
    dated_application_url,
    past_cycles,
)

WIKI = "https://pittcs.wiki"
SCOPES = {
    "advising": re.compile(
        r"\b(?:advis\w+|(?:degree|course|academic) plan\w*|"
        r"(?:major|minor) declaration|registration|enrollment|scheduling classes|"
        r"bsms|bs\s*\+\s*ms|academics (?:prospective|majors|minors))\b", re.I,
    ),
    "teaching-assistants": re.compile(
        r"\b(?:(?:undergraduate )?teaching assistants?|uta|be a ta|ta applications?|"
        r"ta hiring|becoming a ta)\b", re.I,
    ),
    "recruiting": re.compile(
        r"\b(?:recruit\w*|zero to offer|z2o|internships?|job (?:search|applications?)|"
        r"job opportunities|career fairs?|career (?:resume|study plan|trading|team matching))\b", re.I,
    ),
}
MARKDOWN = MarkdownIt("commonmark")
MARKDOWN_EXTENSIONS = {".md", ".mdx"}
SKIP_DIRECTORIES = {"node_modules", "vendor", "dist", "build", "out", "coverage", "tests", "test"}
CONTENT_DIRECTORIES = {"content", "data", "pages", "public", "src"}
FRONT_MATTER = re.compile(r"\A---[ \t]*\r?\n(?P<fields>.*?)\r?\n---[ \t]*(?:\r?\n|\Z)", re.S)
SENTENCES = re.compile(r"(?<=[.!?])\s+(?=[A-Z])")
HEADING_PUNCTUATION = re.compile(r"[^\w\- ]", re.UNICODE)


@dataclass(frozen=True)
class Link:
    line: int
    target: str


@dataclass(frozen=True)
class Finding:
    kind: str
    guide: str
    line: int | None
    target: str
    detail: str


@dataclass
class Guide:
    relative_path: Path
    title: str
    route: str | None
    anchors: set[str] = field(default_factory=set)
    links: list[Link] = field(default_factory=list)
    cycle_findings: list[Finding] = field(default_factory=list)
    source_findings: list[Finding] = field(default_factory=list)


class HTMLReferences(HTMLParser):
    def __init__(self, content: str):
        super().__init__()
        self.targets: list[tuple[int, str]] = []
        self.anchors: set[str] = set()
        self.feed(content)

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        for key in ("id", "name"):
            if attributes.get(key):
                self.anchors.add(attributes[key])
        target = attributes.get({"a": "href", "img": "src"}.get(tag, ""))
        if target:
            self.targets.append((self.getpos()[0] - 1, target))


def markdown_files(root: Path):
    for directory, subdirectories, files in os.walk(root):
        subdirectories[:] = sorted(
            name for name in subdirectories
            if not name.startswith(".") and name not in SKIP_DIRECTORIES
        )
        for filename in sorted(files):
            path = Path(directory) / filename
            if path.suffix.lower() in MARKDOWN_EXTENSIONS and path.resolve().is_relative_to(root):
                yield path


def wiki_route(path: Path, slug: str | None) -> str | None:
    route = list(path.with_suffix("").parts)
    while route and route[0] in CONTENT_DIRECTORIES:
        route.pop(0)
    if not route:
        return None
    if slug and slug.startswith("/"):
        return slug.rstrip("/") or "/"
    if route[-1] in {"index", "page", "README"}:
        route.pop()
    elif slug:
        route[-1] = slug
    if route and route[0] in {"guides", "courses"}:
        return "/" + "/".join(route)
    return None


def parse_metadata(source: str) -> tuple[dict[str, str], list[tuple[int, str, str]]]:
    metadata = compose(source, Loader=SafeLoader)
    if not isinstance(metadata, MappingNode):
        return {}, []
    fields = {key.value: value for key, value in metadata.value if isinstance(key, ScalarNode)}
    strings = {
        name: fields[name].value for name in ("title", "slug")
        if isinstance(fields.get(name), ScalarNode)
    }
    related = fields.get("related")
    if not isinstance(related, SequenceNode):
        return strings, []
    # RelatedGuides consumes alternating labels and URLs.
    links = [
        (target.start_mark.line + 2, label.value, target.value)
        for label, target in zip(related.value[::2], related.value[1::2])
        if isinstance(label, ScalarNode) and isinstance(target, ScalarNode)
    ]
    return strings, links


def inline_content(token) -> tuple[str, list[tuple[int, str]], set[str]]:
    texts = []
    targets = []
    anchors = set()
    inside_link = False
    offset = 0
    for child in token.children or ():
        if child.type == "link_open":
            inside_link = True
            targets.append((offset, child.attrGet("href")))
        elif child.type == "link_close":
            inside_link = False
        elif child.type == "image":
            targets.append((offset, child.attrGet("src")))
        elif child.type == "html_inline":
            html = HTMLReferences(child.content)
            targets.extend((offset + line, target) for line, target in html.targets)
            anchors.update(html.anchors)
        elif child.type in {"softbreak", "hardbreak"}:
            texts.append("\n")
            offset += 1
        elif child.type == "text":
            texts.append(child.content)
            if not inside_link:
                targets.extend(
                    (offset, match[0].rstrip(".,;!?)")) for match in BARE_LINK.finditer(child.content)
                )
    return "".join(texts), [(offset, target) for offset, target in targets if target], anchors


def parse_guide(path: Path, root: Path, as_of: date) -> Guide:
    relative_path = path.relative_to(root)
    content = path.read_text(encoding="utf-8-sig")
    header = FRONT_MATTER.match(content)
    fields = {}
    related = []
    line_offset = 0
    metadata_error = None
    if header:
        try:
            fields, related = parse_metadata(header["fields"])
        except YAMLError as error:
            line = error.problem_mark.line + 2 if getattr(error, "problem_mark", None) else 2
            metadata_error = Finding(
                "unchecked", str(relative_path), line, "front matter", "Unable to parse guide metadata.",
            )
        line_offset = header[0].count("\n")
        content = content[header.end():]
    guide = Guide(relative_path, fields.get("title", ""), wiki_route(relative_path, fields.get("slug")))
    for line, label, target in related:
        check_cycles(guide, line, label, "", [(0, target)], as_of)
    if metadata_error:
        guide.source_findings.append(metadata_error)
    headings = []
    heading_count = Counter()
    open_heading = None
    for token in MARKDOWN.parse(content):
        if token.type == "heading_open":
            open_heading = int(token.tag[1])
            continue
        if token.type == "html_block":
            html = HTMLReferences(token.content)
            guide.anchors.update(html.anchors)
            line = token.map[0] + 1 + line_offset
            check_cycles(guide, line, "", "", html.targets, as_of)
            continue
        if token.type != "inline":
            continue
        prose, targets, anchors = inline_content(token)
        line = token.map[0] + 1 + line_offset
        guide.anchors.update(anchors)
        if open_heading is not None:
            if not guide.title:
                guide.title = prose
            while headings and headings[-1][0] >= open_heading:
                headings.pop()
            headings.append((open_heading, prose))
            slug = HEADING_PUNCTUATION.sub("", prose.lower()).strip().replace(" ", "-")
            occurrence = heading_count[slug]
            guide.anchors.add(f"{slug}-{occurrence}" if occurrence else slug)
            heading_count[slug] += 1
            open_heading = None
        application_heading = next(
            (heading for _, heading in reversed(headings) if APPLICATION_TEXT.search(heading)),
            "",
        )
        check_cycles(guide, line, prose, application_heading, targets, as_of)
    if not guide.title:
        guide.title = relative_path.stem.replace("-", " ").replace("_", " ")
    return guide


def check_cycles(
    guide: Guide, line: int, prose: str, heading: str, targets: list[tuple[int, str]], as_of: date,
) -> None:
    dated_lines = set()
    lines = prose.split("\n")
    for offset, text in enumerate(lines):
        for sentence in SENTENCES.split(BARE_LINK.sub("", text)):
            if HISTORICAL_TEXT.search(sentence) or HISTORICAL_TEXT.search(heading):
                continue
            if APPLICATION_TEXT.search(sentence) or APPLICATION_TEXT.search(heading):
                for phrase in past_cycles(sentence, as_of):
                    guide.cycle_findings.append(Finding(
                        "past-cycle", str(guide.relative_path), line + offset, phrase,
                        "Application instructions reference a past date or cycle.",
                    ))
                    dated_lines.add((offset, phrase))
    for offset, target in targets:
        text = lines[offset] if offset < len(lines) else ""
        guide.links.append(Link(line + offset, target))
        try:
            phrases = dated_application_url(target, text, heading, as_of)
        except ValueError:
            continue
        for phrase in phrases:
            if (offset, phrase) not in dated_lines:
                guide.cycle_findings.append(Finding(
                    "past-cycle", str(guide.relative_path), line + offset, target,
                    f"Application link points to a past cycle ({phrase}).",
                ))


def selected_scopes(guide: Guide) -> set[str]:
    label = f"{guide.title} {' '.join(guide.relative_path.with_suffix('').parts)}"
    label = re.sub(r"[-_]", " ", label)
    return {scope for scope, pattern in SCOPES.items() if pattern.search(label)}


def http_result(url: str, timeout: float) -> tuple[str, str]:
    request = Request(url, headers={"User-Agent": "Pitt-CS-Wiki-Freshness/1.0"})
    try:
        with urlopen(request, timeout=timeout) as response:
            if 200 <= response.status < 300:
                return "ok", ""
            return "unchecked", f"HTTP {response.status}"
    except HTTPError as error:
        status = error.code
        proxy_error = "error=" in error.headers.get("Proxy-Status", "")
        error.close()
        if proxy_error:
            return "unchecked", f"HTTP {status} from a proxy"
        if status in {404, 410}:
            return "broken-link", f"HTTP {status} from {error.geturl()}"
        return "unchecked", f"HTTP {status}"
    except (URLError, OSError, ValueError) as error:
        return "unchecked", str(error)


def local_link(
    target: str, guide: Guide, by_path: dict[Path, Guide], by_route: dict[str, Guide],
    root: Path, site: str, published: bool,
) -> tuple[str, ...]:
    try:
        parsed = urlsplit(target)
    except ValueError:
        return "broken-link", "Invalid URL"
    if parsed.scheme not in {"", "http", "https"}:
        return ("skip",)
    if not parsed.netloc and not parsed.path:
        if parsed.fragment and unquote(parsed.fragment) not in guide.anchors:
            return "unchecked", "Anchor was not found in source headings or IDs"
        return ("ok",)
    base = f"{site}{guide.route or '/'}"
    absolute = urljoin(base, target)
    check_http = ("http", urldefrag(absolute).url)
    found = check_http if published else ("ok",)
    if urlsplit(absolute).netloc == urlsplit(site).netloc:
        route = unquote(urlsplit(absolute).path).rstrip("/") or "/"
        destination = by_route.get(route)
        if not parsed.netloc and not parsed.path.startswith("/"):
            local_path = (root / guide.relative_path.parent / unquote(parsed.path)).resolve()
            if local_path.is_relative_to(root):
                destination = by_path.get(local_path.relative_to(root), destination)
                if destination is None and local_path.is_file():
                    return found
                if destination is None and local_path.suffix in MARKDOWN_EXTENSIONS:
                    return "broken-link", "Relative Markdown destination does not exist"
        if destination:
            if parsed.fragment and unquote(parsed.fragment) not in destination.anchors:
                return "unchecked", "Anchor was not found in destination source headings or IDs"
            return found
        asset = (root / "public" / route.lstrip("/")).resolve()
        if asset.is_relative_to(root / "public") and asset.is_file():
            return found
    return check_http


def audit(args) -> dict:
    root = args.checkout.resolve()
    if not root.is_dir():
        raise ValueError(f"Wiki checkout is not a directory: {root}")
    paths = set(markdown_files(root))
    explicit = set()
    for raw in args.guide:
        path = (root / raw).resolve()
        if not path.is_relative_to(root) or path.suffix.lower() not in MARKDOWN_EXTENSIONS:
            raise ValueError(f"Guide must point to a Markdown or MDX file in the checkout: {raw}")
        if not path.is_file():
            raise ValueError(f"Guide file does not exist: {raw}")
        explicit.add(path)
    all_guides = {
        path.relative_to(root): parse_guide(path, root, args.as_of)
        for path in sorted(paths | explicit)
    }
    by_route = {guide.route: guide for guide in all_guides.values() if guide.route}
    for guide in all_guides.values():
        if guide.route:
            filename = guide.relative_path.name
            stem = guide.relative_path.stem
            route = f"{guide.route.rstrip('/')}/{filename}" if stem == "index" else (
                guide.route + guide.relative_path.suffix
            )
            by_route[route] = guide
    selected = []
    found_scopes = set()
    for guide in all_guides.values():
        scopes = selected_scopes(guide)
        if (explicit and root / guide.relative_path in explicit) or (not explicit and scopes):
            selected.append(guide)
            found_scopes.update(scopes)
    findings = [
        Finding("unchecked", "", None, scope, "No matching guides found in this checkout.")
        for scope in sorted(SCOPES.keys() - found_scopes) if not explicit
    ]
    pending = {}
    for guide in selected:
        findings.extend(guide.source_findings)
        findings.extend(guide.cycle_findings)
        for link in guide.links:
            result = local_link(link.target, guide, all_guides, by_route, root, args.site, args.published)
            if result[0] == "http":
                pending.setdefault(result[1], []).append((guide, link))
            elif result[0] not in {"ok", "skip"}:
                findings.append(Finding(
                    result[0], str(guide.relative_path), link.line, link.target, result[1],
                ))
    http_outcomes = Counter()
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        results = pool.map(lambda url: http_result(url, args.timeout), pending)
        for links, (kind, detail) in zip(pending.values(), results, strict=True):
            http_outcomes[kind] += 1
            if kind != "ok":
                findings.extend(
                    Finding(kind, str(guide.relative_path), link.line, link.target, detail)
                    for guide, link in links
                )
    findings = sorted(
        set(findings), key=lambda item: (item.guide, item.line or 0, item.kind, item.target),
    )
    return {
        "as_of": args.as_of.isoformat(),
        "guides": [
            {"path": str(guide.relative_path), "title": guide.title,
             "scopes": sorted(selected_scopes(guide))}
            for guide in selected
        ],
        "distinct_http_links": len(pending),
        "http_outcomes": dict(sorted(http_outcomes.items())),
        "findings": [asdict(item) for item in findings],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path, help="Path to the Wiki checkout")
    parser.add_argument("--guide", action="append", default=[], help="Audit this checkout-relative file. Repeat to select multiple.")
    parser.add_argument("--as-of", type=date.fromisoformat,
                        default=datetime.now(ZoneInfo("America/Los_Angeles")).date(),
                        help="Comparison date (YYYY-MM-DD, defaults to today in Pacific time)")
    parser.add_argument("--site", default=WIKI, help="Published site for URLs that cannot be resolved from the checkout")
    parser.add_argument("--published", action="store_true",
                        help="Verify same-site guide and asset URLs that also exist in the checkout")
    parser.add_argument("--format", choices=("text", "json"), default="text")
    parser.add_argument("--timeout", type=float, default=8.0, help="HTTP timeout in seconds")
    parser.add_argument("--workers", type=int, default=4, help="Number of concurrent link checks")
    args = parser.parse_args()
    if args.workers < 1 or args.timeout <= 0:
        parser.error("--workers and --timeout must be positive")
    args.site = args.site.rstrip("/")
    if not args.site.startswith("https://") or not urlsplit(args.site).hostname:
        parser.error("--site must be a public HTTPS URL")
    try:
        report = audit(args)
    except (OSError, ValueError) as error:
        parser.error(str(error))
    if args.format == "json":
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(
            f"Audited {len(report['guides'])} guides and "
            f"{report['distinct_http_links']} distinct HTTP links as of {report['as_of']}."
        )
        for item in report["findings"]:
            location = f"{item['guide']}:{item['line']}" if item["line"] else item["guide"] or "scope"
            print(f"{location} [{item['kind']}] {item['target']} ({item['detail']})")
    kinds = {item["kind"] for item in report["findings"]}
    if kinds & {"broken-link", "past-cycle"}:
        return 1
    return 2 if kinds else 0


if __name__ == "__main__":
    raise SystemExit(main())
