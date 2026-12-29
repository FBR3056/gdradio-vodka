#ifndef GD_PHONE_H
#define GD_PHONE_H
#include "vice.h"
#include "phone_view.h"
void phone_start(HMODULE module,const char *name,const char *station,int icon);
void phone_stop(void);
bool phone_tick(Stream *stream, Game game, const Fonts *fonts, int picture, uint64_t now);
#endif
