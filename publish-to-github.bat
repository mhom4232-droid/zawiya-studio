@echo off
setlocal
cd /d "%~dp0"
echo ============================================
echo  Zawiya Studio - upload to your PRIVATE GitHub repo
echo ============================================
where git >nul 2>nul
if errorlevel 1 (
  echo.
  echo Git is not installed. Install "Git for Windows" from https://git-scm.com/download/win
  echo Then run this file again.
  pause
  exit /b 1
)
echo.
echo Paste your repository address, for example:
echo   https://github.com/YOUR-NAME/zawiya-studio.git
set /p REPO=Repository address: 
if "%REPO%"=="" (
  echo No address entered.
  pause
  exit /b 1
)
if not exist .git git init
git config user.name >nul 2>nul || git config user.name "Zawiya"
git config user.email >nul 2>nul || git config user.email "zawiya@example.com"
git add -A
git commit -m "Zawiya Studio" >nul 2>nul
git branch -M main
git remote remove origin >nul 2>nul
git remote add origin %REPO%
echo.
echo A browser window may open to sign in to GitHub. Approve it.
git push -u origin main
echo.
if errorlevel 1 (echo FAILED - take a screenshot of this window and send it to Claude.) else (echo DONE - your code is on GitHub.)
pause
