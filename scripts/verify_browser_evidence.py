"""Recheck a pinned local browser capture without executing the publication."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import struct
from datetime import datetime
from pathlib import Path

from digest_bundle import digest_tree
from publication_policy import POLICY, ROOT, unique_fields

BROWSER = POLICY["browser"]
RECEIPT = "browser-evidence.json"
TOOLS = {
    "scriptSha256": "scripts/capture-browser-evidence.mjs",
    "digestScriptSha256": "scripts/digest_bundle.py",
    "serverScriptSha256": "scripts/serve-lhci.mjs",
    "packageLockSha256": "package-lock.json",
}
COUNTS = {
    "blockedRequests",
    "localResponses",
    "localRequestFailures",
    "pageErrors",
    "droppedEvents",
}


def require(condition, reason):
    if not condition:
        raise ValueError(f"Browser evidence mismatch for {reason}")


def read_json(data):
    def invalid_number(value):
        raise ValueError("Non-finite number in browser evidence")

    return json.loads(
        data, object_pairs_hook=unique_fields, parse_constant=invalid_number
    )


def digest(data):
    return hashlib.sha256(data).hexdigest()


def regular(path):
    return path.is_file() and not path.is_symlink() and not path.is_junction()


def read_pinned(path, expected):
    require(regular(path), "regular evidence file")
    data = path.read_bytes()
    require(data and digest(data) == expected, path.name)
    return data


def verify_candidate(bundle, candidate, tree):
    manifest = (bundle / "publication.json").read_bytes()
    publication = read_json(manifest)
    require(candidate["treeSha256"] == tree, "candidate tree")
    require(
        candidate["publicationManifestSha256"] == digest(manifest),
        "publication manifest",
    )
    for name in ("sources", "compilerProjection"):
        require(candidate[name] == publication[name], name)
    commit = candidate["sources"]["portfolio"]["commit"]
    require(re.fullmatch("[0-9a-f]{40}", commit), "source revision")
    return commit


def verify_environment(receipt):
    require(
        receipt["kind"] == "portfolio-browser-evidence"
        and receipt["scope"] == "local-publication-candidate",
        "receipt kind",
    )
    require(
        type(receipt["schemaVersion"]) is int and receipt["schemaVersion"] == 1,
        "schema",
    )
    require(
        datetime.fromisoformat(receipt["capturedAt"]).utcoffset() is not None,
        "capture time",
    )
    for key in ("route", "locale", "timezone", "reducedMotion"):
        require(receipt[key] == BROWSER[key], key)
    require(
        type(receipt["deviceScaleFactor"]) is int and receipt["deviceScaleFactor"] == 1,
        "scale",
    )
    tool = receipt["captureTool"]
    for field, source in TOOLS.items():
        require(tool[field] == digest((ROOT / source).read_bytes()), field)
    browser = receipt["browser"]
    require(
        browser["name"] == "chromium"
        and re.fullmatch("[0-9a-f]{64}", browser["executableSha256"]),
        "browser identity",
    )
    lock = read_json((ROOT / "package-lock.json").read_bytes())
    require(
        browser["playwrightVersion"]
        == lock["packages"]["node_modules/playwright"]["version"],
        "Playwright version",
    )
    require(
        all(
            isinstance(value, str) and value.strip()
            for value in [
                tool["nodeVersion"],
                browser["version"],
                browser["osRelease"],
                browser["platform"],
                browser["architecture"],
            ]
        ),
        "runtime identity",
    )


def verify_diagnostics(phase, reported):
    counts = phase["counts"]
    require(set(counts) == set(reported) == COUNTS, "diagnostic fields")
    for row in (counts, reported):
        require(
            all(type(n) is int and n >= 0 for n in row.values()), "diagnostic counts"
        )
    require(
        counts == reported and counts["droppedEvents"] == 0,
        "complete diagnostic counts",
    )
    observed = dict.fromkeys(COUNTS, 0)
    for event in phase["events"]:
        kind, detail = event["kind"], event["detail"]
        require(isinstance(detail, str), "diagnostic detail")
        if kind in ("http", "request-failed"):
            require(re.fullmatch(r"/(?!/)[^\s?#\\]* .+", detail), "local request path")
        if kind == "http":
            status = detail.rsplit(" ", 1)[-1]
            require(re.fullmatch("[1-5][0-9]{2}", status), "HTTP status")
            observed["localResponses"] += 1
            observed["localRequestFailures"] += int(status) >= 400
        elif kind not in ("warning", "error"):
            key = {
                "blocked": "blockedRequests",
                "request-failed": "localRequestFailures",
                "page-error": "pageErrors",
            }[kind]
            observed[key] += 1
    require(counts == observed, "recorded diagnostic events")
    return counts


def verify_observations(capture, view, theme):
    require(capture["theme"] == theme, "theme")
    viewport = capture["viewport"]
    for key in ("width", "height", "mobile"):
        require(
            type(viewport[key]) is type(view[key]) and viewport[key] == view[key],
            "viewport",
        )
    checks = capture["checks"]
    require(
        checks["httpStatus"] == 200
        and checks["visibleMainHeading"] is True
        and checks["requestedThemeApplied"] is True,
        "page checks",
    )
    require(
        checks["mobileMenuRestoredFocus"] is (True if view["mobile"] else None),
        "menu focus",
    )
    observed = capture["observed"]
    require(observed["resolvedTheme"] == theme, "resolved theme")
    require(
        type(observed["overflowPx"]) is int and 0 <= observed["overflowPx"] <= 1,
        "overflow",
    )
    for key in ("durationMs", "domContentLoadedMs", "loadMs", "transferredBytes"):
        value = observed["navigation"][key]
        require(
            type(value) in (float, int) and math.isfinite(value) and value >= 0, key
        )
    require(
        capture["outcome"] == "passed"
        and capture["failures"] == []
        and capture["violations"] == [],
        "capture outcome",
    )


def verify_view(evidence, capture, view, theme):
    verify_observations(capture, view, theme)
    prefix = f"{view['name']}-{theme}"
    files = capture["files"]
    names = {prefix + suffix for suffix in (".png", ".aria.yaml", ".events.json")}
    require(set(files) == names, "capture inventory")
    data = {name: read_pinned(evidence / name, files[name]) for name in names}
    image = data[prefix + ".png"]
    expected = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR" + struct.pack(
        ">II", view["width"], view["height"]
    )
    require(image.startswith(expected), "screenshot dimensions")
    require(data[prefix + ".aria.yaml"].decode("utf-8").strip(), "ARIA snapshot")
    diag = read_json(data[prefix + ".events.json"])
    page = verify_diagnostics(diag["page"], capture["diagnosticCounts"])
    require(
        {"kind": "http", "detail": BROWSER["route"] + " 200"} in diag["page"]["events"]
        and not page["localRequestFailures"]
        and not page["pageErrors"]
        and not page["blockedRequests"],
        "page diagnostics",
    )
    audit = verify_diagnostics(
        diag["accessibilityAudit"], capture["accessibilityAuditCounts"]
    )
    return audit, names


def verify_matrix(evidence, receipt):
    matrix = [(view, theme) for view in BROWSER["views"] for theme in BROWSER["themes"]]
    require(receipt["outcome"] == "passed", "overall outcome")
    expected = {RECEIPT}
    issues = 0
    for capture, (view, theme) in zip(receipt["captures"], matrix, strict=True):
        audit, names = verify_view(evidence, capture, view, theme)
        expected.update(names)
        issues += (
            audit["localRequestFailures"]
            + audit["pageErrors"]
            + audit["blockedRequests"]
        )
    require(
        {file.name for file in evidence.iterdir()} == expected,
        "evidence directory inventory",
    )
    return issues


def verify_browser_evidence(
    bundle: Path, evidence: Path, *, expected_tree: str, expected_receipt: str
) -> dict:
    """Require both independent pins. A matching receipt conveys no publication authority."""
    try:
        require(
            evidence.is_dir()
            and not evidence.is_symlink()
            and not evidence.is_junction(),
            "evidence directory",
        )
        require(
            not evidence.resolve().is_relative_to(bundle.resolve()),
            "separate evidence root",
        )
        receipt = read_json(read_pinned(evidence / RECEIPT, expected_receipt))
        require(digest_tree(bundle) == expected_tree, "publication directory")
        commit = verify_candidate(bundle, receipt["candidate"], expected_tree)
        verify_environment(receipt)
        issues = verify_matrix(evidence, receipt)
        require(digest_tree(bundle) == expected_tree, "unchanged publication directory")
    except (KeyError, TypeError, OSError, OverflowError, AttributeError) as error:
        raise ValueError("Incomplete browser evidence or candidate") from error
    return {
        "commit": commit,
        "treeSha256": expected_tree,
        "receiptSha256": expected_receipt,
        "captures": len(receipt["captures"]),
        "auditDiagnosticFailures": issues,
        "scope": "offline integrity only",
        "publicationAuthorized": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle", required=True, type=Path)
    parser.add_argument("--evidence", required=True, type=Path)
    parser.add_argument("--expected-sha256", required=True)
    parser.add_argument("--receipt-sha256", required=True)
    args = parser.parse_args()
    try:
        result = verify_browser_evidence(
            args.bundle,
            args.evidence,
            expected_tree=args.expected_sha256,
            expected_receipt=args.receipt_sha256,
        )
    except ValueError as error:
        parser.error(str(error))
    print(json.dumps(result, sort_keys=True))


if __name__ == "__main__":
    main()
