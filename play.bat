@echo off
rem San Ventura Mini - starts the local server and opens the game in your browser.
cd /d "%~dp0"
start "" http://localhost:5311
node server.js 5311
