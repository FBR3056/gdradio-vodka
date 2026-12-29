#include "vice.h"
#include "hud.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <locale.h>
#include <wchar.h>

/* Exercise the actual HUD commands with approximate glyph widths and record
   the demonstration frame as SVG for tools/preview.mjs. */
static float ratio = 16.f/9;
static const int W = 1920, H = 1080;
static int recording, clipping;
static float x0, x1, y0, y1;
typedef struct {
    int shadows, lines, align, images;
    char text[3][GD_FIELD+4];
    float x, opacity;
    unsigned alpha[3], shadow_alpha[6];
} Frame;
static Frame frame;

float getTextWidthFont(const char *s, float size, int font) {
    (void)font;
    float length = 0;
    for (const unsigned char *p = (const unsigned char*)s; *p; p++) {
        if (*p < 0x80) length += *p == ' ' ? .32f : .6f;
        else if (*p >= 0xc0) length += 1;
    }
    return length * size / ratio;
}
void drawImage(int texture, float x, float y, float w, float h, float opacity) {
    assert((texture==17 || texture==0) && !clipping && !frame.images);
    assert(w>0 && h>0 && x>=0 && x+w<.4f && y>0 && y+h<1);
    assert(w*ratio>h-.0001f && w*ratio<h+.0001f);
    assert(opacity>0 && opacity<=1);
    frame.images++;
    frame.x=x;
    frame.opacity=opacity;
    if (recording)
        printf("<use xlink:href='#album' transform='translate(%.2f %.2f) scale(%.5f)' opacity='%.3f'/>\n",
               x*W,y*H,h*H/100,opacity);
}
void clipBegin(float x, float y, float w, float h) {
    assert(!clipping && w>0 && h>0 && x>=0 && y>=0 && x+w<=1 && y+h<=1);
    clipping=1; x0=x; y0=y; x1=x+w; y1=y+h;
}
void clipEnd(void) { assert(clipping); clipping=0; }
void drawTextFont(const char *s, float x, float y, float size, uint32_t color, int align, int font) {
    assert(clipping && (align==0 || align==2));
    float width = getTextWidthFont(s,size,font);
    assert(x - (align ? width : 0) >= x0-.0001f && x + (align ? 0 : width) <= x1+.0001f);
    assert(y>=y0 && y+size <= y1);
    assert(mbstowcs(NULL,s,0) != (size_t)-1);
    if ((color>>8)==0xffffff) {
        int i=frame.lines++;
        assert(i<3 && strlen(s)<sizeof frame.text[i]);
        strcpy(frame.text[i],s);
        frame.alpha[i]=color&255;
        frame.align=align;
    } else {
        assert((color>>8)<0x101010);
        assert(frame.shadows<6);
        frame.shadow_alpha[frame.shadows++]=color&255;
    }
    if (!recording) return;
    printf("<text x='%.2f' y='%.2f' font-size='%.2f' font-family='Source Han Sans SC' font-weight='%d' "
           "text-anchor='%s' fill='#%06x' fill-opacity='%.3f'>%s</text>\n",
           x*W,(y+size*1.04f)*H,size*H,font?700:500,align?"end":"start",color>>8,(color&255)/255.,s);
}
static Frame capture(const Fonts *f, const Caption *c, uint64_t ms) {
    frame=(Frame){0};
    draw_track(f,c,17,ratio,ms);
    assert(!clipping && frame.lines*2==frame.shadows);
    return frame;
}
int main(int argc, char **argv) {
    (void)argv;
    setlocale(LC_ALL,"C.UTF-8");
    Fonts f = {0,1};
    Options o = GD_DEFAULTS;
    Caption c = {.title="潮汐来信",.artist="南岛旅人",
                 .original="沿着海岸线，开到天亮",.translation="Follow the coast until dawn",
                 .next="转过下一个路口"};
    if (argc > 1) {
        recording=1;
        draw_caption(&o,&f,&c,NULL);
        capture(&f,&c,900);
        return 0;
    }
    o.translation=true;
    draw_caption(&o,&f,&c,NULL);
    assert(!clipping && frame.lines==2 && frame.shadows==4 && frame.align==2);
    assert(!strcmp(frame.text[0],c.original) && !strcmp(frame.text[1],c.translation));
    assert(frame.alpha[0]==255 && frame.alpha[1]<255);
    frame=(Frame){0};
    draw_caption_alpha(&o,&f,&c,0);
    assert(!frame.lines && !frame.shadows);
    draw_caption_alpha(&o,&f,&c,.5f);
    assert(frame.lines==2 && frame.alpha[0]==128 && frame.alpha[1]==110);
    assert(frame.shadow_alpha[0]==34 && frame.shadow_alpha[1]==72);
    assert(frame.shadow_alpha[2]==29 && frame.shadow_alpha[3]==62);
    frame=(Frame){0};
    o.translation=false; o.next_line=true;
    draw_caption(&o,&f,&c,NULL);
    assert(frame.lines==2 && !strcmp(frame.text[1],c.next));
    frame=(Frame){0};
    draw_caption(&o,&f,&c,"连接中");
    assert(frame.lines==1 && !strcmp(frame.text[0],"连接中"));
    frame=(Frame){0};
    draw_caption(&o,&f,&(Caption){.title="无歌词"},NULL);
    assert(!frame.lines);
    assert(!capture(&f,&(Caption){.original="无标题"},900).images);
    assert(!capture(&f,&c,0).images && !capture(&f,&c,6000).lines);
    Frame enter=capture(&f,&c,270), hold=capture(&f,&c,3000), exit_frame=capture(&f,&c,5575);
    assert(enter.x<hold.x && exit_frame.x<hold.x && hold.opacity==1 && hold.images==1);
    assert(enter.opacity==.5f && exit_frame.opacity==.5f && enter.alpha[0]==128 && exit_frame.alpha[0]==128);
    assert(hold.lines==2 && hold.align==0 && !strcmp(hold.text[0],c.title) && !strcmp(hold.text[1],c.artist));
    frame=(Frame){0};
    draw_track(&f,&(Caption){.title="独奏"},-1,0,1300);
    assert(!frame.images && frame.lines==1 && !strcmp(frame.text[0],"独奏"));
    frame=(Frame){0};
    draw_track(&f,&c,0,0,1300);
    assert(frame.images==1 && frame.lines==2);
    o.translation=true;
    for (int i=0;i<170;i++) {
        memcpy(c.original+i*3,"中",3);
        memcpy(c.translation+i*3,"文",3);
    }
    c.original[510]=c.translation[510]=0;
    strcpy(c.title,c.original);
    memset(c.artist,'A',GD_FIELD-1); c.artist[GD_FIELD-1]=0;
    for (int w=145; w<=390; w+=35) for (int scale=75; scale<=140; scale+=5) {
        o.width=w;
        o.scale=scale;
        o.top=770;
        for (int r=0;r<4;r++) {
            ratio=(float[]){4.f/3,16.f/9,21.f/9,32.f/9}[r];
            frame=(Frame){0};
            draw_caption(&o,&f,&c,NULL);
            assert(frame.lines==3 && strstr(frame.text[1],"…") && strstr(frame.text[2],"…"));
            frame=(Frame){0};
            draw_caption(&o,&f,&c,"桌面歌词已连接 · 已选台 · 显示");
            assert(!clipping);
            Frame track=capture(&f,&c,2200);
            assert(track.lines==2 && strstr(track.text[0],"…") && strstr(track.text[1],"…"));
        }
    }
    puts("PASS HUD lyrics, shadows, metadata, fades, square artwork, UTF-8 wrapping, bounds and aspect ratios");
}
