#ifndef GD_VICE_H
#define GD_VICE_H
/* C ABI subset of the ViceHook SDK, see ViceHook-LICENSE.txt. */
#include <stdint.h>
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#ifdef GD_TEST_HOST
#define VH __declspec(dllexport)
#else
#define VH __declspec(dllimport)
#endif
#else
#define VH extern
#endif

VH void drawImage(int texture,float x,float y,float w,float h,float opacity);
VH void drawPoly(const float *xy,int count,uint32_t color);
VH void drawLine(float x1,float y1,float x2,float y2,float width,uint32_t color);
VH void drawGradient(float x, float y, float w, float h, uint32_t from, uint32_t to, int across, float radius, float line);
VH void clipBegin(float x, float y, float w, float h);
VH void clipEnd(void);
VH void drawTextFont(const char *utf8, float x, float y, float size, uint32_t rgba, int align, int font);
VH float getTextWidthFont(const char *utf8, float size, int font);

#ifdef _WIN32
VH int createTexture(const char *file);
VH int createTextureFromPixels(const uint32_t *bgra,int width,int height);
VH BOOL setTexturePixels(int texture,const uint32_t *bgra,int width,int height);
VH void releaseTexture(int texture);
VH int createFont(const char *family, int weight, BOOL italic);
VH void scriptRegister(HMODULE module, void (*main_fn)(void));
VH void scriptUnregister(HMODULE module);
VH void unloadHandlerRegister(HMODULE module, void (*handler)(void));
VH void scriptWait(DWORD ms);
#else
typedef int BOOL;
#endif
VH void nativeInit(uint64_t id);
VH void nativePush64(uint64_t cell);
VH uint64_t *nativeCall(void);
VH BOOL nativeExists(uint64_t id);
VH uint32_t radioStationNow(void);
#ifdef _WIN32
VH BOOL keyIsDown(int vk);
VH void blockGameInput(uint32_t flags);
VH void blockGameKey(int vk);
VH int keyToText(DWORD vk,char *out,int cap);
VH int inputOwnerPush(HMODULE module,const char *name,uint32_t flags);
VH BOOL inputOwnerPop(int id);
VH BOOL inputOwnerIsTop(int id);
VH int layerBegin(int layer);
VH void layerEnd(void);
VH void layerFree(int layer);
VH BOOL phoneAppAdd(uint32_t id,uint64_t icon);
VH BOOL phoneAppRemove(uint32_t id);
VH BOOL phoneScreenOpen(void);
VH BOOL phoneScreenShow(int layer);
VH uint32_t phoneFocusedApp(void);
typedef void (*VhEventHandler)(const char *,const char *,void *);
VH int eventSubscribe(HMODULE module,const char *event,VhEventHandler cb,void *ctx);
VH BOOL eventUnsubscribe(int id);
VH BOOL radioStationTune(uint32_t id);
VH void logLine(const char *utf8);
VH uint32_t gameState(uint32_t *known);
VH uint32_t getGameVersion(void);
VH uint32_t getHookVersion(void);

#endif
#endif
