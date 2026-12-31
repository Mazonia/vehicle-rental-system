@echo off
title ApexDrive
cd /d "%~dp0scan"
set "PY=python"
where py >nul 2>nul && set "PY=py -3"
%PY% --version >nul 2>nul || (echo Install Python 3.12 or newer from python.org, then open this file again.& pause & exit /b 1)
%PY% -c "import numpy, PIL, imageio_ffmpeg, onnxruntime" >nul 2>nul || (echo Setting up, once. This takes a minute.& %PY% -m pip install --user -r requirements.txt || (pause & exit /b 1))
%PY% serve.py
pause
