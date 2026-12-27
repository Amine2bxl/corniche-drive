@echo off
rem Starts the game in the generated world. See README.md.
setlocal
set "RUN=python"
where py >nul 2>nul && set "RUN=py -3"
%RUN% "%~dp0Pipeline\setup.py" play %* || pause
