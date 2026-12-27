"""Keep the public UX candidate and Pages controls bound to policy."""

import copy
import tempfile
import unittest
from pathlib import Path

import yaml
from publication_policy import POLICY, check_guide, guide

ROOT = Path(__file__).resolve().parents[1]
WORKFLOW_PATH = ROOT / ".github/workflows/ux-quality.yml"


def read_inputs():
    workflow = yaml.load(WORKFLOW_PATH.read_bytes(), Loader=yaml.BaseLoader)
    return POLICY["promotion"], workflow


def named_step(job, name):
    matches = [step for step in job.get("steps", []) if step.get("name") == name]
    if len(matches) != 1:
        raise AssertionError(f"expected one step named {name!r}, found {len(matches)}")
    return matches[0]


class PublicationHandoffTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.promotion, cls.workflow = read_inputs()
        cls.jobs = cls.workflow["jobs"]

    def test_policy_names_the_real_main_candidate_and_gate(self):
        promotion = self.promotion
        workflow = self.workflow
        self.assertEqual(workflow["name"], promotion["workflow"])
        self.assertEqual(workflow["on"]["push"]["branches"], [promotion["branch"]])

        candidate = self.jobs["build"]
        self.assertEqual(candidate["name"], promotion["candidate"])
        gate = self.jobs[promotion["gate"]]
        self.assertEqual(gate["name"], promotion["gate"])

        self.assertEqual(promotion["owner"], "pH34r-pH/long-haul-fleet")
        self.assertEqual(promotion["branch"], "main")
        summary = named_step(
            candidate, "Summarize public candidate for private verification"
        )
        self.assertIn("Private Fleet must recheck", summary["run"])

    def test_candidate_and_staging_artifacts_are_separated_by_main_push(self):
        build = self.jobs["build"]
        naming = named_step(build, "Name the bundle artifact")["run"]
        main_push = (
            f'if [ "$GITHUB_EVENT_NAME" = push ] && '
            f'[ "$GITHUB_REF" = refs/heads/{self.promotion["branch"]} ]; then'
        )
        self.assertIn(main_push, naming)
        self.assertIn(
            'name="portfolio-candidate-${PORTFOLIO_SHA}-${RESEARCH_NOTES_SHA}-${THEOREM_LIBRARY_SHA}-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"',
            naming,
        )
        self.assertIn(
            'name="bundle-staging-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"', naming
        )

        upload = named_step(build, "Upload public publication candidate")
        self.assertEqual(upload["with"]["name"], "${{ steps.names.outputs.bundle }}")
        digest = named_step(build, "Hash exact upload bytes")
        self.assertNotIn("if", digest)
        self.assertNotIn("continue-on-error", digest)
        self.assertIn("scripts/digest_bundle.py bundle", digest["run"])
        self.assertLess(build["steps"].index(digest), build["steps"].index(upload))
        self.assertEqual(build["outputs"]["bundle_sha256"], "${{ steps.digest.outputs.sha256 }}")
        self.assertEqual(
            named_step(build, "Summarize public candidate for private verification")["if"],
            "github.event_name == 'push' && github.ref == 'refs/heads/main'",
        )

    def test_browser_receipt_qualifies_exact_bundle_and_retains_only_on_opt_in(self):
        job = self.jobs["browser-receipt"]
        self.assertEqual(set(job["needs"]), {"build"})
        self.assertEqual(job["if"], "${{ needs.build.result == 'success' }}")
        self.assertNotIn("continue-on-error", job)
        steps = job["steps"]
        checkout, = [s for s in steps if s.get("uses", "").startswith("actions/checkout@")]
        self.assertEqual(checkout["with"]["ref"], "${{ github.event.pull_request.head.sha || github.sha }}")
        self.assertEqual(checkout["with"]["persist-credentials"], "false")
        download, = [s for s in steps if s.get("uses") == "actions/download-artifact@v4"]
        self.assertEqual(download["with"]["name"], "${{ needs.build.outputs.bundle_artifact }}")
        self.assertEqual(download["with"]["path"], "bundle")
        node, = [s for s in steps if s.get("uses") == "./Portfolio/.github/actions/node-ux"]
        capture = named_step(job, "Capture and verify the exact candidate")
        self.assertEqual(capture["env"]["BUNDLE_SHA256"], "${{ needs.build.outputs.bundle_sha256 }}")
        self.assertEqual(capture["env"]["PORTFOLIO_SHA"], "${{ github.event.pull_request.head.sha || github.sha }}")
        self.assertIn("python3 Portfolio/scripts/qualify_browser_candidate.py", capture["run"])
        self.assertIn("set -euo pipefail", capture["run"])
        self.assertIn('--expected-sha256 "$BUNDLE_SHA256"', capture["run"])
        self.assertIn('--source-commit "$PORTFOLIO_SHA"', capture["run"])
        self.assertNotIn("if", capture)
        self.assertNotIn("continue-on-error", capture)
        self.assertLess(steps.index(checkout), steps.index(node))
        self.assertLess(steps.index(download), steps.index(capture))
        self.assertLess(steps.index(node), steps.index(capture))
        upload, = [s for s in steps if s.get("uses") == "actions/upload-artifact@v4"]
        self.assertEqual(upload["if"], "${{ always() && github.event_name == 'workflow_dispatch' && inputs.retain_detailed_evidence }}")
        self.assertLess(steps.index(capture), steps.index(upload))
        self.assertEqual(upload["with"]["path"], "browser-evidence/")
        self.assertEqual(upload["with"]["if-no-files-found"], "error")

    def test_lighthouse_qualifies_the_producer_bundle(self):
        job = self.jobs["lighthouse"]
        self.assertEqual(set(job["needs"]), {"scope", "build"})
        self.assertEqual(job["if"], "${{ needs.build.result == 'success' }}")
        download, = [s for s in job["steps"] if s.get("uses") == "actions/download-artifact@v4"]
        self.assertEqual(download["with"], {"name": "${{ needs.build.outputs.bundle_artifact }}", "path": "bundle"})
        before = named_step(job, "Verify candidate before Lighthouse")
        after = named_step(job, "Verify candidate after Lighthouse")
        for step in (before, after):
            self.assertEqual(step["env"]["BUNDLE_SHA256"], "${{ needs.build.outputs.bundle_sha256 }}")
            self.assertEqual(step["env"]["PORTFOLIO_SHA"], "${{ github.event.pull_request.head.sha || github.sha }}")
            self.assertIn('python3 scripts/check_candidate_identity.py bundle "$BUNDLE_SHA256" "$PORTFOLIO_SHA"', step["run"])
            self.assertNotIn("if", step)
            self.assertNotIn("continue-on-error", step)
        lighthouse = named_step(job, "Enforce Lighthouse budgets (mobile and desktop)")
        transfer = named_step(job, "Check initial-page transfer policy")
        self.assertIn("node scripts/serve-lhci.mjs bundle", lighthouse["run"])
        self.assertEqual(lighthouse["id"], "measurement")
        self.assertIn('origin=$PORTFOLIO_LHCI_BASE_URL', lighthouse["run"])
        self.assertEqual(transfer["env"]["CANDIDATE_ORIGIN"], "${{ steps.measurement.outputs.origin }}")
        self.assertIn('--origin "$CANDIDATE_ORIGIN"', transfer["run"])
        self.assertIn('--lighthouse "$BUNDLE_ARTIFACT"', after["run"])
        self.assertIn("lighthouse-candidate.json", after["run"])
        steps = job["steps"]
        self.assertLess(steps.index(download), steps.index(before))
        self.assertLess(steps.index(before), steps.index(lighthouse))
        self.assertLess(steps.index(lighthouse), steps.index(transfer))
        self.assertLess(steps.index(transfer), steps.index(after))
        retain = named_step(job, "Retain raw Lighthouse reports")
        self.assertEqual(retain["if"], "${{ always() && github.event_name == 'workflow_dispatch' && inputs.retain_detailed_evidence }}")
        self.assertIn("lighthouse-candidate.json", retain["with"]["path"])

    def test_scope_checks_out_the_exact_head_and_passes_event_pins(self):
        scope = self.jobs["scope"]
        checkout = next(
            step
            for step in scope["steps"]
            if step.get("uses", "").startswith("actions/checkout@")
        )
        self.assertEqual(
            checkout["with"]["ref"],
            "${{ github.event.pull_request.head.sha || github.sha }}",
        )
        self.assertEqual(checkout["with"]["fetch-depth"], "1")
        self.assertEqual(checkout["with"]["persist-credentials"], "false")

        classify = named_step(scope, "Classify UX qualification scope")
        self.assertEqual(
            classify["env"]["PR_BASE_SHA"], "${{ github.event.pull_request.base.sha }}"
        )
        self.assertEqual(classify["env"]["PUSH_BASE_SHA"], "${{ github.event.before }}")
        self.assertEqual(
            classify["env"]["HEAD_SHA"],
            "${{ github.event.pull_request.head.sha || github.sha }}",
        )
    def test_scope_must_resolve_the_expected_base_before_narrowing(self):
        script = named_step(self.jobs["scope"], "Classify UX qualification scope")["run"]
        self.assertTrue(script.startswith("set -euo pipefail\n"))
        required = (
            'test "$(git rev-parse HEAD)" = "$HEAD_SHA"',
            'if [ "$EVENT_NAME" = pull_request ]; then',
            'base="$PR_BASE_SHA"',
            'base="$PUSH_BASE_SHA"',
            'fast_path=false',
            '[[ "$base" =~ ^[0-9a-f]{40}$ ]]',
            '[[ ! "$base" =~ ^0+$ ]]',
            'git fetch --no-tags --no-recurse-submodules --depth=1 origin "$base"',
            'git cat-file -e "$base^{commit}"\n',
            'git diff --name-only --no-renames -z "$base" "$HEAD_SHA"',
        )
        position = 0
        for fragment in required:
            self.assertIn(fragment, script[position:])
            position = script.index(fragment, position) + len(fragment)

        guard = next(line for line in script.splitlines() if 'if [[ "$base" =~' in line)
        grant = next(line for line in script.splitlines() if "fast_path=true" in line)
        for line in (
            grant,
            next(line for line in script.splitlines() if "git fetch --no-tags" in line),
            next(line for line in script.splitlines() if required[-1] in line),
        ):
            self.assertGreater(
                len(line) - len(line.lstrip()), len(guard) - len(guard.lstrip())
            )

    def test_gate_requires_the_existing_qualification_verifier(self):
        gate = self.jobs[self.promotion["gate"]]
        self.assertEqual(
            set(gate["needs"]),
            {"scope", "checks", "record", "lighthouse", "build", "browser-receipt", "audit", "pages-copy"},
        )
        verifier = named_step(gate, "Require every qualification job")
        self.assertEqual(verifier["run"].strip(), "python3 scripts/require_ux_jobs.py")
        self.assertNotIn("if", verifier)
        self.assertNotIn("continue-on-error", verifier)
        self.assertNotIn("continue-on-error", gate)

    def test_export_attachment_and_file_checks_precede_upload(self):
        build = self.jobs["build"]
        steps = build["steps"]
        ordering = [
            named_step(build, name)
            for name in (
                "Assemble immutable public inputs",
                "Attach static article export artifacts",
                "Validate pinned publication manifest",
                "Qualify finished public bundle",
                "Hash exact upload bytes",
                "Upload public publication candidate",
            )
        ]
        positions = [steps.index(step) for step in ordering]
        self.assertEqual(positions, sorted(positions))
        for step in ordering[:4]:
            self.assertNotIn("if", step)
            self.assertNotIn("continue-on-error", step)
        validation = ordering[3]["run"]
        self.assertIn("for article in articles:", validation)
        self.assertIn(
            "assert artifact.is_file() and artifact.stat().st_size > 0", validation
        )
        for kind in POLICY["exports"]:
            self.assertIn(f"downloads['{kind}']", validation)

    def test_pages_dispatch_is_false_by_default_and_requires_qualified_main(self):
        dispatch = self.workflow["on"]["workflow_dispatch"]["inputs"][
            self.promotion["pagesInput"]
        ]
        self.assertEqual(dispatch["type"], "boolean")
        self.assertEqual(dispatch["required"], "true")
        self.assertEqual(dispatch["default"], "false")

        deploy = self.jobs["deploy-pages"]
        expected_guard = (
            "${{ github.event_name == 'workflow_dispatch' && "
            f"github.ref == 'refs/heads/{self.promotion['branch']}' && "
            f"inputs.{self.promotion['pagesInput']} && "
            f"needs.{self.promotion['gate']}.result == 'success' }}}}"
        )
        self.assertEqual(deploy["if"], expected_guard)
        self.assertEqual(set(deploy["needs"]), {self.promotion["gate"], "pages-copy"})
        self.assertEqual(deploy["environment"]["name"], "github-pages")

    def test_only_pages_deployer_has_pages_write(self):
        permissions = self.workflow.get("permissions", {})
        self.assertEqual(permissions, {"contents": "read"})
        self.assertEqual(
            self.jobs["build"].get("permissions", {}), {"contents": "read"}
        )

        writers = []
        for job_id, job in self.jobs.items():
            job_permissions = job.get("permissions", {})
            if job_permissions == "write-all" or (
                isinstance(job_permissions, dict)
                and job_permissions.get("pages") == "write"
            ):
                writers.append(job_id)
        self.assertEqual(writers, ["deploy-pages"])
        self.assertEqual(
            self.jobs["deploy-pages"]["permissions"],
            {"contents": "read", "pages": "write", "id-token": "write"},
        )


class PublicationGuidanceTests(unittest.TestCase):
    def test_exact_generated_guidance_and_stale_settings(self):
        check_guide()
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "review.md"
            changed = copy.deepcopy(POLICY)
            changed["performance"]["warningBytes"] += 1
            output.write_text(guide(changed), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "Stale publication guide"):
                check_guide(output)

    def test_unknown_policy_requires_explicit_review(self):
        for overlay in (
            {"version": 2},
            {"unlisted": True},
            {"modelDisclosure": ""},
            {"exports": {}},
        ):
            with self.subTest(overlay=overlay), self.assertRaises(ValueError):
                guide({**POLICY, **overlay})


if __name__ == "__main__":
    unittest.main()
