@echo off
title MMS Safety
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\test_backup.ps1"
set code=%errorlevel%
echo.
pause
exit /b %code%
