#!/usr/bin/env python3
"""Build draft publications.json entries for papers missing from the site.

Used by the weekly publication watch:
    python3 scripts/draft_publication.py drafts.json pr_body.md

drafts.json is written by check_arxiv.py (--drafts). Each paper becomes a full
entry (title, authors, arXiv link, BibTeX, abstract-based description) and is
inserted at the top of publications.json. Equal-contribution markers are read
from the PDF's first pages when pdftotext is available.
"""
import json
import logging
import re
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path
from typing import Dict, List, Tuple

logger = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parent.parent
PUBS_PATH = ROOT / "public" / "jsons" / "publications.json"
UA = {"User-Agent": "personal-site-arxiv-watcher/1.0"}
EQUAL_NOTE = re.compile(r"equal(ly)?\s+contribut|contributed\s+equally", re.IGNORECASE)
MARK = r"[\s\d,]{0,4}[*∗]"  # "Name*", "Name ∗", "Name1∗", "Name * 1"


def http_get(url: str) -> bytes:
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = resp.read()
    time.sleep(3)  # arXiv rate limit
    return data


def pdf_first_pages(pdf: bytes) -> str:
    """Text of the first two pages, or "" when pdftotext is unavailable."""
    with tempfile.NamedTemporaryFile(suffix=".pdf") as f:
        f.write(pdf)
        f.flush()
        try:
            out = subprocess.run(["pdftotext", "-l", "2", f.name, "-"],
                                 stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=True)
        except (subprocess.CalledProcessError, FileNotFoundError) as e:
            logger.warning("pdftotext failed: %s", e)
            return ""
    return out.stdout.decode("utf-8", errors="ignore")


def detect_equal_contribution(text: str, authors: List[str]) -> Tuple[List[str], bool]:
    """Authors marked with * / ∗, and whether an equal-contribution note was found.

    Returns ([], False) unless at least two authors carry the marker, since a
    single asterisk usually means "corresponding author".
    """
    flat = " ".join(text.split())
    marked = [a for a in authors if re.search(re.escape(a) + MARK, flat)]
    if len(marked) < 2:
        return [], False
    return marked, bool(EQUAL_NOTE.search(flat))


def first_sentences(abstract: str, n: int = 2) -> str:
    sentences = re.split(r"(?<=[.!?])\s+", " ".join(abstract.split()))
    return " ".join(sentences[:n])


def fetch_bibtex(url: str, accept: str = "") -> str:
    """BibTeX from arXiv's endpoint, or from doi.org via content negotiation."""
    headers = dict(UA, **({"Accept": accept} if accept else {}))
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = resp.read().decode("utf-8").strip()
    time.sleep(1)
    return data


def build_entry(paper: Dict) -> Tuple[Dict, List[str]]:
    """A publications.json entry for one new paper, plus notes for the reviewer.

    paper comes from check_arxiv.py: source "arxiv" (a preprint) or "crossref"
    (published with a DOI, optionally with an "arxiv_id" twin).
    """
    notes: List[str] = []
    published = paper.get("source") == "crossref"
    aid = paper.get("arxiv_id") if published else paper["id"]
    links: Dict[str, str] = {}
    if published:
        links["View Publication"] = paper["url"]
    if aid:
        links["View Pre-Print"] = f"https://arxiv.org/abs/{aid}"

    if published:
        venue = paper.get("venue") or "TODO venue"
        if paper.get("crossref_type") == "journal-article":
            kind = "journal"
        elif "workshop" in venue.lower():
            kind = "workshop"
        else:
            kind = "conference"
        if kind == "conference":
            notes.append(f'type set to "conference"; change it to "workshop" if {venue} is a workshop')
    else:
        kind, venue = "preprint", "arXiv preprint"

    entry = {
        "title": paper["title"],
        "authors": paper["authors"],
        "type": kind,
        "conference": venue,
        "description": first_sentences(paper.get("abstract", "")),
        "tags": [],
        "links": links,
        "show_on_website": True,
        "show_in_resume": False,
        "show_in_resume_short": False,
    }

    try:
        if published:
            entry["bibtex"] = fetch_bibtex(paper["url"], accept="application/x-bibtex")
        else:
            entry["bibtex"] = http_get(f"https://arxiv.org/bibtex/{aid}").decode("utf-8").strip()
    except OSError as e:
        notes.append(f"could not fetch BibTeX ({e}); add it by hand")

    if aid:
        try:
            pdf = http_get(f"https://arxiv.org/pdf/{aid}")
            marked, has_note = detect_equal_contribution(pdf_first_pages(pdf), paper["authors"])
        except OSError as e:
            marked, has_note = [], False
            notes.append(f"could not fetch the PDF ({e}); check equal contribution by hand")
        if marked:
            entry["equal_contribution"] = marked
            if not has_note:
                notes.append(f"marked {', '.join(marked)} as equal contribution from the * after their names, "
                             "but found no \"equal contribution\" footnote; please confirm")
    else:
        notes.append("no arXiv copy, so equal contribution was not checked; look at the paper's author line")

    if entry["description"]:
        notes.append("description is the first two sentences of the abstract; rewrite it and add tags")
    else:
        notes.append("no abstract available; write a description and add tags")
    ordered = {k: entry[k] for k in ["title", "authors", "equal_contribution", "type", "conference", "description",
                                     "tags", "links", "bibtex", "show_on_website", "show_in_resume",
                                     "show_in_resume_short"] if k in entry}
    return ordered, notes


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    drafts_path, body_path = Path(sys.argv[1]), Path(sys.argv[2])
    papers = json.loads(drafts_path.read_text())
    if not papers:
        return 0

    raw = PUBS_PATH.read_text()
    pubs = json.loads(raw)
    body = ["The weekly publication watch found papers by you that are not on the site, "
            "and drafted entries for them at the top of `public/jsons/publications.json`.", "",
            "Before merging: rewrite each description, add tags, and set the venue once it is published. "
            "If a paper is not yours, close this PR and add its arXiv id or DOI to `scripts/arxiv_ignore.txt`.", ""]
    built = [(paper, *build_entry(paper)) for paper in papers]
    for _, entry, _ in reversed(built):  # keep the found order at the top
        pubs.insert(0, entry)
    for paper, _, notes in built:
        body.append(f"### {paper['title']} ([{paper['id']}]({paper['url']}))")
        body.extend(f"- {n}" for n in notes)
        body.append("")

    PUBS_PATH.write_text(json.dumps(pubs, indent=4, ensure_ascii=False) + ("\n" if raw.endswith("\n") else ""))
    body_path.write_text("\n".join(body))
    logger.info("Drafted %d entr%s.", len(papers), "y" if len(papers) == 1 else "ies")
    return 0


if __name__ == "__main__":
    sys.exit(main())
