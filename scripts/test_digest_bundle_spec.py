"""Independent cases for the publication digest specification (spec/features/publication-digest).

Cases are named ``test_db_<nnn>_...`` after the cases in ``build/publication-digest/tests.md``. Everything is synthetic:
temporary directories and invented file names and bytes. The expected digest is computed here from the specified
algorithm, never by calling the tool.
"""

import os
import subprocess
import sys
import tempfile
import unittest
from hashlib import sha256
from pathlib import Path
from unittest import mock

from digest_bundle import digest_tree

TOOL = Path(__file__).resolve().parent / "digest_bundle.py"


def expected_digest(files):
    """The specified digest of (posix name, bytes) pairs, ordered by path components."""
    outer = sha256(b"fleet-bundle-v1\0")
    for name, data in sorted(files, key=lambda item: tuple(item[0].split("/"))):
        encoded = name.encode("utf-8")
        outer.update(len(encoded).to_bytes(4, "big"))
        outer.update(encoded)
        outer.update(len(data).to_bytes(8, "big"))
        outer.update(sha256(data).digest())
    return outer.hexdigest()


class DigestCase(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name)
        self.root = self.base / "bundle"
        self.root.mkdir()

    def put(self, name, data, root=None):
        path = (root or self.root) / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return path

    def run_tool(self, *arguments):
        return subprocess.run([sys.executable, "-B", str(TOOL), *arguments], capture_output=True, text=True, check=False)


class RootAndEntryTests(DigestCase):
    def test_db_001_the_root_is_a_real_directory(self):
        self.put("index.html", b"x")
        (self.base / "plain-file").write_bytes(b"x")
        for root in (self.base / "absent", self.base / "plain-file"):
            with self.subTest(root=root.name), self.assertRaisesRegex(ValueError, "^Publication root must be a real directory$"):
                digest_tree(root)
        alias = self.base / "alias"
        try:
            alias.symlink_to(self.root, target_is_directory=True)
        except OSError:
            # This host cannot create links, so a real directory stands in for the link and the link test is simulated.
            alias.mkdir()
            self.put("index.html", b"x", alias)
            with mock.patch.object(Path, "is_symlink", lambda self: self.name == "alias"):
                with self.assertRaisesRegex(ValueError, "^Publication root must be a real directory$"):
                    digest_tree(alias)
        else:
            with self.assertRaisesRegex(ValueError, "^Publication root must be a real directory$"):
                digest_tree(alias)

    def test_db_002_a_directory_without_files_is_refused(self):
        with self.assertRaisesRegex(ValueError, "^Publication directory is empty$"):
            digest_tree(self.root)
        (self.root / "only" / "directories" / "here").mkdir(parents=True)
        with self.assertRaisesRegex(ValueError, "^Publication directory is empty$"):
            digest_tree(self.root)
        self.put("only/directories/here/file.txt", b"")
        self.assertEqual(digest_tree(self.root), expected_digest([("only/directories/here/file.txt", b"")]))

    def test_db_003_a_symbolic_link_anywhere_is_refused(self):
        self.put("index.html", b"x")
        self.put("assets/app.js", b"y")
        target = self.root / "index.html"
        for name in ("link.html", "assets/link.js"):
            with self.subTest(name=name):
                link = self.root / name
                try:
                    link.symlink_to(target)
                except OSError:
                    # This host cannot create links, so a regular file stands in for the link and the link test is simulated.
                    link.write_bytes(b"x")
                    with mock.patch.object(Path, "is_symlink", lambda self, name=name: self.as_posix().endswith(name)):
                        with self.assertRaisesRegex(ValueError, r"^Publication cannot contain a symlink: .*" + Path(name).name):
                            digest_tree(self.root)
                    link.unlink()
                else:
                    with self.assertRaisesRegex(ValueError, r"^Publication cannot contain a symlink: .*" + Path(name).name):
                        digest_tree(self.root)
                    link.unlink()

    def test_db_004_an_entry_that_is_not_a_file_or_directory_is_refused(self):
        self.put("index.html", b"x")
        special = self.root / "special"
        if hasattr(os, "mkfifo"):
            os.mkfifo(special)
            with self.assertRaisesRegex(ValueError, r"^Publication contains a non-file: .*special$"):
                digest_tree(self.root)
        else:
            special.write_bytes(b"x")
            with mock.patch.object(Path, "is_file", lambda self: self.name != "special" and os.path.isfile(self)):
                with self.assertRaisesRegex(ValueError, r"^Publication contains a non-file: .*special$"):
                    digest_tree(self.root)


class AlgorithmTests(DigestCase):
    def test_db_005_the_digest_is_the_specified_length_prefixed_hash(self):
        files = [("index.html", b"<p>home</p>"), ("assets/app.js", b"console.log(1)"), ("empty.txt", b"")]
        for name, data in files:
            self.put(name, data)
        digest = digest_tree(self.root)
        self.assertEqual(digest, expected_digest(files))
        self.assertRegex(digest, r"^[0-9a-f]{64}$")
        self.assertEqual(digest_tree(self.root), digest)
        self.assertNotEqual(digest, sha256(b"".join(data for _, data in files)).hexdigest())

    def test_db_006_files_are_ordered_by_path_components_whatever_the_creation_order(self):
        files = [("Z.txt", b"1"), ("a.txt", b"2"), ("dir/entry", b"3"), ("dir.txt", b"4"), ("dir/Alpha", b"5"), ("é.txt", b"6")]
        for order in (files, files[::-1], files[2:] + files[:2]):
            with self.subTest(first=order[0][0]):
                root = self.base / ("tree-" + order[0][0].replace("/", "_"))
                root.mkdir()
                for name, data in order:
                    self.put(name, data, root)
                self.assertEqual(digest_tree(root), expected_digest(files))
        components = sorted(name.split("/") for name, _ in files)
        self.assertEqual(components[0], ["Z.txt"])
        self.assertLess(components.index(["dir", "Alpha"]), components.index(["dir.txt"]))

    def test_db_007_names_are_relative_posix_utf8_and_content_is_read_in_full(self):
        big = (b"0123456789abcdef" * 65536 * 2) + b"tail-bytes"
        files = [("naïve/日本語 name.txt", "ünïcode".encode()), ("deep/er/still/file.bin", big), ("zero.bin", b"")]
        for name, data in files:
            self.put(name, data)
        (self.root / "empty-directory").mkdir()
        self.assertEqual(digest_tree(self.root), expected_digest(files))
        elsewhere = self.base / "copy" / "other-name"
        for name, data in files:
            self.put(name, data, elsewhere)
        self.assertEqual(digest_tree(elsewhere), expected_digest(files))

    def test_db_008_any_change_to_a_name_a_content_or_the_file_set_changes_the_digest(self):
        files = [("a", b"bc"), ("d/e", b"f")]
        for name, data in files:
            self.put(name, data)
        original = digest_tree(self.root)
        seen = {original}

        def variant(label, builder):
            root = self.base / label
            root.mkdir()
            builder(root)
            digest = digest_tree(root)
            self.assertNotIn(digest, seen, label)
            seen.add(digest)

        variant("renamed", lambda root: [self.put(n.replace("a", "b"), d, root) for n, d in files])
        variant("edited", lambda root: [self.put(n, d + b"!", root) for n, d in files])
        variant("extra-empty", lambda root: [*[self.put(n, d, root) for n, d in files], self.put("g", b"", root)])
        variant("missing", lambda root: self.put("a", b"bc", root))
        variant("moved", lambda root: [self.put("a", b"f", root), self.put("d/e", b"bc", root)])
        variant("boundary", lambda root: [self.put("ab", b"c", root), self.put("d/e", b"f", root)])


class CommandTests(DigestCase):
    def test_db_009_the_command_prints_the_digest_and_can_require_an_exact_match(self):
        files = [("index.html", b"<p>home</p>"), ("assets/app.js", b"console.log(1)")]
        for name, data in files:
            self.put(name, data)
        digest = expected_digest(files)
        done = self.run_tool(str(self.root))
        self.assertEqual((done.returncode, done.stdout, done.stderr), (0, digest + "\n", ""))
        done = self.run_tool(str(self.root), "--expect", digest)
        self.assertEqual((done.returncode, done.stdout, done.stderr), (0, digest + "\n", ""))
        for wrong in ("0" * 64, digest.upper(), digest[:-1], ""):
            with self.subTest(expect=wrong[:8]):
                done = self.run_tool(str(self.root), "--expect", wrong)
                self.assertEqual((done.returncode, done.stdout), (1, ""))
                self.assertEqual(done.stderr, f"Publication digest mismatch: expected {wrong}, got {digest}\n")
        done = self.run_tool(str(self.base / "absent"))
        self.assertEqual((done.returncode, done.stdout), (1, ""))
        self.assertIn("ValueError: Publication root must be a real directory", done.stderr)
        for arguments in ((), (str(self.root), "extra"), (str(self.root), "--expect")):
            with self.subTest(arguments=arguments):
                done = self.run_tool(*arguments)
                self.assertEqual((done.returncode, done.stdout), (2, ""))
                self.assertIn("usage:", done.stderr)


if __name__ == "__main__":
    unittest.main()
