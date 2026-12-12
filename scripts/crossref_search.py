"""Find published papers (journals, proceedings) by the site owner via Crossref.

Crossref is where publishers register DOIs, so it covers IEEE, ACM, Nature and
similar venues, including papers that never went to arXiv. OpenReview-only
workshop papers have no DOI and are not covered.
"""
import json
import logging
import re
import time
import urllib.parse
import urllib.request
from typing import Dict, List, Set

logger = logging.getLogger(__name__)

API = "https://api.crossref.org/works"
UA = {"User-Agent": "personal-site-arxiv-watcher/1.0"}
PUBLISHED_TYPES = {"proceedings-article", "journal-article", "book-chapter"}
DOI = re.compile(r"\b(10\.\d{4,9}/[^\s\"'}<>]+)", re.IGNORECASE)
ROWS = 200  # Crossref ranks author matches loosely; a wide page catches them


def norm_title(title: str) -> str:
    return re.sub(r"\W+", " ", title).strip().lower()


def same_title(a: str, b: str) -> bool:
    """Equal, or one contains the other (site titles sometimes add a suffix)."""
    na, nb = norm_title(a), norm_title(b)
    return bool(na and nb) and (na == nb or na in nb or nb in na)


def dois_in(text: str) -> Set[str]:
    return {m.group(1).rstrip(".,;)").lower() for m in DOI.finditer(text)}


def known_dois(pubs: List[dict]) -> Set[str]:
    blob = " ".join(" ".join(list(p.get("links", {}).values()) + [p.get("bibtex", "")]) for p in pubs)
    return dois_in(blob)


def clean_abstract(jats: str) -> str:
    """Crossref abstracts are JATS XML; keep the text, drop a leading 'Abstract'."""
    plain = " ".join(re.sub(r"<[^>]+>", " ", jats or "").split())
    return re.sub(r"^abstract\s*", "", plain, flags=re.IGNORECASE)


def search(author: str) -> List[dict]:
    params = urllib.parse.urlencode({
        "query.author": author, "rows": str(ROWS),
        "select": "DOI,title,author,container-title,type,abstract,published",
    })
    req = urllib.request.Request(f"{API}?{params}", headers=UA)
    with urllib.request.urlopen(req, timeout=90) as resp:
        items = json.load(resp)["message"]["items"]
    time.sleep(1)
    return items


def is_owner(author: dict, first: str, last: str) -> bool:
    return (author.get("family", "").lower() == last.lower()
            and author.get("given", "").lower().startswith(first.lower()))


def find_new_papers(pubs: List[dict], names: Set[str], ignored: Set[str]) -> List[Dict]:
    """Published papers listing the owner that publications.json does not have."""
    first, last = sorted(names, key=len)[0].split()[0], sorted(names, key=len)[0].split()[-1]
    skip = known_dois(pubs) | {d.lower() for d in ignored}
    titles = [p["title"] for p in pubs]
    found: Dict[str, Dict] = {}
    for name in sorted(names):
        try:
            items = search(name)
        except (OSError, ValueError, KeyError) as e:
            logger.warning("Crossref author search failed for %r: %s", name, e)
            continue
        for item in items:
            doi = item["DOI"].lower()
            title = " ".join((item.get("title") or [""])[0].split())
            authors = item.get("author", [])
            if (item.get("type") not in PUBLISHED_TYPES or doi in skip or doi in found or not title
                    or not any(is_owner(a, first, last) for a in authors)
                    or any(same_title(title, t) for t in titles)):
                continue
            full = [" ".join(x for x in [a.get("given", ""), a.get("family", "")] if x) or a.get("name", "")
                    for a in authors]
            found[doi] = {
                "source": "crossref", "id": doi, "doi": doi, "url": f"https://doi.org/{doi}",
                "title": title, "authors": full,
                "venue": (item.get("container-title") or [""])[0], "crossref_type": item["type"],
                "abstract": clean_abstract(item.get("abstract", "")),
            }
    return list(found.values())


def merge(crossref: List[Dict], arxiv: List[Dict]) -> List[Dict]:
    """One draft per paper: a published paper also on arXiv keeps its arXiv id."""
    merged, used = [], set()
    for paper in crossref:
        twin = next((a for a in arxiv if same_title(a["title"], paper["title"])), None)
        if twin:
            used.add(twin["id"])
            paper = {**paper, "arxiv_id": twin["id"], "abstract": paper["abstract"] or twin["abstract"]}
        merged.append(paper)
    return merged + [a for a in arxiv if a["id"] not in used]
