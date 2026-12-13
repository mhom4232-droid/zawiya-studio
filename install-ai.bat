@echo off
title Optional AI background removal
cd /d "%~dp0"
if not exist logs mkdir logs
echo Installing the OPTIONAL smart background-removal feature.
echo Large download (about 700MB), needs internet. The studio works without it.
call npm install @imgly/background-removal-node --no-audit --no-fund >> logs\install.log 2>&1
if errorlevel 1 (echo [!] Failed - see logs\install.log) else (echo Done. Restart the studio.)
pause
