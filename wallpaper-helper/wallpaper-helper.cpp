// wallpaper-helper.cpp
// ---------------------------------------------------------------------------
// 把 Electron 浏览器窗口挂到 Windows 桌面背景层（WorkerW），实现真正的「壁纸」：
//   窗口会被放到桌面图标下方，且鼠标穿透（点击落到桌面/图标上）。
// 通过 标准输入 / 标准输出 与 Electron 主进程通信，协议为「每行一条 JSON」。
//
// 编译（二选一）：
//   MinGW-w64 : g++ -O2 -static wallpaper-helper.cpp -o wallpaper-helper.exe -luser32
//   MSVC      : cl /O2 /EHsc wallpaper-helper.cpp /link user32.lib /out:wallpaper-helper.exe
//               （需在 "Developer Command Prompt" 或 vcvarsall 环境下执行）
// 运行时由 Electron 用 child_process.spawn 拉起，并带 windowsHide:true，不会闪控制台窗口。
// ---------------------------------------------------------------------------
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <string>
#include <iostream>
#include <cstdint>

#pragma comment(lib, "user32.lib")

// 枚举回调：找到含 SHELLDLL_DefView 的窗口，其后的 WorkerW 即为背景层。
// 用静态 CALLBACK 函数而非 lambda，避免 __stdcall/__cdecl 调用约定不匹配（32 位会崩）。
static BOOL CALLBACK EnumFindWorkerW(HWND hwnd, LPARAM lp) {
    HWND defView = FindWindowExA(hwnd, NULL, "SHELLDLL_DefView", NULL);
    if (defView != NULL) {
        HWND* p = (HWND*)lp;
        *p = FindWindowExA(NULL, hwnd, "WorkerW", NULL);
        return FALSE; // 找到即停
    }
    return TRUE;
}

// 找桌面背景层 WorkerW：
//   1) 给 Progman 发 0x052C，让它分裂出一个 WorkerW（壁纸层）；
//   2) 枚举顶层窗口，找到含 SHELLDLL_DefView 的那个，它后面的那个 WorkerW 就是背景层。
static HWND FindWallpaperWorkerW() {
    HWND progman = FindWindowA("Progman", NULL);
    if (!progman) return NULL;
    DWORD_PTR dummy = 0;
    SendMessageTimeoutA(progman, 0x052C, 0, 0, SMTO_NORMAL, 1000, &dummy);

    HWND target = NULL;
    EnumWindows(EnumFindWorkerW, (LPARAM)&target);
    return target;
}

// "0x1a2b..." 或十进制字符串 -> HWND
static HWND ParseHwnd(const std::string& s) {
    if (s.empty()) return NULL;
    const char* p = s.c_str();
    if (s.size() > 2 && s[0] == '0' && (s[1] == 'x' || s[1] == 'X')) p += 2;
    return (HWND)(uintptr_t)strtoull(p, NULL, 16);
}

static HWND g_hwnd = NULL;
static LONG_PTR g_savedEx = 0;
static bool g_attached = false;

static bool Attach(HWND hwnd) {
    if (!hwnd || g_attached) return false;
    HWND worker = FindWallpaperWorkerW();
    if (!worker) return false;

    // 记住原始扩展样式，卸载时还原，避免 Electron 窗口状态错乱
    g_savedEx = GetWindowLongPtrA(hwnd, GWL_EXSTYLE);

    if (!SetParent(hwnd, worker)) return false;

    // WS_EX_TRANSPARENT：鼠标穿透，点击落到桌面/图标上（壁纸不需要交互）
    // WS_EX_NOACTIVATE：点击不抢焦点
    LONG ex = g_savedEx | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE;
    SetWindowLongPtrA(hwnd, GWL_EXSTYLE, ex);

    // 铺满该窗口所在显示器
    HMONITOR hmon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
    MONITORINFO mi = { sizeof(mi) };
    GetMonitorInfoA(hmon, &mi);
    RECT r = mi.rcMonitor;

    SetWindowPos(hwnd, HWND_BOTTOM, r.left, r.top,
                 r.right - r.left, r.bottom - r.top,
                 SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_FRAMECHANGED);

    g_hwnd = hwnd;
    g_attached = true;
    return true;
}

static bool Detach() {
    if (!g_attached || !g_hwnd) return true;
    SetParent(g_hwnd, NULL);
    SetWindowLongPtrA(g_hwnd, GWL_EXSTYLE, g_savedEx); // 还原扩展样式
    SetWindowPos(g_hwnd, HWND_TOP, 0, 0, 0, 0,
                 SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED | SWP_SHOWWINDOW);
    g_hwnd = NULL;
    g_attached = false;
    return true;
}

// ---- 极简 JSON 解析（仅取本协议用到的字段，避免引入第三方库）----
static std::string ExtractString(const std::string& s, const char* key) {
    std::string k = std::string("\"") + key + "\":";
    size_t p = s.find(k);
    if (p == std::string::npos) return "";
    p = s.find('"', p + k.size());
    if (p == std::string::npos) return "";
    size_t q = s.find('"', p + 1);
    if (q == std::string::npos) return "";
    return s.substr(p + 1, q - p - 1);
}

static bool ExtractInt(const std::string& s, const char* key, long def, long& out) {
    std::string k = std::string("\"") + key + "\":";
    size_t p = s.find(k);
    if (p == std::string::npos) return false;
    size_t q = p + k.size();
    while (q < s.size() && (s[q] == ' ' || s[q] == '\t')) q++;
    if (q >= s.size()) return false;
    try { out = std::stol(s.substr(q)); return true; } catch (...) { return false; }
}

static void SendEvent(const std::string& json) {
    std::cout << json << "\n" << std::flush;
}

int main() {
    std::ios::sync_with_stdio(false);
    SendEvent("{\"event\":\"ready\"}");

    std::string line;
    while (std::getline(std::cin, line)) {
        size_t a = line.find_first_not_of(" \t\r\n");
        size_t b = line.find_last_not_of(" \t\r\n");
        if (a == std::string::npos) continue;
        line = line.substr(a, b - a + 1);

        std::string cmd = ExtractString(line, "cmd");

        if (cmd == "attach") {
            HWND hwnd = ParseHwnd(ExtractString(line, "hwnd"));
            long monitor = -1;
            ExtractInt(line, "monitor", -1, monitor);
            (void)monitor; // 当前版本始终填充所在显示器
            bool ok = Attach(hwnd);
            SendEvent(ok
                ? "{\"event\":\"attached\",\"ok\":true}"
                : "{\"event\":\"attached\",\"ok\":false,\"error\":\"attach-failed\"}");
        } else if (cmd == "detach") {
            bool ok = Detach();
            SendEvent("{\"event\":\"detached\",\"ok\":" + std::string(ok ? "true" : "false") + "}");
        } else if (cmd == "ping") {
            SendEvent("{\"event\":\"pong\"}");
        } else if (cmd == "quit") {
            break;
        }
    }

    Detach();
    SendEvent("{\"event\":\"bye\"}");
    return 0;
}
