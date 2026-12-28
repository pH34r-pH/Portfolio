"""Guard the opt-in retention and publication boundaries in the UX workflow."""
import unittest
from pathlib import Path


WORKFLOW = Path(__file__).resolve().parents[1] / '.github' / 'workflows' / 'ux-quality.yml'


class WorkflowEvidenceRetentionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.workflow = WORKFLOW.read_text(encoding='utf-8')

    def test_lighthouse_reports_are_manual_opt_in_with_bounded_retention(self):
        step = self.workflow.split("      - name: Retain raw Lighthouse reports\n", 1)[1].split("\n\n", 1)[0]
        self.assertIn("if: ${{ always() && github.event_name == 'workflow_dispatch' && inputs.retain_detailed_evidence }}", step)
        self.assertIn('name: lighthouse-reports-${{ github.run_id }}-${{ github.run_attempt }}-${{ github.event.pull_request.head.sha || github.sha }}', step)
        self.assertIn('lighthouse-results/\n            lighthouse-results-desktop/\n            lighthouse-candidate.json\n            lhci-server.log', step)
        self.assertIn('if-no-files-found: error\n          retention-days: 30', step)
        option = self.workflow.split("      retain_detailed_evidence:\n", 1)[1].split("\n\n", 1)[0]
        self.assertIn("default: false", option)

    def test_pages_deploy_remains_separately_gated(self):
        self.assertIn("if: ${{ github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && inputs.deploy_pages && needs.ux.result == 'success' }}", self.workflow)
        deploy = self.workflow.split("      deploy_pages:\n", 1)[1].split("      retain_detailed_evidence:", 1)[0]
        self.assertIn("default: false", deploy)


if __name__ == '__main__':
    unittest.main()
