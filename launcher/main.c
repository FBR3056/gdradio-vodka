#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <wchar.h>

/* Keep only one entry point next to the quick start guide. Launch the
   bundled, separately named player directly, even from Unicode paths. */
int WINAPI WinMain(HINSTANCE h,HINSTANCE prev,LPSTR args,int show) {
    (void)h; (void)prev; (void)args; (void)show;
    static wchar_t exe[32768],dir[32768],cmd[32768];
    DWORD n=GetModuleFileNameW(NULL,exe,32768);
    wchar_t *tail=n && n<32720 ? wcsrchr(exe,L'\\') : NULL;
    if (tail) {
        *tail=0;
        const wchar_t *folder=wcsrchr(exe,L'\\');
        BOOL local=folder && !_wcsicmp(folder+1,L"GDPlayer");
        if (!local) wcscat(exe,L"\\runtime");
        wcscpy(dir,exe);
        wcscat(exe,L"\\GDRadio.exe");
        wcscpy(cmd,L"\"");
        wcscat(cmd,exe);
        wcscat(cmd,L"\" --gd-settings");
        STARTUPINFOW si={.cb=sizeof(STARTUPINFOW)};
        PROCESS_INFORMATION pi={0};
        if (CreateProcessW(exe,cmd,NULL,NULL,FALSE,0,NULL,dir,&si,&pi)) {
            CloseHandle(pi.hThread);
            CloseHandle(pi.hProcess);
            return 0;
        }
    }
    MessageBoxW(NULL,L"无法打开 GDStudio。请完整解压安装包，或重新运行安装器修复。",L"GDStudio",MB_OK|MB_ICONERROR);
    return 1;
}
