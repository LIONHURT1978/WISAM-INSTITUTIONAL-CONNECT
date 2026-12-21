@echo off
setlocal
net session >nul 2>&1
if not "%errorlevel%"=="0" (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
cd /d "%~dp0..\.."
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-lan-server.ps1"
if not "%errorlevel%"=="0" (
  echo.
  echo WISAM server setup failed. Review the error above.
  pause
  exit /b 1
)
echo.
echo WISAM local server setup finished.
pause
