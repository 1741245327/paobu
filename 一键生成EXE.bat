@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title 乐跑管理系统 - 一键生成EXE

echo ==========================================
echo       乐跑管理系统 - 一键生成 Windows EXE
echo ==========================================
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js。请先安装 Node.js 22 LTS。
  pause
  exit /b 1
)
node -v
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
echo.
echo [1/3] 安装项目依赖...
call npm install
if errorlevel 1 goto failed
echo.
echo [2/3] 重建 SQLite 原生组件...
call npx electron-rebuild -f -w better-sqlite3
if errorlevel 1 goto failed
echo.
echo [3/3] 正在生成 Windows 安装程序...
call npm run dist
if errorlevel 1 goto failed
echo.
echo ==========================================
echo 打包完成。请打开 release 文件夹查找 Setup.exe。
echo ==========================================
explorer "%~dp0release"
pause
exit /b 0
:failed
echo.
echo [失败] 打包未完成。请保留本窗口截图发给技术支持。
echo 如提示无法创建 symbolic link，请在 Windows 设置中开启开发人员模式，
echo 或右键本脚本选择“以管理员身份运行”，然后重新执行。
pause
exit /b 1
