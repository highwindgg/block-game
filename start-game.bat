@echo off
set "PATH=%PATH%;C:\Program Files\nodejs;C:\Program Files\GitHub CLI"
echo Starting 2D Block Survival Game Dev Server...
"C:\Program Files\nodejs\npm.cmd" run dev -- --open
pause
