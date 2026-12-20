@echo off
REM 编译 wallpaper-helper.exe
REM 需要以下编译器之一：
REM   - MinGW-w64 的 g++（推荐；winget install BrechtSanders.WinLibs.POSIX.UCRT）
REM   - Visual Studio 的 cl.exe（在 Developer Command Prompt 中运行）
REM 产物 wallpaper-helper.exe 放在本目录（wallpaper-helper\），
REM 这样 Electron 主进程（src/main/wallpaperBridge.js）才能自动找到它。

setlocal enabledelayedexpansion

REM 1) 优先用 PATH 里已有的 g++
where g++ >nul 2>nul
if %errorlevel%==0 (
  g++ -O2 -static wallpaper-helper.cpp -o wallpaper-helper.exe -luser32
  if %errorlevel%==0 ( echo [OK] 已用 MinGW 编译：wallpaper-helper.exe & goto :done )
)

REM 2) 自动定位 WinLibs / MinGW-w64 安装目录里的 g++.exe
set "GPP="
for %%D in (
  "C:\Program Files\WinLibs"
  "C:\Program Files (x86)\WinLibs"
  "C:\Program Files\mingw-w64"
  "C:\mingw64"
  "%~dp0"
) do (
  if exist "%%~D" (
    for /r "%%~D" %%F in (g++.exe) do (
      if not defined GPP set "GPP=%%~dpF"
    )
  )
)
if defined GPP (
  echo 找到 g++：!GPP!
  "!GPP!g++.exe" -O2 -static wallpaper-helper.cpp -o wallpaper-helper.exe -luser32
  if %errorlevel%==0 ( echo [OK] 已用 MinGW 编译：wallpaper-helper.exe & goto :done )
)

REM 3) 尝试 MSVC 的 cl.exe
where cl >nul 2>nul
if %errorlevel%==0 (
  cl /O2 /EHsc wallpaper-helper.cpp /link user32.lib /out:wallpaper-helper.exe
  if %errorlevel%==0 ( echo [OK] 已用 MSVC 编译：wallpaper-helper.exe & goto :done )
)

echo 未找到 g++ 或 cl。请先安装 MinGW-w64（winget install BrechtSanders.WinLibs.POSIX.UCRT），
echo 或在 Visual Studio 的 Developer Command Prompt 中运行本脚本。
exit /b 1

:done
endlocal
