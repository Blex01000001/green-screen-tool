@echo off
setlocal DisableDelayedExpansion
title Combine video
"%~dp0app\python\python.exe" -I "%~dp0app\page.py"
echo.
pause
