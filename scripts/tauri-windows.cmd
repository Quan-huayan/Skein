@echo off
rem Skein 的 Windows 构建入口。
rem
rem 为什么需要这个脚本：
rem   cc-rs 的 MSVC 自动探测（find-msvc-tools）目前认不出 VS 18 / MSVC 14.51，
rem   CXX 为空时它找不到 cl.exe；只跑 vcvars 也不够。所以这里做两件事：
rem   进 VS 开发者环境（INCLUDE / LIB / PATH），再把 CC / CXX 显式钉到 cl.exe。
rem
rem 用法（仓库根目录或任意位置）：
rem   scripts\tauri-windows.cmd build
rem   scripts\tauri-windows.cmd build --bundles nsis
rem   scripts\tauri-windows.cmd dev
rem
rem 自定义 VS 位置：设 SKEIN_VCVARS 指向 vcvars64.bat。
setlocal

set "ROOT=%~dp0.."

if defined SKEIN_VCVARS goto have_vcvars

set "PF86=%ProgramFiles(x86)%"
if not defined PF86 set "PF86=%ProgramFiles%"
set "VSWHERE=%PF86%\Microsoft Visual Studio\Installer\vswhere.exe"
if not exist "%VSWHERE%" (
  echo [skein] 找不到 vswhere.exe；装 Visual Studio Build Tools，或设置 SKEIN_VCVARS。
  exit /b 1
)

set "VSDIR="
for /f "usebackq delims=" %%i in (`"%VSWHERE%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSDIR=%%i"
if not defined VSDIR (
  echo [skein] vswhere 找不到带 C++ 工具集的 Visual Studio 安装。
  exit /b 1
)
set "VCVARS=%VSDIR%\VC\Auxiliary\Build\vcvars64.bat"
goto run

:have_vcvars
set "VCVARS=%SKEIN_VCVARS%"

:run
if not exist "%VCVARS%" (
  echo [skein] 找不到 vcvars64.bat：%VCVARS%
  exit /b 1
)

call "%VCVARS%" >nul
if errorlevel 1 (
  echo [skein] vcvars64.bat 执行失败：%VCVARS%
  exit /b 1
)

rem cc-rs 认不出 VS 18，显式指定；vcvars 已经把 cl.exe 放进 PATH。
set "CC=cl.exe"
set "CXX=cl.exe"

where cl >nul 2>nul
if errorlevel 1 (
  echo [skein] 开发者环境里没有 cl.exe，检查 VS 的「使用 C++ 的桌面开发」工作负载。
  exit /b 1
)
where pnpm >nul 2>nul
if errorlevel 1 (
  echo [skein] 找不到 pnpm；先 npm install -g pnpm@12.21.0。
  exit /b 1
)

set "TAURI_ARGS=%*"
if "%TAURI_ARGS%"=="" set "TAURI_ARGS=build"

cd /d "%ROOT%\packages\host"
if errorlevel 1 exit /b 1

pnpm tauri %TAURI_ARGS%
exit /b %errorlevel%
