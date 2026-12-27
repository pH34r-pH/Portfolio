# Browser evidence for a Portfolio candidate

The [generated review guide](../publication/review.md) lists the capture
matrix and release gates. The capture tool reads the reviewed checkout's
[publication policy](../publication.schema.json). A downloaded candidate
cannot select its own browser profiles or acceptance rules.

## Automatic qualification

The Lighthouse job downloads the original bundle and checks its producer tree
digest and Portfolio revision before and after the existing mobile and desktop
performance matrix. Each observation must be distinct and refer to the
route and loopback origin served in that job. The summary records the
artifact, measurement attempt, source and bundle identity, hashes of the
policy and tools, and a digest for each profile's report directory.
Only an opted-in manual run uploads detailed reports. Retained human
review and promotion decisions remain separate.

The workflow hashes every finished bundle before upload. Its
`browser-receipt` job downloads the named artifact, compares the tree
digest and checks that the manifest names the expected Portfolio commit.
It captures the four views from that original bundle. The reader then
checks the receipt against the digest emitted by the capture command
and verifies the complete evidence directory. The `ux` gate requires
success whenever a bundle is built, including a main push with fewer
audits. A review that produces no bundle can skip this job.

The job summary records the commit, tree and receipt digests, capture
count and scanner diagnostic count. To keep the screenshots, ARIA files,
diagnostics and receipt together, select `retain_detailed_evidence` in a
manual UX run. Leave `deploy_pages` off for evidence review. Download
`browser-evidence-<run>-<attempt>` within three days and keep it with
that run's original bundle, which expires after one day on a manual run.
The two artifact names and their hashes belong to that run. Reuse
neither as evidence for a different candidate. The workflow records
integrity and observations. Promotion still requires separate review.

A failed capture stops qualification. Its log records the producer's
receipt digest when available or a recognized browser failure stage.
An incomplete capture can leave partial files in the manual artifact.
Keep those files separate from a successful retry.

## Reproduce locally

Use the completed [Portfolio UX workflow](../.github/workflows/ux-quality.yml)
on an exact reviewed source revision. Retain its candidate artifact ID and
full bundle-tree SHA-256 from the producer run. Download that candidate into
a short local path and keep the files unchanged during review.

From the reviewed capture-tool checkout, use Node 22, Python 3 and the locked
Playwright dependencies. Install the checkout's bundled Chromium if needed.

```sh
npm ci
npx playwright install chromium
node scripts/capture-browser-evidence.mjs \
  --bundle "$CANDIDATE_DIRECTORY" \
  --expected-sha256 "$REVIEWED_TREE_SHA256" \
  --output "$NEW_EVIDENCE_DIRECTORY"
```

The command checks the original candidate's digest before and after capture.
It uses a local loopback server and fresh browser contexts and blocks page
requests to other origins. It exercises the published research index on
phone and desktop viewports in both color schemes, with a fixed locale and
reduced motion. On the phone, it uses the keyboard to open the menu and
checks that Escape closes it and restores focus.

Keep the JSON receipt with each screenshot, paired Playwright ARIA snapshot,
and bounded console and HTTP diagnostics. The receipt binds their digests to the
browser executable, publication manifest, and whole candidate tree. It records
layout, focus, theme, and axe-core checks alongside observational navigation
timing. Requests issued during the accessibility audit have their own log;
the page snapshot and interaction happen before that audit runs.

A failing assertion produces a failure receipt when capture finishes. An
interrupted capture can leave partial files. Keep them with the run log and
use a fresh output directory for a retry. A whole-tree mismatch or missing
receipt leaves the candidate evidence incomplete. Fleet promotion retains
its existing review gate.

## Verify a retained capture

Save the capture command's `receiptSha256` independently of the evidence
directory. Keep the producer's directory digest and the original reviewed
checkout. Both pins must come from records you trust.

```sh
python scripts/verify_browser_evidence.py \
  --bundle "$CANDIDATE_DIRECTORY" \
  --evidence "$EVIDENCE_DIRECTORY" \
  --expected-sha256 "$REVIEWED_TREE_SHA256" \
  --receipt-sha256 "$RETAINED_RECEIPT_SHA256"
```

Run this offline with Python 3.12 against a fixed local copy. The reader
checks the tree, manifest and source identities, local tool bytes, locked
Playwright version, policy matrix and exact file inventory. Use the same
checkout line endings as the capture. Each screenshot header must match
its viewport. Each ARIA snapshot and diagnostic record must match its
receipt. Missing data, a failing page check or a changed file fails the
command. Preserve failed captures separately.

The offline reader preserves `auditDiagnosticFailures` even when the
evidence is internally consistent. Automatic qualification requires zero
request failures, blocked requests and page errors during the scanner phase.
If any occur, the job reports the count and receipt digest for investigation.
For example, a scanner can resolve a relative CSS import against the page
path when the browser loaded it relative to the stylesheet. Inspect both
event logs before drawing an accessibility conclusion.

This check establishes internal consistency with an independently pinned
capture. The browser executable identity is recorded in the receipt.
Reproducing the observations requires a fresh browser run. Human review,
performance budgets and publication authorization remain separate.

## Verify a retained browser and Lighthouse set

`scripts/verify_retained_candidate.py` checks a candidate and its independently
pinned browser receipt and Lighthouse identity record offline. It uses the
existing browser verifier and Lighthouse matrix validator. Give it the artifact
name, source commit and tree digest from the producer, plus receipt and record
digests saved independently when evidence was produced:

```sh
python scripts/verify_retained_candidate.py \
  --bundle "$CANDIDATE_DIRECTORY" --artifact "$PRODUCER_ARTIFACT" \
  --source-commit "$PRODUCER_COMMIT" --tree-sha256 "$PRODUCER_TREE_SHA256" \
  --browser "$BROWSER_EVIDENCE" --browser-receipt-sha256 "$BROWSER_RECEIPT_SHA256" \
  --mobile "$MOBILE_REPORTS" --desktop "$DESKTOP_REPORTS" \
  --lighthouse-record "$LIGHTHOUSE_RECORD" --lighthouse-record-sha256 "$LIGHTHOUSE_RECORD_SHA256" \
  --mobile-sha256 "$MOBILE_TREE_SHA256" --desktop-sha256 "$DESKTOP_TREE_SHA256"
```

Use the reviewed tool checkout whose policy, lockfile and Lighthouse scripts
match the record. The checker verifies the candidate and report trees before
and after reading them, rechecks browser evidence and validates the complete
route, profile and run matrix. LHCI manifest paths can refer to the original
runner. The checker rewrites paths only in private temporary copies, leaving the
retained reports unchanged. Its result is an integrity check, not a substitute
for the original successful Lighthouse assertions or human review.

For a hosted record, retain the successful job's identity record and the report
trees it binds. For `local-retained-replay`, retain its successful result and
independently pin both report trees with `python scripts/digest_bundle.py`.
The local result identifies the producer artifact and candidate, records both
profile and matrix success, and states that the candidate remained unchanged.
It does not itself bind report tree hashes. Save the record and tree pins in a
trusted independent record and retain the measurement log to establish their
association. These pins prove integrity, not that an untrusted record is true.
The producer's main-push job does not upload raw reports, so this verifier
cannot reconstruct evidence already discarded. A later manual build is a
different candidate even when its source commit is the same. Do not label a
local measurement as the producer's hosted run.
Keep screenshots, reports and diagnostics in private storage. No publication or
promotion is authorized by this command.
