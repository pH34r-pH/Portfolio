"""Synthetic identity checks for candidate-bound Lighthouse qualification."""

import json
import tempfile
import unittest
from contextlib import chdir
from pathlib import Path

from check_candidate_identity import check_candidate, lighthouse_record
from digest_bundle import digest_tree


class CandidateIdentityTest(unittest.TestCase):
    def test_reports_require_both_profiles_and_measurement_identity(self):
        with tempfile.TemporaryDirectory() as directory, chdir(directory):
            for artifact, run, attempt in (("", "123", "1"), ("staging", "0", "1"), ("staging", "123", "")):
                with self.subTest(artifact=artifact, run=run, attempt=attempt), self.assertRaises(ValueError):
                    lighthouse_record(artifact, run, attempt)
            args = ("bundle-staging-123-1", "123", "1")
            mobile = Path("lighthouse-results")
            mobile.mkdir()
            (mobile / "report.json").write_bytes(b"mobile")
            with self.assertRaises(ValueError):
                lighthouse_record(*args)
            desktop = Path("lighthouse-results-desktop")
            desktop.mkdir()
            (desktop / "report.json").write_bytes(b"desktop")
            record = lighthouse_record(*args)
            self.assertEqual((record["artifact"], record["run"], record["attempt"]), args)
            self.assertIn("publication.schema.json", record["toolSha256"])
            self.assertEqual(record["reportTreeSha256"], {
                "mobile": digest_tree(mobile), "desktop": digest_tree(desktop),
            })
            (desktop / "report.json").write_bytes(b"changed")
            self.assertNotEqual(record, lighthouse_record(*args))

    def test_missing_or_ambiguous_source_is_rejected_even_with_matching_tree(self):
        with tempfile.TemporaryDirectory() as directory:
            bundle = Path(directory)
            commit = "a" * 40
            manifest = bundle / "publication.json"
            source = json.dumps({"repository": "pH34r-pH/Portfolio", "commit": commit})
            for content in ('{"sources":{"portfolio":{},"portfolio":' + source + '}}',
                            '{"sources":null}', '[]', '{'):
                with self.subTest(content=content):
                    manifest.write_text(content, encoding="utf-8")
                    with self.assertRaises(ValueError):
                        check_candidate(bundle, digest_tree(bundle), commit)
            with self.assertRaises(ValueError):
                check_candidate(bundle / "missing", "0" * 64, commit)

    def test_tree_and_source_must_remain_bound(self):
        with tempfile.TemporaryDirectory() as directory:
            bundle = Path(directory)
            commit = "a" * 40
            manifest = bundle / "publication.json"
            manifest.write_text(json.dumps({"sources": {"portfolio": {
                "repository": "pH34r-pH/Portfolio", "commit": commit}}}), encoding="utf-8")
            page = bundle / "index.html"
            page.write_text("before", encoding="utf-8")
            tree = digest_tree(bundle)
            self.assertEqual(check_candidate(bundle, tree, commit), {"commit": commit, "treeSha256": tree})
            for wrong_tree, wrong_source in (("", commit), (tree, ""), (tree, commit[:8]), (tree, "g" * 40)):
                with self.subTest(tree=wrong_tree, source=wrong_source), self.assertRaises(ValueError):
                    check_candidate(bundle, wrong_tree, wrong_source)
            with self.assertRaisesRegex(ValueError, "source"):
                check_candidate(bundle, tree, "b" * 40)
            page.write_text("after", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "tree"):
                check_candidate(bundle, tree, commit)
            manifest.write_text(json.dumps({"sources": {"portfolio": {
                "repository": "other/Portfolio", "commit": commit}}}), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "source"):
                check_candidate(bundle, digest_tree(bundle), commit)


if __name__ == "__main__":
    unittest.main()
