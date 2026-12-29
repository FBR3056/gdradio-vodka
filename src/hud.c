#include "hud.h"
#include "vice.h"
#include <string.h>

/* Measured with the same font as the overlay. The clip also covers resize
   and font-fallback frames where measurements can temporarily return zero. */
static size_t fit(char *out, const char *s, float size, int font, float width, bool ellipsis) {
    size_t len = strlen(s);
    if (getTextWidthFont(s,size,font) <= width) {
        memcpy(out,s,len+1);
        return len;
    }
    size_t offsets[GD_FIELD+1], count = 0;
    for (size_t i = 0; i < len; ++i)
        if (((unsigned char)s[i] & 0xc0) != 0x80) offsets[count++] = i;
    offsets[count] = len;
    if (ellipsis) width -= getTextWidthFont("…",size,font);
    size_t lo = 0, hi = count;
    while (hi > lo+1) {
        size_t mid = (lo+hi)/2;
        memcpy(out,s,offsets[mid]);
        out[offsets[mid]] = 0;
        if (getTextWidthFont(out,size,font) <= width) lo = mid;
        else hi = mid;
    }
    size_t end = offsets[lo];
    if (!ellipsis) {
        for (size_t i = lo; i > lo*2/3; --i)
            if (s[offsets[i]] == ' ') { end = offsets[i]; break; }
    }
    memcpy(out,s,end);
    strcpy(out+end,ellipsis ? "…" : "");
    return end;
}

/* Alpha goes in the low byte. Apply the same fade to both shadow passes
   and the glyph, so a fading title never leaves a dark outline behind. */
static void label(const char *s, float x, float y, float size, int font,
                  int align, float alpha) {
    uint32_t a = (uint32_t)(255.f*alpha+.5f);
    if (!a || !*s) return;
    drawTextFont(s,x,y+size*.105f,size,0x06091000u | (a*68/255),align,font);
    drawTextFont(s,x,y+size*.051f,size,0x06091000u | (a*145/255),align,font);
    drawTextFont(s,x,y,size,0xffffff00u | a,align,font);
}

static void caption(const Options *opt, const Fonts *font, const Caption *c, const char *status, float alpha) {
    const char *original = status ? status : c->original;
    if (!*original || alpha<=0) return;
    const char *other = status ? "" :
                        opt->translation && *c->translation ? c->translation :
                        opt->next_line ? c->next : "";
    const float right = 1 - opt->right*.001f, top = opt->top*.001f;
    const float width = opt->width*.001f, scale = opt->scale*.01f;
    const float size = .0235f*scale, small = .017f*scale, row = size*1.36f;
    char first[GD_FIELD+4], second[GD_FIELD+4], detail[GD_FIELD+4];
    const char *tail = original + fit(first,original,size,font->bold,width,false);
    while (*tail == ' ') ++tail;
    if (*tail) fit(second,tail,size,font->bold,width,true);
    if (*other) fit(detail,other,small,font->normal,width,true);
    const float main_height = row * (*tail ? 2 : 1);
    clipBegin(right-width-.002f,top-.003f,width+.004f,
              main_height + (*other ? small*1.5f : 0) + .01f);
    label(first,right,top,size,font->bold,2,alpha);
    if (*tail) label(second,right,top+row,size,font->bold,2,alpha);
    if (*other) label(detail,right,top+main_height,small,font->normal,2,
                      alpha*(other == c->translation ? .86f : .71f));
    clipEnd();
}

void draw_caption(const Options *opt, const Fonts *font, const Caption *c, const char *status) {
    caption(opt,font,c,status,1.f);
}

void draw_caption_alpha(const Options *opt, const Fonts *font, const Caption *c, float alpha) {
    caption(opt,font,c,NULL,alpha);
}

static float smooth(float t) {
    return t*t*(3 - 2*t);
}

void draw_track(const Fonts *font, const Caption *c, int texture, float aspect, uint64_t elapsed) {
    if (!*c->title || !elapsed || elapsed >= GD_TRACK_MS) return;
    if (!(aspect > .5f)) aspect = 16.f/9;
    const float alpha = elapsed < 540 ? smooth((float)elapsed / 540) :
                        elapsed > GD_TRACK_MS-850 ? smooth((float)(GD_TRACK_MS-elapsed)/850) : 1;
    /* Dimensions are relative to viewport height, while horizontal draw
       coordinates are fractions of viewport width. Keep the cover square. */
    const float side = .078f, top = .416f;
    const float x = .032f - .024f*(1-alpha)/aspect;
    const float left = texture >= 0 ? x + (side+.015f)/aspect : x;
    const float width = .4f/aspect < .28f ? .4f/aspect : .28f;
    const float size = .024f, small = .0175f;
    char title[GD_FIELD+4], artist[GD_FIELD+4];
    fit(title,c->title,size,font->bold,width,true);
    if (*c->artist) fit(artist,c->artist,small,font->normal,width,true);
    if (texture >= 0) drawImage(texture,x,top,side/aspect,side,alpha);
    clipBegin(left-.002f,top,width+.004f,side);
    label(title,left,top+(*c->artist ? .008f : .023f),size,font->bold,0,alpha);
    if (*c->artist) label(artist,left,top+.043f,small,font->normal,0,alpha*.86f);
    clipEnd();
}
