/* Windows-only integration fixture. Builds into the test host, never the mod. */
#include "tile.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include <windows.h>

#define ICON UINT64_C(0xDFD63CE6E25FE092)
static unsigned calls, live, reject_at;
static int finished;
static wchar_t icon_file[1024];

uint32_t getGameVersion(void) { return 1794606036u; }
void logLine(const char *line) {
    puts(line);
    finished=1;
}

/* The PNG fixture has red, green, blue and transparent quadrants. Check
   both mip levels after WIC conversion, BC1 encoding and GPU tiling. */
__declspec(dllexport) int textureSwapAdd(const char *store,uint64_t offset,
                                        uint32_t stored,uint32_t size,const void *bytes) {
    assert(!strcmp(store,"ttdb_ui.ttpf"));
    const unsigned large=calls>=2;
    assert(offset==(large ? 8704 : 256));
    assert(size==(large ? 32768 : 8192));
    assert(stored==size+((calls&1) ? 0 : 256));
    const uint64_t *blocks=bytes;
    const unsigned right=large ? 512 : 256, bottom=large ? 2048 : 512;
    assert(blocks[0]==UINT64_C(0xf800f800));
    assert(blocks[right]==UINT64_C(0x07e007e0));
    assert(blocks[bottom]==UINT64_C(0x001f001f));
    assert(blocks[bottom+right]==UINT64_C(0xffffffff00000000));
    if (++calls==reject_at) return 0;
    return 100+(int)++live;
}
__declspec(dllexport) BOOL textureSwapRemove(int id) {
    assert(live && id==100+(int)live);
    live--;
    return TRUE;
}

static void check(const wchar_t *store,unsigned reject,unsigned expected,uint64_t result) {
    assert(CopyFileW(store,L"data\\ttdb\\ui\\ttdb_ui.ttpf",FALSE));
    assert(!live);
    calls=finished=0;
    reject_at=reject;
    assert(!tile_begin(icon_file));
    ULONGLONG deadline=GetTickCount64()+10000;
    while (!finished) {
        assert(GetTickCount64()<deadline);
        Sleep(10);
        tile_poll();
    }
    assert(tile_poll()==result);
    assert(calls==expected && live==(result ? 4u : 0u));
    tile_end();
    assert(!live && !tile_poll());
}

__declspec(dllexport) int runFixture(void) {
    setvbuf(stdout,NULL,_IONBF,0);
    DWORD n=GetFullPathNameW(L"mods\\ViceWaveStation\\app.png",1024,icon_file,NULL);
    assert(n && n<1024);
    assert(SetEnvironmentVariableW(L"APPDATA",NULL));
    check(L"valid.bin",0,4,ICON);
    check(L"valid.bin",3,3,0); /* rejected second piece rolls back the first */
    check(L"wrong-key.bin",0,0,0);
    check(L"shared-page.bin",0,0,0);
    check(L"short.bin",0,0,0);
    assert(CopyFileW(L"short.bin",L"mods\\Kerosene.asi",TRUE));
    check(L"valid.bin",0,0,0);
    assert(DeleteFileW(L"mods\\Kerosene.asi"));
    assert(!tile_begin(icon_file));
    tile_end(); /* shutdown while loading */
    check(L"valid.bin",0,4,ICON);
    tile_end();
    puts("PASS WIC, BC1 mip levels, tile selection, fallback, rollback and shutdown");
    return 0;
}
