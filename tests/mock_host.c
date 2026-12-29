/* Windows-only integration fixture. The test output DLL must stay in the test directory. */
#define GD_TEST_HOST
#include "test_game.c"
#include <wchar.h>

static void (*tick_fn)(void), (*stop_fn)(void);
static unsigned seen;
static enum {
    POWER_OFF, WRONG_STATION, WAIT_RESUME, AUTO_ACK, DRIVER, LEGACY_F8, SAVE, CYCLE, HELD, OPENED,
    RELEASED, PAUSE, UP, LEFT, LIBRARY, LIB_RELEASE,
    QUEUE, ROW, SELECT_ROW, TUNED, PREV_KEY, HEART_KEY, HEART_PRESS, FAV_REPLY,
    MODE_KEY, MODE_PRESS, MODE_REPLY, BACK, PASSENGER, EXIT_CAR, RECONNECT, DONE
} phase;
#define APP_ID 0x3abd795bu
static uint32_t tile;
static BOOL up, painting, allocated, visible, owner, captured, tuned, row_drawn;
static int key;
static unsigned phone_seen, phone_alpha, hud_alpha;
static BOOL phone_fading, hud_fading;
static VhEventHandler callback;
static void *context;

static HANDLE client=INVALID_HANDLE_VALUE;
static int released;
int createTexture(const char *file) {
    assert(!strstr(file,"ViceWaveStation\\ViceWaveStation"));
    if (strstr(file,"app.png")) return 4;
    assert(strstr(file,"logo.png"));
    return 3;
}
void releaseTexture(int id) { assert(id==0 || id==3 || id==4); released++; }
int createTextureFromPixels(const uint32_t *b,int w,int h) {
    assert(w==160 && h==160 && b[1]==0xff524150); return 0;
}
BOOL setTexturePixels(int id,const uint32_t *b,int w,int h) {
    assert(id==0 && w==160 && h==160 && b[1]==0xff524150); return TRUE;
}
void drawImage(int id,float x,float y,float w,float h,float a) {
    assert(x>0 && w>0 && h>0 && y>0 && a>0 && a<=1 && (id==0 || id==3 || id==4));
    if (id==4 && painting) phone_seen|=32;
    if (!id) {
        if (painting) phone_seen |= 4;
        else seen |= 4;
    }
}
static void sendFrame(const void *data,DWORD n) {
    DWORD wrote;
    assert(WriteFile(client,&n,4,&wrote,NULL) && wrote==4);
    assert(WriteFile(client,data,n,&wrote,NULL) && wrote==n);
}
static ULONGLONG until, switched_at;
void scriptRegister(HMODULE h, void (*fn)(void)) { (void)h; tick_fn=fn; }
void scriptUnregister(HMODULE h) { (void)h; tick_fn=NULL; }
void unloadHandlerRegister(HMODULE h, void (*fn)(void)) { (void)h; stop_fn=fn; }
void logLine(const char *s) { puts(s); }
int createFont(const char *s,int w,BOOL i) { (void)s; (void)i; assert(strstr(s,"SourceHanSansSC-Medium.otf")); return w; }
void drawGradient(float x,float y,float w,float h,uint32_t c,uint32_t d,int a,float r,float l) {
    (void)c;(void)d;(void)a;(void)r;(void)l;
    if (painting) return;
    assert(x>0.74f && x+w<=1 && y>0.42f && y+h<0.63f);
}
void clipBegin(float x,float y,float w,float h) { (void)x; (void)y; (void)w; (void)h; }
void clipEnd(void) {}
float getTextWidthFont(const char *s,float size,int font) {
    (void)font;
    return strlen(s)*size*.2f;
}
void drawTextFont(const char *s,float x,float y,float z,uint32_t rgba,int a,int f) {
    (void)x; (void)y; (void)z; (void)rgba; (void)a; (void)f;
    if (painting) {
        if (!strcmp(s,"岛屿之声")) phone_seen |= 64;
        if (!strcmp(s,"歌曲获取来源 GDStudio")) phone_seen |= 128;
        if (!strcmp(s,"接入作者：vFBRv")) phone_seen |= 256;
        if (!strcmp(s,"Test")) phone_seen |= 8;
        if (!strcmp(s,"Artist")) phone_seen |= 16;
        if (!strcmp(s,"原文测试")) {
            phone_seen |= 1;
            phone_alpha=rgba&255;
            if (phone_alpha>0 && phone_alpha<255) phone_fading=TRUE;
        }
        if (!strcmp(s,"88")) phone_seen |= 2;
        if (!strcmp(s,"Queue row")) row_drawn=TRUE;
        return;
    }
    if (!strcmp(s,"Test")) seen |= 8;
    if (!strcmp(s,"Artist")) seen |= 16;
    if (!strcmp(s,"原文测试") && (rgba>>8)==0xffffff) {
        seen |= 1;
        hud_alpha=rgba&255;
        if (hud_alpha>0 && hud_alpha<255) hud_fading=TRUE;
    }
    if (!strcmp(s,"Translation test")) seen |= 2;
}
void drawPoly(const float *xy,int count,uint32_t color) {
    (void)color;
    assert(painting && xy && count>=3);
}
void drawLine(float x1,float y1,float x2,float y2,float w,uint32_t color) {
    (void)x1; (void)y1; (void)x2; (void)y2; (void)color;
    assert(painting && w>0);
}
BOOL keyIsDown(int vk) { return vk!=0 && key==vk; }
void blockGameInput(uint32_t flags) { assert(up && (flags&2)); captured=TRUE; }
void blockGameKey(int vk) { assert(up && vk); }
int keyToText(DWORD vk,char *out,int cap) { (void)vk; (void)out; (void)cap; return 0; }
int inputOwnerPush(HMODULE h,const char *name,uint32_t flags) {
    assert(h && name && up && !owner && (flags&2));
    owner=TRUE;
    return 17;
}
BOOL inputOwnerPop(int id) { assert(owner && id==17); owner=FALSE; return TRUE; }
BOOL inputOwnerIsTop(int id) { return owner && id==17; }
int layerBegin(int id) {
    assert(!painting && id==(allocated ? 23 : 0));
    painting=allocated=TRUE;
    return 23;
}
void layerEnd(void) { assert(painting); painting=FALSE; }
void layerFree(int id) { assert(allocated && id==23 && !painting && !visible); allocated=FALSE; }
BOOL phoneAppAdd(uint32_t id,uint64_t icon) {
    assert(id==APP_ID && icon);
    tile=id;
    return TRUE;
}
BOOL phoneAppRemove(uint32_t id) { assert(id==tile); tile=0; return TRUE; }
BOOL phoneScreenOpen(void) { return up; }
BOOL phoneScreenShow(int id) {
    assert(!painting && (!id || (up && allocated && id==23)));
    visible=id!=0;
    return TRUE;
}
uint32_t phoneFocusedApp(void) { return up ? tile : 0; }
int eventSubscribe(HMODULE h,const char *name,VhEventHandler cb,void *ctx) {
    assert(h && !strcmp(name,"phone_select") && cb && !callback);
    callback=cb; context=ctx;
    return 43;
}
BOOL eventUnsubscribe(int id) {
    assert(id==43 && callback);
    callback=NULL;
    return TRUE;
}
BOOL radioStationTune(uint32_t id) {
    assert(id==VICEWAVE_STATION && selected!=id && in_car && !tuned);
    selected=id;
    tuned=TRUE;
    return TRUE;
}
static void expectCommand(const char *command) {
    DWORD n=0, got=0;
    char line[128];
    assert(PeekNamedPipe(client,NULL,0,NULL,&n,NULL));
    assert(n==strlen(command) && n<sizeof line);
    if (n) {
        assert(ReadFile(client,line,n,&got,NULL) && got==n);
        assert(!memcmp(line,command,n));
    }
}
static void sendTrack(void) {
    const char text[]="T\1\0\0\0\1Test\tArtist\t原文测试\tTranslation test\tNext";
    static uint8_t art[5+GD_PIXELS*4]={'A',1};
    memcpy(art+9,"\x50\x41\x52\xff",4);
    sendFrame(text,sizeof(text)-1);
    sendFrame(art,sizeof art);
    const char status[]="P1\t10\t180\t88\t2\t0\tx.1\t0";
    sendFrame(status,sizeof status-1);
}
static void reply(const char *s) { sendFrame(s,(DWORD)strlen(s)); }
uint32_t gameState(uint32_t *k) { (void)k; return up ? 1024 : 0; }
uint32_t getGameVersion(void) { return 1794606036; }
uint32_t getHookVersion(void) { return 0x002200; }
void scriptWait(DWORD ms) {
    if (GetTickCount64()>until || ms>0) ExitProcess(7);
    if (client==INVALID_HANDLE_VALUE) {
        if (GetFileAttributesW(L"测试 mods\\GDPlayer\\started")==INVALID_FILE_ATTRIBUTES) {
            Sleep(10);
            return;
        }
        client=CreateFileW(L"\\\\.\\pipe\\GDRadio-VODKA-v4",GENERIC_READ|GENERIC_WRITE,0,NULL,OPEN_EXISTING,0,NULL);
        if (client!=INVALID_HANDLE_VALUE) {
            if (phase==POWER_OFF) {
                power=0;
                const char empty[]="T\0\0\0\0\0\t\t\t\t";
                sendFrame(empty,sizeof empty-1);
                reply("P1\t0\t0\t88\t2\t0\t\t10");
                switched_at=GetTickCount64();
            } else sendTrack();
        }
    } else switch (phase) {
        case POWER_OFF:
            expectCommand("");
            if (GetTickCount64()-switched_at<940) break;
            power=1; selected=1; key=VK_F8;
            switched_at=GetTickCount64();
            phase=WRONG_STATION; break;
        case WRONG_STATION:
            expectCommand("");
            if (GetTickCount64()-switched_at<940) break;
            key=0; selected=VICEWAVE_STATION;
            reply("P1\t0\t0\t88\t2\t0\t\t10");
            switched_at=GetTickCount64();
            phase=WAIT_RESUME; break;
        case WAIT_RESUME: {
            DWORD n=0;
            assert(PeekNamedPipe(client,NULL,0,NULL,&n,NULL));
            if (!n) break;
            assert(GetTickCount64()-switched_at>=850);
            expectCommand("900000001\tresume\n");
            reply("R900000001\t1\t\t0\t0");
            switched_at=GetTickCount64();
            phase=AUTO_ACK; break;
        }
        case AUTO_ACK:
            expectCommand("");
            if (GetTickCount64()-switched_at<930) break;
            puts("PASS powered radio, station and one-shot resume");
            sendTrack(); phase=DRIVER; break;
        case DRIVER:
            if (seen!=31 || hud_alpha!=255) break;
            assert(hud_fading);
            puts("autostart and driver-drawn");
            assert(tile==APP_ID && callback);
            key=VK_F8; phase=LEGACY_F8; break;
        case LEGACY_F8:
            expectCommand("");
            key=VK_F6; phase=SAVE; break;
        case SAVE:
            expectCommand("900000002\tfavorite\tx.1\n");
            reply("R900000002\t1\t已加入我的收藏\t0\t0");
            key=VK_F9; phase=CYCLE; break;
        case CYCLE:
            expectCommand("900000003\tmode\n");
            reply("R900000003\t1\t随机播放\t0\t0");
            reply("P1\t10\t180\t88\t3\t1\tx.1\t0");
            phase=HELD; break;
        case HELD:
            expectCommand("");
            puts("PASS one-click favorite, cycle mode, no key repeat");
            up=TRUE;
            key=VK_RETURN;
            callback("phone_select","{\"focused\":985495899,\"home\":true}",context);
            phase=OPENED;
            break;
        case OPENED:
            assert(!seen && visible && owner && captured && (phone_seen&30)==30);
            if (phone_alpha!=255) break;
            assert(phone_fading);
            assert((phone_seen&480)==480);
            puts("PASS custom app name, logo, source, author and F8 migration");
            puts("PASS HUD and phone lyric opacity ramp");
            expectCommand(""); /* opening press must not pause the song */
            key=0; phase=RELEASED; break;
        case RELEASED:
            expectCommand("");
            key=VK_RETURN; phase=PAUSE; break;
        case PAUSE:
            expectCommand("1\tpause\n");
            reply("R1\t1\t\t0\t0");
            key=VK_UP; phase=UP; break;
        case UP: key=VK_LEFT; phase=LEFT; break;
        case LEFT: key=VK_RETURN; phase=LIBRARY; break;
        case LIBRARY: key=0; phase=LIB_RELEASE; break;
        case LIB_RELEASE: key=VK_RETURN; phase=QUEUE; break;
        case QUEUE:
            expectCommand("2\tlist\tqueue\t0\n");
            reply("R2\t1\t\t1\t0\tq:0\t0\tQueue row\tNext artist");
            key=0; phase=ROW; break;
        case ROW:
            if (!row_drawn) break;
            selected=1; /* switching songs from another vehicle station */
            key=VK_RETURN; phase=SELECT_ROW; break;
        case SELECT_ROW:
            expectCommand("3\tselect\tq:0\n");
            reply("R3\t1\t\t0\t0");
            key=0; phase=TUNED; break;
        case TUNED:
            assert(tuned && owner && visible && captured);
            reply("P1\t10\t180\t88\t3\t0\tx.2\t0");
            key=VK_LEFT; phase=PREV_KEY; break;
        case PREV_KEY:
            key=0; phase=HEART_KEY; break;
        case HEART_KEY:
            key=VK_LEFT; phase=HEART_PRESS; break;
        case HEART_PRESS:
            key=VK_RETURN; phase=FAV_REPLY; break;
        case FAV_REPLY:
            expectCommand("4\tfavorite\tx.2\n");
            reply("R4\t1\t已加入我的收藏\t0\t0");
            key=0; phase=MODE_KEY; break;
        case MODE_KEY:
            key=VK_LEFT; phase=MODE_PRESS; break;
        case MODE_PRESS:
            key=VK_RETURN; phase=MODE_REPLY; break;
        case MODE_REPLY:
            expectCommand("5\tmode\n");
            reply("R5\t1\t单曲循环\t0\t0");
            puts("PASS phone favorite and mode navigation");
            key=VK_ESCAPE; phase=BACK; break;
        case BACK:
            assert(!owner && !visible);
            puts("phone opened, paused, browsed queue, selected, tuned, dismissed");
            key=0; up=FALSE; driver=0; phase=PASSENGER; break;
        case PASSENGER:
            if (seen!=31) break;
            puts("passenger-drawn");
            driver=1; in_car=0; phase=EXIT_CAR; break;
        case EXIT_CAR:
            assert(!seen); puts("exit-hidden"); phase=RECONNECT;
            CloseHandle(client); client=INVALID_HANDLE_VALUE;
            break;
        case RECONNECT: in_car=1; phase=DONE; break;
        case DONE:
            if (seen!=31) break;
            CloseHandle(client);
            stop_fn();
            assert(released==3 && !callback && !allocated && !tile && !owner && !visible);
            puts("PASS reconnected and unloaded");
            ExitProcess(0);
    }
    captured=FALSE;
    seen=0;
    Sleep(10);
}

__declspec(dllexport) int runFixture(void) {
    setvbuf(stdout,NULL,_IONBF,0);
    /* Warm Wine's on-demand window driver before measuring the first
       160ms lyric ramp. A running game already has a window. */
    GetForegroundWindow();
    GetSystemMetrics(SM_CYSCREEN);
    until=GetTickCount64()+12000;
    if (!LoadLibraryW(L".\\测试 mods\\GDRadio.asi")) {
        printf("LoadLibrary failed %lu\n",GetLastError());
        return 5;
    }
    assert(tick_fn && stop_fn);
    tick_fn();
    return 6;
}
