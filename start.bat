@echo off
cd /d "%~dp0system"
start "" http://localhost:8080/
node server.js
pause
