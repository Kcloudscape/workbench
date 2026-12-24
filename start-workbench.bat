@echo off
setlocal EnableExtensions
title Personal Workbench
cd /d "%~dp0"

rem Workbench needs Node.js 22.5+ because storage uses the built-in node:sqlite
rem module. Other tools on PATH may ship their own old node.exe, so every
rem candidate is tested instead of trusting the first "where node" hit.
set "APP_NODE="

if defined WORKBENCH_NODE call :try_node "%WORKBENCH_NODE%"

for /f "delims=" %%P in ('where node 2^>nul') do call :try_node "%%P"

if not defined APP_NODE call :try_node "%ProgramFiles%\nodejs\node.exe"
if not defined APP_NODE call :try_node "%ProgramFiles(x86)%\nodejs\node.exe"
if not defined APP_NODE call :try_node "%LOCALAPPDATA%\Programs\nodejs\node.exe"
if not defined APP_NODE call :try_node "%APPDATA%\nvm\current\node.exe"
if not defined APP_NODE call :try_node "%USERPROFILE%\scoop\apps\nodejs\current\node.exe"
if not defined APP_NODE call :try_node "%USERPROFILE%\scoop\apps\nodejs-lts\current\node.exe"
if defined NVM_HOME if not defined APP_NODE call :try_node "%NVM_HOME%\current\node.exe"

if not defined APP_NODE for /d %%D in ("%APPDATA%\nvm\v*") do call :try_node "%%~fD\node.exe"
if defined NVM_HOME if not defined APP_NODE for /d %%D in ("%NVM_HOME%\v*") do call :try_node "%%~fD\node.exe"
if not defined APP_NODE for /d %%D in ("%USERPROFILE%\.workbuddy\binaries\node\versions\*") do call :try_node "%%~fD\node.exe"
if not defined APP_NODE for /d %%D in ("%APPDATA%\fnm\node-versions\v*\installation") do call :try_node "%%~fD\node.exe"
if not defined APP_NODE for /d %%D in ("%LOCALAPPDATA%\Volta\tools\image\node\*") do call :try_node "%%~fD\node.exe"

if not defined APP_NODE (
  echo [ERROR] No usable Node.js found. Workbench needs Node.js 22.5 or newer
  echo         ^(it uses the built-in node:sqlite module^).
  echo.
  echo Node candidates found on PATH:
  where node 2>nul
  echo.
  echo Install Node.js 22 LTS from https://nodejs.org/ and run this file again.
  echo Or set WORKBENCH_NODE to the full path of a node.exe before running, e.g.
  echo   set WORKBENCH_NODE=C:\Program Files\nodejs\node.exe
  pause
  exit /b 1
)

rem Open the browser after the server has 2 seconds to boot
start "" /min cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:5175"

echo Node: "%APP_NODE%"
echo Personal Workbench starting at http://localhost:5175  (Ctrl+C to stop)
echo.
"%APP_NODE%" server.js

echo.
echo Server stopped.
pause
exit /b 0

:try_node
if defined APP_NODE exit /b 0
if "%~1"=="" exit /b 0
if not exist "%~1" exit /b 0
"%~1" -e "require('node:sqlite')" >nul 2>nul
if errorlevel 1 exit /b 0
set "APP_NODE=%~1"
exit /b 0
