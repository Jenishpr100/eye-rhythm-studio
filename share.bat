@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get version 22 or 24 from https://nodejs.org, then run this again.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing, first time only...
  call npm install
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
call npm run share
pause
