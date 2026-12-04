@echo off
chcp 65001 >nul
setlocal

REM ============================================================
REM  一键启动 —— 本地 ComfyUI + 漫剧工作台
REM  双击本文件：先把 ComfyUI 拉起来（新窗口），再启动漫剧工具
REM  两个窗口都别关，关掉哪个就停哪个服务
REM ============================================================

cd /d "%~dp0"

set "COMFY=F:\商业2.0\ComfyUI\启动ComfyUI.bat"

if exist "%COMFY%" (
    echo [1/2] 启动本地 ComfyUI 锁脸服务（新窗口，会自动打开浏览器）...
    start "ComfyUI 锁脸服务" "%COMFY%"
    timeout /t 3 >nul
) else (
    echo [提示] 没找到 ComfyUI 启动器：%COMFY%
    echo        没装 ComfyUI 也能用，配图会继续走云端接口。
    echo.
)

echo [2/2] 启动漫剧工作台（浏览器会自动打开 http://127.0.0.1:8848）...
echo.

call "%~dp0启动漫剧工具.bat"
