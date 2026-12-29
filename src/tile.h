#ifndef GD_TILE_H
#define GD_TILE_H
#include <stdint.h>
#include <wchar.h>

/* Begin returns 0 while the one-time PNG and store reads run. Call poll
   from the script thread. A zero key means use the radio tile instead. */
uint64_t tile_begin(const wchar_t *app_png);
uint64_t tile_poll(void);
void tile_end(void);
#endif
