#!/usr/bin/env python3
# foreground-watcher.py
# ---------------------------------------------------------------------------
# 前台窗口变化监视器（「新开应用反馈」用）。
#
# 只做只读的 Win32 查询：轮询 GetForegroundWindow，拿到新窗口后用
# DwmGetWindowAttribute(DWMWA_EXTENDED_FRAME_BOUNDS) 取它**可见**的边框位置。
# 绝不调用 SetWindowPos / SetLayeredWindowAttributes 等写操作——不改动目标窗口，
# 也不会因为对方进程卡住而拖慢自己。
#
# 协议（stdio，每行一条 JSON，UTF-8 纯 ASCII 输出）：
#   输入: {"cmd":"quit"}             退出
#         {"cmd":"interval","ms":120} 调整轮询间隔（40~1000ms）
#   输出: {"event":"ready"}
#         {"event":"foreground","hwnd":"0x...","pid":1234,
#          "title":"...", "cls":"...", "x":..,"y":..,"w":..,"h":..}
#
# 主进程（src/main/windowFeedback.js）负责：
#   - 过滤自身 PID 与桌面/任务栏等 shell 窗口；
#   - 去重（同一个 hwnd 短时间内不重复触发）；
#   - 在自己创建的透明置顶窗口里播放光晕动画。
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

# 这些窗口不是「应用窗口」：桌面本体、壁纸层、任务栏、通知区域。
# 过滤掉可以避免切换桌面 / 点击任务栏时误触发反馈。
SHELL_CLASSES = {
    "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd",
    "NotifyIconOverflowWindow", "Windows.UI.Core.CoreWindow"
}


class RECT(ctypes.Structure):
    _fields_ = [
        ("left", wintypes.LONG),
        ("top", wintypes.LONG),
        ("right", wintypes.LONG),
        ("bottom", wintypes.LONG),
    ]


# ---- Win32 类型声明（64 位安全：HWND 必须是指针宽度）----
user32.GetForegroundWindow.argtypes = []
user32.GetForegroundWindow.restype = wintypes.HWND
user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user32.GetWindowThreadProcessId.restype = wintypes.DWORD
user32.IsIconic.argtypes = [wintypes.HWND]
user32.IsIconic.restype = wintypes.BOOL
user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(RECT)]
user32.GetWindowRect.restype = wintypes.BOOL
user32.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user32.GetClassNameW.restype = ctypes.c_int
user32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user32.GetWindowTextW.restype = ctypes.c_int

if dwmapi is not None:
    dwmapi.DwmGetWindowAttribute.argtypes = [
        wintypes.HWND, wintypes.DWORD, ctypes.POINTER(RECT), wintypes.DWORD
    ]
    dwmapi.DwmGetWindowAttribute.restype = ctypes.c_long  # HRESULT

g_interval = 0.12
g_stop = threading.Event()

# ---- 父进程存活看护 ----
# 主进程被强杀（任务管理器 / 崩溃）时，stdin 的写端在 Windows 上可能被后续进程继承，
# 读不到 EOF，脚本会变成孤儿一直每 120ms 轮询。这里按 PID 直接判活，父进程一没就退出。
kernel32 = ctypes.windll.kernel32
SYNCHRONIZE = 0x00100000
WAIT_OBJECT_0 = 0x0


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
            # stdin 还阻塞着，直接结束进程；调用方已消失，无需清理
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
    # ensure_ascii=True：stdout 只输出 ASCII，彻底绕开控制台代码页差异；
    # 主进程用 JSON.parse 还原 Unicode 标题。
    sys.stdout.write(json.dumps(obj, ensure_ascii=True, separators=(",", ":")) + "\n")
    sys.stdout.flush()


def window_bounds(hwnd):
    """取窗口在屏幕上的可见矩形。DWM 边框不含 Windows 10/11 的隐形阴影留出边距。"""
    rect = RECT()
    if dwmapi is not None:
        hr = dwmapi.DwmGetWindowAttribute(
            hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, ctypes.byref(rect), ctypes.sizeof(rect)
        )
        if hr == 0:
            return rect
    if not user32.GetWindowRect(hwnd, ctypes.byref(rect)):
        return None
    return rect


def poll_loop():
    last_hwnd = None
    while not g_stop.wait(g_interval):
        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            last_hwnd = None
            continue
        # 同一个窗口在前台停留时不重复上报；切走再切回会重新上报，
        # 主进程再做一次时间窗去重，避免 Alt+Tab 来回切时连续闪。
        if hwnd == last_hwnd:
            continue
        last_hwnd = hwnd

        try:
            if user32.IsIconic(hwnd):
                continue  # 最小化窗口没有可绘制区域

            cls_buf = ctypes.create_unicode_buffer(256)
            user32.GetClassNameW(hwnd, cls_buf, 256)
            cls = cls_buf.value
            if cls in SHELL_CLASSES:
                continue

            pid = wintypes.DWORD()
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))

            title_buf = ctypes.create_unicode_buffer(512)
            user32.GetWindowTextW(hwnd, title_buf, 512)

            rect = window_bounds(hwnd)
            if rect is None:
                continue
            w = int(rect.right - rect.left)
            h = int(rect.bottom - rect.top)
            if w < 80 or h < 60 or w > 20000 or h > 20000:
                continue  # 异常尺寸（正在创建/销毁的窗口）跳过

            send_event({
                "event": "foreground",
                "hwnd": hex(hwnd),
                "pid": int(pid.value),
                "title": title_buf.value[:120],
                "cls": cls,
                "x": int(rect.left),
                "y": int(rect.top),
                "w": w,
                "h": h,
            })
        except Exception as exc:
            # 单次查询失败不能让监视线程退出（目标窗口可能正在销毁）
            sys.stderr.write("foreground poll: %s\n" % (exc,))
            sys.stderr.flush()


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
