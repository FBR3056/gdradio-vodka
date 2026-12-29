#include "lyrics.h"
#include <string.h>

enum { FADE_IN_MS=160, REPLACE_MS=100, FADE_OUT_MS=200 };

void lyric_reset(LyricFade *f) {
    f->line.original[0]=0;
    f->duration=0;
}

static float opacity(const LyricFade *f, uint64_t now) {
    float t=(float)(now-f->since)/f->duration;
    if (t>=1) return f->leaving ? 0 : 1;
    float ease=t*t*(3-2*t);
    return f->from + ((f->leaving ? 0.f : 1.f)-f->from)*ease;
}

static void begin(LyricFade *f, uint64_t now, float alpha, bool leaving, unsigned ms) {
    f->since=now;
    f->from=alpha;
    f->leaving=leaving;
    f->duration=ms;
}

float lyric_tick(LyricFade *f, const Caption *target, uint64_t now) {
    /* A new track takes ownership of the title and art immediately. Never
       show the old track's words beneath that new identity. */
    if (target && target->serial && target->serial!=f->line.serial) lyric_reset(f);
    if (target && (!target->playing || !*target->original)) target=NULL;
    if (!f->duration) {
        if (!target) return 0;
        f->line=*target;
        begin(f,now,0,false,FADE_IN_MS);
        return 0;
    }
    float alpha=opacity(f,now);
    if (target && !strcmp(f->line.original,target->original)) {
        /* Heartbeats and late translation updates do not restart the fade.
           A brief pause can reverse an unfinished fade at its current level. */
        if (f->leaving) begin(f,now,alpha,false,FADE_IN_MS);
        if (f->line.updated!=target->updated || strcmp(f->line.translation,target->translation) ||
            strcmp(f->line.next,target->next)) f->line=*target;
        return alpha;
    }
    if (!f->leaving) begin(f,now,alpha,true,target ? REPLACE_MS : FADE_OUT_MS);
    if (alpha>0) return alpha;

    /* Carry excess frame time into the new line, avoiding a blank frame on
       slow displays. Only one string is ever drawn at a given position. */
    uint64_t boundary=f->since+f->duration;
    lyric_reset(f);
    if (!target) return 0;
    f->line=*target;
    begin(f,boundary<now ? boundary : now,0,false,FADE_IN_MS);
    return opacity(f,now);
}
