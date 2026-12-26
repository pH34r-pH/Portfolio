"""Synthetic offline contract cases for browser evidence readback."""

import hashlib
import json
import struct
import unittest
import zlib
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory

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
        self.assertEqual(self.check()["auditDiagnosticFailures"], 1)
        data["page"] = phase
        capture["diagnosticCounts"] = phase["counts"]
        path.write_bytes(encoded(data))
        capture["files"][filename] = sha(path.read_bytes())
        with self.assertRaises(ValueError):
            self.check()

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
