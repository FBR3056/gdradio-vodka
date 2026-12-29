#ifndef GD_HUD_H
#define GD_HUD_H
#include "radio.h"
typedef struct { int normal, bold; } Fonts;
void draw_caption(const Options *opt, const Fonts *font, const Caption *line, const char *status);
void draw_caption_alpha(const Options *opt, const Fonts *font, const Caption *line, float alpha);
#define GD_TRACK_MS 6000u
/* A negative texture disables the cover. Zero is a valid ViceHook image. */
void draw_track(const Fonts *font, const Caption *line, int texture, float aspect, uint64_t elapsed);
#endif
