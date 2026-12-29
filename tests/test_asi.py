"""Wine smoke test of the actual x64 mod with a stub ViceHook DLL. No game or ViceWave needed."""
from pathlib import Path
import os
import shutil
import subprocess
import tempfile


base = Path(__file__).resolve().parents[1]
os.chdir(base)
zig = os.environ.get("ZIG", "zig")
wine = os.environ.get("WINE", "wine")
ini = Path("mods/GDRadio.ini").read_text(encoding="utf8")
Path("build").mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(dir=base / "build") as temp:
    host = Path(temp)
    cmd = [zig, "cc", "-target", "x86_64-windows-gnu", "-std=c11", "-Isrc", "-Os", "-UNDEBUG"]
    subprocess.run(cmd+["-shared","tests/mock_host.c","-luser32","-o",host/"ViceHook.dll"], check=True)
    subprocess.run(cmd+["tests/runner.c","-o",host/"runner.exe"], check=True)
    # The game working directory differs from the mod directory. A player
    # discovered relative to the game's cwd or via an unquoted path must fail.
    mods = host / "测试 mods"
    player = mods / "GDPlayer"
    player.mkdir(parents=True)
    subprocess.run(cmd+["tests/mock_player.c","-o",player/"GDRadio.exe"], check=True)
    shutil.copyfile("mods/GDRadio.asi",mods/"GDRadio.asi")
    assert "FavoriteKey=117" in ini
    # A customized 2.2 INI may survive upgrade including the old F8 key.
    (mods/"GDRadio.ini").write_text(ini.replace("FavoriteKey=117","FavoriteKey=119"), encoding="utf8")
    station=mods/"ViceWaveStation"
    station.mkdir()
    (station/"station.ini").write_text("Name=暮色电台\nAppName=岛屿之声\n", encoding="utf8")
    for f in ("app.png","logo.png"):
        shutil.copyfile(Path("mods/ViceWaveStation")/f,station/f)
    p = subprocess.run([wine, "runner.exe"], cwd=host, capture_output=True, timeout=50)
    print(p.stdout.decode("utf8","replace"))
    assert p.returncode==0 and b"PASS reconnected and unloaded" in p.stdout, (p.returncode, p.stderr[-500:])
    assert (player/"started").read_bytes()==b"1", "background player should have launched exactly once"
print("PASS x64 ASI autostart, duplex pipe, ViceHook HUD, phone input and disconnect")
