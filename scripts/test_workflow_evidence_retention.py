"""Guard the opt-in retention and publication boundaries in the UX workflow."""
import unittest
from pathlib import Path


WORKFLOW = Path(__file__).resolve().parents[1] / '.github' / 'workflows' / 'ux-quality.yml'


class WorkflowEvidenceRetentionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.workflow = WORKFLOW.read_text(encoding='utf-8')

    def test_lighthouse_reports_are_manual_opt_in_with_bounded_retention(self):
        self.assertIn("if: ${{ always() && github.event_name == 'workflow_dispatch' && inputs.retain_detailed_evidence }}", self.workflow)
        self.assertIn('name: lighthouse-reports-${{ github.run_id }}-${{ github.run_attempt }}-${{ github.event.pull_request.head.sha || github.sha }}', self.workflow)
        self.assertIn('lighthouse-results/\n            lighthouse-results-desktop/\n            lighthouse-candidate.json\n            lhci-server.log', self.workflow)
        self.assertIn('if-no-files-found: error\n          retention-days: 30', self.workflow)

    def test_pages_deploy_remains_separately_gated(self):
        self.assertIn("if: ${{ github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && inputs.deploy_pages && needs.ux.result == 'success' }}", self.workflow)
        self.assertIn('default: false', self.workflow)


if __name__ == '__main__':
    unittest.main()
