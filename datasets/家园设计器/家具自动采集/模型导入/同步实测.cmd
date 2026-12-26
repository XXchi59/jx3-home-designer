@echo off
setlocal DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
chcp 65001 >nul
node sync-ugc.cjs
if errorlevel 1 echo Failed. Please check the messages above.
popd
pause
