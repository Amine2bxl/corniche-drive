@echo off
rem From the repository to the game in Unreal. See README.md.
setlocal
set "RUN=python"
where py >nul 2>nul && set "RUN=py -3"
%RUN% "%~dp0Pipeline\setup.py" %*
pause
