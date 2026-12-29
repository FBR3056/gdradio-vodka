#include "game.h"
#include "vice.h"

/* ViceHook SDK 0.34, build 1.0.2.1. All calls run on the script fiber. */
#define PLAYER_PED_ID               0x6471F11FF69D8A77ULL
#define IS_PED_IN_ANY_VEHICLE       0xE2DA35F466854298ULL
#define GET_VEHICLE_PED_IS_USING    0xE5D157829F6B52FEULL
#define GET_DRIVER_OF_VEHICLE       0x9C8175D8D69C4A3EULL
#define VI_IS_ENTITY_RADIO_ON       0x2D6C7D8A73506B74ULL
#define GET_PLAYER_RADIO_INDEX      0x3F95236C1750883BULL
#define GET_RADIO_STATION_NAME      0xFB9357464D7135EAULL
#define WORLD_UNAVAILABLE           0x80000143u /* not ready, dead, switching, faded, loading */

/* An entity is a pair of cells, not a GTA V integer handle. */
typedef struct { uint64_t a,b; } Entity;

static Entity read_entity(void) {
    uint64_t *ret = nativeCall();
    return ret ? (Entity){ret[0],ret[1]} : (Entity){0};
}
static void push_entity(Entity e) { nativePush64(e.a); nativePush64(e.b); }
static uint32_t read_word(void) {
    uint64_t *ret = nativeCall();
    return ret ? (uint32_t)ret[0] : 0;
}

bool game_supported(void) {
    return nativeExists(PLAYER_PED_ID) && nativeExists(IS_PED_IN_ANY_VEHICLE);
}


Game read_game(uint32_t state, uint32_t target, bool power_check, bool driver_check) {
    Game g = {.hidden = (state & (WORLD_UNAVAILABLE | 0xb8u)) != 0};
    if (!target || (state & WORLD_UNAVAILABLE)) return g;
    g.station = radioStationNow();
    /* Some mixers rebuild the station object. Check the native name by
       current index too, as ViceWave does, without assuming a slot number. */
    if (g.station != target && nativeExists(GET_PLAYER_RADIO_INDEX) && nativeExists(GET_RADIO_STATION_NAME)) {
        nativeInit(GET_PLAYER_RADIO_INDEX);
        uint32_t index = read_word();
        if (index < 255) {
            nativeInit(GET_RADIO_STATION_NAME);
            nativePush64(index);
            g.station = read_word();
        }
    }
    /* The phone can tune to GD Radio from a different station. */
    nativeInit(PLAYER_PED_ID);
    Entity player = read_entity();
    if (!player.a && !player.b) return g;
    nativeInit(IS_PED_IN_ANY_VEHICLE);
    push_entity(player);
    nativePush64(0); nativePush64(0); nativePush64(0);
    if (!read_word()) return g;
    g.in_car = g.driving = g.powered = true;
    if ((!power_check && !driver_check) || !nativeExists(GET_VEHICLE_PED_IS_USING)) return g;
    nativeInit(GET_VEHICLE_PED_IS_USING);
    push_entity(player); nativePush64(0);
    Entity vehicle = read_entity();
    if (!vehicle.a && !vehicle.b) return g;
    g.in_car = true;
    g.powered = true;
    if (power_check && nativeExists(VI_IS_ENTITY_RADIO_ON)) {
        nativeInit(VI_IS_ENTITY_RADIO_ON);
        push_entity(vehicle); nativePush64(0);
        g.powered = read_word() != 0;
        g.power_known = true;
    }
    if (driver_check && nativeExists(GET_DRIVER_OF_VEHICLE)) {
        nativeInit(GET_DRIVER_OF_VEHICLE);
        push_entity(vehicle);
        Entity driver = read_entity();
        g.driving = driver.a == player.a && driver.b == player.b;
    } else g.driving = true;
    return g;
}
