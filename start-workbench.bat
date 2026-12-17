@echo off
title Personal Workbench
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found. Please install Node.js 22+ first.
  pause
  exit /b 1
)

rem Open the browser after the server has 2 seconds to boot
start "" /min cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:5175"

echo Personal Workbench starting at http://localhost:5175  (Ctrl+C to stop)
node server.js

echo.
echo Server stopped.
pause
