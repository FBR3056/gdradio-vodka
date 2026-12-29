#include "vice.h"
#include "game.h"
#include "hud.h"
#include "lyrics.h"
#include "pipe.h"
#include "phone.h"
#include "tile.h"
#include <string.h>
#include "player.h"
#include <stdio.h>
#include <wchar.h>

static HMODULE self;
static Options options = GD_DEFAULTS;
static bool auto_resume=true;
static int favorite_key=VK_F6, mode_key=VK_F9;
static wchar_t path[32768];
static size_t folder_length;
static char utf8[32768*3];
static int picture=-1, logo=-1, app_icon=-1;
static char app_name[33]="GDStudio", station_name[49]="GDStudio";

static const char *asset(const wchar_t *name) {
    if (!folder_length || folder_length+wcslen(name)>=32768) return "";
    wcscpy(path+folder_length,name);
    return WideCharToMultiByte(CP_UTF8,0,path,-1,utf8,sizeof utf8,NULL,NULL) ? utf8 : "";
}

static int setting(const wchar_t *key, int def, int min, int max) {
    int v = (int)GetPrivateProfileIntW(L"GDRadio",key,def,path);
    return v < min ? min : v > max ? max : v;
}

static void load_options(void) {
    DWORD n = GetModuleFileNameW(self,path,32768);
    if (!n || n > 32750) return;
    wchar_t *slash = wcsrchr(path,L'\\');
    if (!slash) return;
    folder_length=(size_t)(slash+1-path);
    wcscpy(path+folder_length,L"GDRadio.ini");
    auto_resume = setting(L"AutoResume",1,0,1);
    favorite_key = setting(L"FavoriteKey",VK_F6,0,255);
    /* Keep F8 free for WorldSmith even if an edited 2.2 INI survives an update. */
    if (favorite_key==VK_F8) favorite_key=VK_F6;
    mode_key = setting(L"ModeKey",VK_F9,0,255);
    options.driver_only = setting(L"DriverOnly",0,0,1);
    options.check_power = setting(L"CheckPower",0,0,1);
    options.translation = setting(L"Translation",1,0,1);
    options.next_line = setting(L"NextLine",1,0,1);
    options.hints = setting(L"ShowHint",1,0,1);
    options.right = setting(L"RightMargin",32,5,500);
    options.top = setting(L"Top",427,10,770);
    options.width = setting(L"Width",220,145,390);
    options.scale = setting(L"TextScale",100,75,140);
    options.timeout = setting(L"LineTimeout",5,3,20);
}

/* ViceWave reads the first UTF-8 Name= line. AppName uses the same file
   so both names change together on the next game launch. */
static bool read_name(char *out,const char *in,unsigned max_chars) {
    size_t n=strlen(in);
    if (!n || n>max_chars*4 || !MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,in,-1,NULL,0))
        return false;
    unsigned count=0;
    for (const unsigned char *p=(const unsigned char *)in; *p; ++p) {
        if (*p<32 || *p==127 || *p=='~') return false;
        if ((*p&0xc0)!=0x80 && ++count>max_chars) return false;
    }
    memcpy(out,in,n+1);
    return true;
}
static void load_identity(void) {
    if (!*asset(L"ViceWaveStation\\station.ini")) return;
    FILE *fp=_wfopen(path,L"rb");
    if (!fp) return;
    char line[256];
    bool station=false, app=false;
    for (int row=0;row<64 && !(station && app) && fgets(line,sizeof line,fp);row++) {
        char *key=line;
        if (!strncmp(key,"\xef\xbb\xbf",3)) key+=3;
        key+=strspn(key," \t");
        char *value=strchr(key,'=');
        if (!value) continue;
        *value++=0;
        value+=strspn(value," \t");
        size_t len=strcspn(value,"\r\n");
        while (len && (value[len-1]==' ' || value[len-1]=='\t')) len--;
        value[len]=0;
        if (!station && !_stricmp(key,"Name")) station=read_name(station_name,value,12);
        if (!app && !_stricmp(key,"AppName")) app=read_name(app_name,value,8);
    }
    fclose(fp);
}

static int font(int weight) {
    int f=createFont(asset(L"SourceHanSansSC-Medium.otf"),weight,FALSE);
    if (f<0) f=createFont("Microsoft YaHei UI",weight,FALSE);
    return f<0 ? 0 : f;
}

static float aspect_ratio(void) {
    HWND w=GetForegroundWindow();
    DWORD pid=0;
    RECT r;
    if (w && GetWindowThreadProcessId(w,&pid) && pid==GetCurrentProcessId() &&
        GetClientRect(w,&r) && r.right>0 && r.bottom>0) return (float)r.right/r.bottom;
    int h=GetSystemMetrics(SM_CYSCREEN);
    return h>0 ? (float)GetSystemMetrics(SM_CXSCREEN)/h : 16.f/9;
}

static void shutdown_mod(void) {
    phone_stop();
    tile_end();
    close_gd();
    player_stop();
    if (picture>=0) releaseTexture(picture);
    if (logo>=0) releaseTexture(logo);
    if (app_icon>=0) releaseTexture(app_icon);
    picture=logo=app_icon=-1;
}
static unsigned hotkeys(void) {
    if (!(keyIsDown(VK_CONTROL) || keyIsDown(VK_LCONTROL) || keyIsDown(VK_RCONTROL)) ||
        !(keyIsDown(VK_MENU) || keyIsDown(VK_LMENU) || keyIsDown(VK_RMENU))) return 0;
    return (keyIsDown('L') ? 1u : 0u) | (keyIsDown('I') ? 2u : 0u);
}

/* The game is the only source of the auto-resume request. Do not start
   while the user is just passing through the station on the radio wheel. */
static void drive_controls(const Stream *s,bool eligible,bool power_known,
                           const Fonts *fonts,uint64_t now,bool show) {
    static unsigned held, seq=900000000, pending;
    static uint64_t tuned_at, timeout, notice_end;
    static bool attempted;
    static char notice[GD_FIELD];
    const PhoneData *d=&s->phone;
    bool stick=keyIsDown(0xd2);
    unsigned keys=((favorite_key && keyIsDown(favorite_key)) || (stick && keyIsDown(0xcb)) ? 1u : 0u) |
                  ((mode_key && keyIsDown(mode_key)) || (stick && keyIsDown(0xcc)) ? 2u : 0u);
    unsigned pressed=keys & ~held;
    held=keys;
    if (!eligible || !gd_linked() || d->state!=1 || !d->seen || now-d->seen>3000) {
        tuned_at=notice_end=pending=0;
        return;
    }
    if (pending && (d->sequence==pending || now>=timeout)) {
        const char *message=d->sequence!=pending ? "播放器响应超时" : *d->error ? d->error :
                            d->result==1 ? "" : "请在手机中重试";
        snprintf(notice,sizeof notice,"%s",message);
        notice_end=now+1900;
        pending=0;
    }
    bool offer=auto_resume && !attempted && power_known && d->resume_at &&
               !s->line.playing && !*s->line.title;
    if (!offer) tuned_at=0;
    else if (!tuned_at) tuned_at=now;
    if (!pending) {
        const char *op=NULL;
        char favorite[64], message[96];
        if (pressed&1) {
            if (d->favorite || !*d->token || !*s->line.title) {
                snprintf(notice,sizeof notice,"%s",d->favorite ? "已加入我的收藏" : "请先选择歌曲");
                notice_end=now+1900;
            } else {
                snprintf(favorite,sizeof favorite,"favorite\t%s",d->token);
                op=favorite;
            }
        } else if (pressed&2) op="mode";
        else if (offer && now-tuned_at>=850) {
            op="resume";
            attempted=true;
        }
        if (op) {
            seq=seq>=999999999 ? 900000001 : seq+1;
            snprintf(message,sizeof message,"%u\t%s\n",seq,op);
            if (send_gd(message)) { pending=seq; timeout=now+6000; }
        }
    }
    if (show && *notice && notice_end>now) {
        Options hint=options;
        hint.top=options.top<60 ? options.top+140 : options.top-48;
        hint.scale=80;
        draw_caption(&hint,fonts,&s->line,notice);
    }
}

static void script_main(void) {
    if (getGameVersion()!=1794606036u || getHookVersion()<0x002000u || !game_supported()) {
        logLine("GD Radio: unsupported build. Requires 1.0.2.1 and ViceHook >= 0.32.0 with radio natives.");
        for (;;) scriptWait(1000);
    }
    load_options();
    logLine("GDStudio 2.3.0: VODKA, native ViceWave mix.");
    Fonts fonts;
    fonts.normal=font(500); fonts.bold=font(600);
    logo=createTexture(asset(L"ViceWaveStation\\logo.png"));
    load_identity();
    const char *icon_path=asset(L"ViceWaveStation\\app.png");
    if (*icon_path) {
        app_icon=createTexture(icon_path);
        tile_begin(path);
    }
    phone_start(self,app_name,station_name,app_icon);
    player_begin(self,GetTickCount64());
    Controller ctl={0};
    LyricFade lyrics={0};
    unsigned previous=0;
    bool enabled=true;
    uint64_t status_until=0;
    for (;;) {
        uint64_t now=GetTickCount64();
        uint32_t state=gameState(NULL);
        Stream *s=poll_gd(now);
        player_tick(gd_linked(),now,false);
        const Caption *line=&s->line;
        uint32_t station=line->wktt ? WKTT_STATION : VICEWAVE_STATION;
        bool verify_power=options.check_power || (auto_resume && s->phone.resume_at);
        Game game=read_game(state,station,verify_power,options.driver_only);
        if (s->changed) {
            if (picture<0) picture=createTextureFromPixels(s->cover,GD_SIDE,GD_SIDE);
            else if (!setTexturePixels(picture,s->cover,GD_SIDE,GD_SIDE)) {
                releaseTexture(picture);
                picture=createTextureFromPixels(s->cover,GD_SIDE,GD_SIDE);
            }
            s->changed=false;
        }
        int texture=s->has_cover && picture>=0 ? picture : logo;
        int phone_picture=(!s->has_cover || picture<0) && app_icon>=0 ? app_icon : texture;
        bool app_open=phone_tick(s,game,&fonts,phone_picture,now);
        Action a=radio_tick(&ctl,&options,game,line,now);
        unsigned held=hotkeys(),pressed=held & ~previous;
        previous=held;
        bool eligible=!app_open && state==0 && game.in_car &&
                      game.driving && game.powered && game.station==station;
        drive_controls(s,eligible,game.power_known,&fonts,now,enabled && options.hints);
        if (app_open) { lyric_reset(&lyrics); scriptWait(0); continue; }
        if (pressed&1) enabled=!enabled;
        if (pressed&3) status_until=now+4000;
        if (!enabled || !a.active || now<status_until) lyric_reset(&lyrics);
        if (!game.hidden && now<status_until) {
            const char *source=!line->updated || now-line->updated>(uint64_t)options.timeout*1000u ?
                "等待播放器" : !line->playing ? "已暂停" : *line->original ? "歌词同步" : "暂无歌词";
            const char *radio=game.station!=station ? "未选台" : !game.in_car ? "车外" :
                              !game.powered ? "电台关闭" : !game.driving ? "非驾驶位" : "已选台";
            char info[160];
            snprintf(info,sizeof info,"%s · %s · %s",source,radio,enabled ? "显示" : "隐藏");
            draw_caption(&options,&fonts,line,info);
        } else if (enabled && a.active) {
            float alpha=lyric_tick(&lyrics,line,now);
            draw_caption_alpha(&options,&fonts,&lyrics.line,alpha);
        } else if (enabled && a.hint) {
            char connecting[96];
            snprintf(connecting,sizeof connecting,"正在连接 %s…",station_name);
            draw_caption(&options,&fonts,line,connecting);
        }
        if (enabled && a.track) {
            draw_track(&fonts,line,texture,aspect_ratio(),now-ctl.track_at);
        }
        scriptWait(0);
    }
}

BOOL WINAPI DllMain(HMODULE module,DWORD reason,LPVOID reserved) {
    if (reason == DLL_PROCESS_ATTACH) {
        self = module;
        scriptRegister(module,script_main);
        unloadHandlerRegister(module,shutdown_mod);
    } else if (reason == DLL_PROCESS_DETACH && !reserved) {
        scriptUnregister(module);
    }
    return TRUE;
}
