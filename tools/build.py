"""Build the x64 ASI using Zig 0.14.1. Run from any folder, with zig on PATH."""
import os
import pathlib
import shutil
import subprocess
import sys
from prepare_runtime import prepare_for_build

root = pathlib.Path(__file__).resolve().parents[1]
os.chdir(root)
zig = os.environ.get("ZIG") or shutil.which("zig")
if not zig:
    sys.exit("Install Zig 0.14.1 or set ZIG to its executable")
prepare_for_build()
build = root / "build"
build.mkdir(exist_ok=True)
subprocess.run([zig, "dlltool", "-m", "i386:x86-64", "-d", "src/ViceHook.def",
                "-l", "build/ViceHook.lib"], check=True)
subprocess.run([zig, "cc", "-target", "x86_64-windows-gnu", "-std=c11",
                "-Os", "-Wall", "-Wextra", "-Werror", "-shared", "-s",
                *sorted(str(p) for p in pathlib.Path("src").glob("*.c")),
                "build/ViceHook.lib", "-luser32", "-lole32", "-lwindowscodecs", "-luuid", "-o", "build/GDRadio.dll"], check=True)
shutil.copyfile("build/GDRadio.dll","mods/GDRadio.asi")
print("Built mods/GDRadio.asi")

# An ICO directory may embed a 256px PNG directly, without re-encoding.
import struct
png = (root / "mods/ViceWaveStation/logo.png").read_bytes()
assert struct.unpack_from(">II", png, 16) == (256, 256)
(build / "station.ico").write_bytes(struct.pack("<HHHBBBBHHII",0,1,1,0,0,0,0,1,32,len(png),22)+png)
subprocess.run([zig, "rc", "/fo", "build/launcher.res", "launcher/main.rc"],check=True)
subprocess.run([zig, "cc", "-target", "x86_64-windows-gnu", "-std=c11", "-Os", "-s",
                "-Wall", "-Wextra", "-Werror", "-Wl,--subsystem,windows", "launcher/main.c", "build/launcher.res",
                "-luser32", "-o", "build/GDStudio.exe"], check=True)
print("Built GDStudio.exe")
