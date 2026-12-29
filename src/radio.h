#ifndef GD_RADIO_H
#define GD_RADIO_H
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#define GD_FIELD 512
#define VICEWAVE_STATION 0x9b607172u /* joaat("radio_vicewave") */
#define WKTT_STATION 0x8aa15692u
#define GD_SIDE 160
#define GD_PIXELS (GD_SIDE*GD_SIDE)
typedef struct {
    char title[GD_FIELD], artist[GD_FIELD], original[GD_FIELD], translation[GD_FIELD], next[GD_FIELD];
    bool playing, wktt;
    uint32_t serial;
    uint64_t updated;
} Caption;
typedef struct {
    bool driver_only, translation, next_line, hints;
    int check_power, right, top, width, scale, timeout;
} Options;
#define GD_DEFAULTS { false, true, true, true, 0, 32, 427, 220, 100, 5 }
typedef struct {
    bool driving, in_car, powered, hidden, power_known;
    uint32_t station;
} Game;
typedef struct {
    uint32_t serial;
    uint64_t track_at, hint_end;
    bool disconnected;
} Controller;
#define PHONE_ROWS 5
#define PHONE_KEY 32
typedef struct {
    char title[GD_FIELD], artist[GD_FIELD], key[PHONE_KEY];
    bool active;
} PhoneRow;

typedef struct {
    unsigned state, position, duration, volume, mode, favorite, resume_at;
    char token[PHONE_KEY];
    uint64_t seen;
    unsigned sequence, result, offset, total, count;
    char error[GD_FIELD];
    PhoneRow rows[PHONE_ROWS];
} PhoneData;

typedef struct {
    PhoneData phone;
    uint32_t size, offset;
    uint8_t body[5 + GD_PIXELS*4];
    Caption line;
    uint32_t cover[GD_PIXELS];
    bool has_cover, changed;
} Stream;
typedef struct { bool show, track, hint, active; } Action;
bool receive_bytes(Stream *s, const uint8_t *p, size_t n, uint64_t now);
Action radio_tick(Controller *ctl, const Options *opt, Game game, const Caption *line, uint64_t now);
#endif
