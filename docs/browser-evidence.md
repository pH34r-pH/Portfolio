# Browser evidence for a Portfolio candidate

The [generated review guide](../publication/review.md) lists the capture
matrix and release gates. The capture tool reads the reviewed checkout's
[publication policy](../publication.schema.json). A downloaded candidate
cannot select its own browser profiles or acceptance rules.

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

Review `auditDiagnosticFailures` even when verification succeeds. It counts
request failures, blocked requests and page errors during the scanner phase.
For example, a scanner can resolve a relative CSS import against the page
path when the browser loaded it relative to the stylesheet. Inspect both
event logs before drawing an accessibility conclusion.

This check establishes internal consistency with an independently pinned
capture. The browser executable identity is recorded in the receipt.
Reproducing the observations requires a fresh browser run. Human review,
performance budgets and publication authorization remain separate.
