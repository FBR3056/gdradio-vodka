/* Reuse the native HUD recorder with an original, silent lyric fixture. */
#define main capture_main
#include "../tests/test_hud.c"
#undef main
#include "lyrics.h"

int main(void) {
    setlocale(LC_ALL,"C.UTF-8");
    Fonts fonts={0,1};
    Options opts=GD_DEFAULTS;
    LyricFade fade={0};
    const Caption lines[]={
        {.serial=1,.playing=true,.original="落日把海面铺成了路",.translation="The sun lays a road across the sea"},
        {.serial=1,.playing=true,.original="风把车窗推开了一寸",.translation="The breeze cracks the window open"},
        {.serial=1,.playing=true,.original="一整片夏天涌进来",.translation="All of summer rushes in"}
    };
    recording=1;
    for (int i=0; i<480; i++) {
        uint64_t ms=(i*1000+30)/60;
        const Caption *target=ms<400 ? NULL : ms<2500 ? lines : ms<4700 ? lines+1 :
                              ms<5200 ? NULL : ms<7400 ? lines+2 : NULL;
        float alpha=lyric_tick(&fade,target,ms);
        assert(alpha>=0 && alpha<=1);
        frame=(Frame){0};
        if (alpha>0) draw_caption_alpha(&opts,&fonts,&fade.line,alpha);
        assert(!clipping);
        puts("<!--frame-->");
    }
    return 0;
}
