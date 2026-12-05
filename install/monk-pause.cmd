@echo off
rem Monk: pause. Asks Windows for admin first (click Yes).
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
title Monk: pause
node "%~dp0pause.mjs" pause
echo.
pause
