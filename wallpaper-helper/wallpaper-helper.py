#!/usr/bin/env python3
# wallpaper-helper.py
# ---------------------------------------------------------------------------
# 与 wallpaper-helper.cpp 功能完全一致：把窗口挂到 Windows 桌面背景层（WorkerW），
# 实现真正的「壁纸」。区别是：本文件用 Python + ctypes 直接 P/Invoke Win32 API，
# 不需要任何 C/C++ 编译器，也不需要单独编译——只要机器上有 Python 3 即可运行。
#
# 协议（stdio，每行一条 JSON，与 .cpp 版一致）：
#   输入: {"cmd":"attach","hwnd":"0x1a2b...","monitor":-1}
#         {"cmd":"detach"}  {"cmd":"ping"}  {"cmd":"quit"}
#         {"cmd":"interactive","on":true|false}   # 设置弹窗开/关时临时提升/沉回窗口可交互性
#         {"cmd":"perf","interval":0.016}          # 调整鼠标轮询间隔（秒），跟随性能档位省 CPU
#   输出: {"event":"ready"}
#         {"event":"attached","ok":true|false,"error":...}
#         {"event":"detached","ok":...}
#         {"event":"interactive","ok":true,"on":true|false}
#         {"event":"mouse-move","x":<屏幕x>,"y":<屏幕y>}   # lite 挂载后持续轮询上报光标位置（供网页壁纸交互）
#         {"event":"mouse-down"/"mouse-up","x":..,"y":..} # 左键按下/抬起边沿（供网页壁纸点击特效）
#         {"event":"pong"}  {"event":"bye"}
#
# Electron 主进程（src/main/wallpaperBridge.js）在找不到 wallpaper-helper.exe 时，
# 会自动改用本脚本（spawn python wallpaper-helper.py）。
# ---------------------------------------------------------------------------
import sys
import json
import ctypes
import threading
import time
from ctypes import wintypes

user32 = ctypes.windll.user32

# ---- 常量 ----
GWL_EXSTYLE = -20
GWL_STYLE = -16
WS_POPUP = 0x80000000
WS_CHILD = 0x40000000
WS_VISIBLE = 0x10000000
WS_CAPTION = 0x00C00000
WS_BORDER = 0x00800000
WS_THICKFRAME = 0x00040000
WS_SYSMENU = 0x00080000
WS_MINIMIZEBOX = 0x00020000
WS_MAXIMIZEBOX = 0x00010000
WS_EX_TRANSPARENT = 0x00000020
WS_EX_NOACTIVATE = 0x08000000
WS_EX_TOPMOST = 0x00000008
WS_CLIPCHILDREN = 0x02000000
WS_CLIPSIBLINGS = 0x04000000
HWND_BOTTOM = 1
HWND_TOPMOST = -1
SWP_NOACTIVATE = 0x0010
SWP_SHOWWINDOW = 0x0040
SWP_FRAMECHANGED = 0x0020
SMTO_NORMAL = 0x0000
MONITOR_DEFAULTTONEAREST = 2

# 鼠标左键虚拟键码：轮询时用 GetAsyncKeyState 检测按下/抬起边沿
VK_LBUTTON = 0x01

# 异步按键状态查询：返回 SHORT，最高位 0x8000 表示当前处于按下状态。
# 轮询线程用它补充「点击」事件（GetCursorPos 只能拿坐标，拿不到按键）。
user32.GetAsyncKeyState.argtypes = [ctypes.c_int]
user32.GetAsyncKeyState.restype = ctypes.c_short


class RECT(ctypes.Structure):
    _fields_ = [
        ("left", wintypes.LONG),
        ("top", wintypes.LONG),
        ("right", wintypes.LONG),
        ("bottom", wintypes.LONG),
    ]


class MONITORINFO(ctypes.Structure):
    _fields_ = [
        ("cbSize", wintypes.DWORD),
        ("rcMonitor", RECT),
        ("rcWork", RECT),
        ("dwFlags", wintypes.DWORD),
    ]

# ---- 类型声明（64 位安全：HWND / LPARAM 都是指针宽度）----
WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

user32.FindWindowA.argtypes = [wintypes.LPCSTR, wintypes.LPCSTR]
user32.FindWindowA.restype = wintypes.HWND
user32.FindWindowExA.argtypes = [wintypes.HWND, wintypes.HWND, wintypes.LPCSTR, wintypes.LPCSTR]
user32.FindWindowExA.restype = wintypes.HWND
user32.SendMessageTimeoutA.argtypes = [
    wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM,
    wintypes.UINT, wintypes.UINT, ctypes.POINTER(wintypes.ULONG)
]
user32.SendMessageTimeoutA.restype = wintypes.LPARAM
user32.EnumWindows.argtypes = [WNDENUMPROC, wintypes.LPARAM]
user32.EnumWindows.restype = wintypes.BOOL
user32.SetParent.argtypes = [wintypes.HWND, wintypes.HWND]
user32.SetParent.restype = wintypes.HWND
user32.GetWindowLongPtrW.argtypes = [wintypes.HWND, ctypes.c_int]
user32.GetWindowLongPtrW.restype = wintypes.LONG
user32.SetWindowLongPtrW.argtypes = [wintypes.HWND, ctypes.c_int, wintypes.LONG]
user32.SetWindowLongPtrW.restype = wintypes.LONG
user32.SetWindowPos.argtypes = [
    wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int,
    ctypes.c_int, ctypes.c_int, wintypes.UINT
]
user32.SetWindowPos.restype = wintypes.BOOL
user32.MonitorFromWindow.argtypes = [wintypes.HWND, wintypes.DWORD]
user32.MonitorFromWindow.restype = wintypes.HANDLE
user32.GetMonitorInfoA.argtypes = [wintypes.HANDLE, ctypes.POINTER(MONITORINFO)]
user32.GetMonitorInfoA.restype = wintypes.BOOL

# ---- 全局鼠标轮询所需类型（替代 WH_MOUSE_LL 低级钩子，跨进程/线程更稳健）----
class POINT(ctypes.Structure):
    _fields_ = [("x", wintypes.LONG), ("y", wintypes.LONG)]

user32.GetCursorPos.argtypes = [ctypes.POINTER(POINT)]
user32.GetCursorPos.restype = wintypes.BOOL


def find_wallpaper_workerw():
    """找到桌面背景层 WorkerW（与 .cpp 版同算法）。

    返回背景层 WorkerW 的句柄；找不到时返回 None。
    - 标准桌面：Progman 下有含 SHELLDLL_DefView 的 WorkerW，其后一个 WorkerW 即背景层。
    - 兜底：用户若隐藏了桌面图标（无 SHELLDLL_DefView），则直接用 Progman 下的第一个
      WorkerW 作为背景层（此时本就没有图标可遮挡）。
    """
    progman = user32.FindWindowA(b"Progman", None)
    if not progman:
        return None
    dummy = wintypes.ULONG(0)
    user32.SendMessageTimeoutA(progman, 0x052C, 0, 0, SMTO_NORMAL, 1000, ctypes.byref(dummy))

    result = {"hwnd": None}

    def cb(hwnd, lparam):
        defview = user32.FindWindowExA(hwnd, None, b"SHELLDLL_DefView", None)
        if defview:
            worker = user32.FindWindowExA(None, hwnd, b"WorkerW", None)
            if worker:
                result["hwnd"] = worker
                return False  # 找到即停
        return True

    user32.EnumWindows(WNDENUMPROC(cb), 0)
    if result["hwnd"]:
        return result["hwnd"]

    # 兜底：没找到带 SHELLDLL_DefView 的窗口时，取 Progman 下的第一个 WorkerW
    fallback = user32.FindWindowExA(progman, None, b"WorkerW", None)
    return fallback


def parse_hwnd(s):
    if not s:
        return None
    s = str(s).strip()
    if s.lower().startswith("0x"):
        s = s[2:]
    try:
        return int(s, 16)
    except (ValueError, TypeError):
        try:
            return int(s)  # 十进制兜底
        except (ValueError, TypeError):
            return None


g_hwnd = None
g_saved_ex = 0
g_saved_style = 0
g_attached = False

# 全局鼠标追踪状态：仅 lite 挂载后(g_mouse_track=True)才上报光标移动；
# 这样沉浸式体验与普通窗口的本地鼠标事件互不干扰。
g_mouse_track = False
_g_out_lock = threading.Lock()  # stdout 写锁（轮询线程与命令线程并发写）
# 鼠标轮询间隔（秒），由主进程按性能档位下发。默认 16ms≈60fps 保持原有交互流畅度；
# 省电档可放宽到 100ms，把线程唤醒次数与 IPC 流量降一个数量级。
g_poll_interval = 0.016


def attach(hwnd):
    """把窗口挂到桌面背景层。返回 (ok: bool, error: str|None)。"""
    global g_hwnd, g_saved_ex, g_saved_style, g_attached, g_mouse_track
    if g_attached:
        return True, None
    if not hwnd:
        return False, "no-hwnd"

    worker = find_wallpaper_workerw()
    if not worker:
        return False, "no-workerw"

    sys.stderr.write("attach: worker=0x%x hwnd=0x%x\n" % (int(worker or 0), int(hwnd or 0)))
    sys.stderr.flush()

    g_saved_ex = user32.GetWindowLongPtrW(hwnd, GWL_EXSTYLE)
    g_saved_style = user32.GetWindowLongPtrW(hwnd, GWL_STYLE)

    # 经典壁纸挂载做法：把窗口转为背景层(WorkerW)的「子窗口」。
    # - 必须设置 WS_CHILD 才能真正嵌进背景层、落在桌面图标之下；
    # - 去掉 WS_POPUP（Electron 全屏窗口默认带此样式，会使窗口始终置顶、盖住图标/任务栏）；
    # - 去掉所有「非客户区」样式位（标题栏 WS_CAPTION、边框 WS_BORDER / WS_THICKFRAME、
    #   系统菜单 WS_SYSMENU、最大/最小化按钮）：这些位是 setFullScreen(false) 后 Electron 给
    #   普通窗口加上的，若不清除，子窗口仍自带标题栏和左右边框，webContents（客户区）会被
    #   内缩，桌面上就出现「两边空白 / 顶部白条」。清掉后客户区 == 整个窗口矩形，壁纸才铺满；
    # - 加上 WS_CLIPCHILDREN | WS_CLIPSIBLINGS，避免与兄弟窗口互相干扰重绘。
    new_style = (
        g_saved_style
        & ~WS_POPUP
        & ~WS_CAPTION
        & ~WS_BORDER
        & ~WS_THICKFRAME
        & ~WS_SYSMENU
        & ~WS_MINIMIZEBOX
        & ~WS_MAXIMIZEBOX
        | WS_CHILD
        | WS_VISIBLE
        | WS_CLIPCHILDREN
        | WS_CLIPSIBLINGS
    )
    user32.SetWindowLongPtrW(hwnd, GWL_STYLE, new_style)

    if not user32.SetParent(hwnd, worker):
        return False, "setparent-failed"

    # 鼠标穿透 + 不抢焦点；并清掉任何 WS_EX_TOPMOST，确保窗口沉到最底层（HWND_BOTTOM）。
    ex = (g_saved_ex | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE) & ~WS_EX_TOPMOST
    user32.SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex)

    hmon = user32.MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST)
    mi = MONITORINFO()
    mi.cbSize = ctypes.sizeof(mi)
    if not user32.GetMonitorInfoA(hmon, ctypes.byref(mi)):
        return False, "no-monitor"
    r = mi.rcMonitor
    user32.SetWindowPos(
        hwnd, HWND_BOTTOM, r.left, r.top,
        r.right - r.left, r.bottom - r.top,
        SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_FRAMECHANGED
    )

    g_hwnd = hwnd
    g_attached = True
    g_mouse_track = True  # 进入 lite：开始上报鼠标移动，驱动网页壁纸交互
    sys.stderr.write("attach: OK (window mounted behind desktop)\n")
    sys.stderr.flush()
    return True, None


def detach():
    global g_hwnd, g_saved_ex, g_saved_style, g_attached, g_mouse_track
    if not g_attached or not g_hwnd:
        return True
    user32.SetParent(g_hwnd, None)
    user32.SetWindowLongPtrW(g_hwnd, GWL_EXSTYLE, g_saved_ex)
    if g_saved_style:
        user32.SetWindowLongPtrW(g_hwnd, GWL_STYLE, g_saved_style)
    user32.SetWindowPos(
        g_hwnd, 1, 0, 0, 0, 0,
        SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED | SWP_SHOWWINDOW
    )
    g_hwnd = None
    g_attached = False
    g_mouse_track = False  # 退出 lite：停止上报鼠标移动
    return True


def set_ex_style(hwnd, add, remove):
    """原子地增删扩展样式位（add/remove 为 0 表示不操作）。"""
    cur = user32.GetWindowLongPtrW(hwnd, GWL_EXSTYLE)
    new = (cur | (add or 0)) & ~(remove or 0)
    user32.SetWindowLongPtrW(hwnd, GWL_EXSTYLE, new)
    return new


def interactive(on):
    """设置弹窗开/关时，临时改变窗口的可交互性（仅 lite 已挂载时生效）。

    on=True （弹窗打开）：把窗口从桌面背景层「提升」为可交互顶层窗口——脱离 WorkerW、
        去掉 WS_EX_TRANSPARENT（点击穿透）与 WS_EX_NOACTIVATE（不抢焦点）、并置顶，
        这样浮在桌面图标 / 任务栏之上，弹窗里的按钮才点得到。
    on=False（弹窗关闭）：重新沉回桌面背景层——恢复 WS_CHILD、压到 HWND_BOTTOM、
        重新加上点击穿透，壁纸继续沉在图标之下。
    """
    global g_hwnd, g_attached
    if not g_hwnd or not g_attached:
        return
    if on:
        # 1) 脱离背景层，成为顶层窗口（位于桌面图标 / 任务栏之上）
        user32.SetParent(g_hwnd, None)
        # 2) 去掉 WS_CHILD（顶层窗口不应带此位），去掉点击穿透 + 不抢焦点
        cur = user32.GetWindowLongPtrW(g_hwnd, GWL_STYLE)
        user32.SetWindowLongPtrW(g_hwnd, GWL_STYLE, cur & ~WS_CHILD)
        set_ex_style(g_hwnd, 0, WS_EX_TRANSPARENT | WS_EX_NOACTIVATE)
        # 3) 置顶并铺满整屏，确保浮在桌面图标之上、且不被其他窗口压住
        hmon = user32.MonitorFromWindow(g_hwnd, MONITOR_DEFAULTTONEAREST)
        mi = MONITORINFO()
        mi.cbSize = ctypes.sizeof(MONITORINFO)
        if user32.GetMonitorInfoA(hmon, ctypes.byref(mi)):
            r = mi.rcMonitor
            user32.SetWindowPos(
                g_hwnd, HWND_TOPMOST, r.left, r.top,
                r.right - r.left, r.bottom - r.top,
                SWP_SHOWWINDOW | SWP_FRAMECHANGED
            )
        else:
            user32.SetWindowPos(
                g_hwnd, HWND_TOPMOST, 0, 0, 0, 0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW | SWP_FRAMECHANGED
            )
        sys.stderr.write("interactive: lifted to top-level (settings open)\n")
        sys.stderr.flush()
    else:
        # 1) 重新挂回背景层：恢复 WS_CHILD 等子窗口样式位
        worker = find_wallpaper_workerw()
        if not worker:
            return
        cur = user32.GetWindowLongPtrW(g_hwnd, GWL_STYLE)
        user32.SetWindowLongPtrW(
            g_hwnd, GWL_STYLE,
            cur | WS_CHILD | WS_VISIBLE | WS_CLIPCHILDREN | WS_CLIPSIBLINGS
        )
        if not user32.SetParent(g_hwnd, worker):
            return
        # 2) 重新加回点击穿透 + 不抢焦点，并清掉 WS_EX_TOPMOST（之前被置顶加上的）
        set_ex_style(g_hwnd, WS_EX_TRANSPARENT | WS_EX_NOACTIVATE, WS_EX_TOPMOST)
        # 3) 压到最底层并铺满整屏
        hmon = user32.MonitorFromWindow(g_hwnd, MONITOR_DEFAULTTONEAREST)
        mi = MONITORINFO()
        mi.cbSize = ctypes.sizeof(MONITORINFO)
        if not user32.GetMonitorInfoA(hmon, ctypes.byref(mi)):
            return
        r = mi.rcMonitor
        user32.SetWindowPos(
            g_hwnd, HWND_BOTTOM, r.left, r.top,
            r.right - r.left, r.bottom - r.top,
            SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_FRAMECHANGED
        )
        sys.stderr.write("interactive: dropped back to desktop background (settings closed)\n")
        sys.stderr.flush()


def send_event(obj):
    line = json.dumps(obj)
    # 钩子线程（mouse-move）与命令线程（attach 响应等）都会写 stdout，加锁防止行间交错
    with _g_out_lock:
        sys.stdout.write(line + "\n")
        sys.stdout.flush()


def _mouse_poll_thread():
    """独立线程：以 ~60fps 轮询全局光标位置与左键状态（替代 WH_MOUSE_LL 低级钩子）。

    选择轮询而非低级钩子的原因：低级钩子的回调依赖「安装它的那条线程的消息泵」，在
    Electron 子进程 + 多线程序列化场景下偶发不触发（钩子装上了，但系统回调收不到），
    导致 mouse-move 事件整条链路断在 helper 端。而 GetCursorPos 直接读取系统光标位置，
    与窗口是否点击穿透 / 沉在桌面图标之下无关，跨进程/线程都稳定可靠。
    仅在 lite 挂载后(g_mouse_track=True)才上报；坐标变化才发，天然去重。

    另外用 GetAsyncKeyState(VK_LBUTTON) 检测左键按下/抬起的边沿，上报 mouse-down /
    mouse-up，让网页壁纸也能响应点击（lite 下窗口点击穿透，DOM 事件完全收不到）。
    """
    last_x = None
    last_y = None
    prev_down = False
    started_logged = False
    while True:
        # 未挂载（沉浸式体验）时用较长间隔空转，不必 60fps 唤醒；挂载后按性能档位间隔轮询
        time.sleep(g_poll_interval if g_mouse_track else 0.2)
        if not g_mouse_track:
            last_x = last_y = None
            prev_down = False
            started_logged = False
            continue
        pt = POINT()
        if not user32.GetCursorPos(ctypes.byref(pt)):
            continue
        x = int(pt.x)
        y = int(pt.y)
        # 按键边沿检测必须放在「坐标去重」之前：鼠标静止时按下/抬起同样要上报。
        down = bool(user32.GetAsyncKeyState(VK_LBUTTON) & 0x8000)
        if down != prev_down:
            prev_down = down
            send_event({"event": "mouse-down" if down else "mouse-up", "x": x, "y": y})
        if x == last_x and y == last_y:
            continue
        last_x, last_y = x, y
        if not started_logged:
            sys.stderr.write("mouse poll: started reporting cursor (lite mode)\n")
            sys.stderr.flush()
            started_logged = True
        send_event({"event": "mouse-move", "x": x, "y": y})


def main():
    global g_poll_interval
    send_event({"event": "ready"})
    # 启动全局鼠标轮询线程：仅 lite 挂载后上报光标移动，用于驱动网页壁纸交互
    # （lite 窗口 WS_EX_TRANSPARENT 对命中测试透明，普通 DOM 鼠标事件收不到，必须走全局轮询）
    try:
        threading.Thread(target=_mouse_poll_thread, daemon=True).start()
    except Exception as e:
        sys.stderr.write("mouse poll thread start failed: %s\n" % (e,))
        sys.stderr.flush()
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except ValueError:
            continue
        cmd = msg.get("cmd")
        if cmd == "attach":
            hwnd = parse_hwnd(msg.get("hwnd"))
            ok, err = attach(hwnd)
            if not ok:
                sys.stderr.write("attach failed: %s\n" % (err or "unknown"))
                sys.stderr.flush()
            send_event({"event": "attached", "ok": ok, "error": err})
        elif cmd == "detach":
            ok = detach()
            send_event({"event": "detached", "ok": ok})
        elif cmd == "interactive":
            interactive(bool(msg.get("on")))
            send_event({"event": "interactive", "ok": True, "on": bool(msg.get("on"))})
        elif cmd == "perf":
            # 性能档位 → 轮询间隔（秒）。钳制在 8ms~250ms，防止异常值把线程饿死或刷爆 IPC。
            try:
                iv = float(msg.get("interval"))
                if 0.008 <= iv <= 0.25:
                    g_poll_interval = iv
            except (TypeError, ValueError):
                pass
        elif cmd == "ping":
            send_event({"event": "pong"})
        elif cmd == "quit":
            break
    detach()
    send_event({"event": "bye"})


if __name__ == "__main__":
    main()
