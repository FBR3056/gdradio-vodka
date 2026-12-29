#include "lyrics.h"
#include <assert.h>
#include <string.h>
#include <stdio.h>

int main(void) {
    LyricFade f={0};
    Caption a={.original="晨光",.translation="Morning",.playing=true,.serial=1};
    Caption b={.original="沿岸",.playing=true,.serial=1};
    Caption c={.original="前路",.playing=true,.serial=1};
    assert(lyric_tick(&f,NULL,0)==0);
    assert(lyric_tick(&f,&a,1)==0);
    assert(lyric_tick(&f,&a,81)==.5f);
    assert(lyric_tick(&f,&a,161)==1);
    strcpy(a.next,"沿岸");
    a.updated=500;
    assert(lyric_tick(&f,&a,500)==1 && !strcmp(f.line.next,a.next));
    assert(lyric_tick(&f,&b,1000)==1 && !strcmp(f.line.original,a.original));
    assert(lyric_tick(&f,&b,1050)==.5f && !strcmp(f.line.translation,"Morning"));
    /* Seek in the middle of the outgoing transition: latest cue wins. */
    assert(lyric_tick(&f,&c,1110)>0 && !strcmp(f.line.original,c.original));
    assert(lyric_tick(&f,&c,1180)==.5f && !f.line.translation[0]);
    assert(lyric_tick(&f,&c,1260)==1);
    c.playing=false;
    assert(lyric_tick(&f,&c,1300)==1 && lyric_tick(&f,&c,1400)==.5f);
    c.playing=true;
    assert(lyric_tick(&f,&c,1400)==.5f && lyric_tick(&f,&c,1480)==.75f);
    assert(lyric_tick(&f,&c,1560)==1);
    assert(lyric_tick(&f,NULL,1700)==1 && lyric_tick(&f,NULL,1800)==.5f);
    assert(lyric_tick(&f,NULL,1900)==0 && !*f.line.original);
    assert(lyric_tick(&f,&a,2000)==0 && lyric_tick(&f,&a,2160)==1);
    b.serial=2;
    assert(lyric_tick(&f,&b,2200)==0 && !strcmp(f.line.original,b.original));
    assert(lyric_tick(&f,&b,2360)==1);
    c.serial=3;
    c.original[0]=0;
    assert(lyric_tick(&f,&c,2400)==0 && !*f.line.original);
    /* Multiple frame rates, including missed frames and long uptimes. */
    for (uint64_t step=4;step<=50;step+=2) {
        lyric_reset(&f);
        uint64_t start=UINT64_C(0x180000000);
        float last=0;
        for (uint64_t ms=0;ms<=240;ms+=step) {
            float v=lyric_tick(&f,&a,start+ms);
            assert(v>=last && v<=1);
            last=v;
        }
        assert(last==1);
        for (uint64_t ms=0;ms<=280;ms+=step) {
            float v=lyric_tick(&f,NULL,start+250+ms);
            assert(v<=last && v>=0);
            last=v;
        }
        assert(last==0 && !*f.line.original);
    }
    puts("PASS lyric fades, seeks, gaps, pause/resume, late translations, track reset and frame pacing");
}
