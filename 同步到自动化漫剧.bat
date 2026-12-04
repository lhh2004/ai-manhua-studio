@echo off
chcp 65001 >nul
cd /d "%~dp0"

REM ============================================================
REM  把当前最新代码同步到 F:\商业2.0\自动化漫剧
REM  每次新增 / 修改功能后运行一次即可，发布目录保持最新
REM  只同步软件本体，不动发布目录里已有的项目数据
REM ============================================================

if not exist "node.exe" (
    echo [错误] 缺少 node.exe，无法同步。
    pause & exit /b 1
)

node.exe "sync_automation.mjs"

echo.
pause
