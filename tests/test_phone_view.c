#include "phone_view.h"
#include "vice.h"
#include <assert.h>
#include <locale.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int render, images, ellipses;
static float aspect=16.f/9.f;
static char mode_label[48], resume_label[64];
static int saved_icon, source_seen, credit_seen;

static void point(float x, float y) {
    assert(x>=0 && y>=0 && x<=1 && y<=1);
}
void drawGradient(float x,float y,float w,float h,uint32_t from,uint32_t to,int across,float r,float stroke) {
    point(x,y);
    point(x+w,y+h);
    assert(!across && w>0 && h>0);
    if (!render) return;
    float inset=stroke*512;
    printf("<rect x='%g' y='%g' width='%g' height='%g' rx='%g' ",x*512+inset,y*1024+inset,w*512-2*inset,h*1024-2*inset,r*1024-inset);
    if (from!=to) puts("fill='url(#sky)'/>");
    else if (stroke) printf("fill='none' stroke='#%06x' stroke-width='%g'/>\n",from>>8,2*inset);
    else printf("fill='#%06x' opacity='%g'/>\n",from>>8,(from&255)/255.f);
}
void drawImage(int id,float x,float y,float w,float h,float opacity) {
    point(x,y);
    point(x+w,y+h);
    assert(id>=0 && opacity==1 && w==2*h);
    images++;
    if (render) printf("<use xlink:href='#%s' transform='translate(%g %g) scale(%g)'/>\n",id==1 ? "station" : "album",x*512,y*1024,w*5.12f);
}
void drawPoly(const float *xy,int n,uint32_t color) {
    assert(n>=3 && n<=64);
    if (color==0xff9dbdffu) ++saved_icon;
    if (render) printf("<polygon fill='#%06x' fill-rule='evenodd' points='",color>>8);
    for (int i=0;i<n;i++) {
        point(xy[i*2],xy[i*2+1]);
        if (render) printf("%g,%g ",xy[i*2]*512,xy[i*2+1]*1024);
    }
    if (render) puts("'/>");
}
void drawLine(float x,float y,float x2,float y2,float w,uint32_t color) {
    point(x,y);
    point(x2,y2);
    if (render) printf("<path d='M%g %gL%g %g' fill='none' stroke='#%06x' stroke-width='%g'/>\n",x*512,y*1024,x2*512,y2*1024,color>>8,w*1024);
}
float getTextWidthFont(const char *s,float sz,int font) {
    (void)font;
    float em=0;
    for (const unsigned char *p=(const unsigned char*)s; *p; ++p) {
        if (*p>=192) em+=1;
        else if (*p<128) em+=*p==' ' ? .3f : .61f;
    }
    return em*sz/aspect;
}
void drawTextFont(const char *s,float x,float y,float sz,uint32_t color,int align,int font) {
    point(x,y);
    assert(mbstowcs(NULL,s,0)!=(size_t)-1);
    if (!strcmp(s,"歌曲获取来源 GDStudio")) source_seen++;
    if (!strcmp(s,"接入作者：vFBRv")) credit_seen++;
    if (strstr(s,"…")) ellipses++;
    if (y*1024==730 && align==1) snprintf(mode_label,sizeof mode_label,"%s",s);
    if (strstr(s,"上次听到")) snprintf(resume_label,sizeof resume_label,"%s",s);
    float w=getTextWidthFont(s,sz,font)*aspect*2;
    float left=x-(align==2 ? w : align==1 ? w*.5f : 0);
    point(left,y);
    point(left+w,y+sz*1.3f);
    if (render) printf("<text x='%g' y='%g' font-size='%g' text-anchor='%s' fill='#%06x' font-weight='%d'>%s</text>\n",x*512,(y+sz*1.08f)*1024,sz*1024,align==2?"end":align==1?"middle":"start",color>>8,font?700:500,s);
}
int main(int argc, char **argv) {
    setlocale(LC_ALL,"C.UTF-8");
    Fonts fonts={0,1};
    Caption song={.title="潮汐来信",.artist="南岛旅人",.original="沿着海岸线，开到天亮",.playing=true};
    PhoneView v={.app_name="GDStudio",.app_icon=1,.lyric=song.original,.lyric_alpha=1,.ready=true,.connected=true,.tuned=true,
        .column=2,.favorite=true,.mode=3,.position=79,.duration=241,.volume=80,
        .heading="播放队列",.count=5,.total=24,.query="潮汐",
        .items={{.title="潮汐来信",.artist="南岛旅人",.active=true},
                {.title="黄昏航线",.artist="落日信号"},
                {.title="城南电车",.artist="银杏路"},
                {.title="海风里的蓝",.artist="南岛旅人"},
                {.title="月色往返",.artist="雾岛与橙"}}};
    if (argc>1) {
        render=1;
        v.screen=atoi(argv[1]);
        if (v.screen==SEARCH) { v.row=4; v.column=2; }
        if (v.screen==BROWSE) {
            v.row=1;
            strcpy(v.heading,"我的收藏");
        }
        if (argc>2 && !strcmp(argv[2],"resume")) {
            song=(Caption){0};
            v.resumable=true;
            v.resume_at=79;
            v.mode=2;
            v.favorite=false;
            v.duration=v.position=0;
            v.tuned=false;
        }
        draw_phone(&v,&song,&fonts,v.resumable ? 1 : 0);
        return 0;
    }
    draw_phone(&v,&song,&fonts,0);
    assert(images==2 && saved_icon==1 && source_seen==1 && credit_seen==1);
    assert(!strcmp(mode_label,"随机播放"));
    v.favorite=false;
    v.resumable=true;
    v.resume_at=257;
    draw_phone(&v,&(Caption){0},&fonts,1);
    assert(!strcmp(resume_label,"上次听到 4:17") && saved_icon==1);
    resume_label[0]=0;
    static const char *modes[]={"","单曲循环","列表循环","随机播放","GD 推荐",""};
    for (unsigned mode=0; mode<6; ++mode) {
        v.mode=mode;
        v.column=4;
        mode_label[0]=0;
        draw_phone(&v,&song,&fonts,0);
        assert(!strcmp(mode_label,modes[mode]) && !resume_label[0]);
    }
    v.app_name="超级无敌音乐电台";
    v.resumable=false;
    v.mode=2;
    memset(song.title,'A',GD_FIELD-1);
    for (int j=0; j<(PHONE_QUERY-1)/3; ++j) memcpy(v.query+j*3,"风",3);
    v.query[(PHONE_QUERY-1)/3*3]=0;
    for (int j=0; j<170; ++j) memcpy(v.items[1].artist+j*3,"海",3);
    v.items[1].artist[510]=0;
    for (int screen=0;screen<4;screen++) for(int row=0;row<5;row++) for(int col=0;col<10;col++) {
        v.screen=screen;
        v.column=col;
        v.row=row;
        v.pad=col%2;
        aspect=col%2 ? .5f : 21.f/9;
        int before=source_seen;
        draw_phone(&v,&song,&fonts,col%2?0:-1);
        assert(source_seen==before+1 && credit_seen==source_seen);
    }
    assert(ellipses>100);
    v.count=0;
    v.screen=BROWSE;
    draw_phone(&v,&song,&fonts,-1);
    v.connected=false;
    draw_phone(&v,&song,&fonts,-1);
    puts("PASS phone screens, favorites, modes, resume time, focus states, image aspect, UTF-8 and canvas bounds");
}
