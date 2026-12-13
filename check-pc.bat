@echo off
title Zawiya Studio PC check
cd /d "%~dp0"
echo ===== PC CHECK =====
echo.
echo [1] Node.js:
where node 2>nul && node -v || echo     NOT installed - get the LTS from nodejs.org
echo.
echo [2] Browser (Chrome or Edge):
set FOUND=0
for %%P in ("%ProgramFiles%\Google\Chrome\Application\chrome.exe" "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" "%LocalAppData%\Google\Chrome\Application\chrome.exe" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe") do if exist %%P (echo     found: %%~P & set FOUND=1)
if "%FOUND%"=="0" echo     Chrome or Edge NOT found
echo.
echo [3] Libraries:
node tools\precheck.js
echo.
echo [4] Folder path (short English path is best, e.g. C:\zawiya-studio, not Downloads or OneDrive):
echo     %CD%
echo.
echo [5] Last errors:
if exist logs\error.log (powershell -nologo -command "Get-Content logs\error.log -Tail 15") else echo     none
echo.
pause
