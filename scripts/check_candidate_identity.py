"""Verify a downloaded Portfolio candidate against its producer before running audits."""

import argparse
import hashlib
import json
import os
import re
from pathlib import Path

from digest_bundle import digest_tree
from publication_policy import ROOT, source_repository
from verify_browser_evidence import read_json


def check_candidate(bundle: Path, tree: str, commit: str) -> dict:
    if not re.fullmatch(r"[0-9a-f]{64}", tree) or digest_tree(bundle) != tree:
        raise ValueError("Candidate tree differs from the producer")
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("Expected a full Portfolio source revision")
    manifest = read_json((bundle / "publication.json").read_bytes())
    try:
        source = manifest["sources"]["portfolio"]
        if source["repository"] != source_repository("portfolio"):
            raise ValueError("Unexpected candidate source repository")
        if source["commit"] != commit:
            raise ValueError("Candidate source commit differs from the producer")
    except (KeyError, TypeError) as exc:
        raise ValueError("Missing candidate source identity") from exc
    return {"commit": commit, "treeSha256": tree}


def lighthouse_record(artifact: str, run: str, attempt: str) -> dict:
    """Identify the policy, measurement job and exact report directories after both gates."""
    if not all(re.fullmatch(r"[1-9][0-9]*", value) for value in (run, attempt)):
        raise ValueError("Missing Lighthouse run identity")
    if not re.fullmatch(r"[a-zA-Z0-9-]{1,230}", artifact):
        raise ValueError("Missing or invalid bundle artifact name")
    tools = (
        "publication.schema.json", "lighthouserc.cjs", "lighthouserc.desktop.cjs", "package-lock.json",
        "scripts/serve-lhci.mjs", "scripts/lighthouse-transfer-budget.mjs", "scripts/digest_bundle.py",
    )
    return {
        "artifact": artifact, "run": run, "attempt": attempt,
        "toolSha256": {name: hashlib.sha256((ROOT / name).read_bytes()).hexdigest() for name in tools},
        "reportTreeSha256": {
            "mobile": digest_tree(Path("lighthouse-results")),
            "desktop": digest_tree(Path("lighthouse-results-desktop")),
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    parser.add_argument("tree")
    parser.add_argument("commit")
    parser.add_argument("--lighthouse", metavar="ARTIFACT")
    args = parser.parse_args()
    try:
        record = check_candidate(args.bundle, args.tree, args.commit)
        if args.lighthouse is not None:
            record.update(lighthouse_record(
                args.lighthouse, os.environ.get("GITHUB_RUN_ID", ""), os.environ.get("GITHUB_RUN_ATTEMPT", ""),
            ))
        print(json.dumps(record, sort_keys=True))
    except (ValueError, OSError) as exc:
        parser.exit(1, f"Candidate identity check failed: {exc}\n")


if __name__ == "__main__":
    main()
