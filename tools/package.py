"""Build one self-contained Windows release from the pinned upstream Electron ZIP."""
from hashlib import sha256
from pathlib import Path
import sys, zipfile
from prepare_runtime import prepare_for_build

root = Path(__file__).resolve().parents[1]
dest = root.parent / "GDStudio-2.3.0-VODKA-win64.zip"
electron = Path(sys.argv[1])
def digest(path):
    d=sha256()
    with path.open('rb') as src:
        for b in iter(lambda:src.read(1<<20),b''): d.update(b)
    return d.hexdigest()

expected={
    "third-party/ViceWave-2.1.0-ASI-source.zip":"e0e3d75a444365e8080c0320f5676fde1e5777b183976f447c91b91ad2380b5e",
    "third-party/ViceHook-0.34.0-SDK.zip":"9903e1112190110db6746cfe54749dfdb6d5527ded7951fa9badea7ff283b5ba"
}
if digest(electron)!="995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3":
    sys.exit("Unexpected SHA-256 for Electron")
for name, expected_hash in expected.items():
    if digest(root/name)!=expected_hash:
        sys.exit(f"Unexpected SHA-256 for {name}")
prepare_for_build()
for name in ["build/GDStudio.exe","mods/GDRadio.asi"]:
    assert (root/name).read_bytes().startswith(b"MZ")
assert "RouteApp=GDRadio.exe" in (root/"mods/ViceWave.ini").read_text()
assert "LiteMode" not in (root/"mods/GDRadio.ini").read_text()
prefix="GDStudio/"
manifest={}
with zipfile.ZipFile(electron) as runtime, zipfile.ZipFile(dest,"w",zipfile.ZIP_DEFLATED,compresslevel=5) as out:
    def add(name,data):
        assert name not in manifest and '..' not in Path(name).parts
        manifest[name]=sha256(data).hexdigest()
        out.writestr(prefix+name,data)
    add("GDStudio.exe",(root/"build/GDStudio.exe").read_bytes())
    add("runtime/GDStudio.exe",(root/"build/GDStudio.exe").read_bytes())
    add("使用说明.txt",(root/"使用说明.txt").read_bytes())
    for f in sorted(runtime.namelist()):
        if f=="resources/default_app.asar" or f.endswith("/"): continue
        add("runtime/"+("GDRadio.exe" if f=="electron.exe" else f),runtime.read(f))
    # Keep all source and rebuilding inputs under mod. The app loads only
    # the player entry point from there, with no npm install or external runtime.
    project="runtime/resources/mod/"
    for f in ["Setup.ps1","Install.cmd","Uninstall.cmd","README.md","使用说明.txt","ViceHook-LICENSE.txt"]:
        add(project+f,(root/f).read_bytes())
    for folder in ["launcher","src","tests","tools","player","mods","third-party","docs"]:
        for f in sorted((root/folder).rglob("*")):
            if not f.is_file() or "__pycache__" in f.parts or f.name.startswith("."): continue
            add(project+f.relative_to(root).as_posix(),f.read_bytes())
    add("runtime/resources/app/package.json",(root/"player/package.json").read_bytes())
    add("runtime/resources/app/main.cjs",b"require('../mod/player/main.cjs');\n")
    out.writestr(prefix+"runtime/SHA256SUMS.txt",''.join(v+'  '+k+'\n' for k,v in sorted(manifest.items())))
with zipfile.ZipFile(dest) as packed:
    assert len(packed.namelist())==len(manifest)+1
    for name,value in manifest.items():
        assert sha256(packed.read(prefix+name)).hexdigest()==value,name
    assert packed.read(prefix+"runtime/version")==b"45.8.2"
    assert {n for n in manifest if n.endswith('.exe')}=={'GDStudio.exe','runtime/GDStudio.exe','runtime/GDRadio.exe'}
print(dest,len(manifest)+1,"files",dest.stat().st_size,digest(dest))
