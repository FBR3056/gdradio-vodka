#include "phone_view.h"
#include "vice.h"
#include <stdio.h>
#include <string.h>

/* Phone layers have a fixed 512 x 1024 canvas, independent of the HUD. */
#define WIDTH 512.f
#define HEIGHT 1024.f
#define PAPER 0xf7f6ffffu
#define MUTED 0xbab9cfff
#define LILAC 0xc4b4ffffu
#define INK   0x221937ffu
#define BASE  0x171721ffu
#define TILE  0xffffff13u
#define HAIR  0xffffff21u

static void box(float x, float y, float w, float h, float radius, uint32_t color) {
    drawGradient(x/WIDTH,y/HEIGHT,w/WIDTH,h/HEIGHT,color,color,0,radius/HEIGHT,0);
}
static void line(float x, float y, float x2, float y2, float px, uint32_t color) {
    drawLine(x/WIDTH,y/HEIGHT,x2/WIDTH,y2/HEIGHT,px/HEIGHT,color);
}
static void ring(float x, float y, float radius, float stroke, uint32_t color) {
    drawGradient((x-radius)/WIDTH,(y-radius)/HEIGHT,2*radius/WIDTH,2*radius/HEIGHT,
                 color,color,0,radius/HEIGHT,stroke/HEIGHT);
}
static void text(const char *s, float x, float y, float px, int font, int align, uint32_t color) {
    if (s && *s) drawTextFont(s,x/WIDTH,y/HEIGHT,px/HEIGHT,color,align,font);
}

/* ViceHook reports widths in desktop coordinates. Measure a full-width
   glyph at the same size so our width budget is in em units. */
static void label(const char *s, float x, float y, float px, int font, int align,
                  uint32_t color, float width, bool keep_end) {
    if (!s || !*s) return;
    float em=getTextWidthFont("田",px/HEIGHT,font);
    float budget=em*(width/px-.25f);
    if (em>0 && getTextWidthFont(s,px/HEIGHT,font)<=budget) {
        text(s,x,y,px,font,align,color);
        return;
    }
    size_t offsets[GD_FIELD+1], count=0;
    size_t len=strlen(s);
    for (size_t i=0; i<len && count<GD_FIELD; ++i) {
        if (((unsigned char)s[i]&0xc0)!=0x80) offsets[count++]=i;
    }
    offsets[count]=len;
    if (em<=0 && count*px<=width) {
        text(s,x,y,px,font,align,color);
        return;
    }
    size_t lo=0, hi=count;
    char cropped[GD_FIELD+4];
    while (hi>lo+1) {
        size_t mid=(hi+lo)/2;
        size_t bytes=offsets[mid];
        memcpy(cropped,s,bytes);
        cropped[bytes]=0;
        const char *part=keep_end ? s+offsets[count-mid] : cropped;
        bool fits=em>0 ? getTextWidthFont(part,px/HEIGHT,font)+em<=budget : (mid+1)*px<=width;
        if (fits) lo=mid;
        else hi=mid;
    }
    if (keep_end) snprintf(cropped,sizeof cropped,"…%s",s+offsets[count-lo]);
    else snprintf(cropped,sizeof cropped,"%.*s…",(int)offsets[lo],s);
    text(cropped,x,y,px,font,align,color);
}

static void waveform(float x, float y, uint32_t color) {
    static const int heights[]={12,25,36,19,29};
    for (int i=0; i<5; ++i)
        box(x+8*i,y-heights[i]*.5f,5,heights[i],2.5f,color);
}
static void chevron(float x, float y, int direction, uint32_t color) {
    line(x-5*direction,y-10,x+5*direction,y+1,4,color);
    line(x-5*direction,y+10,x+5*direction,y-1,4,color);
}
static void triangle(float x, float y, float dir, float size, uint32_t color) {
    const float points[]={
        (x-size*dir*.42f)/WIDTH,(y-size*.54f)/HEIGHT,
        (x+size*dir*.46f)/WIDTH,y/HEIGHT,
        (x-size*dir*.42f)/WIDTH,(y+size*.54f)/HEIGHT
    };
    drawPoly(points,3,color);
}
static void magnifier(float x, float y, uint32_t color) {
    ring(x-3,y-3,12,3.5f,color);
    line(x+4,y+4,x+14,y+14,4,color);
}

static void masthead(const PhoneView *v, const Fonts *font) {
    drawGradient(0,0,1,.62f,0x40345effu,BASE,0,0,0);
    box(0,635,512,389,0,BASE);
    if (v->app_name && v->app_icon>=0) drawImage(v->app_icon,30/WIDTH,37/HEIGHT,48/WIDTH,48/HEIGHT,1);
    else waveform(34,61,LILAC);
    label(v->app_name ? v->app_name : "GDStudio",92,40,29,font->bold,0,PAPER,250,false);
    bool live=v->connected && v->ready;
    const char *state=!live ? "连接中" : v->tuned ? "车载电台" : "已连接";
    ring(live && v->tuned ? 357 : 383,61,5,0,live ? 0x95ebcbffu : 0xffc480ffu);
    text(state,476,44,24,font->normal,2,PAPER);
}

static void meter(float x, float y, float w, unsigned value, unsigned max, bool selected) {
    float p=max && value<max ? (float)value/max : max ? 1.f : 0;
    box(x,y-4,w,8,4,0xffffff36u);
    if (p*w>1) box(x,y-4,w*p,8,4,selected ? PAPER : LILAC);
    ring(x+p*w,y,selected ? 11 : 7,0,selected ? PAPER : LILAC);
}
static void timecode(char *out, size_t cap, unsigned seconds) {
    snprintf(out,cap,"%u:%02u",seconds/60,seconds%60);
}

static void heart(float x,float y,bool saved,uint32_t color) {
    /* ViceHook fills polygons using even-odd. Trace the inner contour in
       reverse for an empty heart without drawing over the focus ring. */
    static const int shape[][2]={
        {0,-9},{4,-13},{9,-15},{14,-14},{18,-11},{20,-6},{20,-2},{18,3},{14,8},{0,19},
        {-14,8},{-18,3},{-20,-2},{-20,-6},{-18,-11},{-14,-14},{-9,-15},{-4,-13},{0,-9}
    };
    const int size=(int)(sizeof shape/sizeof shape[0]);
    float points[4*(sizeof shape/sizeof shape[0])];
    for (int i=0; i<size; ++i) {
        int inside=2*size-1-i;
        points[2*i]=(x+shape[i][0])/WIDTH;
        points[2*i+1]=(y+shape[i][1])/HEIGHT;
        points[2*inside]=(x+shape[i][0]*.76f)/WIDTH;
        points[2*inside+1]=(y+shape[i][1]*.74f)/HEIGHT;
    }
    drawPoly(points,saved ? size : 2*size,color);
}
static const char *mode_name(unsigned mode) {
    static const char *names[]={"","单曲循环","列表循环","随机播放","GD 推荐"};
    return mode<sizeof names/sizeof names[0] ? names[mode] : "";
}
static void mode_icon(float x,float y,unsigned mode,uint32_t color) {
    for (int d=-1; d<=1; d+=2) {
        if (mode==3 || mode==4) {
            line(x-20,y+d*11,x-11,y+d*11,4,color);
            line(x-12,y+d*11,x+10,y-d*11,4,color);
            line(x+9,y-d*11,x+14,y-d*11,4,color);
            triangle(x+17,y-d*11,1,14,color);
        } else {
            line(x-17*d,y-d*3,x-17*d,y-d*8,4,color);
            line(x-17*d,y-d*7,x-12*d,y-d*12,4,color);
            line(x-13*d,y-d*12,x+10*d,y-d*12,4,color);
            triangle(x+14*d,y-d*12,d,14,color);
        }
    }
    if (mode==1) {
        line(x-4,y-3,x+1,y-7,3.5f,color);
        line(x+1,y-8,x+1,y+7,3.5f,color);
    }
}
static void transport(const PhoneView *v, const Caption *c) {
    for (int col=0; col<5; ++col) {
        float x=256+(col-2)*95, y=630;
        bool focused=v->row==0 && v->column==col;
        uint32_t color=focused ? INK : PAPER;
        if (focused) ring(x,y,col==2 ? 46 : 37,0,LILAC);
        else if (col==2) ring(x,y,46,0,TILE);
        if (col==0) {
            heart(x,y,v->favorite,v->favorite && !focused ? 0xff9dbdffu : color);
        } else if (col==4) {
            mode_icon(x,y,v->mode,!focused ? (v->mode ? LILAC : MUTED) : color);
        } else if (col!=2) {
            int d=col-2;
            triangle(x-2*d,y,d,30,color);
            box(x+14*d-3,y-16,6,32,2,color);
        } else if (c->playing) {
            box(x-14,y-17,10,34,3,color);
            box(x+4,y-17,10,34,3,color);
        } else triangle(x+3,y,1,35,color);
    }
}

static void volume(const PhoneView *v, const Fonts *f) {
    if (v->row==2) box(22,776,468,62,20,0xb39cfe3au);
    const float speaker[]={40/WIDTH,801/HEIGHT,48/WIDTH,801/HEIGHT,60/WIDTH,791/HEIGHT,
                           60/WIDTH,823/HEIGHT,48/WIDTH,813/HEIGHT,40/WIDTH,813/HEIGHT};
    drawPoly(speaker,6,PAPER);
    chevron(70,807,1,PAPER);
    meter(102,807,292,v->volume,100,v->row==2);
    char value[16];
    snprintf(value,sizeof value,"%u",v->volume);
    text(value,471,788,26,f->normal,2,PAPER);
}

static void shortcuts(const PhoneView *v, const Fonts *f) {
    const char *names[]={"曲库","搜索",v->tuned ? "已调台" : "调台"};
    for (int i=0; i<3; ++i) {
        int x=30+i*154;
        bool focused=v->row==3 && v->column==i;
        uint32_t color=focused ? INK : PAPER;
        box(x,859,144,72,22,focused ? LILAC : TILE);
        if (i==0) {
            box(x+23,881,4,28,2,color);
            box(x+31,881,4,28,2,color);
            line(x+40,882,x+46,909,4,color);
        } else if (i==1) magnifier(x+36,895,color);
        else {
            ring(x+29,895,11,3,color);
            ring(x+29,895,4,0,color);
        }
        text(names[i],x+(i==2 ? 89 : 93),876,26,f->bold,1,color);
    }
}

static const char *playing(const PhoneView *v, const Caption *c, const Fonts *f, int texture) {
    if (texture>=0) drawImage(texture,96/WIDTH,108/HEIGHT,320/WIDTH,320/HEIGHT,1);
    else {
        box(96,108,320,320,18,TILE);
        waveform(237,268,LILAC);
    }
    char at[24],resume[56];
    bool offer=v->resumable && !*c->title;
    if (offer) {
        timecode(at,sizeof at,v->resume_at);
        snprintf(resume,sizeof resume,"上次听到 %s",at);
    }
    const char *title=c->title[0] ? c->title : offer ? "继续播放" : "选择一首歌";
    const char *artist=c->title[0] ? c->artist : offer ? resume : "打开曲库或搜索歌曲";
    label(title,256,438,38,f->bold,1,PAPER,446,false);
    label(artist,256,492,26,f->normal,1,MUTED,444,false);
    if (v->lyric && v->lyric_alpha>0) {
        uint32_t color=(LILAC & 0xffffff00u) | (uint32_t)(v->lyric_alpha*255.f+.5f);
        label(v->lyric,256,535,23,f->normal,1,color,448,false);
    }
    transport(v,c);
    if (v->row==1) box(22,694,468,78,20,0xb39cfe3au);
    unsigned position=offer ? v->resume_at : v->position;
    meter(42,716,428,position,v->duration,v->row==1);
    char pos[24],end[24];
    timecode(pos,sizeof pos,position);
    timecode(end,sizeof end,v->duration);
    text(pos,40,730,22,f->normal,0,MUTED);
    text(v->duration ? end : "--:--",472,730,22,f->normal,2,MUTED);
    text(mode_name(v->mode),256,730,22,f->normal,1,v->row==0 && v->column==4 ? LILAC : MUTED);
    volume(v,f);
    shortcuts(v,f);
    if (!v->row && v->column==0) {
        if (!*c->title) return "播放后可以收藏";
        if (v->favorite) return "已加入我的收藏";
        return v->pad ? "按 A 收藏当前歌曲" : "按回车收藏当前歌曲";
    }
    if (!v->row && v->column==4)
        return v->pad ? "按 A 切换播放模式" : "按回车切换播放模式";
    if (!v->row && v->column==2 && offer)
        return v->pad ? "按 A 从上次进度继续" : "按回车从上次进度继续";
    if (v->row==1) return "左右调整进度";
    if (v->row==2) return "左右调整音量";
    return v->pad ? "方向键选择    A 确认    B 返回" : "方向键选择    回车确认    Esc 返回";
}

static void mini_player(const Caption *c, const Fonts *f, int texture) {
    if (texture>=0) drawImage(texture,36/WIDTH,228/HEIGHT,82/WIDTH,82/HEIGHT,1);
    else waveform(54,269,LILAC);
    label(c->title[0] ? c->title : "尚未选歌",140,224,30,f->bold,0,PAPER,335,false);
    label(c->artist,140,270,24,f->normal,0,MUTED,335,false);
}

static const char *library(const PhoneView *v, const Caption *c, const Fonts *f, int texture) {
    static const char *sections[]={"播放队列","最近播放","我的收藏","我的歌单"};
    text("曲库",34,117,46,f->bold,0,PAPER);
    mini_player(c,f,texture);
    for (int i=0; i<4; i++) {
        int y=359+135*i;
        bool selected=i==v->row;
        uint32_t color=selected ? INK : PAPER;
        box(30,y,452,120,24,selected ? LILAC : TILE);
        text(sections[i],60,y+36,33,f->bold,0,color);
        chevron(438,y+60,1,color);
    }
    return v->pad ? "A 打开    B 返回" : "回车打开    Esc 返回";
}

static const char *browse(const PhoneView *v, const Fonts *f) {
    label(v->heading,34,114,41,f->bold,0,PAPER,440,false);
    if (!v->count) {
        waveform(238,436,LILAC);
        label(v->loading ? "正在加载…" : *v->message ? v->message : "这里还没有歌曲",
              256,494,28,f->normal,1,PAPER,446,false);
        return v->pad ? "B 返回" : "Esc 返回";
    }
    char count[48];
    snprintf(count,sizeof count,"共 %u 项",v->total);
    text(count,36,181,24,f->normal,0,MUTED);
    for (unsigned i=0; i<v->count && i<PHONE_ROWS; ++i) {
        const PhoneRow *entry=&v->items[i];
        int y=241+125*i;
        bool selected=(int)i==v->row;
        uint32_t color=selected ? INK : entry->active ? LILAC : PAPER;
        uint32_t secondary=selected ? 0x544677ffu : MUTED;
        if (selected) box(24,y,464,118,24,LILAC);
        if (entry->active) waveform(46,y+59,color);
        else {
            char id[16];
            snprintf(id,sizeof id,"%02u",v->offset+i+1);
            label(id,65,y+40,24,f->normal,1,secondary,76,false);
        }
        label(entry->title,110,y+(*entry->artist ? 14 : 36),31,f->bold,0,color,350,false);
        label(entry->artist,110,y+62,24,f->normal,0,secondary,350,false);
    }
    unsigned pages=v->total ? (v->total-1)/PHONE_ROWS+1 : 1;
    snprintf(count,sizeof count,"%u / %u",v->offset/PHONE_ROWS+1,pages);
    text(count,256,878,25,f->normal,1,PAPER);
    if (v->offset) chevron(134,896,-1,LILAC);
    if (v->offset+v->count<v->total) chevron(378,896,1,LILAC);
    if (v->loading) return "正在加载…";
    if (pages>1) return v->pad ? "左右翻页    A 选择    B 返回" : "左右翻页    回车选择    Esc 返回";
    return v->pad ? "A 选择    B 返回" : "回车选择    Esc 返回";
}

static const char *search(const PhoneView *v, const Fonts *f) {
    text("搜索",34,116,46,f->bold,0,PAPER);
    box(28,230,456,92,26,0xffffff20u);
    magnifier(66,276,LILAC);
    if (*v->query) label(v->query,100,251,33,f->normal,0,PAPER,356,true);
    else text("歌名或歌手",100,254,30,f->normal,0,MUTED);
    text(v->pad ? "方向键选择字符，按 A 输入" : "键盘输入，中文可用 Ctrl + V 粘贴",
         35,350,23,f->normal,0,MUTED);
    for (int i=0;i<40;++i) {
        int row=i/10,col=i%10;
        int x=23+47*col,y=432+86*row;
        bool selected=row==v->row && col==v->column;
        box(x,y,43,76,12,selected ? LILAC : TILE);
        const char key[2]={PHONE_KEYS[i],0};
        text(key,x+21.5f,y+16,30,f->bold,1,selected ? INK : PAPER);
    }
    static const char *buttons[]={"空格","删除","搜索"};
    for (int i=0;i<3;++i) {
        int x=23+157*i;
        bool selected=v->row==4 && v->column==i;
        box(x,782,152,84,16,selected ? LILAC : TILE);
        text(buttons[i],x+76,802,30,f->bold,1,selected ? INK : i==2 ? LILAC : PAPER);
    }
    return v->pad ? "A 确认    B 返回" : "回车搜索    Backspace 删除    Esc 返回";
}

void draw_phone(const PhoneView *v, const Caption *c, const Fonts *f, int texture) {
    masthead(v,f);
    const char *hint="";
    if (!v->connected || !v->ready) {
        waveform(237,348,LILAC);
        label(*v->message ? v->message : "等待播放器",256,423,29,f->bold,1,PAPER,450,false);
        box(80,586,352,90,24,LILAC);
        text(v->connected ? "打开音乐台" : "重试连接",256,609,30,f->bold,1,INK);
        hint=v->pad ? "A 确认    B 返回" : "回车确认    Esc 返回";
    } else switch (v->screen) {
        case NOW_PLAYING: hint=playing(v,c,f,texture); break;
        case LIBRARY: hint=library(v,c,f,texture); break;
        case BROWSE: hint=browse(v,f); break;
        case SEARCH: hint=search(v,f); break;
    }
    label(*v->toast ? v->toast : hint,256,941,21,f->normal,1,*v->toast ? LILAC : MUTED,456,false);
    text("歌曲获取来源 GDStudio",30,981,18,f->normal,0,0xb4b2caffu);
    text("接入作者：vFBRv",482,981,18,f->normal,2,0xb4b2caffu);
}
