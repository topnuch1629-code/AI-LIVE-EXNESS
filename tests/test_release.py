import base64
import hashlib
import io
import json
import unittest
from zipfile import ZipFile
from scripts.legacy_release import FILES, PREFIX, production_release


def fixture(files=FILES):
    buf = io.BytesIO()
    with ZipFile(buf, "w") as archive:
        for name in files:
            archive.writestr(PREFIX + name, "mock")
    data = buf.getvalue()
    sha = hashlib.sha256(data).hexdigest()
    encoded = base64.b64encode(data).decode()
    step = (len(encoded) + 2) // 3
    env = {"BRANCH": "main"}
    for n in range(1, 4):
        env[f"ARENA_PRIVATE_RELEASE_{n}"] = json.dumps(dict(
            part=n, sha256=sha, zip=encoded[(n - 1) * step:n * step]))
    return env, sha, data


class ReleaseTest(unittest.TestCase):
    def test_exact_bytes(self):
        env, sha, data = fixture()
        self.assertEqual(production_release(env, sha), data)

    def test_missing_mixed_or_damaged(self):
        env, sha, _ = fixture()
        key = "ARENA_PRIVATE_RELEASE_2"
        for value in [None, env["ARENA_PRIVATE_RELEASE_1"], "bad",
                      json.dumps(dict(part=2, sha256=sha, zip="AAAA"))]:
            changed = {**env, key: value}
            if value is None:
                del changed[key]
            with self.assertRaises((ValueError, KeyError)):
                production_release(changed, sha)

    def test_wrong_branch_or_untrusted_digest(self):
        env, sha, _ = fixture()
        with self.assertRaises(ValueError):
            production_release({**env, "BRANCH": "feature"}, sha)
        with self.assertRaises(ValueError):
            production_release(env)

    def test_missing_files(self):
        env, sha, _ = fixture(FILES[:-1])
        with self.assertRaises(ValueError):
            production_release(env, sha)


class PrivateEaTest(unittest.TestCase):
    def test_current_private_package_and_optional_build(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from unittest.mock import patch
        from scripts import package
        with TemporaryDirectory() as directory:
            source = Path(directory) / 'private' / 'mock.ex5'
            dest = Path(directory) / 'netlify' / 'lib' / 'copier-ea.mjs'
            with patch.object(package, 'SRC', source), patch.object(package, 'DEST', dest), \
                    patch('sys.argv', ['package.py', '--optional']), patch('builtins.print'):
                self.assertEqual(package.main(), 0)
                self.assertFalse(dest.exists())
                source.parent.mkdir()
                source.write_bytes(b'short')
                self.assertEqual(package.main(), 1)
                self.assertFalse(dest.exists())
                data = b'fixture' * 200
                source.write_bytes(data)
                self.assertEqual(package.main(), 0)
                self.assertIn(hashlib.sha256(data).hexdigest(), dest.read_text())
                self.assertIn(base64.b64encode(data).decode(), dest.read_text())
                self.assertFalse((Path(directory) / 'public').exists())
