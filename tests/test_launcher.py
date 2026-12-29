"""Start the exact Windows GUI launcher in a Unicode path with a test player."""
import os, shutil, subprocess, tempfile, time
from pathlib import Path
base=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix="车载 GD Radio ",dir=base/"build") as folder:
    root=Path(folder)
    (root/"runtime").mkdir()
    src=root/"probe.c"
    src.write_text(r'''#include <stdio.h>
int main(int argc,char **argv) {
    FILE *f=fopen("result.txt","w");
    if (!f) return 2;
    fprintf(f,"%s",argc==2?argv[1]:"missing");
    return fclose(f);
}
''')
    subprocess.run([os.getenv('ZIG','zig'),'cc','-target','x86_64-windows-gnu','-Os',src,'-o',root/'runtime/GDRadio.exe'],check=True)
    shutil.copyfile(base/'build/GDStudio.exe',root/'GDStudio.exe')
    subprocess.run([os.getenv('WINE','wine'),'GDStudio.exe'],cwd=root,check=True,timeout=25)
    result=root/'runtime/result.txt'
    for i in range(50):
        if result.exists(): break
        time.sleep(.1)
    assert result.read_text()=='--gd-settings'
    result.unlink()
    installed=root/'GDPlayer'
    (root/'runtime').rename(installed)
    shutil.copyfile(root/'GDStudio.exe',installed/'GDStudio.exe')
    subprocess.run([os.getenv('WINE','wine'),installed/'GDStudio.exe'],cwd=root,check=True,timeout=30)
    for i in range(50):
        if (installed/'result.txt').is_file(): break
        time.sleep(.1)
    assert (installed/'result.txt').read_text()=='--gd-settings'
print('PASS Windows GUI launcher starts player in path with spaces and Chinese characters')
