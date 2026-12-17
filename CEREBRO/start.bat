
@echo off
cd /d "%~dp0"

echo ==========================
echo       CEREBRO
echo ==========================
echo.

py -3 --version >nul 2>&1
if not errorlevel 1 goto use_py

python --version >nul 2>&1
if not errorlevel 1 goto use_python

echo Python не найден!
echo Установите Python: https://www.python.org/downloads/
pause
exit /b 1

:use_py
echo Starting CEREBRO...
py -3 app.py
goto end

:use_python
echo Starting CEREBRO...
python app.py
goto end

:end
echo.
echo Server stopped.
pause
