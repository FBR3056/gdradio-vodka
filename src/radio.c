#include "radio.h"
#include "hud.h"
#include <string.h>

/* Both endpoints use little-endian uint32 lengths. Packets use bounded UTF-8 fields,
   except for the fixed-size premultiplied BGRA cover. */
static bool valid_text(const uint8_t *p, size_t n) {
    for (size_t i=0; i<n;) {
        uint8_t c=p[i++];
        if (c < 32 || c == 127) return false;
        if (c < 128) continue;
        if (c < 194 || c > 244) return false;
        size_t extra = c < 224 ? 1 : c < 240 ? 2 : 3;
        if (n-i < extra || (c==224 && p[i]<160) || (c==237 && p[i]>=160) ||
            (c==240 && p[i]<144) || (c==244 && p[i]>=144)) return false;
        while (extra--) if ((p[i++] & 192) != 128) return false;
    }
    return true;
}
static bool number(const char *text, unsigned limit, unsigned *value) {
    if (!*text) return false;
    unsigned n=0;
    while (*text) {
        unsigned digit=(unsigned)(*text++-'0');
        if (digit>9 || n>limit/10 || n*10+digit>limit) return false;
        n=n*10+digit;
    }
    *value=n;
    return true;
}

/* P holds current page status. R acknowledges one local request and can
   include one five-row page. No file names, commands or URLs are executed. */
static bool phone_packet(Stream *s,uint64_t now) {
    if (s->size<2 || s->size>8192) return false;
    char *fields[5+4*PHONE_ROWS];
    unsigned n=0;
    uint8_t *start=s->body+1;
    for (unsigned i=1; i<=s->size; ++i) {
        if (i<s->size && s->body[i]!=9) continue;
        uint8_t *stop=s->body+i;
        if (n>=5+4*PHONE_ROWS || stop-start>=GD_FIELD || !valid_text(start,(size_t)(stop-start))) return false;
        *stop=0;
        fields[n++]=(char *)start;
        start=stop+1;
    }
    PhoneData *d=&s->phone;
    if (s->body[0]=='P') {
        if (n!=8 || !number(fields[0],2,&d->state) ||
            !number(fields[1],604800,&d->position) || !number(fields[2],604800,&d->duration) ||
            !number(fields[3],100,&d->volume) || !number(fields[4],4,&d->mode) ||
            !number(fields[5],1,&d->favorite) || strlen(fields[6])>30 ||
            fields[6][strspn(fields[6],"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_:.~-")] ||
            !number(fields[7],604800,&d->resume_at)) return false;
        strcpy(d->token,fields[6]);
        d->seen=now;
        return true;
    }
    if (n<5 || (n-5)%4 || !number(fields[0],999999999,&d->sequence) || !d->sequence ||
        !number(fields[1],2,&d->result) || !number(fields[3],1000000,&d->total) ||
        !number(fields[4],1000000,&d->offset)) return false;
    d->count=(n-5)/4;
    if (d->offset+d->count>d->total) return false;
    strcpy(d->error,fields[2]);
    for (unsigned i=0;i<d->count;i++) {
        PhoneRow *item=&d->rows[i];
        char **f=fields+5+4*i;
        unsigned active;
        if (!*f[0] || strlen(f[0])>=PHONE_KEY || !number(f[1],1,&active)) return false;
        strcpy(item->key,f[0]);
        item->active=active!=0;
        strcpy(item->title,f[2]);
        strcpy(item->artist,f[3]);
    }
    return true;
}

static bool packet(Stream *s, uint64_t now) {
    const uint8_t *p=s->body, *end=p+s->size;
    if (p[0]=='P' || p[0]=='R') return phone_packet(s,now);
    if (p[0]=='A') {
        if (s->size!=sizeof s->body) return false;
        uint32_t id;
        memcpy(&id,p+1,4);
        if (id && id == s->line.serial) {
            memcpy(s->cover,p+5,sizeof s->cover);
            s->has_cover = s->changed = true;
        }
        return true;
    }
    if (s->size<10 || s->size>10+5*GD_FIELD || p[0]!='T' || p[5]>3) return false;
    Caption c={.updated=now,.playing=(p[5]&1)!=0,.wktt=(p[5]&2)!=0};
    memcpy(&c.serial,p+1,4);
    p+=6;
    char *fields[]={c.title,c.artist,c.original,c.translation,c.next};
    for (int i=0;i<5;i++) {
        const uint8_t *stop=i==4 ? end : memchr(p,'\t',(size_t)(end-p));
        if (!stop || stop-p>=GD_FIELD || !valid_text(p,(size_t)(stop-p))) return false;
        memcpy(fields[i],p,(size_t)(stop-p));
        if (i<4) p=stop+1;
    }
    if (c.serial!=s->line.serial) {
        s->has_cover=s->changed=false;
        s->phone.token[0]=0;
        s->phone.favorite=0;
    }
    s->line=c;
    return true;
}
bool receive_bytes(Stream *s, const uint8_t *p, size_t n, uint64_t now) {
    while (n) {
        if (s->offset<4) {
            ((uint8_t *)&s->size)[s->offset++]=*p++; n--;
            if (s->offset==4 && (!s->size || s->size>sizeof s->body)) return false;
            continue;
        }
        size_t take=s->size-(s->offset-4);
        if (take>n) take=n;
        memcpy(s->body+(s->offset-4),p,take);
        p+=take; n-=take; s->offset+=(uint32_t)take;
        if (s->offset==s->size+4) {
            if (!packet(s,now)) return false;
            s->offset=0;
        }
    }
    return true;
}

/* Visibility changes never issue playback commands. ViceWave controls vehicle audio. */
Action radio_tick(Controller *ctl,const Options *opt,Game g,const Caption *c,uint64_t now) {
    Action a={0};
    if (g.station!=(c->wktt ? WKTT_STATION : VICEWAVE_STATION) || !g.in_car || !g.powered || !g.driving) {
        *ctl=(Controller){0};
        return a;
    }
    if (g.hidden) return a;
    if (!c->updated || now-c->updated>(uint64_t)opt->timeout*1000u) {
        if (!ctl->disconnected) ctl->hint_end=now+3800;
        ctl->disconnected=true;
        ctl->serial=0;
        a.hint=opt->hints && now<ctl->hint_end;
        return a;
    }
    ctl->disconnected=false;
    a.active=true;
    if (!c->playing || !c->serial) return a;
    if (ctl->serial!=c->serial && c->title[0]) {
        ctl->serial=c->serial;
        ctl->track_at=now;
    }
    a.track=ctl->serial==c->serial && now-ctl->track_at<GD_TRACK_MS;
    a.show=c->original[0]!=0;
    return a;
}
