@echo off
chcp 65001 >nul
setlocal

REM ============================================================
REM  打包分享版：把本应用连同 Node 运行时、ffmpeg 一起压成一个 zip
REM  产物：分享包\AI漫剧全流程-完整版.zip （约 84MB，可直接微信传输）
REM  接收方：解压后双击「启动漫剧工具.bat」即可使用，无需安装任何东西
REM
REM  说明：打包逻辑写在 _make_share_zip.mjs 里，用 Node 内置 zlib 压缩，
REM        不依赖 PowerShell（部分安全软件会拦截 PowerShell 的删除/覆盖操作）。
REM ============================================================

cd /d "%~dp0"

if not exist "node.exe" (
    echo [错误] 缺少 node.exe，无法打包。
    pause & exit /b 1
)
if not exist "bin\ffmpeg.exe" (
    echo [提示] bin\ffmpeg.exe 不存在，将尝试从本机资源目录复制…
    if not exist "bin" mkdir "bin"
    copy /y "F:\商业2.0\视频剪辑工具\resources\ffmpeg\ffmpeg.exe" "bin\" >nul
    copy /y "F:\商业2.0\视频剪辑工具\resources\ffmpeg\ffprobe.exe" "bin\" >nul
)
if not exist "分享包" mkdir "分享包"

echo.
echo 正在打包（约需 1-2 分钟，请勿关闭窗口）…
echo.

node.exe "_make_share_zip.mjs"

if errorlevel 1 (
    echo.
    echo [错误] 打包失败，请把上面的报错信息截图反馈。
) else (
    echo.
    echo 微信发送方式：把 分享包\AI漫剧全流程-完整版.zip 直接拖进聊天窗口即可。
    echo 接收方保存到电脑 → 解压 → 双击「启动漫剧工具.bat」。
)
echo.
pause
