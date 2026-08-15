@echo off
cd /d "%~dp0system"
set "LOBBY240P_OPEN_BROWSER=1"
node server.js
set "LOBBY240P_EXIT_CODE=%ERRORLEVEL%"
pause
exit /b %LOBBY240P_EXIT_CODE%
