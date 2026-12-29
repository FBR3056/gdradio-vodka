/* Verify the hidden launch without opening a web page. The marker is relative
   so an incorrect working directory also fails the host test. */
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <string.h>

int main(int argc, char **argv) {
    if (argc!=2 || strcmp(argv[1],"--gd-game")) return 2;
    HANDLE marker=CreateFileW(L"started",FILE_APPEND_DATA,FILE_SHARE_READ,NULL,
                              OPEN_ALWAYS,FILE_ATTRIBUTE_NORMAL,NULL);
    if (marker==INVALID_HANDLE_VALUE) return 3;
    DWORD written=0;
    BOOL ok=WriteFile(marker,"1",1,&written,NULL);
    CloseHandle(marker);
    return ok && written==1 ? 0 : 4;
}
