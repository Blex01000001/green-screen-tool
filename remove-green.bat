@echo off
setlocal DisableDelayedExpansion
title Green screen tool
"%~dp0app\python\python.exe" -I "%~dp0app\main.py" %*
echo.
pause
