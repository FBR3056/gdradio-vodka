# GDStudio 2.3.0

在 GTA VI 的角色手机上选歌，在车载电台里收听。GDStudio 通过 ViceHook 注册手机应用，通过 ViceWave 接入电台轮盘和游戏混音。切歌时，封面、歌名和创作者在左侧短暂显示，右侧同步显示渐入渐出的歌词。

**Windows x64 · 游戏 1.0.2.1 · 单人故事模式 · 独立 VODKA 模组目录**

[查看发布版本](https://github.com/FBR3056/gdradio-vodka/releases) · [安装与更新](#安装与更新) · [个性化](#个性化) · [常见问题](#常见问题)

![GDStudio 个性化窗口，两栏分别编辑车载电台和角色手机应用](docs/settings.png)

## 安装与更新

1. 在 [Releases](https://github.com/FBR3056/gdradio-vodka/releases) 中查找 **GDStudio-2.3.0-VODKA-win64.zip**。若没有这个附件，说明完整安装包尚未在此发布。GitHub 的 **Download ZIP** 和 **Source code** 仅供[开发构建](#构建与验证)，缺少播放器、完整字体和混音组件，无法直接安装。
2. 退出游戏、VODKA 和旧版播放器，完整解压，在最外层双击 **GDStudio.exe**。
3. 按下表选择安装方式。安装器会查找 VODKA 使用的模组目录。找不到时，手动选择含 `vodka.exe` 的文件夹，或启动器配置的模组目录。
4. 完成后可点 **个性化**，也可直接点 **完成**。在 VODKA 中启用模组，启动游戏，在角色手机上打开 GDStudio，选择“搜索”或“曲库”。在车内选歌时会尝试调台，也可以用电台轮盘选择本台。

| 当前情况 | 选择 |
| --- | --- |
| 初次使用 | 首次安装 |
| 已安装 GD Radio 2.0 至 2.2.0 | 更新已有版本，可直接升级 |
| 已安装 GDStudio 2.3.0，文件缺失 | 更新已有版本，修复当前安装 |
| 使用 2.0 以前的版本 | 先用旧版卸载工具还原，再选首次安装 |

安装后，**每天只需通过 VODKA 启动游戏**。播放器随模组在后台启动，游戏持续断开约 6 秒后退出。可以移走解压包，请保留模组目录中的 `GDPlayer` 和 `.GDRadio-backup-v1`。更新需要原安装记录，会保留已修改的名称、图标和兼容的 INI 设置。

发布包提供 ViceHook 0.34.0，缺少时自动安装，已有版本会保留。需要独立 ViceHook 0.32.0 或更新版本及相应接口。包内没有 ViceMenu 修改器。请避免同时加载 VISE 同名兼容层、其他 ViceWave 变体或占用同一电台的模组。

## 个性化

首次安装或更新完成后点击 **个性化**。以后可以直接打开模组目录下的 **GDPlayer\GDStudio.exe**。解压包中的入口检测到已有新版安装时也会显示“个性化”。两侧设置各自支持恢复默认。

| 项目 | 默认值 | 限制 |
| --- | --- | --- |
| 电台名称 | GDStudio | 1–12 个字符 |
| 手机应用名称 | GDStudio | 1–8 个字符 |
| 台标和应用图标 | GD 图标 | 每张为正方形 PNG 或 JPEG，边长 256–2048 像素，最大 5 MiB |

名称至少含一个文字或数字，也可使用空格、点号、中点、下划线、短横线和 &。输入时会显示字数。图标保存为 256 × 256 的 PNG，选中的原图可以移走。

**窗口内即时预览，保存后下次启动游戏生效。** ViceWave 在启动时读取台名与台标，手机主屏也会缓存图标。设置写入模组目录的 `ViceWaveStation`，其中 `station.ini` 保存两个名称，`logo.png` 和 `app.png` 分别用于电台和手机。

手机主屏的应用入口由 ViceHook 注册。选中时显示自定义应用名，打开后在游戏手机屏幕内绘制页面。若两张图不同，插件会尝试用独立图标显示主屏入口。Kerosene 已占用图标位置、游戏资源布局不兼容或接口不可用时，主屏入口沿用台标，选中提示和应用内仍使用自定义图标。插件不会向游戏资源文件写入图片。

## 手机与车载操作

![播放页、我的收藏和继续播放页面，使用示例数据渲染](docs/phone.png)

*上图为手机界面示意，使用测试数据。*

| 操作 | 键盘 | 手柄 |
| --- | --- | --- |
| 选择、确认、返回 | 方向键、Enter、Esc | 十字键、A、B |
| 在搜索页输入 | 直接输入或 Ctrl + V 粘贴中文，Backspace 删除 | 屏幕键盘 |
| 收藏当前歌曲 | **F6** | 按住右摇杆，按十字键上 |
| 切换播放模式 | F9 | 按住右摇杆，按十字键下 |
| 查看连接与选台状态 | Ctrl + Alt + I | — |
| 显示或隐藏车载提示 | Ctrl + Alt + L | — |

- **正在播放** 显示封面、歌名、歌手和当前歌词。控制栏从左到右为收藏、上一首、播放或暂停、下一首、切换模式。选中进度或音量条后，左右调整 10 秒或 5%。
- **曲库** 可查看播放队列、最近播放、我的收藏、我的歌单。每页 5 项，左右翻页。重复收藏会保留原有条目。
- **播放模式** 支持列表循环、随机播放、单曲循环。车内快捷键需选中本台并收起手机和菜单。
- **断点续播** 需要原曲仍在网页队列中。上车并开启收音机，选定本台约 1 秒后尝试续播。游戏无法确认车辆电台电源时，可在手机上按播放。开头和结尾各 2 秒不保存断点，音源不支持定位时可能从头播放。
- **歌词与封面** 使用思源黑体和阴影。无同步歌词时留空，封面缺失时使用对应图标。手机应用打开期间收起车载提示。

从 2.3.0 起，收藏从 F8 改到 **F6**，避开 WorldSmith。若升级保留的旧 `GDRadio.ini` 仍写着 `FavoriteKey=119`，插件会按 F6 处理。退出游戏后，可在该文件的 `[GDRadio]` 段修改下列设置。

| 参数 | 含义 |
| --- | --- |
| `FavoriteKey=117`、`ModeKey=120` | 十进制 Windows 虚拟键码，0 关闭对应键盘快捷键 |
| `AutoResume=1` | 设为 0 关闭自动续播 |
| `DriverOnly=0` | 设为 1 限制为驾驶位 |
| `CheckPower=0` | 设为 1 额外检查收音机电源，部分环境可能导致歌词提前消失 |
| `TextScale=100` | 歌词字号百分比。RightMargin、Top 和 Width 使用屏幕尺寸的千分比 |

## 常见问题

**怎么找不到手机应用？**

检查 VODKA 实际模组目录内的 `GDRadio.asi`、`ViceHook.dll`、`ViceWaveStandalone.asi` 和 `GDPlayer`。确认 ViceHook.ini 的 `[phone]` 没有禁用 tiles，手机主屏还有空位。可查看 `ViceHook.log` 中的注册信息。

**网页提示确认或验证怎么办？**

从手机中选择“打开音乐台”，在已有窗口中完成网站操作。关闭窗口会收回后台。可用 Ctrl + R 重载网页。播放器有独立的网页会话，外部浏览器的登录状态和歌单不会自动迁移。

**电台暂时显示其他名字，或听不到声音？**

原生标签更新前可能短暂显示 Vice Spotify。若 ViceWave 日志明确显示回退到 WKTT，请从轮盘选择 WKTT。检查手机音量条和游戏音乐音量。混音接管时会压低播放器直出音量以减少重音。下车后，车辆需保持通电、电台开启并选中本台，车外声音由 ViceWave 根据车辆和距离处理。实际效果取决于游戏音频通道和混音器。

**如何卸载？**

退出游戏、VODKA 和播放器，运行解压包内的 `runtime\resources\mod\Uninstall.cmd`。安装器会还原安装前的备份，另存改动过的文件为 `.saved`，保留其他模组共享的 ViceHook。网页数据仍在用户数据目录，通常为 `%APPDATA%\GDRadio`。

## 数据与兼容性

歌曲获取来源 [GDStudio](https://music.gdstudio.org/) · 接入作者 **vFBRv**

音乐由 GDStudio 网页播放器提供，需联网。网站的可用性、验证、账号与音源权限会影响播放。压缩包不含歌曲、歌词库或游戏资源。请只使用有权播放的内容。

后台播放器保留 `GDRadio.exe` 文件名，以匹配 ViceWave 的音频路由。播放器与模组通过本机命名管道通信，不开放远程控制端口。续播记录在独立会话中保存曲目来源、编号、队列位置和整秒进度。搜索页只在按下 Ctrl + V 时读取剪贴板文本。

程序未签名。随包附带源代码、许可和 `runtime/SHA256SUMS.txt`，校验路径相对于解压后的 GDStudio 目录。已用模拟页面、临时安装目录、Wine 和模拟宿主做离线验证。Windows 实机、游戏内混音、真实手机主屏图标和线上播放仍需实测。

## 构建与验证

**玩家使用完整包即可离线安装。** 下面的依赖准备只在开发者构建时执行。播放器运行时仍需联网收听音乐。

在仓库根目录使用 Python 3.9 或更新版本、Zig 0.14.1 和[官方 Electron 45.8.2 Windows x64 压缩包](https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-win32-x64.zip)。将 zig 加入 PATH 或设置环境变量 `ZIG`。以下命令假设 Electron 压缩包与项目目录同级。

~~~sh
python tools/build.py
python tools/package.py ../electron-v45.8.2-win32-x64.zip
~~~

输出为上一级目录的 `GDStudio-2.3.0-VODKA-win64.zip`。测试安装、游戏启动和个性化时，请用完整包。安装器不会从网络补文件。

**首次构建** 会自动从 Adobe、ViceHook 和 ViceWave 的固定版本补齐下列文件。也可提前运行 `python tools/prepare_runtime.py`。工具只依赖 Python 标准库，校验官方压缩包和最终文件的 SHA-256，已有文件不匹配时停止。字体保留完整字库，许可、第三方源码与 SDK 随源码提供。

| 需要恢复的文件 | 可用的原始下载 |
| --- | --- |
| `SourceHanSansSC-Medium.otf` | [思源黑体简体中文 Medium](https://raw.githubusercontent.com/adobe-fonts/source-han-sans/a4f7cf94edfb9d7ffbdfc4841de276358bd7e0f2/OTF/SimplifiedChinese/SourceHanSansSC-Medium.otf) |
| `ViceHook.dll` | [ViceHook-0.34.0-windows-x64.zip](https://github.com/0x000NULL/vicehook/releases/download/v0.34.0/ViceHook-0.34.0-windows-x64.zip) |
| `ViceWaveStandalone.asi` | [ViceWave-2.1.0-win64.zip](https://github.com/Yannam-Builds/ViceWave-VI/releases/download/v2.1.0/ViceWave-2.1.0-win64.zip) |

**离线构建** 请先备好 Zig、Python 和 Electron 压缩包。将表中左列的三个原文件（可从同版本完整包的 `runtime/resources/mod/mods` 取出），或右列的三个下载文件放进同一个目录。在 PowerShell 中运行下列命令，将路径换成实际缓存目录。

~~~powershell
$env:GDSTUDIO_OFFLINE = "1"
python tools/prepare_runtime.py --offline --cache "D:\GDStudio-cache"
python tools/build.py
python tools/package.py ../electron-v45.8.2-win32-x64.zip
~~~

构建与打包也可通过环境变量 `GDSTUDIO_CACHE` 读取缓存目录。开发者检查导入表时可安装 GNU objdump 后运行 `python tools/check_abi.py mods/ViceHook.dll mods/GDRadio.asi mods/ViceWaveStandalone.asi`。

<details>
<summary>离线测试命令</summary>

需要 Node.js、PowerShell、C 编译器、Electron 和可用的图形显示器。Windows 插件测试在 Wine 下使用模拟宿主。请为 Electron 测试使用独立的测试配置目录。

~~~sh
mkdir -p build
cc -Isrc -std=c11 tests/test_protocol.c src/radio.c -o build/test_protocol
cc -Isrc -std=c11 tests/test_lyrics.c src/lyrics.c -o build/lyrics
cc -Isrc -std=c11 tests/test_game.c src/game.c src/radio.c -o build/game
cc -Isrc -std=c11 tests/test_hud.c src/hud.c -o build/hud
cc -Isrc -std=c11 tests/test_phone_view.c src/phone_view.c -o build/phone_view
build/game
build/lyrics
build/hud
build/phone_view
node --test tests/test_*.cjs
python tests/test_prepare_runtime.py
electron --user-data-dir=build/profile-settings tests/electron_settings.cjs
electron --user-data-dir=build/profile-player tests/electron_player.cjs
electron --user-data-dir=build/profile-main tests/electron_main.cjs
electron --user-data-dir=build/profile-background tests/electron_background.cjs
pwsh -NoProfile -File tests/test_install.ps1
python tests/test_asi.py
python tests/test_launcher.py
python tests/test_tile.py
~~~

</details>

## 依赖与致谢

- [ViceHook 0.34.0](https://github.com/0x000NULL/vicehook/releases/tag/v0.34.0) 提供[手机界面接口](https://github.com/0x000NULL/vicehook/blob/v0.34.0/docs/wiki/cpp-phone-and-hud.md#a-phone-app-with-its-own-screen)。MIT 许可和第三方 NOTICE 随 DLL 提供。NativeDB 的名称与编号归属见 `mods/ViceHook-NOTICE.md`。
- [ViceWave 2.1.0 Standalone](https://github.com/Yannam-Builds/ViceWave-VI/releases/tag/v2.1.0) 提供游戏电台与混音。原版 ASI、GPL-3.0-or-later 许可、第三方声明和对应源码随包提供，见 `mods` 和 `third-party`。
- 独立手机图标使用 [Kerosene](https://github.com/ACDevkit/Kerosene/tree/v0.15.0-alpha) 和 [bcpack-rs](https://github.com/Ahmet-Dedeler/bcpack-rs) 公开说明的纹理布局。MIT 许可及作者信息见 [Kerosene-LICENSE.txt](third-party/Kerosene-LICENSE.txt)。
- [Adobe 思源黑体](https://github.com/adobe-fonts/source-han-sans) 使用 SIL OFL 1.1，许可位于 `mods`，构建时恢复完整字体。
- [Electron 45.8.2](https://github.com/electron/electron/releases/tag/v45.8.2) 提供桌面运行环境，Electron 与 Chromium 许可位于发布包的 `runtime`。
