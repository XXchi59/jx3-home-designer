@echo off
setlocal
pushd "%~dp0" || exit /b 1
chcp 65001 >nul
node menu.cjs
if errorlevel 1 echo Failed. Please check the messages above.
popd
pause

