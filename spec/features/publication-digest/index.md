---
schema_version: 1
document_id: portfolio/publication-digest
role: feature
feature_id: publication-digest
revision: 1
target_status: mature-complete-product
approval_status: proposed
artifact_acceptance: candidate-review
delivery_status: designed-only
delivery_evidence: []
qualifiers: [living-spec-paradigm, brownfield-characterized]
---

# Publication digest: the identity of a publication bundle

This feature characterizes the whole-tree digest that identifies a Portfolio publication candidate. It describes `scripts/digest_bundle.py` as it behaves today, including its error messages, which tests and operators match by text. Examples use invented file names and bytes.

## Product description

Portfolio builds a static publication bundle on a public runner, and the private release path verifies that exact tree before it is promoted. Both sides need one number that names the tree: the same files with the same bytes must give the same number on any host, and any change to a file, a name or the set of files must give a different one. The digest is that number. The producer prints it in the run summary and the verifier recomputes it, so the two implementations must agree byte for byte, including on a host whose file system orders and compares names differently.

The digest hashes the sorted list of files, each described by its relative name, its size and the SHA-256 of its content, under a fixed version prefix. It reads only the files below one directory and writes nothing. It does not decide whether the bundle's content is correct, built from the right sources or allowed to be published; the digest only names the bytes.

## Actors and acceptance scenarios

| Story | Actor and outcome | Independent acceptance scenarios |
| --- | --- | --- |
| DB-US1 | The producer names a candidate | AS1: the same tree gives the same 64-digit digest whatever the creation order, host or root name. AS2: the digest follows the specified hash layout, so another implementation can reproduce it. |
| DB-US2 | The verifier detects any difference | AS1: renaming, editing, adding or removing a file changes the digest. AS2: the command fails with both digests when an expected digest does not match. |
| DB-US3 | A reviewer trusts that nothing hides in the tree | AS1: a link or a non-file entry anywhere in the tree is refused. AS2: an empty tree and a root that is not a real directory are refused. |

## Functional requirements

| ID | Required observable behavior |
| --- | --- |
| DB-FR-001 | The root must be an existing directory that is not a symbolic link; a missing path, a file or a link is refused with `Publication root must be a real directory`. |
| DB-FR-002 | A tree that contains no regular file, whether it is empty or holds only directories, is refused with `Publication directory is empty`. One empty file is enough to have a digest. |
| DB-FR-003 | A symbolic link anywhere below the root, to a file or to a directory, is refused with `Publication cannot contain a symlink: <path>`, naming the link. |
| DB-FR-004 | An entry below the root that is neither a regular file nor a directory is refused with `Publication contains a non-file: <path>`, naming the entry. |
| DB-FR-005 | The digest is the lowercase hexadecimal SHA-256 of the ASCII-and-NUL prefix `fleet-bundle-v1` followed by NUL, then, for each regular file in order, the length of its name in bytes as 4 big-endian bytes, the name, the file size in bytes as 8 big-endian bytes and the 32-byte SHA-256 of the file's content. It is 64 characters and is the same each time it is computed for an unchanged tree. |
| DB-FR-006 | Files are ordered by the sequence of their relative path components compared as text, so an uppercase name sorts before a lowercase one, a directory's entries sort together before a later name that merely starts with the directory's name, and the order does not depend on how the host compares or lists names. |
| DB-FR-007 | A file's name is its path relative to the root with `/` separators, encoded as UTF-8, and its content is read in full whatever its size. Empty files are included, directories contribute nothing and the root's own name and location do not matter. |
| DB-FR-008 | A change to any file's name or content, adding or removing a file, including an empty one, exchanging the contents of two files, or moving a name boundary so the same bytes are split differently, gives a different digest. |
| DB-FR-009 | The command takes the root and an optional `--expect` digest. It prints the digest and a newline and exits 0. When `--expect` is given and is not exactly equal to the computed digest, including in letter case, it prints `Publication digest mismatch: expected <expected>, got <actual>` on the error stream and exits 1 without printing the digest. A refusal under DB-FR-001 to DB-FR-004 is not caught: the command exits 1 with the error and a traceback on the error stream. Missing or extra arguments print usage and exit 2. |

## Success criteria

| ID | Observable measure |
| --- | --- |
| DB-SC-001 | Every independent case in the publication-digest test contract passes. |

## Boundaries

The feature does not build, sign or verify a bundle, does not read the publication manifest or the lock of public sources, does not decide which bytes belong in a candidate and never follows links. It does not specify the producer's other outputs, the release receipt or Fleet's verification beyond the shared digest.
