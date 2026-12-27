"""Capture a downloaded public candidate and check its receipt before qualification."""

import argparse
import json
import re
import subprocess
from pathlib import Path

from digest_bundle import digest_tree
from verify_browser_evidence import BROWSER, read_json, require, verify_browser_evidence

TOOL = Path(__file__).with_name("capture-browser-evidence.mjs")


def capture_failure(error: subprocess.CalledProcessError) -> str:
    message = f"Browser capture failed with exit code {error.returncode}"
    try:
        report = read_json(error.stdout or b"")
    except ValueError:
        report = None
    pin = report.get("receiptSha256") if isinstance(report, dict) else None
    if isinstance(pin, str) and re.fullmatch("[0-9a-f]{64}", pin):
        return f"{message}. Reported receipt SHA-256 {pin}"
    # Page text, paths and raw browser diagnostics do not belong in the public log.
    prefix = (error.stderr or b"")[:160].decode("utf-8", errors="replace")
    for stage in ("browserType.launch", "page.goto", "page.screenshot", "locator.press",
                  "Browser executable changed during capture", "Command failed", "Timeout"):
        if prefix.startswith(stage):
            return f"{message} during {stage}"
    return f"{message} before a usable receipt was reported"


def capture(bundle: Path, output: Path, tree: str) -> str:
    command = [
        "node", str(TOOL),
        "--bundle", str(bundle),
        "--expected-sha256", tree,
        "--output", str(output),
    ]
    try:
        process = subprocess.run(command, check=True, capture_output=True, timeout=600)
    except subprocess.CalledProcessError as error:
        raise ValueError(capture_failure(error)) from error
    # Use the digest emitted by the producer, independent of the sidecar directory.
    result = read_json(process.stdout)
    count = len(BROWSER["views"]) * len(BROWSER["themes"])
    require(isinstance(result, dict) and result.get("outcome") == "passed", "capture outcome")
    require(result.get("captures") == count, "number of captures")
    receipt = result.get("receiptSha256")
    require(isinstance(receipt, str) and re.fullmatch("[0-9a-f]{64}", receipt), "receipt pin")
    return receipt


def qualify(bundle: Path, output: Path, tree: str, commit: str) -> dict:
    require(re.fullmatch("[0-9a-f]{64}", tree) and digest_tree(bundle) == tree, "producer tree")
    manifest = read_json((bundle / "publication.json").read_bytes())
    try:
        source = manifest["sources"]["portfolio"]
        require(source["repository"] == "pH34r-pH/Portfolio", "source repository")
        require(re.fullmatch("[0-9a-f]{40}", commit) and source["commit"] == commit, "source commit")
    except (KeyError, TypeError) as error:
        raise ValueError("Missing candidate source identity") from error
    receipt = capture(bundle, output, tree)
    result = verify_browser_evidence(bundle, output, expected_tree=tree, expected_receipt=receipt)
    require(result["commit"] == commit, "verified source commit")
    issues = result["auditDiagnosticFailures"]
    if issues:
        raise ValueError(
            f"Accessibility scanner recorded {issues} diagnostic failures. Receipt SHA-256 {receipt}"
        )
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--expected-sha256", required=True)
    parser.add_argument("--source-commit", required=True)
    args = parser.parse_args()
    try:
        result = qualify(args.bundle, args.output, args.expected_sha256, args.source_commit)
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        parser.error(str(error))
    print(json.dumps(result, sort_keys=True))


if __name__ == "__main__":
    main()
