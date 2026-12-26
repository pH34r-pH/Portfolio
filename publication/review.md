# Publication and review guide

Generated from [the publication schema](../publication.schema.json), policy v1.
After reviewing a policy change, run `python scripts/publication_policy.py --write`.
Run `python scripts/publication_policy.py --check` to detect drift.

## Contribute a project or article

Keep canonical pages on `https://tyharbin.com`. Supply a title, a description,
a language, a main landmark, a first-level heading and a working skip link.
Project titles credit Tyler Harbin-Giuntoli. Keep the build provenance panel.
Register each project route with its source repository in the schema.

- `/projects/` cites an exact revision of `pH34r-pH/Portfolio`.
- `/projects/experiment-compiler/` cites an exact revision of `pH34r-pH/experiment-compiler`.
- `/projects/long-haul/` cites an exact revision of `pH34r-pH/long-haul`.

Credit [Tyler James Harbin-Giuntoli](https://orcid.org/0009-0006-9153-2759) on article pages.
Link to the exact Research Notes source. Keep the exports for each article
under the same slug (PDF, DOCX, LATEX, JATS). Preserve the model disclosure.

> This common baseline does not reproduce this article's experimental intervention.

## Build a public candidate

The v2 manifest binds full revisions of pH34r-pH/Portfolio, pH34r-pH/research-notes, pH34r-pH/theorem-library.
Use the [locked build inputs](README.md) and keep the original Compiler
projection when used. Assembly checks source and reader hashes and download
links. The workflow attaches the exports and verifies their actual bytes
before upload. A manifest alone cannot qualify a bundle. Check the notebook
bytes and compare the whole-tree digest with the producer receipt.
Do not infer scientific acceptance from a working link or a browser result.

## Review evidence and promotion

Run Lighthouse 3 times per route on mobile and desktop
for `/`, `/about/`, `/atlas/`, `/research/`.
Require an accessibility score of 1. A transfer above
20,000,000 bytes prompts review. Invalid reports fail.

Retain [browser evidence](../docs/browser-evidence.md) for `/research/` on
phone (360 × 780), desktop (1366 × 768) in light and dark themes.
Use `en-US`, `UTC` and reduced motion `reduce`.
Keep the exact browser and tree identities, screenshots, accessibility trees,
diagnostics and timing. Record human or model-assisted judgments separately.

In `Portfolio UX quality`, require the `ux` gate and
`Public publication candidate` job on the exact `main` push.
`pH34r-pH/long-haul-fleet` owns protected promotion and recovery.
Pull request builds are for review. Pages requires a separate manual
`deploy_pages` decision on the reviewed branch.
