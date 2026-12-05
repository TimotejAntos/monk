@echo off
rem Monk: install. Asks Windows for admin first (click Yes).
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
title Monk: install
node "%~dp0install.mjs"
echo.
pause
