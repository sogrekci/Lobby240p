@echo off
rem Starts Lobby240p: double-click this file (close the window to stop it).
cd /d "%~dp0system" || (
  echo Lobby240p could not open its system folder next to start.bat.
  pause
  exit /b 1
)
where node >nul 2>nul
if errorlevel 1 (
  echo Lobby240p needs Node.js 18 or newer, and this computer has none.
  echo Install it from https://nodejs.org/ and start Lobby240p again.
  pause
  exit /b 1
)
rem start.js starts the chosen version's server, which opens the browser once
rem it listens (set LOBBY240P_OPEN_BROWSER=0: not).
if not defined LOBBY240P_OPEN_BROWSER set "LOBBY240P_OPEN_BROWSER=1"
node "%~dp0system\start.js"
set "LOBBY240P_EXIT_CODE=%ERRORLEVEL%"
pause
exit /b %LOBBY240P_EXIT_CODE%
