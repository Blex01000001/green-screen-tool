@echo off
setlocal DisableDelayedExpansion
title Green screen tool
if not exist "%~dp0app\python\python.exe" goto :incomplete

rem The update can replace this file while it runs, and cmd reads a batch file
rem line by line. Everything after the update must stay on this one line.
"%~dp0app\python\python.exe" -I "%~dp0app\update.py" & "%~dp0app\python\python.exe" -I "%~dp0app\main.py" %* & echo. & pause & exit /b

:incomplete
echo This folder holds only the code of the tool, without Python and FFmpeg.
echo Download the complete zip instead:
echo https://github.com/Blex01000001/png-green-screen-tool/releases/latest
echo.
pause
