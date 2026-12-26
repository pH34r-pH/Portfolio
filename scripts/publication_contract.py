"""Check final reader pages before the builder writes its v2 publication manifest."""

from __future__ import annotations

import hashlib
import re
from pathlib import Path
from urllib.parse import urlsplit

from bs4 import BeautifulSoup
from jsonschema import Draft202012Validator
from publication_policy import POLICY, SCHEMA, article_downloads


def require(ok, label: str) -> None:
    if not ok:
        raise ValueError(f"Publication contract failed for {label}")


def one(page, selector: str, route: str):
    matches = page.select(selector)
    require(len(matches) == 1, f"{route} expected one {selector}")
    return matches[0]


def read_page(root: Path, route: str, digest: str | None = None):
    page = (root / route.strip("/") / "index.html").read_bytes()
    if digest is not None:
        require(hashlib.sha256(page).hexdigest() == digest, f"{route} rendered digest")
    doc = BeautifulSoup(page.decode("utf-8"), "html.parser")
    require(one(doc, "html", route).get("lang", "").strip(), f"{route} language")
    main = one(doc, "main", route)
    require(
        main.get("id")
        and one(doc, "a.skip-link", route).get("href") == "#" + main["id"],
        f"{route} skip target",
    )
    require(one(main, "h1", route).get_text(strip=True), f"{route} heading")
    require(one(doc, "title", route).get_text(strip=True), f"{route} page title")
    require(
        one(doc, 'meta[name="description"]', route).get("content", "").strip(),
        f"{route} description",
    )
    canonical = one(doc, 'link[rel="canonical"]', route)
    require(
        canonical.get("href") == POLICY["origin"] + route, f"{route} canonical address"
    )
    return doc


def page_paths(root: Path, directory: str) -> set[str]:
    return {
        p.relative_to(root).as_posix()
        for p in (root / directory).rglob("*")
        if p.suffix.lower() in {".html", ".htm"}
    }


def check_projects(root: Path) -> None:
    sources = POLICY["projectSources"]
    expected = {route.lstrip("/") + "index.html" for route in sources}
    require(
        expected and page_paths(root, "projects") == expected, "project route inventory"
    )
    for route, repository in sources.items():
        doc = read_page(root, route)
        require(
            doc.title.get_text(strip=True).endswith(
                " — " + POLICY["author"]["project"]
            ),
            f"{route} author",
        )
        one(doc, "footer#provenance #provenance-data", route)
        revision = re.compile(rf"/{re.escape(repository)}/blob/[0-9a-f]{{40}}/.+")
        links = (urlsplit(link["href"]) for link in doc.select("main a[href]"))
        require(
            any(
                url.scheme == "https"
                and url.netloc == "github.com"
                and revision.fullmatch(url.path)
                for url in links
            ),
            f"{route} pinned project source",
        )


def check_article(root: Path, article: dict, source: dict) -> None:
    slug, route = article["slug"], article["url"]
    require(
        route == f"/articles/{slug}/"
        and article["path"] == f"publication/articles/{slug}.md",
        f"{slug} source and route",
    )
    raw = (root / article["path"]).read_bytes()
    require(
        hashlib.sha256(raw).hexdigest() == article["sha256"], f"{slug} source digest"
    )
    doc = read_page(root, route, article["renderedSha256"])
    author = POLICY["author"]
    for field, key in (
        ("author", "article"),
        ("citation_author", "article"),
        ("citation_author_orcid", "orcid"),
    ):
        require(
            one(doc, f'meta[name="{field}"]', route).get("content") == author[key],
            f"{slug} {field}",
        )
    require(
        one(doc, 'link[rel="author"]', route).get("href") == author["orcid"],
        f"{slug} author link",
    )
    model = one(doc, "main section.article-model-machine .machine-heading", route)
    disclosure = POLICY["modelDisclosure"].strip()
    require(
        disclosure and disclosure in model.get_text(" ", strip=True),
        f"{slug} model disclosure",
    )
    resources = one(doc, "main nav#article-resources", route)
    url = f"https://github.com/{source['repository']}/blob/{source['commit']}/articles/{slug}.md"
    require(
        url in [a["href"] for a in resources.select("a[href]")], f"{slug} revision link"
    )
    exports = article_downloads(slug)
    links = [a.get("href", "") for a in resources.select("a[download]")]
    require(
        article["downloads"] == exports and sorted(links) == sorted(exports.values()),
        f"{slug} downloads",
    )


def check_publication(root: Path, manifest: dict) -> None:
    """Bind source and reader bytes during assembly. CI attaches and checks actual exports later."""
    Draft202012Validator(SCHEMA).validate(manifest)
    if manifest["schemaVersion"] == 1:
        return  # The existing archived Fleet input predates these reader requirements.
    check_projects(root)
    articles = manifest.get("articles", [])
    paths = {f"articles/{article['slug']}/index.html" for article in articles}
    require(
        articles
        and len(paths) == len(articles)
        and paths == page_paths(root, "articles"),
        "article route inventory",
    )
    for index, article in enumerate(articles, 1):
        require(article["sequence"] == index, "article sequence")
        check_article(root, article, manifest["sources"]["researchNotes"])
