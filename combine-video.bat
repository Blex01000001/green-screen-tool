@echo off
setlocal DisableDelayedExpansion
title PNG Video Editor
"%~dp0app\python\python.exe" -I "%~dp0app\page.py"
echo.
pause
