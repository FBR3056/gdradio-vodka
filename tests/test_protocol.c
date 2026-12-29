#include "radio.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static bool packet(Stream *s,const char *body) {
    uint32_t len=(uint32_t)strlen(body);
    /* Exercise a split length header and one-byte reads, including CJK. */
    for (int i=0;i<4;i++) {
        unsigned char byte=(unsigned char)(len>>(8*i));
        if (!receive_bytes(s,&byte,1,9900)) return false;
    }
    for (uint32_t i=0;i<len;i++) {
        if (!receive_bytes(s,(const uint8_t *)body+i,1,9900)) return false;
    }
    return s->offset==0;
}

static void check_phone(Stream *s) {
    const PhoneData *p=&s->phone;
    assert(p->seen==9800 && p->state==1 && p->volume==82);
    assert(p->position==72 && p->duration==205);
    assert(p->sequence==13 && p->result==1 && !p->error[0]);
    assert(p->total==11 && p->offset==5 && p->count==PHONE_ROWS);
    assert(!strcmp(p->rows[0].key,"sheet-5") && p->rows[0].active);
    assert(!strcmp(p->rows[0].title,"标题 5"));
    assert(!strcmp(p->rows[4].artist,"演 唱 9") && !p->rows[4].active);
    assert(p->mode==2 && p->favorite && !strcmp(p->token,"z9.a") && !p->resume_at);
    assert(packet(s,"P1\t0\t0\t77\t3\t0\t\t123"));
    assert(p->mode==3 && !p->favorite && !*p->token && p->resume_at==123);
    assert(packet(s,"P2\t0\t0\t0\t0\t0\t\t0"));
    assert(p->seen==9900 && p->state==2 && p->volume==0 && p->count==PHONE_ROWS);
    assert(packet(s,"R14\t2\t\t0\t0"));
    assert(p->sequence==14 && p->result==2 && !p->count && !p->total && !p->offset);
    assert(packet(s,"R15\t0\t列表有变\t0\t0"));
    assert(p->sequence==15 && !p->result && !strcmp(p->error,"列表有变"));
    assert(packet(s,"P0\t0\t0\t100\t0\t0\t\t0") && p->state==0 && p->volume==100);
    assert(!strcmp(p->error,"列表有变") && s->line.updated==9800 && s->has_cover);
    const char *invalid[]={
        "P","P3\t0\t0\t0","P1\t-1\t20\t25","P1\t0\t604801\t0",
        "P1\t0\t0\t101","P1\t0\t0\t","P1\t0\t0\t0\t0",
        "P1\t0\t0\t99\t5\t0\t\t0","P1\t0\t0\t99\t1\t2\t\t0",
        "P1\t0\t0\t99\t3\t1\ta/b\t0","P1\t0\t0\t99\t3\t1\t\t604801",
        "P1\t0\t0\t99\t3\t1\t\t0\t0","P1\t0\t0\t99\t3\t1\t0123456789012345678901234567890\t0",
        "R0\t0\t\t0\t0","R1000000000\t1\t\t0\t0","R1\t3\t\t0\t0",
        "R1\t1\t\t1\t0\tkey","R1\t1\t\t1\t1\tkey\t0\ta\tb",
        "R1\t1\t\t1\t0\t\t1\ta\tb","R1\t1\t\t1\t0\tkey\t2\ta\tb",
        "R1\t1\t\t1\t0\t01234567890123456789012345678901\t0\ta\tb",
        "R1\t1\t\t6\t0\ta\t0\t\t\tb\t0\t\t\tc\t0\t\t\td\t0\t\t\te\t0\t\t\tf\t0\t\t",
        "R1\t0\terror\n\t0\t0","R1\t0\t\xed\xa0\x80\t0\t0",
        "R1\t1\t\t1\t0\tkey\t0\t\xf0\x9f\x8e\t"
    };
    for (size_t i=0;i<sizeof invalid/sizeof invalid[0];i++) {
        memset(s,0,sizeof *s);
        assert(!packet(s,invalid[i]));
    }
}

int main(void) {
    static uint8_t wire[160000];
    static Stream s;
    size_t n=fread(wire,1,sizeof wire,stdin);
    assert(n>102405);
    for (size_t i=0;i<n;) {
        size_t take=(i%199)+1;
        if (take>n-i) take=n-i;
        assert(receive_bytes(&s,wire+i,take,9800));
        i+=take;
    }
    assert(s.offset==0 && s.line.playing && s.line.updated==9800 && s.has_cover && s.changed);
    assert(!strcmp(s.line.title,"测试标题") && !strcmp(s.line.artist,"测试 人"));
    assert(!strcmp(s.line.original,"字幕一") && !strcmp(s.line.translation,"字幕二"));
    assert(!strcmp(s.line.next,"next") && s.cover[GD_PIXELS-1]==0x33333333);
    check_phone(&s);
    memset(&s,0,sizeof s);
    assert(!receive_bytes(&s,(const uint8_t *)"\xff\xff\xff\xff",4,9800));
    memset(&s,0,sizeof s);
    wire[10]=0xc0;
    assert(!receive_bytes(&s,wire,n,9800));
    memset(&s,0,sizeof s);
    assert(!receive_bytes(&s,(const uint8_t *)"\0\0\0\0",4,9800));
    puts("PASS v4 text, cover, phone status and pages, partial frames, invalid sizes and UTF-8");
}
