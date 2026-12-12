#!/usr/bin/env python3
"""Weekly arXiv watcher for publications.json.

Reports two things as Markdown (for a GitHub issue):
  1. Entries still marked "preprint" that Crossref (or the arXiv journal
     reference) lists as published in a proceedings or journal.
  2. Papers by the site owner that are not on the site yet: on arXiv, or
     published with a DOI (journals, IEEE/ACM proceedings) via Crossref.

Writes the report to the path given as argv[1] (empty file = nothing to report).
To silence an unrelated paper (e.g. another author with the same name), add its
arXiv id or DOI to scripts/arxiv_ignore.txt.
"""
import json
import logging
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Dict, List, Set

import crossref_search

logger = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parent.parent
PUBS_PATH = ROOT / "public" / "jsons" / "publications.json"
CONFIG_PATH = ROOT / "website.config.json"
IGNORE_PATH = ROOT / "scripts" / "arxiv_ignore.txt"

API = "https://export.arxiv.org/api/query"
NS = {"a": "http://www.w3.org/2005/Atom", "arxiv": "http://arxiv.org/schemas/atom"}
ARXIV_ID = re.compile(r"(\d{4}\.\d{4,5})(?:v\d+)?")
API_PAUSE_S = 3  # arXiv asks clients to wait 3 s between calls
CROSSREF_API = "https://api.crossref.org/works"
PUBLISHED_TYPES = {"proceedings-article", "journal-article", "book-chapter"}


def fetch(params: Dict[str, str]) -> ET.Element:
    """Call the arXiv API and return the parsed Atom feed."""
    url = f"{API}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"User-Agent": "personal-site-arxiv-watcher/1.0"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        root = ET.fromstring(resp.read())
    time.sleep(API_PAUSE_S)
    return root


def entry_id(entry: ET.Element) -> str:
    """Versionless arXiv id of a feed entry."""
    match = ARXIV_ID.search(entry.findtext("a:id", "", NS))
    return match.group(1) if match else ""


def text(entry: ET.Element, tag: str) -> str:
    return " ".join((entry.findtext(tag, "", NS) or "").split())


def ids_in(pub: dict) -> Set[str]:
    blob = " ".join(list(pub.get("links", {}).values()) + [pub.get("bibtex", "")])
    return {m.group(1) for m in ARXIV_ID.finditer(blob) if "arxiv" in blob.lower()}


def owner_names(pubs: List[dict]) -> Set[str]:
    """The configured name plus its variants used in author lists (e.g. middle names)."""
    name = json.loads(CONFIG_PATH.read_text())["name"].strip()
    first, last = name.split()[0], name.split()[-1]
    variants = {a for p in pubs for a in p.get("authors", []) if a.startswith(first) and a.endswith(last)}
    return {name} | variants


def norm_title(title: str) -> str:
    return re.sub(r"\W+", " ", title).strip().lower()


def crossref_match(title: str) -> str:
    """Venue and DOI of a published paper with exactly this title, or "" if none.

    Crossref is where publishers (IEEE, ACM, ...) register DOIs, so a paper that
    went from preprint to proceedings or journal shows up here under the same title.
    """
    params = urllib.parse.urlencode({
        "query.bibliographic": title, "rows": "5",
        "select": "DOI,title,container-title,type",
    })
    req = urllib.request.Request(f"{CROSSREF_API}?{params}", headers={"User-Agent": "personal-site-arxiv-watcher/1.0"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        items = json.load(resp)["message"]["items"]
    time.sleep(1)
    for item in items:
        if item.get("type") in PUBLISHED_TYPES and norm_title((item.get("title") or [""])[0]) == norm_title(title):
            venue = (item.get("container-title") or ["unknown venue"])[0]
            return f"{venue}, https://doi.org/{item['DOI']}"
    return ""


def check_published(pubs: List[dict]) -> List[str]:
    """Preprints that now look published, per Crossref or the arXiv journal_ref."""
    preprints = [p for p in pubs if p.get("type") == "preprint"]
    findings: Dict[str, List[str]] = {p["title"]: [] for p in preprints}

    for pub in preprints:
        try:
            hit = crossref_match(pub["title"])
        except (OSError, ValueError, KeyError) as e:
            logger.warning("Crossref lookup failed for %r: %s", pub["title"], e)
            continue
        if hit:
            findings[pub["title"]].append(f"Crossref: {hit}")

    by_id = {i: p for p in preprints for i in ids_in(p)}
    if by_id:
        feed = fetch({"id_list": ",".join(sorted(by_id)), "max_results": str(len(by_id))})
        for entry in feed.findall("a:entry", NS):
            aid = entry_id(entry)
            jref, doi = text(entry, "arxiv:journal_ref"), text(entry, "arxiv:doi")
            if aid in by_id and (jref or doi):
                findings[by_id[aid]["title"]].append(
                    "arXiv: " + "; ".join(x for x in [jref, f"https://doi.org/{doi}" if doi else ""] if x))

    return [f"- **{t}**: {' / '.join(f)}" for t, f in findings.items() if f]


def short_authors(authors: List[str], names: Set[str], limit: int = 6) -> str:
    """Author list for the report; long lists are cut, keeping the owner's position."""
    if len(authors) <= limit:
        return ", ".join(authors)
    pos = next((i + 1 for i, a in enumerate(authors) if a in names), None)
    where = f"; owner is author {pos} of {len(authors)}" if pos else ""
    return f"{', '.join(authors[:3])}, et al. ({len(authors)} authors{where})"


def check_new_papers(pubs: List[dict], ignored: Set[str]) -> List[dict]:
    """arXiv papers listing the owner as an author that the site does not mention."""
    known = set().union(*(ids_in(p) for p in pubs)) | ignored
    known_titles = {norm_title(p["title"]) for p in pubs}
    names = owner_names(pubs)
    query = " OR ".join(f'au:"{n}"' for n in sorted(names))
    feed = fetch({"search_query": query, "max_results": "50", "sortBy": "submittedDate"})
    papers = []
    for entry in feed.findall("a:entry", NS):
        aid = entry_id(entry)
        title = text(entry, "a:title")
        authors = [text(a, "a:name") for a in entry.findall("a:author", NS)]
        if aid in known or norm_title(title) in known_titles:
            continue
        if not any(a in names for a in authors):
            continue  # the API's author search is fuzzy; require an exact name match
        papers.append({"source": "arxiv", "id": aid, "url": f"https://arxiv.org/abs/{aid}", "title": title,
                       "authors": authors, "abstract": text(entry, "a:summary")})
    return papers


def main() -> int:
    """Usage: check_arxiv.py [REPORT.md] [--drafts DRAFTS.json]

    With --drafts, new papers go to DRAFTS.json (for draft_publication.py and a
    PR) instead of the Markdown report, which then only lists published preprints.
    """
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    args = sys.argv[1:]
    drafts_path = None
    if "--drafts" in args:
        i = args.index("--drafts")
        drafts_path = Path(args[i + 1])
        del args[i:i + 2]
    out_path = Path(args[0]) if args else None

    pubs = json.loads(PUBS_PATH.read_text())
    ignored = set()
    if IGNORE_PATH.exists():
        ignore_text = IGNORE_PATH.read_text()
        ignored = {m.group(1) for m in ARXIV_ID.finditer(ignore_text)} | crossref_search.dois_in(ignore_text)

    sections = []
    published = check_published(pubs)
    if published:
        sections.append("### Preprints that look published\nUpdate `type`, `conference` and the links in `publications.json`.\n\n" + "\n".join(published))
    names = owner_names(pubs)
    new = crossref_search.merge(crossref_search.find_new_papers(pubs, names, ignored),
                                check_new_papers(pubs, ignored))
    if drafts_path:
        drafts_path.write_text(json.dumps(new, indent=2, ensure_ascii=False))
    elif new:
        lines = [f"- **{p['title']}** ([{p['id']}]({p['url']})), {short_authors(p['authors'], names)}" for p in new]
        sections.append("### Papers not on the site\nAdd them to `publications.json`, or list the arXiv id or DOI in `scripts/arxiv_ignore.txt` if they are not yours.\n\n" + "\n".join(lines))

    report = "\n\n".join(sections)
    logger.info(report or "Nothing to report.")
    if new:
        logger.info("New papers: %s", ", ".join(p["id"] for p in new))
    if out_path:
        out_path.write_text(report)
    return 0


if __name__ == "__main__":
    sys.exit(main())
