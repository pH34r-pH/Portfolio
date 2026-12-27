"""Synthetic offline contract cases for browser evidence readback."""

import hashlib
import json
import struct
import subprocess
import unittest
import zlib
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from digest_bundle import digest_tree
from verify_browser_evidence import verify_browser_evidence

ROOT = Path(__file__).resolve().parents[1]
POLICY = json.loads((ROOT / "publication.schema.json").read_bytes())[
    "x-publicationPolicy"
]["browser"]


def sha(data):
    return hashlib.sha256(data).hexdigest()


def encoded(value):
    return (json.dumps(value, indent=2) + "\n").encode()


def png(width, height):
    def chunk(kind, data):
        return (
            struct.pack(">I", len(data))
            + kind
            + data
            + struct.pack(">I", zlib.crc32(kind + data))
        )

    pixels = b"".join(b"\0" + b"\xff\xff\xff" * width for _ in range(height))
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(pixels))
        + chunk(b"IEND", b"")
    )


class BrowserEvidenceTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name)
        self.bundle, self.evidence = root / "bundle", root / "evidence"
        self.bundle.mkdir()
        self.evidence.mkdir()
        sources, projection, raw_manifest = self.make_candidate()
        captures = [
            self.make_capture(view, theme)
            for view in POLICY["views"]
            for theme in POLICY["themes"]
        ]
        self.receipt = self.make_receipt(sources, projection, raw_manifest, captures)

    def make_candidate(self):
        sources = {
            name: {"repository": repo, "commit": character * 40}
            for name, repo, character in (
                ("portfolio", "pH34r-pH/Portfolio", "a"),
                ("researchNotes", "pH34r-pH/research-notes", "b"),
                ("theoremLibrary", "pH34r-pH/theorem-library", "c"),
            )
        }
        projection = {
            "repository": "pH34r-pH/experiment-compiler",
            "commit": "d" * 40,
            "sha256": "e" * 64,
            "schemaVersion": 2,
        }
        manifest = {
            "schemaVersion": 2,
            "builtAt": "2026-01-01T00:00:00Z",
            "sources": sources,
            "notebooks": [],
            "compilerProjection": projection,
        }
        raw_manifest = encoded(manifest)
        (self.bundle / "publication.json").write_bytes(raw_manifest)
        (self.bundle / "index.html").write_text(
            "<main>synthetic</main>", encoding="utf-8"
        )
        self.tree = digest_tree(self.bundle)
        return sources, projection, raw_manifest

    def make_capture(self, view, theme):
        name = view["name"] + "-" + theme
        counts = {
            "blockedRequests": 0,
            "localResponses": 1,
            "localRequestFailures": 0,
            "pageErrors": 0,
            "droppedEvents": 0,
        }
        diagnostics = {
            "page": {
                "events": [{"kind": "http", "detail": "/research/ 200"}],
                "counts": counts,
            },
            "accessibilityAudit": {
                "events": [],
                "counts": {**counts, "localResponses": 0},
            },
        }
        files = {
            name + ".png": png(view["width"], view["height"]),
            name + ".aria.yaml": b'- main:\n  - heading "Synthetic":\n',
            name + ".events.json": encoded(diagnostics),
        }
        for filename, data in files.items():
            (self.evidence / filename).write_bytes(data)
        return {
            "viewport": {key: view[key] for key in ("width", "height", "mobile")},
            "theme": theme,
            "checks": {
                "httpStatus": 200,
                "visibleMainHeading": True,
                "requestedThemeApplied": True,
                "mobileMenuRestoredFocus": True if view["mobile"] else None,
            },
            "observed": {
                "title": "Synthetic",
                "documentLanguage": "en",
                "resolvedTheme": theme,
                "overflowPx": 0,
                "navigation": {
                    "durationMs": 1,
                    "domContentLoadedMs": 1,
                    "loadMs": 1,
                    "transferredBytes": 0,
                },
            },
            "failures": [],
            "violations": [],
            "diagnosticCounts": counts,
            "accessibilityAuditCounts": diagnostics["accessibilityAudit"]["counts"],
            "outcome": "passed",
            "files": {filename: sha(data) for filename, data in files.items()},
        }

    def make_receipt(self, sources, projection, raw_manifest, captures):
        return {
            "schemaVersion": 1,
            "kind": "portfolio-browser-evidence",
            "scope": "local-publication-candidate",
            "capturedAt": "2026-01-01T00:00:00.000Z",
            "outcome": "passed",
            "route": POLICY["route"],
            "candidate": {
                "treeSha256": self.tree,
                "publicationManifestSha256": sha(raw_manifest),
                "sources": sources,
                "compilerProjection": projection,
            },
            "captureTool": {
                "nodeVersion": "v22.0.0",
                "scriptSha256": sha(
                    (ROOT / "scripts/capture-browser-evidence.mjs").read_bytes()
                ),
                "digestScriptSha256": sha(
                    (ROOT / "scripts/digest_bundle.py").read_bytes()
                ),
                "serverScriptSha256": sha(
                    (ROOT / "scripts/serve-lhci.mjs").read_bytes()
                ),
                "packageLockSha256": sha((ROOT / "package-lock.json").read_bytes()),
            },
            "browser": {
                "name": "chromium",
                "version": "synthetic",
                "executableSha256": "f" * 64,
                "playwrightVersion": json.loads(
                    (ROOT / "package-lock.json").read_bytes()
                )["packages"]["node_modules/playwright"]["version"],
                "platform": "synthetic",
                "architecture": "synthetic",
                "osRelease": "synthetic",
            },
            "locale": POLICY["locale"],
            "timezone": POLICY["timezone"],
            "deviceScaleFactor": 1,
            "reducedMotion": POLICY["reducedMotion"],
            "captures": captures,
        }

    def check(self, *, tree=None, receipt_pin=None):
        raw = encoded(self.receipt)
        (self.evidence / "browser-evidence.json").write_bytes(raw)
        return verify_browser_evidence(
            self.bundle,
            self.evidence,
            expected_tree=tree or self.tree,
            expected_receipt=receipt_pin or sha(raw),
        )

    def test_complete_synthetic_evidence(self):
        result = self.check()
        self.assertEqual(result["captures"], 4)
        self.assertEqual(result["auditDiagnosticFailures"], 0)
        self.assertIs(result["publicationAuthorized"], False)

    def test_qualification_checks_producer_pins_before_opening_a_page(self):
        from qualify_browser_candidate import qualify

        with patch("qualify_browser_candidate.capture") as browser:
            for tree, commit in (("f" * 64, "a" * 40), (self.tree, "b" * 40)):
                with self.subTest(tree=tree, commit=commit), self.assertRaises(ValueError):
                    qualify(self.bundle, self.evidence, tree, commit)
            browser.assert_not_called()

    def test_qualification_pins_capture_output_and_rechecks_sidecars(self):
        from qualify_browser_candidate import qualify

        result = self.check()
        receipt = result["receiptSha256"]
        with patch("qualify_browser_candidate.capture", return_value=receipt) as browser:
            self.assertEqual(qualify(self.bundle, self.evidence, self.tree, "a" * 40), result)
            browser.assert_called_once_with(self.bundle, self.evidence, self.tree)
            browser.return_value = "0" * 64
            with self.assertRaises(ValueError):
                qualify(self.bundle, self.evidence, self.tree, "a" * 40)
            browser.return_value = receipt
            next(self.evidence.glob("*.png")).write_bytes(b"corrupted")
            with self.assertRaises(ValueError):
                qualify(self.bundle, self.evidence, self.tree, "a" * 40)

    def test_qualification_checks_source_repository_even_with_matching_commit(self):
        from qualify_browser_candidate import qualify

        manifest = self.bundle / "publication.json"
        document = json.loads(manifest.read_bytes())
        document["sources"]["portfolio"]["repository"] = "different/Portfolio"
        manifest.write_bytes(encoded(document))
        with patch("qualify_browser_candidate.capture") as browser:
            with self.assertRaisesRegex(ValueError, "repository"):
                qualify(self.bundle, self.evidence, digest_tree(self.bundle), "a" * 40)
            browser.assert_not_called()

    def test_qualification_refuses_failed_or_ambiguous_capture_outputs(self):
        from qualify_browser_candidate import capture

        ok = {"outcome": "passed", "receiptSha256": "a" * 64, "captures": 4}
        with patch("qualify_browser_candidate.subprocess.run") as process:
            for output in (
                encoded({**ok, "outcome": "failed"}),
                encoded({**ok, "receiptSha256": ""}),
                b'{"outcome":"failed","outcome":"passed","receiptSha256":"' + b"a" * 64 + b'"}',
            ):
                process.return_value.stdout = output
                with self.subTest(output=output), self.assertRaises(ValueError):
                    capture(self.bundle, self.evidence, self.tree)
            process.return_value.stdout = encoded(ok)
            self.assertEqual(capture(self.bundle, self.evidence, self.tree), ok["receiptSha256"])
            self.assertIs(process.call_args.kwargs["check"], True)

    def test_nonzero_capture_preserves_the_failure_pin_without_logging_page_data(self):
        from qualify_browser_candidate import capture

        raw = encoded({"outcome": "failed", "receiptSha256": "f" * 64, "captures": 4})
        with patch("qualify_browser_candidate.subprocess.run") as process:
            process.side_effect = subprocess.CalledProcessError(1, "node", output=raw)
            with self.assertRaisesRegex(ValueError, "failed.*" + "f" * 64):
                capture(self.bundle, self.evidence, self.tree)
            process.side_effect = subprocess.CalledProcessError(
                1, "node", output=b"invalid", stderr=b"browserType.launch: private-path\n::error::private-text"
            )
            with self.assertRaisesRegex(ValueError, "browserType.launch") as caught:
                capture(self.bundle, self.evidence, self.tree)
            self.assertNotIn("private", str(caught.exception))
            self.assertNotIn("::", str(caught.exception))

    def test_scanner_request_failure_is_kept_separate_from_page_failure(self):
        capture = self.receipt["captures"][0]
        filename = next(
            name for name in capture["files"] if name.endswith(".events.json")
        )
        path = self.evidence / filename
        data = json.loads(path.read_bytes())
        phase = data["accessibilityAudit"]
        phase["events"].append({"kind": "http", "detail": "/research/example.css 404"})
        phase["counts"].update(localResponses=1, localRequestFailures=1)
        capture["accessibilityAuditCounts"] = phase["counts"]
        path.write_bytes(encoded(data))
        capture["files"][filename] = sha(path.read_bytes())
        report = self.check()
        self.assertEqual(report["auditDiagnosticFailures"], 1)
        self.assert_scanner_blocked(report["receiptSha256"])
        data["page"] = phase
        capture["diagnosticCounts"] = phase["counts"]
        path.write_bytes(encoded(data))
        capture["files"][filename] = sha(path.read_bytes())
        with self.assertRaises(ValueError):
            self.check()

    def assert_scanner_blocked(self, receipt):
        from qualify_browser_candidate import qualify

        with (
            patch("qualify_browser_candidate.capture", return_value=receipt),
            self.assertRaisesRegex(ValueError, "scanner.*" + receipt) as caught,
        ):
            qualify(self.bundle, self.evidence, self.tree, "a" * 40)
        self.assertNotIn("private", str(caught.exception))

    def test_scanner_errors_stop_qualification_but_leave_the_receipt_readable(self):
        capture = self.receipt["captures"][-1]
        filename = next(name for name in capture["files"] if name.endswith(".events.json"))
        path = self.evidence / filename
        original = path.read_bytes()
        for kind, detail, counter in (
            ("page-error", "private page data", "pageErrors"),
            ("blocked", "private origin", "blockedRequests"),
            ("request-failed", "/private.js failed", "localRequestFailures"),
        ):
            with self.subTest(kind=kind):
                data = json.loads(original)
                phase = data["accessibilityAudit"]
                phase["events"].append({"kind": kind, "detail": detail})
                phase["counts"][counter] += 1
                capture["accessibilityAuditCounts"] = phase["counts"]
                path.write_bytes(encoded(data))
                capture["files"][filename] = sha(path.read_bytes())
                report = self.check()
                self.assertEqual(report["auditDiagnosticFailures"], 1)
                self.assert_scanner_blocked(report["receiptSha256"])

    def test_repinning_both_counts_does_not_hide_a_missing_event(self):
        capture = self.receipt["captures"][0]
        filename = next(
            name for name in capture["files"] if name.endswith(".events.json")
        )
        path = self.evidence / filename
        data = json.loads(path.read_bytes())
        data["page"]["events"].clear()
        path.write_bytes(encoded(data))
        capture["files"][filename] = sha(path.read_bytes())
        with self.assertRaises(ValueError):
            self.check()

    def test_local_http_event_requires_the_reviewed_route_and_path_only_urls(self):
        capture = self.receipt["captures"][0]
        filename = next(
            name for name in capture["files"] if name.endswith(".events.json")
        )
        path = self.evidence / filename
        data = json.loads(path.read_bytes())
        for detail in (
            "https://example.invalid/x 200",
            "/unrelated/ 200",
            "200",
            "//host/x 200",
        ):
            data["page"]["events"][0]["detail"] = detail
            path.write_bytes(encoded(data))
            capture["files"][filename] = sha(path.read_bytes())
            with self.subTest(detail=detail), self.assertRaises(ValueError):
                self.check()

    def test_other_tools_or_invalid_measurements_are_rejected(self):
        original = deepcopy(self.receipt)
        for key in (
            "scriptSha256",
            "digestScriptSha256",
            "serverScriptSha256",
            "packageLockSha256",
        ):
            self.receipt = deepcopy(original)
            self.receipt["captureTool"][key] = "0" * 64
            with self.subTest(key=key), self.assertRaises(ValueError):
                self.check()
        for bad in (-1, True, float("inf"), None):
            self.receipt = deepcopy(original)
            self.receipt["captures"][0]["observed"]["navigation"]["durationMs"] = bad
            with self.subTest(value=bad), self.assertRaises(ValueError):
                self.check()

    def test_unlisted_file_and_wrong_dimensions_fail(self):
        extra = self.evidence / "other.png"
        extra.write_bytes(b"extra")
        with self.assertRaises(ValueError):
            self.check()
        extra.unlink()
        capture = self.receipt["captures"][0]
        name = next(name for name in capture["files"] if name.endswith(".png"))
        data = png(24, 12)
        (self.evidence / name).write_bytes(data)
        capture["files"][name] = sha(data)
        with self.assertRaises(ValueError):
            self.check()

    def test_independent_tree_and_receipt_pins(self):
        for arguments in ({"tree": "0" * 64}, {"receipt_pin": "0" * 64}):
            with self.subTest(arguments=arguments), self.assertRaises(ValueError):
                self.check(**arguments)

    def test_changed_or_missing_sidecar_is_rejected(self):
        for suffix in (".png", ".aria.yaml", ".events.json"):
            path = next(self.evidence.glob("*" + suffix))
            original = path.read_bytes()
            for replacement in (None, original + b"changed"):
                with self.subTest(suffix=suffix, missing=replacement is None):
                    if replacement is None:
                        path.unlink()
                    else:
                        path.write_bytes(replacement)
                    try:
                        with self.assertRaises(ValueError):
                            self.check()
                    finally:
                        path.write_bytes(original)

    def test_altered_or_duplicate_matrix_is_rejected_when_receipt_repinned(self):
        original = deepcopy(self.receipt)
        for mutation in ("viewport", "theme", "missing", "duplicate"):
            self.receipt = deepcopy(original)
            captures = self.receipt["captures"]
            if mutation == "viewport":
                captures[0]["viewport"]["width"] += 1
            elif mutation == "theme":
                captures[0]["theme"] = "unreviewed"
            elif mutation == "missing":
                captures.pop()
            else:
                captures[-1] = deepcopy(captures[0])
            with self.subTest(mutation=mutation), self.assertRaises(ValueError):
                self.check()

    def test_outcome_or_manifest_inconsistency_is_rejected_when_repinned(self):
        original = deepcopy(self.receipt)
        for mutation in ("outcome", "manifest", "source"):
            self.receipt = deepcopy(original)
            if mutation == "outcome":
                self.receipt["captures"][0]["outcome"] = "failed"
            elif mutation == "manifest":
                self.receipt["candidate"]["publicationManifestSha256"] = "0" * 64
            else:
                self.receipt["candidate"]["sources"]["portfolio"]["commit"] = "0" * 40
            with self.subTest(mutation=mutation), self.assertRaises(ValueError):
                self.check()

    def test_diagnostic_counts_must_match_sidecar_even_after_repinning(self):
        self.receipt["captures"][0]["diagnosticCounts"]["pageErrors"] = 1
        with self.assertRaises(ValueError):
            self.check()


if __name__ == "__main__":
    unittest.main()
