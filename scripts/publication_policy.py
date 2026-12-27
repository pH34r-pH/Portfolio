"""One publication policy for the builder, qualification jobs and review guide."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GUIDE = ROOT / "publication/review.md"


def unique_fields(pairs):
    fields = dict(pairs)
    if len(fields) != len(pairs):
        raise ValueError("Duplicate publication contract key")
    return fields


SCHEMA = json.loads(
    (ROOT / "publication.schema.json").read_bytes(), object_pairs_hook=unique_fields
)
POLICY = SCHEMA["x-publicationPolicy"]


def source_repository(name: str) -> str:
    return SCHEMA["$defs"]["publicSources"]["properties"][name]["properties"][
        "repository"
    ]["const"]


def article_downloads(slug: str) -> dict[str, str]:
    return {
        kind: f"/article-exports/{slug}{suffix}"
        for kind, suffix in POLICY["exports"].items()
    }


def validate_policy(policy: dict) -> None:
    if (
        set(policy)
        != {
            "version",
            "origin",
            "author",
            "projectSources",
            "modelDisclosure",
            "exports",
            "performance",
            "browser",
            "promotion",
        }
        or policy["version"] != 1
    ):
        raise ValueError("Unknown publication policy or version")
    for key in ("modelDisclosure", "origin"):
        if not isinstance(policy[key], str) or not policy[key].strip():
            raise ValueError(f"Missing publication setting {key}")
    required = SCHEMA["properties"]["articles"]["items"]["properties"]["downloads"][
        "required"
    ]
    if set(policy["exports"]) != set(required):
        raise ValueError("Export policy differs from the manifest")


def guide(policy: dict) -> str:
    validate_policy(policy)
    author, performance, browser, promotion = (
        policy[key] for key in ("author", "performance", "browser", "promotion")
    )
    sources = ", ".join(
        source_repository(name) for name in SCHEMA["properties"]["sources"]["required"]
    )
    projects = "\n".join(
        f"- `{route}` cites an exact revision of `{repo}`."
        for route, repo in sorted(policy["projectSources"].items())
    )
    views = ", ".join(
        f"{v['name']} ({v['width']} × {v['height']})" for v in browser["views"]
    )
    return f"""# Publication and review guide

Generated from [the publication schema](../publication.schema.json), policy v{policy["version"]}.
After reviewing a policy change, run `python scripts/publication_policy.py --write`.
Run `python scripts/publication_policy.py --check` to detect drift.

## Contribute a project or article

Keep canonical pages on `{policy["origin"]}`. Supply a title, a description,
a language, a main landmark, a first-level heading and a working skip link.
Project titles credit {author["project"]}. Keep the build provenance panel.
Register each project route with its source repository in the schema.

{projects}

Credit [{author["article"]}]({author["orcid"]}) on article pages.
Link to the exact Research Notes source. Keep the exports for each article
under the same slug ({", ".join(key.upper() for key in policy["exports"])}). Preserve the model disclosure.

> {policy["modelDisclosure"]}

## Build a public candidate

The v2 manifest binds full revisions of {sources}.
Use the [locked build inputs](README.md) and keep the original Compiler
projection when used. Assembly checks source and reader hashes and download
links. The workflow attaches the exports and verifies their actual bytes
before upload. A manifest alone cannot qualify a bundle. Check the notebook
bytes and compare the whole-tree digest with the producer receipt.
Do not infer scientific acceptance from a working link or a browser result.

## Review evidence and promotion

Run Lighthouse {performance["runsPerRoute"]} times per route on {" and ".join(performance["profiles"])}
for {", ".join("`" + route + "`" for route in performance["routes"])}.
Require an accessibility score of {performance["accessibilityMinimum"]}. A transfer above
{performance["warningBytes"]:,} bytes prompts review. Invalid reports fail.

Retain [browser evidence](../docs/browser-evidence.md) for `{browser["route"]}` on
{views} in {" and ".join(browser["themes"])} themes.
Use `{browser["locale"]}`, `{browser["timezone"]}` and reduced motion `{browser["reducedMotion"]}`.
Keep the exact browser and tree identities, screenshots, accessibility trees,
diagnostics and timing. Record human or model-assisted judgments separately.

In `{promotion["workflow"]}`, require the `{promotion["gate"]}` gate and
`{promotion["candidate"]}` job on the exact `{promotion["branch"]}` push.
`{promotion["owner"]}` owns protected promotion and recovery.
Pull request builds are for review. Pages requires a separate manual
`{promotion["pagesInput"]}` decision on the reviewed branch.
"""


def check_guide(path: Path = GUIDE) -> None:
    if path.read_text(encoding="utf-8") != guide(POLICY):
        raise ValueError(
            "Stale publication guide. Run python scripts/publication_policy.py --write"
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--check", action="store_true")
    action.add_argument("--write", action="store_true")
    if parser.parse_args().write:
        GUIDE.write_text(guide(POLICY), encoding="utf-8", newline="\n")
    check_guide()
