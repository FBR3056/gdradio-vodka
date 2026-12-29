"""Restore the exact GDStudio runtime inputs. Never invoked by the player."""
import argparse
from hashlib import sha256
from io import BytesIO
import os
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen
from zipfile import ZipFile


MODS = Path(__file__).resolve().parents[1] / "mods"
HASHES = {
    "SourceHanSansSC-Medium.otf": "1df61d31687d04fd2f928a3bb6ca6cd61f0e988cc267cf317f32406edbb49f70",
    "ViceHook.dll": "f5eb35aa9129bcfc2d0f89075ed2a00321270aec248fcb8d2fef77f749b9cbd8",
    "ViceWaveStandalone.asi": "f188c705c11e30c9b26d99624217944caf941eb5e70aafd5f779647561c641f5",
}
FONT_URL = ("https://raw.githubusercontent.com/adobe-fonts/source-han-sans/"
            "a4f7cf94edfb9d7ffbdfc4841de276358bd7e0f2/OTF/SimplifiedChinese/SourceHanSansSC-Medium.otf")
# Official archive URL, archive SHA-256, member. Only extract the specified file.
ARCHIVES = {
    "ViceHook.dll": (
        "https://github.com/0x000NULL/vicehook/releases/download/v0.34.0/ViceHook-0.34.0-windows-x64.zip",
        "08189f38ab1953d3db2ff893494fdfcc9906bdcde581e91ddd4e817b85391940",
        "bin/ViceHook.dll"),
    "ViceWaveStandalone.asi": (
        "https://github.com/Yannam-Builds/ViceWave-VI/releases/download/v2.1.0/ViceWave-2.1.0-win64.zip",
        "c5a26ef5214500d999af6083945884e4f190bdaee2afd619c80729984290f57e",
        "ViceWave-2.1.0/files/ViceWaveStandalone.asi"),
}


def check(data, expected, source):
    if sha256(data).hexdigest() != expected:
        raise SystemExit(f"SHA-256 mismatch: {source}. Check the version before retrying.")


def obtain(name, cache, offline):
    if cache and (cache / name).is_file():
        return (cache / name).read_bytes()
    url = ARCHIVES[name][0] if name in ARCHIVES else FONT_URL
    filename = url.rsplit("/", 1)[1]
    if cache and (cache / filename).is_file():
        data = (cache / filename).read_bytes()
    elif offline:
        raise SystemExit(f"Offline: missing {name}. Supply {filename} or {name} with --cache DIR.")
    else:
        print(f"Downloading {filename}", flush=True)
        try:
            with urlopen(url, timeout=90) as response:
                data = response.read(24 * 1024 * 1024)
        except OSError as exc:
            raise SystemExit(f"Cannot download {url}: {exc}. Use --cache DIR for local files.") from exc
    if name in ARCHIVES:
        _, digest, member = ARCHIVES[name]
        check(data, digest, filename)
        with ZipFile(BytesIO(data)) as archive:
            return archive.read(member)
    return data


def prepare(mods=MODS, cache=None, offline=False):
    # A bad cache, interrupted download or modified local file must not replace a working input.
    pending = {}
    for name, digest in HASHES.items():
        target = mods / name
        if target.exists():
            check(target.read_bytes(), digest, target)
        else:
            data = obtain(name, cache, offline)
            check(data, digest, name)
            pending[target] = data
    for target, data in pending.items():
        tmp = NamedTemporaryFile(dir=mods, delete=False)
        path = Path(tmp.name)
        try:
            with tmp:
                tmp.write(data)
            path.replace(target)
        finally:
            path.unlink(missing_ok=True)
        print(f"Restored {target.name}")


def prepare_for_build():
    cache = os.environ.get("GDSTUDIO_CACHE")
    prepare(cache=Path(cache) if cache else None, offline=os.environ.get("GDSTUDIO_OFFLINE") == "1")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, help="Directory containing runtime files or official archives")
    parser.add_argument("--offline", action="store_true", help="Never connect to the network")
    args = parser.parse_args()
    prepare(cache=args.cache, offline=args.offline)
    print("Verified all three runtime inputs.")
