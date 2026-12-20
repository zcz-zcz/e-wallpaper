cmake_minimum_required(VERSION 3.10)
project(wallpaper-helper CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

add_executable(wallpaper-helper wallpaper-helper.cpp)
target_link_libraries(wallpaper-helper user32)

# 保留控制台子系统，确保 stdio 与 Electron 主进程通信；运行时由 Electron 以
# windowsHide:true 拉起，不会闪出控制台窗口。
if(MSVC)
  target_link_options(wallpaper-helper PRIVATE /SUBSYSTEM:CONSOLE)
endif()
