#ifndef GD_LYRICS_H
#define GD_LYRICS_H
#include "radio.h"

/* One retained line per surface, no queue of stale cues after a seek. */
typedef struct {
    Caption line;
    uint64_t since;
    float from;
    unsigned duration;
    bool leaving;
} LyricFade;

void lyric_reset(LyricFade *fade);
/* Supply the latest desired line each frame. NULL fades to silence.
   Draw fade->line at the returned opacity, never the incoming line directly. */
float lyric_tick(LyricFade *fade, const Caption *target, uint64_t now);
#endif
