#include "pipe.h"
#include "vice.h"
#include <string.h>
static HANDLE pipe_handle=INVALID_HANDLE_VALUE;
static bool connected;
static Stream data;
static uint64_t retry_at;
static uint8_t chunk[32768];
void close_gd(void) {
    if (pipe_handle!=INVALID_HANDLE_VALUE) {
        DisconnectNamedPipe(pipe_handle);
        CloseHandle(pipe_handle);
        pipe_handle=INVALID_HANDLE_VALUE;
    }
    connected=false;
    memset(&data,0,sizeof data);
}
Stream *poll_gd(uint64_t now) {
    if (pipe_handle==INVALID_HANDLE_VALUE) {
        if (now<retry_at) return &data;
        pipe_handle=CreateNamedPipeW(L"\\\\.\\pipe\\GDRadio-VODKA-v4",
            PIPE_ACCESS_DUPLEX|FILE_FLAG_FIRST_PIPE_INSTANCE,
            PIPE_TYPE_BYTE|PIPE_READMODE_BYTE|PIPE_NOWAIT|PIPE_REJECT_REMOTE_CLIENTS,
            1,4096,262144,0,NULL);
        if (pipe_handle==INVALID_HANDLE_VALUE) {
            logLine("GD Radio: local pipe unavailable. Retrying.");
            retry_at=now+5000;
            return &data;
        }
    }
    if (!connected) {
        if (!ConnectNamedPipe(pipe_handle,NULL)) {
            DWORD err=GetLastError();
            if (err==ERROR_PIPE_LISTENING) return &data;
            if (err!=ERROR_PIPE_CONNECTED) { close_gd(); return &data; }
        }
        connected=true;
        logLine("GD Radio: player connected");
    }
    /* Bound the time spent on the game fiber, even on malformed input. */
    for (int i=0;i<6;i++) {
        DWORD avail=0,n=0;
        if (!PeekNamedPipe(pipe_handle,NULL,0,NULL,&avail,NULL)) { close_gd(); break; }
        if (!avail) break;
        if (!ReadFile(pipe_handle,chunk,sizeof chunk,&n,NULL) || !n ||
            !receive_bytes(&data,chunk,n,now)) { close_gd(); break; }
    }
    return &data;
}


bool gd_linked(void) {
    return connected;
}

bool send_gd(const char *command) {
    if (!connected) return false;
    DWORD length=(DWORD)strlen(command), written=0;
    if (!length || length>512) return false;
    if (WriteFile(pipe_handle,command,length,&written,NULL) && written==length) return true;
    /* A partial command must never be joined to the next one. */
    close_gd();
    return false;
}
