#ifndef GD_GAME_H
#define GD_GAME_H
#include "radio.h"
Game read_game(uint32_t state, uint32_t target, bool power_check, bool driver_check);
bool game_supported(void);
#endif
