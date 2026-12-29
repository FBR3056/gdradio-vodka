#include "player.h"
#include <wchar.h>

/* The installer owns GDPlayer beside this ASI. Only the bundled player may be
   launched here. The game supplies no path, switches or song data. */
static wchar_t folder[32768], exe[32768], command[32768];
static HANDLE process;
static uint64_t next_try;
static unsigned failures;

void player_begin(HMODULE mod, uint64_t now) {
    DWORD n=GetModuleFileNameW(mod,folder,32768);
    wchar_t *end=n && n<32700 ? wcsrchr(folder,L'\\') : NULL;
    if (!end) return;
    wcscpy(end+1,L"GDPlayer");
    wcscpy(exe,folder);
    wcscat(exe,L"\\GDRadio.exe");
    next_try=now+900;
}

void player_stop(void) {
    if (process) CloseHandle(process);
    process=NULL;
}

void player_tick(bool linked, uint64_t now, bool retry) {
    if (linked) {
        failures=0;
        next_try=now+2500;
        return;
    }
    if (retry) { next_try=now; failures=0; }
    if (!*exe || now<next_try || failures>=3) return;
    if (process) {
        if (WaitForSingleObject(process,0)==WAIT_TIMEOUT) {
            next_try=now+1500;
            return;
        }
        player_stop();
    }
    ++failures;
    next_try=now+8000;
    DWORD attr=GetFileAttributesW(exe);
    if (attr==INVALID_FILE_ATTRIBUTES || (attr&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT))) {
        logLine("GD Radio: GDPlayer missing, run the installer to repair.");
        failures=3;
        return;
    }
    wcscpy(command,L"\"");
    wcscat(command,exe);
    wcscat(command,L"\" --gd-game");
    STARTUPINFOW si={.cb=sizeof si};
    PROCESS_INFORMATION pi={0};
    if (!CreateProcessW(exe,command,NULL,NULL,FALSE,0,NULL,folder,&si,&pi)) {
        logLine("GD Radio: unable to start the installed player.");
        return;
    }
    CloseHandle(pi.hThread);
    process=pi.hProcess;
    logLine("GD Radio: started background player.");
}
