"""Extract only unmodified runtime components from the pinned official distributions."""
import hashlib
from pathlib import Path
import sys
from prepare_runtime import ARCHIVES
from zipfile import ZipFile

mods = Path(__file__).resolve().parents[1] / "mods"


def verified(path, digest):
    if hashlib.sha256(Path(path).read_bytes()).hexdigest() != digest:
        raise SystemExit(f"Unexpected SHA-256 for {path}")
    return ZipFile(path)


with verified(sys.argv[1], ARCHIVES["ViceHook.dll"][1]) as vh, \
     verified(sys.argv[2], ARCHIVES["ViceWaveStandalone.asi"][1]) as vw:
    base = "ViceWave-2.1.0/"
    files = {
        "ViceHook.dll": vh.read("bin/ViceHook.dll"),
        "ViceHook-LICENSE.txt": vh.read("LICENSE"),
        "ViceHook-NOTICE.md": vh.read("NOTICE.md"),
        "ViceWaveStandalone.asi": vw.read(base+"files/ViceWaveStandalone.asi"),
        "ViceWave-LICENSE.txt": vw.read(base+"docs/LICENSE"),
    }
    notices = [vw.read(base+"docs/THIRD-PARTY-NOTICES.txt")]
    for name in sorted(vw.namelist()):
        if name.startswith(base+"files/licenses/") and name.endswith(".txt"):
            notices += [name.split("/")[-1].encode(), vw.read(name)]
    files["ViceWave-NOTICES.txt"] = b"\r\n\r\n".join(notices)
    for name, content in files.items():
        (mods/name).write_bytes(content)
        print(hashlib.sha256(content).hexdigest(), name)
