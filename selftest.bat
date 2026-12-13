@echo off
title Zawiya Studio self-test
cd /d "%~dp0"
node tools\selftest.js
echo.
pause
