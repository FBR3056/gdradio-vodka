/* Independent phone icon for 1.0.2.1. Read the index of the existing
   UI store and submit our pixels to ViceHook's public textureSwapAdd API.
   The unused triangles test picture, RDS5 description and Gfx10 layout
   are documented by ACDevkit/Kerosene (v0.15.0-alpha, keroradio.cpp and
   ttpf.cpp) and Ahmet Dedeler's bcpack-rs. See third-party/Kerosene-LICENSE.txt.
   KERO Radio uses these triangles too, so yield the picture to Kerosene.
   No game file is written. No installation of a texture loader is needed. */
#define COBJMACROS
#include "vice.h"
#include "tile.h"
#include <wincodec.h>
#include <stdbool.h>
#include <stdlib.h>
#include <string.h>

#define APP_PICTURE UINT64_C(0xDFD63CE6E25FE092)
#define PATH_CAP 32768
#define PIXELS 256
#define BLOCK_COUNT (64 * 64 + 32 * 32)
#define ICON_BYTES (BLOCK_COUNT * 8u)
#define MAX_PIECES 10 /* one per 4 KiB page */
#define STORE L"\\data\\ttdb\\ui\\ttdb_ui.ttpf"

typedef int (*AddSwap)(const char *,uint64_t,uint32_t,uint32_t,const void *);
typedef BOOL (*RemoveSwap)(int);
typedef struct {
    uint64_t at;
    unsigned stored, padding, start, length;
} Piece;

static struct {
    wchar_t png[PATH_CAP];
    HANDLE worker;
    volatile LONG stop;
    uint64_t pixels[BLOCK_COUNT];
    Piece pieces[MAX_PIECES];
    unsigned count;
    AddSwap add;
    RemoveSwap remove;
    int handles[MAX_PIECES*2];
    unsigned registered;
} tile;

static bool stopped(void) {
    return InterlockedCompareExchange(&tile.stop,0,0)!=0;
}
static bool occupied(void) {
    return GetModuleHandleW(L"Kerosene.asi") || GetModuleHandleW(L"Kerosene.dll");
}
static HANDLE open_file(const wchar_t *name) {
    return CreateFileW(name,GENERIC_READ,FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE,
                       NULL,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,NULL);
}
static bool read_at(HANDLE file,uint64_t at,void *out,DWORD length) {
    LARGE_INTEGER pos;
    pos.QuadPart=(LONGLONG)at;
    DWORD bytes;
    return !stopped() && SetFilePointerEx(file,pos,NULL,FILE_BEGIN) &&
        ReadFile(file,out,length,&bytes,NULL) && bytes==length;
}

/* The worker owns the following path buffers. Only try local absolute
   paths. The game may be launched from its root or a launcher folder. */
static wchar_t dir[PATH_CAP], candidate[PATH_CAP];
static bool mod_present(void) {
    wcscpy(dir,tile.png);
    for (int i=0;i<2;i++) {
        wchar_t *slash=wcsrchr(dir,L'\\');
        if (!slash) return true;
        *slash=0;
    }
    if (wcslen(dir)>PATH_CAP-18) return true;
    wcscat(dir,L"\\Kerosene.asi");
    return GetFileAttributesW(dir)!=INVALID_FILE_ATTRIBUTES;
}

/* A shared logo already has a native tile supplied by ViceWave. In the
   default installation this avoids opening the game's UI store at all. */
static bool same_logo(void) {
    wcscpy(candidate,tile.png);
    wchar_t *slash=wcsrchr(candidate,L'\\');
    if (!slash || slash-candidate>PATH_CAP-12) return false;
    wcscpy(slash+1,L"logo.png");
    HANDLE app=open_file(tile.png), station=open_file(candidate);
    LARGE_INTEGER a,b;
    bool same=app!=INVALID_HANDLE_VALUE && station!=INVALID_HANDLE_VALUE &&
        GetFileSizeEx(app,&a) && GetFileSizeEx(station,&b) &&
        a.QuadPart==b.QuadPart && a.QuadPart>0 && a.QuadPart<=1024*1024;
    uint8_t x[4096],y[4096];
    for (DWORD pos=0;same && pos<a.LowPart;pos+=sizeof x) {
        DWORD len=a.LowPart-pos;
        if (len>sizeof x) len=sizeof x;
        same=read_at(app,pos,x,len) && read_at(station,pos,y,len) && !memcmp(x,y,len);
    }
    if (app!=INVALID_HANDLE_VALUE) CloseHandle(app);
    if (station!=INVALID_HANDLE_VALUE) CloseHandle(station);
    return same;
}

static bool vodka_folder(void) {
    DWORD n=GetEnvironmentVariableW(L"APPDATA",dir,PATH_CAP);
    if (!n || n>=PATH_CAP-48) return false;
    wcscat(dir,L"\\app.skuza.vodka\\launcher-config.json");
    HANDLE f=open_file(dir);
    if (f==INVALID_HANDLE_VALUE) return false;
    char json[65537];
    DWORD len=0;
    BOOL read=ReadFile(f,json,sizeof(json)-1,&len,NULL);
    CloseHandle(f);
    if (!read) return false;
    json[len]=0;
    /* VODKA writes gameDir as a JSON string. Ignore unfamiliar escapes. */
    char *p=strstr(json,"\"gameDir\"");
    if (!p || !(p=strchr(p+9,':'))) return false;
    p+=1+strspn(p+1," \r\n\t");
    if (*p++!='"') return false;
    char *start=p,*out=p;
    while (*p && *p!='"') {
        if (*p=='\\' && (*++p!='\\' && *p!='/')) return false;
        *out++=*p=='/' ? '\\' : *p;
        ++p;
    }
    if (*p!='"' || start==out) return false;
    *out=0;
    return MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,start,-1,dir,PATH_CAP)>0;
}

static HANDLE find_store(void) {
    for (int source=0;source<4 && !stopped();source++) {
        DWORD n;
        if (source==0) {
            if (!vodka_folder()) continue;
        } else if (source==1) {
            n=GetCurrentDirectoryW(PATH_CAP,dir);
            if (!n || n>=PATH_CAP) continue;
        } else {
            if (source==2) {
                n=GetModuleFileNameW(NULL,dir,PATH_CAP);
                if (!n || n>=PATH_CAP) continue;
            } else wcscpy(dir,tile.png);
            wchar_t *slash=wcsrchr(dir,L'\\');
            if (!slash) continue;
            *slash=0;
        }
        if (wcslen(dir)<3 || dir[1]!=':' || dir[2]!='\\') continue;
        wchar_t drive[4]={dir[0],':','\\',0};
        if (GetDriveTypeW(drive)==DRIVE_REMOTE) continue;
        for (int up=0;up<5 && !stopped();up++) {
            size_t len=wcslen(dir);
            if (len && dir[len-1]=='\\') dir[--len]=0;
            if (len<2 || len>=PATH_CAP-36) break;
            wcscpy(candidate,dir);
            wcscat(candidate,STORE);
            HANDLE f=open_file(candidate);
            if (f!=INVALID_HANDLE_VALUE) return f;
            wchar_t *slash=wcsrchr(dir,L'\\');
            if (!slash) break;
            *slash=0;
        }
    }
    return INVALID_HANDLE_VALUE;
}

/* Restrict the accepted layout to one 256² BC1 image and one 128² mip
   occupying exactly ten whole pages. Never override a neighbouring asset.
   File offsets come from the local store, not from the chosen icon. */
static uint64_t page(const uint32_t *entry) {
    return ((uint64_t)(entry[0]>>30)|((uint64_t)(entry[1]&0xfffff)<<2))<<12;
}
static bool locate(HANDLE f) {
    uint32_t header[6],index[4];
    LARGE_INTEGER length;
    if (!GetFileSizeEx(f,&length) || length.QuadPart<40 ||
        !read_at(f,0,header,sizeof header) || memcmp(header,"RDS5",4)) return false;
    uint64_t end=(uint64_t)length.QuadPart, table=(uint64_t)header[4]<<8;
    unsigned rows=header[1];
    if (rows<2 || rows>262144 || 24+rows*8>table || table+16>end ||
        !read_at(f,table,index,sizeof index) || memcmp(index,"ETPF",4)) return false;
    unsigned count=index[2];
    if (!count || count>262144 || table+16+24*count>end) return false;
    uint64_t *keys=malloc(8*count);
    if (!keys) return false;
    unsigned i=0;
    bool found=read_at(f,table+16+16*count,keys,8*count);
    if (found) while (i<count && keys[i]!=APP_PICTURE) i++;
    free(keys);
    uint32_t desc[4];
    if (!found || i==count || !read_at(f,table+16+i*16,desc,sizeof desc)) return false;
    unsigned flags=desc[1],mode=(flags>>24)&15,format=(flags>>3)&1023;
    if ((desc[0]&0x0fffffff)!=0x003fc0ff || (desc[0]>>28)+(flags&7)!=2 ||
        ((flags>>21)&3)!=1 || ((flags>>10)&2047) || mode<1 || mode>3 ||
        format<70 || format>72) return false;
    uint64_t start=(uint64_t)(desc[2]&0x1fffff)<<12;
    uint32_t *entries=malloc(8*rows);
    if (!entries) return false;
    unsigned filled=0;
    if (read_at(f,24,entries,8*rows)) {
        for (i=0;i+1<rows && filled<ICON_BYTES && tile.count<MAX_PIECES;i++) {
            const uint32_t *e=entries+2*i;
            uint64_t first=page(e),last=page(e+2);
            if (last<=start) continue;
            uint64_t at=(uint64_t)(e[0]&0x3ffffff)<<8;
            uint64_t next=(uint64_t)(e[2]&0x3ffffff)<<8;
            unsigned pad=e[1]>>20, codec=(e[0]>>24)&60;
            if (first!=start+filled || last<=first || last>start+ICON_BYTES ||
                at<24+8*rows || next<=at+pad || next>end || next-at>ICON_BYTES+4096 ||
                (at<table+16+24*count && next>table) ||
                !(codec==0 || codec==0x20) || (!codec && next-at-pad<last-first)) break;
            tile.pieces[tile.count++]=(Piece){at,(unsigned)(next-at),pad,filled,(unsigned)(last-first)};
            filled+=(unsigned)(last-first);
        }
    }
    free(entries);
    return filled==ICON_BYTES;
}

/* WIC decodes only the normalised single-frame PNG installed by GDStudio.
   Each level is scaled directly from the original. */
static unsigned distance_rgb(const uint8_t *a,const uint8_t *b) {
    int r=a[0]-b[0],g=a[1]-b[1],bl=a[2]-b[2];
    return (unsigned)(r*r+2*g*g+bl*bl);
}
static unsigned rgb565(const uint8_t *p) {
    return ((p[0]>>3)<<11)|((p[1]>>2)<<5)|(p[2]>>3);
}
static uint64_t encode_bc1(const uint8_t *p,unsigned stride) {
    const uint8_t *opaque[16];
    unsigned n=0;
    for (unsigned i=0;i<16;i++) {
        const uint8_t *q=p+(i/4)*stride+(i%4)*4;
        if (q[3]>=128) opaque[n++]=q;
    }
    if (!n) return UINT64_C(0xffffffff00000000);
    unsigned lo=rgb565(opaque[0]),hi=lo,max=0;
    for (unsigned i=0;i<n;i++) for (unsigned j=0;j<i;j++) {
        unsigned d=distance_rgb(opaque[i],opaque[j]);
        if (d>max) { lo=rgb565(opaque[i]); hi=rgb565(opaque[j]); max=d; }
    }
    /* In BC1, index three is the transparent colour for ascending endpoints. */
    if ((n==16 && lo<hi) || (n<16 && lo>hi)) { unsigned temp=hi; hi=lo; lo=temp; }
    unsigned colors=lo>hi ? 4 : 3;
    uint8_t palette[4][3]={{0}};
    for (int i=0;i<2;i++) {
        unsigned v=i ? hi : lo;
        palette[i][0]=(uint8_t)((v>>11)*255/31);
        palette[i][1]=(uint8_t)(((v>>5)&63)*255/63);
        palette[i][2]=(uint8_t)((v&31)*255/31);
    }
    for (unsigned c=0;c<3;c++) {
        unsigned a=palette[0][c],b=palette[1][c];
        palette[2][c]=(uint8_t)(colors==3 ? (a+b)/2 : (2*a+b)/3);
        palette[3][c]=(uint8_t)((a+2*b)/3);
    }
    uint64_t result=lo|(hi<<16);
    for (unsigned i=0;i<16;i++) {
        const uint8_t *q=p+(i/4)*stride+(i%4)*4;
        unsigned best=3,dist=UINT32_MAX;
        if (q[3]>=128) for (unsigned j=0;j<colors;j++) {
            unsigned d=distance_rgb(q,palette[j]);
            if (d<dist) { best=j; dist=d; }
        }
        result|=(uint64_t)best<<(32+i*2);
    }
    return result;
}

static void encode_level(const uint8_t *rgba,unsigned side,uint64_t *blocks) {
    /* A 4 KiB Gfx10 tile holds 32 × 16 BC1 blocks, address pattern xyyxxyxyx. */
    for (unsigned y=0;y<side/4;y++) for (unsigned x=0;x<side/4;x++) {
        unsigned chunk=(y>>4)*(side/128)+(x>>5);
        unsigned index=(x&1)|((y&3)<<1)|((x&6)<<2)|((y&4)<<3)|
                       ((x&8)<<3)|((y&8)<<4)|((x&16)<<4);
        blocks[chunk*512+index]=encode_bc1(rgba+16*(side*y+x),side*4);
    }
}

static bool picture(void) {
    bool ok=false;
    WIN32_FILE_ATTRIBUTE_DATA info;
    if (!GetFileAttributesExW(tile.png,GetFileExInfoStandard,&info) ||
        (info.dwFileAttributes&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT)) ||
        info.nFileSizeHigh || info.nFileSizeLow>1024*1024) return false;
    if (FAILED(CoInitializeEx(NULL,COINIT_MULTITHREADED))) return false;
    IWICImagingFactory *factory=NULL;
    IWICBitmapDecoder *decoder=NULL;
    IWICBitmapFrameDecode *frame=NULL;
    IWICBitmapScaler *scaler=NULL;
    IWICFormatConverter *converter=NULL;
    UINT count=0,width=0,height=0;
    GUID kind;
    uint8_t *rgba=malloc(PIXELS*PIXELS*4);
    if (!rgba || FAILED(CoCreateInstance(&CLSID_WICImagingFactory,NULL,CLSCTX_INPROC_SERVER,
        &IID_IWICImagingFactory,(void **)&factory)) ||
        FAILED(IWICImagingFactory_CreateDecoderFromFilename(factory,tile.png,NULL,GENERIC_READ,
            WICDecodeMetadataCacheOnDemand,&decoder)) ||
        FAILED(IWICBitmapDecoder_GetContainerFormat(decoder,&kind)) || !IsEqualGUID(&kind,&GUID_ContainerFormatPng) ||
        FAILED(IWICBitmapDecoder_GetFrameCount(decoder,&count)) || count!=1 ||
        FAILED(IWICBitmapDecoder_GetFrame(decoder,0,&frame)) ||
        FAILED(IWICBitmapFrameDecode_GetSize(frame,&width,&height)) || width!=PIXELS || height!=PIXELS ||
        FAILED(IWICImagingFactory_CreateFormatConverter(factory,&converter)) ||
        FAILED(IWICFormatConverter_Initialize(converter,(IWICBitmapSource *)frame,&GUID_WICPixelFormat32bppRGBA,
            WICBitmapDitherTypeNone,NULL,0,WICBitmapPaletteTypeCustom)) ||
        FAILED(IWICFormatConverter_CopyPixels(converter,NULL,PIXELS*4,PIXELS*PIXELS*4,rgba)) || stopped()) goto done;
    encode_level(rgba,PIXELS,tile.pixels+1024);
    if (FAILED(IWICImagingFactory_CreateBitmapScaler(factory,&scaler)) ||
        FAILED(IWICBitmapScaler_Initialize(scaler,(IWICBitmapSource *)converter,128,128,WICBitmapInterpolationModeFant)) ||
        FAILED(IWICBitmapScaler_CopyPixels(scaler,NULL,128*4,128*128*4,rgba)) || stopped()) goto done;
    encode_level(rgba,128,tile.pixels);
    ok=true;
done:
    free(rgba);
    if (scaler) IWICBitmapScaler_Release(scaler);
    if (converter) IWICFormatConverter_Release(converter);
    if (frame) IWICBitmapFrameDecode_Release(frame);
    if (decoder) IWICBitmapDecoder_Release(decoder);
    if (factory) IWICImagingFactory_Release(factory);
    CoUninitialize();
    return ok;
}

static DWORD WINAPI prepare(void *unused) {
    (void)unused;
    if (stopped() || mod_present()) return 0;
    if (same_logo()) return 2;
    HANDLE f=find_store();
    if (f==INVALID_HANDLE_VALUE) return 0;
    bool found=locate(f);
    CloseHandle(f);
    return found && !stopped() && picture();
}

static void unregister_all(void) {
    while (tile.registered) tile.remove(tile.handles[--tile.registered]);
}

static bool submit(const Piece *p,unsigned size) {
    int id=tile.add("ttdb_ui.ttpf",p->at,size,p->length,(uint8_t *)tile.pixels+p->start);
    if (id<=0) return false;
    tile.handles[tile.registered++]=id;
    return true;
}

uint64_t tile_poll(void) {
    if (tile.worker && WaitForSingleObject(tile.worker,0)==WAIT_OBJECT_0) {
        DWORD ready=0;
        GetExitCodeThread(tile.worker,&ready);
        CloseHandle(tile.worker);
        tile.worker=NULL;
        if (ready==2) return 0;
        if (ready!=1 || occupied()) {
            logLine("GDStudio: using station tile (no compatible free picture or app PNG).");
            return 0;
        }
        /* ViceHook copies the submitted bytes. Both read sizes are used by
           stock launchers. Roll back every piece if any submission fails. */
        for (unsigned i=0;i<tile.count;i++) {
            const Piece *p=&tile.pieces[i];
            if (!submit(p,p->stored) || (p->padding && !submit(p,p->stored-p->padding))) {
                unregister_all();
                logLine("GDStudio: using station tile (picture unavailable).");
                return 0;
            }
        }
        logLine("GDStudio: independent phone tile registered.");
    }
    if (tile.registered && occupied()) unregister_all();
    return tile.registered ? APP_PICTURE : 0;
}

void tile_end(void) {
    if (tile.worker) {
        InterlockedExchange(&tile.stop,1);
        CancelSynchronousIo(tile.worker);
        WaitForSingleObject(tile.worker,INFINITE);
        CloseHandle(tile.worker);
    }
    unregister_all();
    memset(&tile,0,sizeof tile);
}

uint64_t tile_begin(const wchar_t *app_png) {
    if (tile.worker || tile.registered) return tile_poll();
    if (!app_png || !*app_png || wcslen(app_png)>=PATH_CAP ||
        getGameVersion()!=1794606036u || occupied()) return 0;
    HMODULE hook=GetModuleHandleW(L"ViceHook.dll");
    if (!hook) return 0;
    tile.add=(AddSwap)(void *)GetProcAddress(hook,"textureSwapAdd");
    tile.remove=(RemoveSwap)(void *)GetProcAddress(hook,"textureSwapRemove");
    if (!tile.add || !tile.remove) return 0;
    wcscpy(tile.png,app_png);
    tile.count=0;
    tile.worker=CreateThread(NULL,0,prepare,NULL,0,NULL);
    return 0;
}
