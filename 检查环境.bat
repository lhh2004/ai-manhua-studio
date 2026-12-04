@echo off
chcp 65001 >nul
setlocal

REM ============================================================
REM  环境自检：双击运行，逐项检查为什么应用可能打不开
REM  - Node 运行时是否可用
REM  - 端口是否被占用（占用不阻断，服务会自动换端口）
REM  - 数据目录是否可写
REM  - ffmpeg / 中文字体 / 素材库是否能找到
REM  全部通过后再去双击「启动漫剧工具.bat」
REM ============================================================

cd /d "%~dp0"

set "NODE_CMD="
if exist "%~dp0node.exe" (
    set "NODE_CMD=%~dp0node.exe"
) else (
    where node >nul 2>nul
    if "%errorlevel%"=="0" ( set "NODE_CMD=node" )
)

if "%NODE_CMD%"=="" (
    echo.
    echo [阻断] 没有找到任何可用的 Node 运行时。
    echo        本目录应包含 node.exe，请确认它没有被移动或删除。
    echo.
    pause
    exit /b 1
)

"%NODE_CMD%" lib\doctor.mjs
echo.
pause
