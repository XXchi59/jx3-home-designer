@echo off
setlocal DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
chcp 65001 >nul
node watch-ugc.cjs
if errorlevel 1 pause
popd
