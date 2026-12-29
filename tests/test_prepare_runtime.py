"""Exercise the developer setup without network access or a game installation."""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import prepare_runtime as runtime


class PrepareTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.mods = Path(temp.name) / "mods"
        self.cache = Path(temp.name) / "cache"
        self.mods.mkdir()
        self.cache.mkdir()
        self.data = {name: name.encode() for name in runtime.HASHES}
        self.hashes = {name: sha256(data).hexdigest() for name, data in self.data.items()}
        for name, data in self.data.items():
            (self.cache / name).write_bytes(data)
        hashes = patch.object(runtime, "HASHES", self.hashes)
        hashes.start()
        self.addCleanup(hashes.stop)
        network = patch.object(runtime, "urlopen", side_effect=AssertionError("network access"))
        network.start()
        self.addCleanup(network.stop)

    def test_raw_files_and_repeated_run(self):
        runtime.prepare(self.mods, self.cache, offline=True)
        runtime.prepare(self.mods)
        self.assertEqual({f.name: f.read_bytes() for f in self.mods.iterdir()}, self.data)

    def test_missing_or_corrupt_cache_leaves_mods_alone(self):
        last = self.cache / "ViceWaveStandalone.asi"
        last.unlink()
        with self.assertRaisesRegex(SystemExit, "Offline"):
            runtime.prepare(self.mods, self.cache, offline=True)
        last.write_bytes(b"wrong")
        with self.assertRaisesRegex(SystemExit, "SHA-256"):
            runtime.prepare(self.mods, self.cache, offline=True)
        self.assertFalse(list(self.mods.iterdir()))

    def test_never_overwrite_modified_input(self):
        local = self.mods / "ViceHook.dll"
        local.write_bytes(b"modified")
        with self.assertRaisesRegex(SystemExit, "SHA-256"):
            runtime.prepare(self.mods, self.cache, offline=True)
        self.assertEqual(local.read_bytes(), b"modified")

    def test_verify_both_archive_and_member(self):
        name = "ViceHook.dll"
        url, _, member = runtime.ARCHIVES[name]
        (self.cache / name).unlink()
        buf = BytesIO()
        with ZipFile(buf, "w") as z:
            z.writestr(member, self.data[name])
            z.writestr("unrelated.txt", b"ignore")
        data = buf.getvalue()
        (self.cache / url.rsplit("/", 1)[1]).write_bytes(data)
        with self.assertRaisesRegex(SystemExit, "SHA-256"):
            runtime.prepare(self.mods, self.cache, offline=True)
        with patch.dict(runtime.ARCHIVES, {name: (url, sha256(data).hexdigest(), member)}):
            with patch.dict(runtime.HASHES, {name: "bad"}):
                with self.assertRaisesRegex(SystemExit, "SHA-256"):
                    runtime.prepare(self.mods, self.cache, offline=True)
            runtime.prepare(self.mods, self.cache, offline=True)
        self.assertEqual({f.name: f.read_bytes() for f in self.mods.iterdir()}, self.data)


if __name__ == "__main__":
    unittest.main()
