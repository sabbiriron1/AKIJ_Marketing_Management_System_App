@echo off
title MMS Safety
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\full_restore.ps1"
set code=%errorlevel%
echo.
pause
exit /b %code%
