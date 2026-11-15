@echo off
setlocal
chcp 65001 >nul
set "SCRIPT_DIR=%~dp0"

if not exist "%SCRIPT_DIR%open-demo.ps1" (
  echo [ERROR] Missing helper: open-demo.ps1
  pause
  exit /b 1
)

set "PS_EXTRA="
if /i "%~1"=="--check" set "PS_EXTRA=-CheckOnly"

where pwsh >nul 2>nul
if not errorlevel 1 (
  pwsh -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT_DIR%open-demo.ps1" %PS_EXTRA%
) else (
  where powershell >nul 2>nul
  if errorlevel 1 (
    echo [ERROR] Neither pwsh nor Windows PowerShell was found.
    pause
    exit /b 1
  )
  powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT_DIR%open-demo.ps1" %PS_EXTRA%
)

set "EXIT_CODE=%ERRORLEVEL%"
if not "%EXIT_CODE%"=="0" pause
exit /b %EXIT_CODE%
