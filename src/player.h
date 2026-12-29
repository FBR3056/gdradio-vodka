#ifndef GD_PLAYER_H
#define GD_PLAYER_H
#include "vice.h"
#include <stdbool.h>
void player_begin(HMODULE mod, uint64_t now);
void player_tick(bool linked, uint64_t now, bool retry);
void player_stop(void);
#endif
