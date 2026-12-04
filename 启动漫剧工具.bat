@echo off
chcp 65001 >nul
setlocal

REM ============================================================
REM  AI 漫剧全流程  —— 启动器
REM  1. 优先使用本目录自带的 Node 运行时（node.exe）
REM  2. 找不到自带运行时时，自动退回系统 PATH 中的 node
REM  3. 本应用的 server.js 零第三方依赖，不需要 npm install
REM  4. 本窗口就是服务端窗口，关闭窗口即停止服务
REM ============================================================

cd /d "%~dp0"

set "NODE_CMD="

if exist "%~dp0node.exe" (
    set "NODE_CMD=%~dp0node.exe"
    echo [信息] 使用本目录自带的 Node 运行时
) else (
    where node >nul 2>nul
    if "%errorlevel%"=="0" (
        set "NODE_CMD=node"
        echo [信息] 使用系统已安装的 Node
    ) else (
        echo.
        echo [错误] 没有找到可用的 Node 运行时。
        echo        请确认 node.exe 与批处理文件在同一个文件夹内。
        echo.
        pause
        exit /b 1
    )
)

echo.
echo 正在启动，请稍候（首次运行会自动探测本机 ffmpeg 与素材目录）...
echo.

"%NODE_CMD%" server.js

echo.
echo 服务已停止。
pause
