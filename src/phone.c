#include "phone.h"
#include "tile.h"
#include "lyrics.h"
#include "player.h"
#include "pipe.h"
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include <wchar.h>

#define GD_APP 0x3abd795bu /* joaat("gd_radio_phone") */
#define GD_ICON 0xDDC56A09B8ED7C0EULL /* ViceWaveStation/logo.png */
#define WKTT_ICON 0x1F5A153C36033D58ULL
#define PAD_NAV 2u
#define KEYBOARD 1u

typedef enum { UP, DOWN, LEFT, RIGHT, ACCEPT, BACK, ESCAPE, KEYS } Button;
typedef enum { IDLE, LOAD_PAGE, FIND, CHOOSE, CHANGE } Request;
static const int keyboard[KEYS]={VK_UP,VK_DOWN,VK_LEFT,VK_RIGHT,VK_RETURN,VK_BACK,VK_ESCAPE};
static const int gamepad[KEYS]={0xcb,0xcc,0xcd,0xce,0xc3,0xc4,0};
static const char *kinds[]={"queue","history","favorites","playlists","songs","results"};
static const char *headings[]={"播放队列","最近播放","我的收藏","我的歌单","歌单","搜索结果"};

static HMODULE owner;
static int subscription, layer, claim;
static HANDLE front;
static wchar_t event_name[80];
static bool selected, opened, showing, release_keys;
static const char *app_name, *station_name;
static int app_icon;
static uint64_t current_icon;
static bool held_text[256];
static unsigned last_buttons, serial, wanted, sheet_offset;
static int held_direction=-1;
static uint64_t repeat_at, now_ms, draw_at, toast_until, reply_until, refresh_at;
static char sheet[PHONE_KEY];
static Request request;
static PhoneView view;
static LyricFade lyrics;

static void on_select(const char *event,const char *json,void *ctx) {
    (void)event;
    (void)ctx;
    if (!json || opened) return;
    const char *focused=strstr(json,"\"focused\"");
    const char *home=strstr(json,"\"home\"");
    if (!focused || !(focused=strchr(focused,':')) || strtoul(focused+1,NULL,10)!=GD_APP) return;
    if (!home) {
        /* Older event frames identify a home tile through ITEM_SELECTED. */
        const char *item=strstr(json,"\"item\"");
        if (item && (item=strchr(item,':')) && strtoul(item+1,NULL,10)==0xE15DE0A1u)
            selected=true;
        return;
    }
    if (!(home=strchr(home,':'))) return;
    home++;
    home+=strspn(home," \r\n\t");
    if (!strncmp(home,"true",4)) selected=true;
}

void phone_start(HMODULE module,const char *name,const char *station,int icon) {
    owner=module;
    app_name=name;
    station_name=station;
    app_icon=icon;
    current_icon=tile_poll();
    if (!current_icon) current_icon=GD_ICON;
    swprintf(event_name,80,L"Local\\ViceHook.PhoneApp.Open.%lu",GetCurrentProcessId());
    phoneScreenOpen();
    phoneFocusedApp();
    if (!phoneAppAdd(GD_APP,current_icon)) {
        logLine("GD Radio: phone tile unavailable. Check ViceHook [phone] tiles and phone capacity.");
        return;
    }
    subscription=eventSubscribe(module,"phone_select",on_select,NULL);
    if (subscription<=0) {
        phoneAppRemove(GD_APP);
        logLine("GD Radio: phone_select unavailable.");
    } else logLine("GD Radio: phone app registered.");
}

static void hide_layer(void) {
    if (showing) phoneScreenShow(0);
    showing=false;
}
static void dismiss(void) {
    lyric_reset(&lyrics);
    hide_layer();
    if (claim>0) inputOwnerPop(claim);
    if (front) CloseHandle(front);
    front=NULL;
    claim=0;
    release_keys=opened;
    opened=selected=false;
    request=IDLE;
    refresh_at=0;
    draw_at=0;
}
void phone_stop(void) {
    dismiss();
    if (subscription>0) {
        eventUnsubscribe(subscription);
        phoneAppRemove(GD_APP);
        subscription=0;
    }
    if (layer>0) layerFree(layer);
    layer=0;
}

static unsigned buttons(void) {
    unsigned keys=0;
    for (int i=0;i<KEYS;i++) {
        if (gamepad[i] && keyIsDown(gamepad[i])) {
            keys|=1u<<i;
            view.pad=true;
        } else if (keyIsDown(keyboard[i])) {
            keys|=1u<<i;
            view.pad=false;
        }
    }
    return keys;
}
static void capture_input(void) {
    blockGameInput(PAD_NAV | (opened && view.screen==SEARCH && view.ready ? KEYBOARD : 0));
    for (int i=0;i<KEYS;i++) blockGameKey(keyboard[i]);
}

static void open_app(void) {
    /* Cooperate with other ViceHook phone apps on the same game process. */
    front=CreateEventW(NULL,TRUE,TRUE,event_name);
    if (!front || GetLastError()==ERROR_ALREADY_EXISTS) {
        if (front) CloseHandle(front);
        front=NULL;
        return;
    }
    claim=inputOwnerPush(owner,app_name,PAD_NAV);
    if (claim<=0) { dismiss(); return; }
    memset(&view,0,sizeof view);
    view.app_name=app_name;
    view.app_icon=app_icon;
    view.column=2;
    view.screen=NOW_PLAYING;
    opened=true;
    last_buttons=buttons();
    held_direction=-1;
    draw_at=0;
}

static void toast(const char *s) {
    snprintf(view.toast,sizeof view.toast,"%s",s);
    toast_until=now_ms+2200;
    draw_at=0;
}
static void reset_request(void) {
    request=IDLE;
    view.loading=false;
    refresh_at=0;
}
static bool send_request(Request purpose,const char *action) {
    char message[512];
    serial=serial>=899999999 ? 1 : serial+1;
    int n=snprintf(message,sizeof message,"%u\t%s\n",serial,action);
    if (n<=0 || (size_t)n>=sizeof message || !send_gd(message)) {
        reset_request();
        toast("播放器连接中");
        return false;
    }
    request=purpose;
    wanted=serial;
    reply_until=now_ms+6000;
    return true;
}
static void open_list(BrowseKind kind,unsigned offset,int row) {
    reset_request();
    view.screen=BROWSE;
    view.kind=kind;
    view.row=row;
    view.column=0;
    view.message[0]=0;
    view.offset=offset;
    view.count=view.total=0;
    if (kind!=SONGS) strcpy(view.heading,headings[kind]);
    char action[128];
    if (kind==SONGS) snprintf(action,sizeof action,"list\tsongs\t%u\t%s",offset,sheet);
    else snprintf(action,sizeof action,"list\t%s\t%u",kinds[kind],offset);
    view.loading=send_request(LOAD_PAGE,action);
}
static void now_playing(void) {
    reset_request();
    view.screen=NOW_PLAYING;
    view.row=0;
    view.column=2;
    view.message[0]=0;
}
static void tune(const Stream *s,Game g) {
    char text[128];
    if (view.tuned) {
        snprintf(text,sizeof text,"已选择 %s",station_name);
        toast(text);
        return;
    }
    if (!g.in_car) { toast("上车后可调台"); return; }
    if (s->line.wktt) toast("请用轮盘选择 WKTT");
    else if (!radioStationTune(VICEWAVE_STATION)) {
        snprintf(text,sizeof text,"请用轮盘选择 %s",station_name);
        toast(text);
    }
    else toast("已请求切换电台");
}

static void sync_phone(const Stream *s,Game g) {
    const PhoneData *d=&s->phone;
    bool linked=gd_linked();
    bool fresh=d->seen && now_ms-d->seen<5500;
    bool ready=linked && fresh && d->state==1;
    view.tuned=g.in_car && g.station==(s->line.wktt ? WKTT_STATION : VICEWAVE_STATION);
    view.connected=linked;
    if (!ready) {
        if (view.ready) now_playing();
        view.ready=false;
        strcpy(view.message,!linked ? "正在连接播放器" : !fresh ? "正在打开音乐台" :
               d->state==2 ? "网页需要确认" : "等待 GD 网页");
        return;
    }
    if (!view.ready && !*s->line.title && !d->resume_at) {
        view.row=3;
        view.column=1;
    }
    view.ready=true;
    view.position=d->position;
    view.duration=d->duration;
    view.volume=d->volume;
    view.mode=d->mode;
    view.favorite=d->favorite!=0;
    view.resumable=d->resume_at>0;
    view.resume_at=d->resume_at;
    if (request!=IDLE && d->sequence==wanted) {
        Request done=request;
        reset_request();
        draw_at=0;
        if (done==LOAD_PAGE) {
            view.total=d->total;
            view.offset=d->offset;
            view.count=d->count;
            memcpy(view.items,d->rows,sizeof view.items);
            if ((unsigned)view.row>=view.count) view.row=0;
            strcpy(view.message,d->error);
            if (d->result==2 && !*d->error) {
                view.loading=true;
                refresh_at=now_ms+500;
            }
        } else if (d->result!=1) toast(*d->error ? d->error : "请重试");
        else if (done==CHANGE && *d->error) toast(d->error);
        else if (done==FIND) open_list(RESULTS,0,0);
        else if (done==CHOOSE) {
            now_playing();
            if (g.in_car && !view.tuned) tune(s,g);
        }
    } else if (request!=IDLE && now_ms>=reply_until) {
        reset_request();
        toast("响应超时，请重试");
    }
    if (refresh_at && now_ms>=refresh_at) open_list(view.kind,view.offset,view.row);
}

static void back(void) {
    reset_request();
    if (!view.ready || view.screen==NOW_PLAYING) { dismiss(); return; }
    if (view.screen==BROWSE) {
        if (view.kind==RESULTS) {
            view.screen=SEARCH;
            view.row=4;
            view.column=2;
        } else if (view.kind==SONGS) open_list(PLAYLISTS,sheet_offset,0);
        else {
            view.screen=LIBRARY;
            view.row=(int)view.kind;
        }
    } else {
        bool searching=view.screen==SEARCH;
        now_playing();
        view.row=3;
        view.column=searching ? 1 : 0;
    }
}
static void search_start(void) {
    if (!view.query[strspn(view.query," ")]) { toast("请输入歌名或歌手"); return; }
    char cmd[PHONE_QUERY+16];
    snprintf(cmd,sizeof cmd,"search\t%s",view.query);
    if (send_request(FIND,cmd)) toast("正在搜索…");
}
static void append_char(const char *utf8) {
    size_t n=strlen(view.query), add=strlen(utf8);
    if (!add || n+add>=sizeof view.query) return;
    for (size_t i=0;i<add;i++) if ((unsigned char)utf8[i]<32 || utf8[i]==127) return;
    strcat(view.query,utf8);
    draw_at=0;
}
static void erase_char(void) {
    size_t n=strlen(view.query);
    if (!n) return;
    do { --n; } while (n && ((unsigned char)view.query[n]&0xc0)==0x80);
    view.query[n]=0;
    draw_at=0;
}
/* Clipboard text is read only on Ctrl+V in the search field. The user
   can edit it before confirming the query. */
static void paste_query(void) {
    if (!OpenClipboard(NULL)) return;
    HANDLE data=GetClipboardData(CF_UNICODETEXT);
    const wchar_t *text=data ? GlobalLock(data) : NULL;
    if (text) {
        size_t cap=GlobalSize(data)/sizeof(wchar_t);
        for (size_t i=0;i<cap && i<96 && text[i]>=32;i++) {
            char tmp[8]={0};
            int count=(text[i]>=0xd800 && text[i]<=0xdbff && i+1<cap) ? 2 : 1;
            if (WideCharToMultiByte(CP_UTF8,WC_ERR_INVALID_CHARS,text+i,count,tmp,7,NULL,NULL)>0) append_char(tmp);
            i+=count-1;
        }
        GlobalUnlock(data);
    }
    CloseClipboard();
}
static void read_text(bool initial) {
    bool ctrl=keyIsDown(VK_CONTROL), alt=keyIsDown(VK_MENU);
    for (int vk=32;vk<=0xe2;vk++) {
        if (!(vk==VK_SPACE || (vk>='0' && vk<='9') || (vk>='A' && vk<='Z') ||
              (vk>=VK_NUMPAD0 && vk<=VK_DIVIDE) || (vk>=0xba && vk<=0xc0) || vk>=0xdb)) continue;
        bool held=keyIsDown(vk), hit=held && !held_text[vk];
        held_text[vk]=held;
        if (initial || !hit) continue;
        view.pad=false;
        if (ctrl && !alt && vk=='V') paste_query();
        else if (ctrl==alt) {
            char text[16]={0};
            int n=keyToText((DWORD)vk,text,sizeof text);
            if (n>0 && n<(int)sizeof text) { text[n]=0; append_char(text); }
        }
    }
}
static int cycle(int value,int delta,int count) {
    return (value+delta+count)%count;
}
static void search_key(Button b,int dx,int dy) {
    if (dy) {
        int next=cycle(view.row,dy,5);
        if (next==4) view.column=view.column*3/10;
        else if (view.row==4) view.column=view.column*4+1;
        view.row=next;
    }
    if (dx) view.column=cycle(view.column,dx,view.row==4 ? 3 : 10);
    if (b!=ACCEPT) return;
    if (!view.pad || (view.row==4 && view.column==2)) search_start();
    else if (view.row<4) {
        char c[2]={PHONE_KEYS[view.row*10+view.column],0};
        append_char(c);
    } else if (view.column==0) append_char(" ");
    else erase_char();
}
static void browse_key(Button b,int dx,int dy) {
    if (view.loading) return;
    if (dx<0 && view.offset>=PHONE_ROWS) open_list(view.kind,view.offset-PHONE_ROWS,0);
    else if (dx>0 && view.offset+view.count<view.total) open_list(view.kind,view.offset+PHONE_ROWS,0);
    else if (dy && view.count) view.row=cycle(view.row,dy,(int)view.count);
    else if (b==ACCEPT && view.count) {
        const PhoneRow *entry=&view.items[view.row];
        if (view.kind==PLAYLISTS) {
            strcpy(sheet,entry->key);
            sheet_offset=view.offset;
            strcpy(view.heading,entry->title);
            open_list(SONGS,0,0);
        } else {
            char cmd[64];
            snprintf(cmd,sizeof cmd,"select\t%s",entry->key);
            send_request(CHOOSE,cmd);
        }
    } else if (b==ACCEPT) open_list(view.kind,view.offset,0);
}
static void controls(Button b,int dx,int dy,const Stream *s,Game g) {
    if (dy) {
        /* Map five transport buttons to three shortcuts, keeping play centered. */
        if (!view.row) view.column=view.column<2 ? 0 : view.column>2 ? 2 : 1;
        view.row=cycle(view.row,dy,4);
        if (!view.row) view.column*=2;
    }
    if (dx) {
        if (!view.row || view.row==3) view.column=cycle(view.column,dx,view.row ? 3 : 5);
        else {
            const bool seek=view.row==1;
            if (seek && !view.duration) { toast("当前无法调整进度"); return; }
            int value=seek ? (int)view.position+dx*10 : (int)view.volume+dx*5;
            int max=seek ? (int)view.duration : 100;
            char cmd[48];
            snprintf(cmd,sizeof cmd,"%s\t%d",seek ? "seek" : "volume",value<0 ? 0 : value>max ? max : value);
            send_request(CHANGE,cmd);
        }
    }
    if (b!=ACCEPT) return;
    if (!view.row) {
        const char *action=s->line.playing ? "pause" : "play";
        char favorite[64];
        if (view.column==0) {
            if (!*s->phone.token || !*s->line.title) { toast("请先选择歌曲"); return; }
            if (view.favorite) { toast("已加入我的收藏"); return; }
            snprintf(favorite,sizeof favorite,"favorite\t%s",s->phone.token);
            action=favorite;
        }
        if (view.column==1) action="prev";
        if (view.column==3) action="next";
        if (view.column==4) action="mode";
        if (send_request(CHANGE,action) && !strcmp(action,"play") && g.in_car && !view.tuned) tune(s,g);
    } else if (view.row==3) {
        if (view.column==2) tune(s,g);
        else {
            view.screen=view.column ? SEARCH : LIBRARY;
            view.column=view.row=0;
            if (view.screen==SEARCH) read_text(true);
        }
    }
}
static void operate(Button b,const Stream *s,Game g) {
    draw_at=0;
    if (b==BACK && view.ready && view.screen==SEARCH && !view.pad && *view.query) {
        erase_char();
        return;
    }
    if (b==BACK || b==ESCAPE) { back(); return; }
    if (!view.ready) {
        if (b==ACCEPT) {
            if (view.connected) send_request(CHANGE,"show");
            else player_tick(false,now_ms,true);
        }
        return;
    }
    if (request!=IDLE) return;
    int dx=(b==RIGHT)-(b==LEFT), dy=(b==DOWN)-(b==UP);
    switch (view.screen) {
        case SEARCH: search_key(b,dx,dy); break;
        case BROWSE: browse_key(b,dx,dy); break;
        case LIBRARY:
            if (dy) view.row=cycle(view.row,dy,4);
            if (b==ACCEPT) open_list((BrowseKind)view.row,0,0);
            break;
        case NOW_PLAYING: controls(b,dx,dy,s,g); break;
    }
}

static bool paint(const Caption *song,const Fonts *fonts,int picture) {
    draw_at=now_ms+(opened ? 100 : 500);
    int next=layerBegin(layer);
    if (next<=0) return false;
    layer=next;
    if (opened) draw_phone(&view,song,fonts,picture);
    else {
        /* On the home screen ViceHook provides an icon but no label. */
        drawGradient(.19f,.835f,.62f,.061f,0x171721eau,0x272236eau,1,.027f,0);
        if (app_icon>=0) drawImage(app_icon,.218f,.846f,.078f,.039f,1);
        drawTextFont(app_name,app_icon>=0 ? .543f : .5f,.849f,.027f,0xf7f6ffffu,1,fonts->bold);
    }
    layerEnd();
    showing=phoneScreenShow(layer)!=0;
    return showing;
}

bool phone_tick(Stream *s,Game game,const Fonts *fonts,int picture,uint64_t now) {
    if (subscription<=0) return false;
    now_ms=now;
    uint64_t key=tile_poll();
    if (!key) key=s->line.wktt ? WKTT_ICON : GD_ICON;
    if (key!=current_icon && phoneAppAdd(GD_APP,key)) current_icon=key;
    if (!phoneScreenOpen() || game.hidden) {
        if (opened || showing) dismiss();
        selected=release_keys=false;
        return false;
    }
    if (selected) {
        selected=false;
        if (!opened && !release_keys) open_app();
    }
    if (!opened) {
        if (release_keys) {
            if (buttons()) { capture_input(); return false; }
            release_keys=false;
        }
        if (phoneFocusedApp()!=GD_APP) hide_layer();
        else if (now>=draw_at) {
            HANDLE other=OpenEventW(SYNCHRONIZE,FALSE,event_name);
            if (other) { CloseHandle(other); hide_layer(); draw_at=now+500; }
            else paint(&s->line,fonts,picture);
        }
        return false;
    }
    if (!inputOwnerIsTop(claim)) { dismiss(); release_keys=false; return false; }
    sync_phone(s,game);
    if (*view.toast && now>=toast_until) view.toast[0]=0;
    capture_input();
    if (view.ready && view.screen==SEARCH) read_text(false);
    unsigned held=buttons(), hit=held & ~last_buttons;
    last_buttons=held;
    /* Repeat a held arrow but never a confirmation, back or search. */
    if (held_direction>=0 && !(held & (1u<<held_direction))) held_direction=-1;
    if (!hit && held_direction>=0 && now>=repeat_at) {
        hit=1u<<held_direction;
        repeat_at=now+130;
    }
    for (int i=KEYS-1;i>=0;--i) if (hit & (1u<<i)) {
        if (held_direction!=i) {
            held_direction=(i<=RIGHT ? i : -1);
            repeat_at=now+420;
        }
        operate((Button)i,s,game);
        break;
    }
    if (!opened) return false;
    /* While the words animate, update the phone layer on alpha changes
       between its normal 100 ms redraws. Keep controls and cover opaque. */
    if (view.screen==NOW_PLAYING && view.ready) {
        const Caption *target=s->line.updated && now-s->line.updated<5000 ? &s->line : NULL;
        float alpha=lyric_tick(&lyrics,target,now);
        if (view.lyric_alpha!=alpha) draw_at=0;
        view.lyric_alpha=alpha;
        view.lyric=lyrics.line.original;
    } else {
        lyric_reset(&lyrics);
        view.lyric_alpha=0;
    }
    if (now>=draw_at && !paint(&s->line,fonts,picture)) {
        logLine("GD Radio: cannot draw the phone screen.");
        dismiss();
        return false;
    }
    return true;
}
