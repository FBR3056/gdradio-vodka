#include <windows.h>
int main(void) {
    HMODULE dll = LoadLibraryW(L".\\ViceHook.dll");
    int (*fixture)(void) = dll ? (int (*)(void))(void *)GetProcAddress(dll,"runFixture") : NULL;
    return fixture ? fixture() : 4;
}
