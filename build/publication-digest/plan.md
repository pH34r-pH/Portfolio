---
artifact: implementation-plan
revision: 1
acceptance: candidate-review
---

# Publication digest implementation plan

This plan owns the technical choices for the publication digest. Behavior and acceptance live in the feature specification; requirements are referenced by ID. `README.md` and `design/cross-site-contract.md` stay the authority for the publication model and the release path around this tool.

## Implementation targets and direct path

**Component and consumers.** `scripts/digest_bundle.py` implements DB-FR-001 through DB-FR-009 as one standard-library Python module with a command-line entry point. Its consumers are the `Portfolio UX quality` workflow, which computes the digest of the assembled bundle and records it as a job output, and the private release verification, which recomputes the same digest over the downloaded candidate and must agree byte for byte.

**Current and target implementation.** The implementation is Python 3.12 using `argparse`, `hashlib` and `pathlib`; the project pins `>=3.12,<3.13`. This is the accepted implementation decision; no port is planned. A second implementation (the verifier's) exists outside this repository and is bound only by DB-FR-005 through DB-FR-007.

**Reuse.** `hashlib.sha256` for both the file and the tree hash and `Path.rglob` for the walk. The hash layout is the shared contract with the verifier and is not an implementation detail.

**Direct path and state.** `digest_tree` checks the root, walks it once in sorted component order, rejects links and non-files as it meets them, streams each file in 1 MiB chunks into its own hash and feeds the outer hash with the name length, name, size and content digest, then rejects an empty tree. The module keeps no state and writes nothing; the command prints one line.

**Layer dispositions.**

| Layer | Disposition | Duty |
| --- | --- | --- |
| Root and entry checks | Retain | Real directory, no links, no non-files, not empty (DB-FR-001 to DB-FR-004). |
| Hash layout and ordering | Retain | The shared contract with the verifier (DB-FR-005 to DB-FR-008). |
| Command line | Retain | Printing and exact expectation (DB-FR-009). |
| Bundle content, manifest and release receipt | Preserve as an external boundary | Owned by the bundle builder, the schemas and the private release path. |

**Objective and preserved acceptance.** Preserve every requirement. The digest must be identical for the same tree on every host, and a tree with a link, a special entry or no files must never produce a digest; any doubt fails closed.

**Unresolved decisions and local discretion.** Local discretion covers helper names and the chunk size, which affects only memory use. Four observations are left to the owner and are recorded rather than changed. First, the entries are listed and sorted in memory, so a very large tree costs memory proportional to the number of files. Second, a file that disappears or becomes unreadable during the walk raises an operating-system error with a traceback rather than a refusal message. Third, a name that cannot be encoded as UTF-8, such as a lone surrogate from an undecodable file name, raises an encoding error. Fourth, the sort compares code points, so two names that differ only in Unicode normalization form are two different files, and a case-insensitive host file system can make a tree with such names impossible to create.

## Public interface

Other code relies on these names and formats.

- **Functions.** `digest_tree(root: Path) -> str`, which raises `ValueError` with the messages quoted in the feature specification.
- **Command line.** `python scripts/digest_bundle.py ROOT [--expect DIGEST]`; the digest and a newline and exit 0, the mismatch message and exit 1, an uncaught refusal and exit 1, or usage and exit 2.
- **Hash layout.** The layout in DB-FR-005, shared with the release verifier.
- **Error text.** The messages quoted in the feature specification, which tests and operators match by substring.
- **Change gate.** The `Portfolio UX quality` workflow runs `scripts/test_digest_bundle*.py`, which includes the specification cases, and a step in its `scope` job checks the specification layout and onboarding record.

## Prior-art decisions

Hashing a canonical, length-prefixed listing of names, sizes and content digests is the usual way to give a directory tree a stable identity; length prefixes keep the listing unambiguous. No code is copied. The version prefix lets a future layout change be told apart from this one.
