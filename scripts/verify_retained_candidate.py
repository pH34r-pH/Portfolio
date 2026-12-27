"""Verify separately pinned browser and Lighthouse evidence without a browser or server."""

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

from check_candidate_identity import check_candidate
from digest_bundle import digest_tree
from publication_policy import ROOT
from verify_browser_evidence import read_json, verify_browser_evidence

TOOLS = ("publication.schema.json", "lighthouserc.cjs", "lighthouserc.desktop.cjs",
         "package-lock.json", "scripts/serve-lhci.mjs", "scripts/lighthouse-transfer-budget.mjs",
         "scripts/digest_bundle.py")
LOCAL_TOOLS = TOOLS + ("scripts/check_candidate_identity.py",)


@dataclass(frozen=True)
class Evidence:
    bundle: Path
    browser: Path
    browser_pin: str
    mobile: Path
    desktop: Path
    record_path: Path
    record_pin: str
    tree: str
    commit: str
    artifact: str
    mobile_pin: str | None = None
    desktop_pin: str | None = None


def require(condition, message):
    if not condition:
        raise ValueError(message)


def file_digest(path):
    require(path.is_file() and not path.is_symlink(), "Missing regular evidence file")
    return hashlib.sha256(path.read_bytes()).hexdigest()


def copy_reports(source, destination):
    """Relocate LHCI's absolute manifest paths without modifying retained bytes."""
    require(source.is_dir() and not source.is_symlink(), "Missing report directory")
    digest_tree(source)  # Reject links and special files before copying.
    shutil.copytree(source, destination)
    manifest_path = destination / "manifest.json"
    manifest = read_json(manifest_path.read_bytes())
    require(isinstance(manifest, list) and manifest, "Missing Lighthouse manifest")
    for entry in manifest:
        old = entry.get("jsonPath")
        require(isinstance(old, str) and old, "Missing Lighthouse report path")
        name = re.split(r"[/\\]", old)[-1]
        require(name not in ("", ".", "..") and name.endswith(".json"), "Invalid report name")
        report = destination / name
        require(report.is_file() and not report.is_symlink(), "Missing Lighthouse report")
        entry["jsonPath"] = str(report.resolve())
    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
    return manifest


def record_identity(record, evidence):
    require(re.fullmatch(r"[a-zA-Z0-9-]{1,230}", evidence.artifact), "Invalid artifact identity")
    if record.get("kind") == "local-retained-replay":
        require(record["producer"] == {"commit": evidence.commit, "treeSha256": evidence.tree}, "Lighthouse candidate mismatch")
        require(record["sourceArtifact"] == evidence.artifact, "Producer artifact mismatch")
        require(record["candidate_unchanged"] is True and type(record["exit_code"]) is int
                and record["exit_code"] == 0, "Local replay did not succeed")
        require(record["profiles"] == {"mobile": 0, "desktop": 0, "matrix": 0}
                and all(type(value) is int for value in record["profiles"].values()), "Local profile failure")
        tool_names, tool_pins = LOCAL_TOOLS, record["sha256"]
        require(all(isinstance(pin, str) and re.fullmatch(r"[0-9a-f]{64}", pin)
                    for pin in (evidence.mobile_pin, evidence.desktop_pin)), "Local report trees require independent pins")
        report_pins = {"mobile": evidence.mobile_pin, "desktop": evidence.desktop_pin}
        measurement = "local-retained-replay"
    else:
        require("kind" not in record, "Unknown Lighthouse record kind")
        require(record["commit"] == evidence.commit and record["treeSha256"] == evidence.tree, "Lighthouse candidate mismatch")
        require(record["artifact"] == evidence.artifact, "Producer artifact mismatch")
        require(all(re.fullmatch(r"[1-9][0-9]*", record[k]) for k in ("run", "attempt")), "Invalid run identity")
        tool_names, tool_pins = TOOLS, record["toolSha256"]
        report_pins = record["reportTreeSha256"]
        measurement = "hosted"
    require(tool_pins == {name: file_digest(ROOT / name) for name in tool_names}, "Lighthouse tool identity mismatch")
    require(set(report_pins) == {"mobile", "desktop"}, "Invalid report identities")
    for profile, pin in (("mobile", evidence.mobile_pin), ("desktop", evidence.desktop_pin)):
        require(pin is None or pin == report_pins[profile], "Conflicting report tree pin")
    return measurement, tool_names, tool_pins, report_pins


def verify(evidence):
    require(re.fullmatch(r"[0-9a-f]{64}", evidence.record_pin) and file_digest(evidence.record_path) == evidence.record_pin,
            "Lighthouse record pin mismatch")
    for path in (evidence.browser, evidence.mobile, evidence.desktop, evidence.record_path):
        require(not path.resolve().is_relative_to(evidence.bundle.resolve()), "Evidence must be outside the candidate")
    check_candidate(evidence.bundle, evidence.tree, evidence.commit)
    record = read_json(evidence.record_path.read_bytes())
    measurement, tool_names, tool_pins, report_pins = record_identity(record, evidence)
    for profile, directory in (("mobile", evidence.mobile), ("desktop", evidence.desktop)):
        require(digest_tree(directory) == report_pins[profile], "Lighthouse report tree mismatch")
    browser_result = verify_browser_evidence(evidence.bundle, evidence.browser, expected_tree=evidence.tree, expected_receipt=evidence.browser_pin)
    require(browser_result["commit"] == evidence.commit and browser_result["auditDiagnosticFailures"] == 0,
            "Browser evidence failed qualification")
    with tempfile.TemporaryDirectory(prefix="portfolio-retained-") as work:
        mobile_copy, desktop_copy = Path(work) / "lighthouse-results", Path(work) / "lighthouse-results-desktop"
        manifest = copy_reports(evidence.mobile, mobile_copy)
        copy_reports(evidence.desktop, desktop_copy)
        url = urlsplit(manifest[0]["url"])
        origin = f"{url.scheme}://{url.netloc}"
        require(re.fullmatch(r"http://127\.0\.0\.1:[1-9][0-9]{0,4}", origin), "Invalid measured origin")
        result = subprocess.run(["node", str(ROOT / "scripts/lighthouse-transfer-budget.mjs"),
                                 "--origin", origin, "--dir", str(mobile_copy), "--dir", str(desktop_copy)],
                                capture_output=True, timeout=120, check=False)
        require(result.returncode == 0, "Lighthouse matrix or report validation failed")
    check_candidate(evidence.bundle, evidence.tree, evidence.commit)
    require(file_digest(evidence.record_path) == evidence.record_pin, "Lighthouse record changed")
    require(tool_pins == {name: file_digest(ROOT / name) for name in tool_names}, "Lighthouse tools changed")
    for profile, directory in (("mobile", evidence.mobile), ("desktop", evidence.desktop)):
        require(digest_tree(directory) == report_pins[profile], "Lighthouse reports changed")
    final_browser = verify_browser_evidence(evidence.bundle, evidence.browser, expected_tree=evidence.tree, expected_receipt=evidence.browser_pin)
    require(final_browser == browser_result, "Browser evidence changed")
    return {"commit": evidence.commit, "treeSha256": evidence.tree, "browserReceiptSha256": evidence.browser_pin,
            "lighthouseRecordSha256": evidence.record_pin, "artifact": evidence.artifact,
            "reportTreeSha256": report_pins, "measurement": measurement,
            "scope": "offline integrity only", "publicationAuthorized": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("bundle", "browser", "mobile", "desktop", "lighthouse-record"):
        parser.add_argument("--" + name, required=True, type=Path)
    for name in ("browser-receipt-sha256", "lighthouse-record-sha256", "tree-sha256", "source-commit", "artifact"):
        parser.add_argument("--" + name, required=True)
    parser.add_argument("--mobile-sha256", help="Independent mobile report tree pin for a local replay")
    parser.add_argument("--desktop-sha256", help="Independent desktop report tree pin for a local replay")
    a = parser.parse_args()
    try:
        result = verify(Evidence(a.bundle, a.browser, a.browser_receipt_sha256, a.mobile, a.desktop,
                                 a.lighthouse_record, a.lighthouse_record_sha256, a.tree_sha256, a.source_commit,
                                 a.artifact, a.mobile_sha256, a.desktop_sha256))
    except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError) as error:
        parser.exit(1, f"Retained candidate verification failed: {error}\n")
    print(json.dumps(result, sort_keys=True))


if __name__ == "__main__":
    main()
