#ifndef GD_PHONE_VIEW_H
#define GD_PHONE_VIEW_H
#include "hud.h"

#define PHONE_QUERY 121

typedef enum {
    NOW_PLAYING, LIBRARY, BROWSE, SEARCH
} PhoneScreen;
typedef enum {
    QUEUE, HISTORY, FAVORITES, PLAYLISTS, SONGS, RESULTS
} BrowseKind;

typedef struct {
    PhoneScreen screen;
    BrowseKind kind;
    int row, column;
    bool connected, ready, tuned, pad, loading;
    bool favorite, resumable;
    unsigned mode, resume_at;
    unsigned position, duration, volume, offset, total, count;
    const char *app_name;
    int app_icon;
    const char *lyric;
    float lyric_alpha;
    char query[PHONE_QUERY], heading[GD_FIELD], message[GD_FIELD], toast[GD_FIELD];
    PhoneRow items[PHONE_ROWS];
} PhoneView;

#define PHONE_KEYS "ABCDEFGHIJ" "KLMNOPQRST" "UVWXYZ0123" "456789-.'+"

void draw_phone(const PhoneView *v, const Caption *song, const Fonts *fonts, int texture);
#endif
