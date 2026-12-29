"""Compare the compiled imports with an unpacked ViceHook.dll, without loading either."""
import pathlib
import re
import subprocess
import sys

def table(path):
    return subprocess.check_output(["objdump","-p",path], text=True)

dll = table(sys.argv[1])
available = set(re.findall(r"\+base\[\s*\d+\]\s+[a-fA-F0-9]+\s+(\w+)",dll))
assert 'radioStationNow' in available, "Check objdump format or ViceHook version"
for name in sys.argv[2:] or ["mods/GDRadio.asi"]:
    mod = table(name)
    assert "pei-x86-64" in mod and "DLL" in mod
    group = mod.split('DLL Name: ViceHook.dll')[1].split('DLL Name:')[0]
    needed = set(re.findall(r"<none>\s+[a-fA-F0-9]+\s+(\w+)",group))
    assert needed and not (needed - available), needed - available
    if pathlib.Path(name).name == "GDRadio.asi":
        assert needed == set(pathlib.Path("src/ViceHook.def").read_text().split()[3:])
    print(f"PASS {name}: all {len(needed)} required ViceHook exports present")
