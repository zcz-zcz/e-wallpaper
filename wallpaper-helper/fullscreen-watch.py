#!/usr/bin/env python3
# fullscreen-watch.py
# ---------------------------------------------------------------------------
# 全屏前台窗口监视器（眸光伙伴浮窗避让用）。
#
# 只做只读 Win32 查询：轮询 GetForegroundWindow，用
# DwmGetWindowAttribute(DWMWA_EXTENDED_FRAME_BOUNDS) 取窗口可见矩形，
# 再和它所在显示器的完整矩形（rcMonitor，不是工作区 rcWork）比较，
# 判断前台应用是否处于全屏（无边框全屏游戏 / 浏览器 F11 / 播放器全屏）。
# 不调用任何 SetWindowPos 之类的写操作，绝不改动其它窗口。
#
# 协议（stdio，每行一条 JSON，UTF-8 纯 ASCII 输出）：
#   输入: {"cmd":"quit"}              退出
#         {"cmd":"interval","ms":120}  调整轮询间隔（40~1000ms）
#   输出: {"event":"fullscreen","fullscreen":true,"hwnd":"0x..","pid":1234,
#          "title":"..","cls":"..","monitor":[l,t,r,b]}
#         {"event":"fullscreen","fullscreen":false}
# 仅在状态变化时上报（启动后先报一次当前状态）。
# ---------------------------------------------------------------------------
import sys
import os
import json
import ctypes
import threading
import time
from ctypes import wintypes

user32 = ctypes.windll.user32
try:
    dwmapi = ctypes.windll.dwmapi
except Exception:  # 极老的 Windows 没有 DWM，回退到 GetWindowRect
    dwmapi = None

DWMWA_EXTENDED_FRAME_BOUNDS = 9
DWMWA_CLOAKED = 14
MONITOR_DEFAULTTONEAREST = 2
# 允许几像素误差（部分无边框全屏窗口带不可见阴影/边框）
TOL = 8

# 桌面本体 / 任务栏 / 通知区域不是「全屏应用」，否则点桌面就会误判
SHELL_CLASSES = {
    "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd",
    "NotifyIconOverflowWindow", "Windows.UI.Core.CoreWindow",
    "MultitaskingViewFrame", "ForegroundStaging",
}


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


user32.GetForegroundWindow.argtypes = []
user32.GetForegroundWindow.restype = wintypes.HWND
user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user32.GetWindowThreadProcessId.restype = wintypes.DWORD
user32.IsIconic.argtypes = [wintypes.HWND]
user32.IsIconic.restype = wintypes.BOOL
user32.IsWindowVisible.argtypes = [wintypes.HWND]
user32.IsWindowVisible.restype = wintypes.BOOL
user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(RECT)]
user32.GetWindowRect.restype = wintypes.BOOL
user32.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user32.GetClassNameW.restype = ctypes.c_int
user32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user32.GetWindowTextW.restype = ctypes.c_int
user32.MonitorFromWindow.argtypes = [wintypes.HWND, wintypes.DWORD]
user32.MonitorFromWindow.restype = wintypes.HANDLE
user32.GetMonitorInfoW.argtypes = [wintypes.HANDLE, ctypes.POINTER(MONITORINFO)]
user32.GetMonitorInfoW.restype = wintypes.BOOL

if dwmapi is not None:
    dwmapi.DwmGetWindowAttribute.argtypes = [
        wintypes.HWND, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD
    ]
    dwmapi.DwmGetWindowAttribute.restype = ctypes.c_long

g_interval = 0.12
g_stop = threading.Event()

# ---- 父进程存活看护（父进程被强杀时不残留孤儿轮询进程）----
kernel32 = ctypes.windll.kernel32
SYNCHRONIZE = 0x00100000
WAIT_OBJECT_0 = 0


def parent_alive(pid):
    handle = kernel32.OpenProcess(SYNCHRONIZE, False, pid)
    if not handle:
        return False
    try:
        return kernel32.WaitForSingleObject(handle, 0) != WAIT_OBJECT_0
    finally:
        kernel32.CloseHandle(handle)


def watch_parent(pid):
    while not g_stop.is_set():
        time.sleep(2.0)
        if g_stop.is_set():
            return
        if not parent_alive(pid):
            sys.stderr.write("parent %d gone, exiting\n" % pid)
            sys.stderr.flush()
            os._exit(0)


def parse_parent_pid(argv):
    for i, arg in enumerate(argv):
        if arg == "--parent-pid" and i + 1 < len(argv):
            try:
                return int(argv[i + 1])
            except ValueError:
                return 0
        if arg.startswith("--parent-pid="):
            try:
                return int(arg.split("=", 1)[1])
            except ValueError:
                return 0
    return 0


def send_event(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=True, separators=(",", ":")) + "\n")
    sys.stdout.flush()


def window_bounds(hwnd):
    rect = RECT()
    if dwmapi is not None:
        hr = dwmapi.DwmGetWindowAttribute(
            hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, ctypes.byref(rect), ctypes.sizeof(rect)
        )
        if hr == 0 and (rect.right - rect.left) > 0 and (rect.bottom - rect.top) > 0:
            return rect
    if not user32.GetWindowRect(hwnd, ctypes.byref(rect)):
        return None
    return rect


def is_cloaked(hwnd):
    if dwmapi is None:
        return False
    val = wintypes.DWORD(0)
    try:
        hr = dwmapi.DwmGetWindowAttribute(
            hwnd, DWMWA_CLOAKED, ctypes.byref(val), ctypes.sizeof(val)
        )
        return hr == 0 and val.value != 0
    except Exception:
        return False


def monitor_rect(hwnd):
    hmon = user32.MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST)
    if not hmon:
        return None
    mi = MONITORINFO()
    mi.cbSize = ctypes.sizeof(MONITORINFO)
    if not user32.GetMonitorInfoW(hmon, ctypes.byref(mi)):
        return None
    return mi.rcMonitor


def current_fullscreen():
    """前台窗口若完整盖住其所在显示器则返回描述，否则 None。"""
    hwnd = user32.GetForegroundWindow()
    if not hwnd:
        return None
    try:
        if user32.IsIconic(hwnd) or not user32.IsWindowVisible(hwnd):
            return None
        if is_cloaked(hwnd):
            return None

        cls_buf = ctypes.create_unicode_buffer(256)
        user32.GetClassNameW(hwnd, cls_buf, 256)
        cls = cls_buf.value
        if cls in SHELL_CLASSES:
            return None

        rect = window_bounds(hwnd)
        mon = monitor_rect(hwnd)
        if rect is None or mon is None:
            return None
        w = int(rect.right - rect.left)
        h = int(rect.bottom - rect.top)
        mw = int(mon.right - mon.left)
        mh = int(mon.bottom - mon.top)
        if w <= 0 or h <= 0 or mw <= 0 or mh <= 0:
            return None
        # 必须完整覆盖显示器（留 TOL 容差）；最大化窗口没盖住任务栏，不会命中
        if (rect.left <= mon.left + TOL and rect.top <= mon.top + TOL and
                rect.right >= mon.right - TOL and rect.bottom >= mon.bottom - TOL):
            pid = wintypes.DWORD()
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
            title_buf = ctypes.create_unicode_buffer(512)
            user32.GetWindowTextW(hwnd, title_buf, 512)
            return {
                "hwnd": hex(hwnd),
                "pid": int(pid.value),
                "title": title_buf.value[:120],
                "cls": cls,
                "monitor": [int(mon.left), int(mon.top), int(mon.right), int(mon.bottom)],
            }
        return None
    except Exception as exc:
        # 目标窗口可能正在销毁，单次失败忽略
        sys.stderr.write("fullscreen poll: %s\n" % (exc,))
        sys.stderr.flush()
        return None


def poll_loop():
    last_key = "__uninit__"
    while not g_stop.is_set():
        cur = current_fullscreen()
        key = (cur["hwnd"], tuple(cur["monitor"])) if cur else None
        if key != last_key:
            last_key = key
            if cur:
                evt = {"event": "fullscreen", "fullscreen": True}
                evt.update(cur)
                send_event(evt)
            else:
                send_event({"event": "fullscreen", "fullscreen": False})
        g_stop.wait(g_interval)


def main():
    global g_interval
    parent_pid = parse_parent_pid(sys.argv[1:])
    if parent_pid > 0:
        threading.Thread(target=watch_parent, args=(parent_pid,), daemon=True).start()
    send_event({"event": "ready"})
    threading.Thread(target=poll_loop, daemon=True).start()
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except ValueError:
            continue
        cmd = msg.get("cmd")
        if cmd == "quit":
            break
        if cmd == "interval":
            try:
                ms = int(msg.get("ms"))
                if 40 <= ms <= 1000:
                    g_interval = ms / 1000.0
            except (TypeError, ValueError):
                pass
    g_stop.set()
    send_event({"event": "bye"})


if __name__ == "__main__":
    main()
