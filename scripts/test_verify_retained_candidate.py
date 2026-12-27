"""Offline regression coverage for candidate evidence identity and report completeness."""
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import verify_retained_candidate as retained
from digest_bundle import digest_tree


class RetainedCandidateTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.bundle = self.root / 'bundle'
        self.bundle.mkdir()
        (self.bundle / 'index.html').write_text('fixture')
        self.tree = digest_tree(self.bundle)
        self.commit = 'a' * 40
        self.browser = self.root / 'browser'
        self.browser.mkdir()
        self.mobile = self.root / 'mobile'
        self.desktop = self.root / 'desktop'
        for directory, profile in ((self.mobile, 'mobile'), (self.desktop, 'desktop')):
            directory.mkdir()
            entries = []
            for route in ('/', '/about/', '/atlas/', '/research/'):
                for run in range(3):
                    url = 'http://127.0.0.1:43210' + route
                    name = f'{len(entries)}.json'
                    report = {'requestedUrl': url, 'finalDisplayedUrl': url,
                              'configSettings': {'formFactor': profile},
                              'categories': {'performance': {'score': 0.99}},
                              'audits': {'largest-contentful-paint': {'numericValue': 1234 + run},
                                         'resource-summary': {'details': {'items': [{'resourceType': 'total', 'transferSize': 123}]}}}}
                    (directory / name).write_text(json.dumps(report))
                    entries.append({'url': url, 'jsonPath': '/old/runner/' + name})
            (directory / 'manifest.json').write_text(json.dumps(entries))
        self.record = self.root / 'record.json'
        self.write_record()
        browser_result = {'commit': self.commit, 'auditDiagnosticFailures': 0}
        self.mock_browser = patch.object(retained, 'verify_browser_evidence', return_value=browser_result)
        self.mock_browser.start()
        self.addCleanup(self.mock_browser.stop)
        self.mock_candidate = patch.object(retained, 'check_candidate', side_effect=self.check_candidate)
        self.mock_candidate.start()
        self.addCleanup(self.mock_candidate.stop)

    def check_candidate(self, bundle, tree, commit):
        if digest_tree(bundle) != tree or commit != self.commit:
            raise ValueError('candidate mismatch')

    def write_record(self, mutate=lambda record: None):
        record = {'commit': self.commit, 'treeSha256': self.tree, 'artifact': 'candidate-42', 'run': '42', 'attempt': '1',
                  'toolSha256': {name: retained.file_digest(retained.ROOT / name) for name in retained.TOOLS},
                  'reportTreeSha256': {'mobile': digest_tree(self.mobile), 'desktop': digest_tree(self.desktop)}}
        mutate(record)
        self.record.write_text(json.dumps(record))
        self.pin = hashlib.sha256(self.record.read_bytes()).hexdigest()

    def verify(self, **changes):
        args = {'bundle': self.bundle, 'browser': self.browser, 'browser_pin': 'b' * 64,
                'mobile': self.mobile, 'desktop': self.desktop, 'record_path': self.record,
                'record_pin': self.pin, 'tree': self.tree, 'commit': self.commit, 'artifact': 'candidate-42'}
        return retained.verify(retained.Evidence(**(args | changes)))

    def test_complete_matrix_survives_relocation(self):
        before = digest_tree(self.mobile)
        result = self.verify()
        self.assertFalse(result['publicationAuthorized'])
        self.assertEqual(result['measurement'], 'hosted')
        self.assertEqual(result['artifact'], 'candidate-42')
        self.assertEqual(result['reportTreeSha256']['mobile'], before)
        self.assertEqual(digest_tree(self.mobile), before)

    def test_hosted_rejects_unknown_kind_and_conflicting_pins(self):
        with self.assertRaises(ValueError): self.verify(mobile_pin='0' * 64)
        self.write_record(lambda record: record.update({'kind': 'unknown'}))
        with self.assertRaises(ValueError): self.verify()

    def test_missing_stale_or_mismatched_pins_fail(self):
        with self.assertRaises(ValueError): self.verify(record_pin='0' * 64)
        with self.assertRaises(ValueError): self.verify(commit='c' * 40)
        with self.assertRaises(ValueError): self.verify(artifact='other-candidate')
        (self.mobile / '0.json').write_text('{}')
        with self.assertRaises(ValueError): self.verify()

    def test_wrong_tools_and_incomplete_matrix_fail(self):
        self.write_record(lambda record: record['toolSha256'].update({'package-lock.json': '0' * 64}))
        with self.assertRaises(ValueError): self.verify()
        manifest = self.mobile / 'manifest.json'
        manifest.write_text(json.dumps(json.loads(manifest.read_text())[:-1]))
        self.write_record()
        with self.assertRaises(ValueError): self.verify()

    def test_duplicate_observation_and_wrong_profile_fail(self):
        manifest = self.mobile / 'manifest.json'
        entries = json.loads(manifest.read_text())
        entries[1]['jsonPath'] = entries[0]['jsonPath']
        manifest.write_text(json.dumps(entries))
        self.write_record()
        with self.assertRaises(ValueError): self.verify()
        with self.assertRaises(ValueError): self.verify(desktop=self.mobile)

    def test_browser_failure_and_candidate_drift_fail(self):
        with patch.object(retained, 'verify_browser_evidence', side_effect=ValueError('stale receipt')), self.assertRaises(ValueError):
            self.verify()
        calls = 0
        def drift(bundle, tree, commit):
            nonlocal calls
            calls += 1
            if calls == 2:
                (bundle / 'index.html').write_text('changed')
            self.check_candidate(bundle, tree, commit)
        with patch.object(retained, 'check_candidate', side_effect=drift), self.assertRaises(ValueError):
            self.verify()

    def test_local_replay_needs_independent_report_pins(self):
        record = {'kind': 'local-retained-replay', 'producer': {'commit': self.commit, 'treeSha256': self.tree},
                  'sourceArtifact': 'candidate-42', 'candidate_unchanged': True, 'exit_code': 0,
                  'profiles': {'mobile': 0, 'desktop': 0, 'matrix': 0},
                  'sha256': {name: retained.file_digest(retained.ROOT / name) for name in retained.LOCAL_TOOLS}}
        self.record.write_text(json.dumps(record))
        self.pin = hashlib.sha256(self.record.read_bytes()).hexdigest()
        pins = {'mobile_pin': digest_tree(self.mobile), 'desktop_pin': digest_tree(self.desktop)}
        with self.assertRaises(ValueError): self.verify()
        result = self.verify(**pins)
        self.assertFalse(result['publicationAuthorized'])
        self.assertEqual(result['measurement'], 'local-retained-replay')
        self.assertEqual(result['reportTreeSha256']['desktop'], pins['desktop_pin'])
        with self.assertRaises(ValueError): self.verify(**(pins | {'mobile_pin': '0' * 64}))
        record['profiles']['desktop'] = 1
        self.record.write_text(json.dumps(record))
        self.pin = hashlib.sha256(self.record.read_bytes()).hexdigest()
        with self.assertRaises(ValueError): self.verify(**pins)


if __name__ == '__main__':
    unittest.main()
