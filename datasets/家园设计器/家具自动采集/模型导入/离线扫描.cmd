@echo off
setlocal DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
chcp 65001 >nul
if "%~1"=="" (
  node import.cjs
) else (
  node import.cjs "%~f1" 
)
if errorlevel 1 echo Failed. Please check the messages above.
popd
pause
