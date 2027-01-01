@echo off
title MMS Safety
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\speed_test.ps1" %1
set code=%errorlevel%
echo.
pause
exit /b %code%
