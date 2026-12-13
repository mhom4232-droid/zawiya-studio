@echo off
title Zawiya Studio
cd /d "%~dp0"
if not exist logs mkdir logs
echo ================================================
echo   Zawiya Studio
echo ================================================
echo.

echo %~dp0 | findstr /i "\Temp\ .zip" >nul
if not errorlevel 1 (
  echo [!] This folder is inside a ZIP or Temp folder.
  echo     Right-click the zip, choose Extract All, move the folder to C:\zawiya-studio and run again.
  pause
  exit /b 1
)

where node >nul 2>nul
if errorlevel 1 (
  echo [!] Node.js is not installed. Opening the download page.
  echo     Choose the LTS version, install it with Next Next, then RESTART the PC and run this file again.
  start "" https://nodejs.org/en/download
  pause
  exit /b 1
)
for /f "tokens=*" %%v in ('node -v') do echo Node version: %%v

node tools\precheck.js >nul 2>nul
if errorlevel 1 goto :install
goto :run

:install
echo.
echo Installing core libraries (about 100MB, needs internet, 2-5 minutes). Please wait...
call npm install --omit=optional --no-audit --no-fund >> logs\install.log 2>&1
node tools\precheck.js >nul 2>nul
if errorlevel 1 (
  echo.
  echo [!] Install failed. Check your internet, then run this file again.
  echo     Last lines of the install log:
  powershell -nologo -command "if (Test-Path logs\install.log) { Get-Content logs\install.log -Tail 12 }"
  pause
  exit /b 1
)

:run
set OPEN_BROWSER=1
echo.
echo Studio is starting. Your browser will open by itself. Keep this window open.
echo If the browser does not open, open this address manually:  http://127.0.0.1:4173
echo.
node server.js 2>> logs\error.log
set CODE=%errorlevel%
echo.
echo [!] Studio stopped (exit code %CODE%).
echo ---- last errors ----
powershell -nologo -command "if (Test-Path logs\error.log) { Get-Content logs\error.log -Tail 15 }"
echo ---------------------
echo Send me a screenshot of this window.
pause
