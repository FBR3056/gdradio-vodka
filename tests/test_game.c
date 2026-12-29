#include "game.h"
#include "vice.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

/* Reproduce the SDK's two-cell ABI and verify native arguments. */
static uint64_t fn, args[6], result[2];
static unsigned argc;
static uint32_t selected = VICEWAVE_STATION;
static int in_car = 1, driver = 1, power = 1, use_index = 0;
void nativeInit(uint64_t id) { argc = 0; fn = id; }
void nativePush64(uint64_t cell) { assert(argc < 6); args[argc++] = cell; }
BOOL nativeExists(uint64_t id) { return id != 0; }
uint32_t radioStationNow(void) { return use_index ? 0 : selected; }
uint64_t *nativeCall(void) {
    result[0] = result[1] = 0;
    switch (fn) {
    case 0x6471F11FF69D8A77ULL:
        assert(!argc); result[0] = 97; result[1] = 43; break;
    case 0xE2DA35F466854298ULL:
        assert(argc == 5 && args[0]==97 && args[1]==43 && !args[2] && !args[3] && !args[4]);
        result[0] = in_car; break;
    case 0xE5D157829F6B52FEULL:
        assert(argc == 3 && args[0]==97 && args[1]==43 && !args[2]);
        result[0] = 72; result[1] = 82; break;
    case 0x9C8175D8D69C4A3EULL:
        assert(argc == 2 && args[0]==72 && args[1]==82);
        result[0] = 97; result[1] = driver ? 43 : 500; break;
    case 0x2D6C7D8A73506B74ULL:
        assert(argc == 3 && args[0]==72 && args[1]==82 && !args[2]);
        result[0] = power; break;
    case 0xAF1FE2180E9DF134ULL:
        assert(!argc); result[0] = 22; break;
    case 0x3F95236C1750883BULL:
        assert(!argc); result[0] = 21; break;
    case 0xFB9357464D7135EAULL:
        assert(argc == 1 && args[0] == 21); result[0] = selected; break;
    default: assert(!"Unexpected native");
    }
    return result;
}

#ifndef GD_TEST_HOST
static Controller ctl;
static Options opt=GD_DEFAULTS;
static uint64_t now=100;
static Caption c={.playing=true,.title="Title",.serial=1,.original="测试",.updated=100};
static Action tick(uint32_t state) {
    return radio_tick(&ctl,&opt,read_game(state,c.wktt ? WKTT_STATION : VICEWAVE_STATION,opt.check_power,opt.driver_only),&c,now);
}
int main(void) {
    assert(game_supported());
    assert(tick(0).show && tick(0).track);
    use_index=1;
    assert(tick(0).show && tick(1024).show);
    assert(!tick(128).show && !tick(32).show && !tick(0x80000000).show);
    driver=0;
    assert(tick(0).show);
    opt.driver_only=true;
    assert(!tick(0).show);
    driver=1; power=0; opt.check_power=1;
    assert(!tick(0).show);
    power=1; in_car=0;
    assert(!tick(0).show && !tick(0).track);
    in_car=1; selected=1;
    assert(!tick(0).show);
    selected=VICEWAVE_STATION;
    assert(tick(0).track);
    selected=WKTT_STATION;
    assert(!tick(0).show);
    c.wktt=true;
    assert(tick(0).show);
    selected=VICEWAVE_STATION;
    c.wktt=false;
    assert(tick(0).track);
    now+=6001;
    c.updated=now;
    strcpy(c.original,"different");
    assert(tick(0).show && !tick(0).track);
    c.playing=false;
    assert(!tick(0).show);
    c.playing=true;
    assert(!tick(0).track);
    c.serial++;
    c.original[0]=0;
    assert(!tick(0).show && tick(0).track);
    now+=5001;
    assert(tick(0).hint && !tick(0).show);
    now+=4000;
    assert(!tick(0).hint);
    puts("PASS selection, passenger, pause, car exit, no captions, fade, track switch, heartbeat");
}
#endif
