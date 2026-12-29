#ifndef GD_PIPE_H
#define GD_PIPE_H
#include "radio.h"
Stream *poll_gd(uint64_t now);
void close_gd(void);
bool gd_linked(void);
bool send_gd(const char *command);
#endif
