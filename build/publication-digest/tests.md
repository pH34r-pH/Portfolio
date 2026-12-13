---
artifact: independent-test-contract
revision: 1
acceptance: candidate-review
---

# Publication digest independent test contract

Cases state spec-level behavior. One adopts the existing case in `scripts/test_digest_bundle.py`, which pins the case-sensitive component order. The new file `scripts/test_digest_bundle_spec.py` adds cases for everything else: the root and entry checks, the exact hash layout computed independently from the specified algorithm, names and content, sensitivity to every change and the command line. The new cases use temporary directories with invented names and bytes, need no browser or network, were written from the specification after characterization, and a fault-injection spot check confirmed they fail when the behavior they cover is broken. The link and non-file cases use real entries where the host can create them and a clearly marked simulation otherwise. A case passes when every listed test passes.

| Case | Requirements | Stimulus | Expected observable result | Executable tests |
| --- | --- | --- | --- | --- |
| DB-001 | DB-FR-001, DB-SC-001 | Digest an absent path, a plain file, a link to a directory and a real directory. | Anything but a real directory is refused with the root message. | `scripts/test_digest_bundle_spec.py::test_db_001_the_root_is_a_real_directory` |
| DB-002 | DB-FR-002, DB-SC-001 | Digest an empty directory, a tree of only directories and the same tree with one empty file. | A tree without files is refused and one empty file is enough. | `scripts/test_digest_bundle_spec.py::test_db_002_a_directory_without_files_is_refused` |
| DB-003 | DB-FR-003, DB-SC-001 | Digest trees with a link at the top and in a subdirectory. | Each is refused with a message naming the link. | `scripts/test_digest_bundle_spec.py::test_db_003_a_symbolic_link_anywhere_is_refused` |
| DB-004 | DB-FR-004, DB-SC-001 | Digest a tree that contains an entry that is neither a file nor a directory. | It is refused with a message naming the entry. | `scripts/test_digest_bundle_spec.py::test_db_004_an_entry_that_is_not_a_file_or_directory_is_refused` |
| DB-005 | DB-FR-005, DB-SC-001 | Digest a three-file tree and compare with the specified hash computed independently. | The digest equals the length-prefixed hash, is 64 lowercase hexadecimal digits and repeats. | `scripts/test_digest_bundle_spec.py::test_db_005_the_digest_is_the_specified_length_prefixed_hash` |
| DB-006 | DB-FR-006, DB-SC-001 | Create the same files in several orders, including mixed case, nested and non-ASCII names. | The digest is the same and follows component order. | `scripts/test_digest_bundle_spec.py::test_db_006_files_are_ordered_by_path_components_whatever_the_creation_order`; `scripts/test_digest_bundle.py::test_case_sensitive_component_order_matches_the_producer` |
| DB-007 | DB-FR-007, DB-SC-001 | Digest non-ASCII names, empty files, a multi-megabyte file, empty directories and the same tree under another root name. | Names are relative POSIX UTF-8, the whole file is hashed, directories and the root's location do not matter. | `scripts/test_digest_bundle_spec.py::test_db_007_names_are_relative_posix_utf8_and_content_is_read_in_full` |
| DB-008 | DB-FR-008, DB-SC-001 | Rename, edit, add an empty file, remove, swap contents and shift a name boundary. | Every variant has a different digest. | `scripts/test_digest_bundle_spec.py::test_db_008_any_change_to_a_name_a_content_or_the_file_set_changes_the_digest` |
| DB-009 | DB-FR-009, DB-SC-001 | Run the command plainly, with matching and wrong expected digests, on an absent root and with the wrong arguments. | It prints the digest, fails with the mismatch message, shows the root error or exits 2 with usage. | `scripts/test_digest_bundle_spec.py::test_db_009_the_command_prints_the_digest_and_can_require_an_exact_match` |
