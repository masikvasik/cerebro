@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ======================================
echo       CEREBRO - HTTPS для телефона
echo ======================================
echo.

curl -fsS http://127.0.0.1:8000/ >nul 2>nul
if errorlevel 1 (
    echo Сервер CEREBRO не запущен.
    echo Сначала откройте start.bat в отдельном окне и дождитесь запуска сервера.
    echo Затем снова запустите start_https_demo.bat.
    echo.
    pause
    exit /b 1
)

if exist "%~dp0cloudflared.exe" (
    echo Запускаю временный HTTPS-туннель...
    echo Скопируйте адрес вида https://....trycloudflare.com на телефон.
    echo.
    "%~dp0cloudflared.exe" tunnel --url http://127.0.0.1:8000
    goto :finish
)

where cloudflared >nul 2>nul
if not errorlevel 1 (
    echo Запускаю временный HTTPS-туннель...
    echo Скопируйте адрес вида https://....trycloudflare.com на телефон.
    echo.
    cloudflared tunnel --url http://127.0.0.1:8000
    goto :finish
)

echo Не найден cloudflared.
echo Скачайте Windows-версию с официальной страницы:
echo https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
echo Сохраните cloudflared.exe рядом с этим BAT-файлом и запустите его снова.
echo.
pause
exit /b 1

:finish
echo.
echo Туннель остановлен. Ссылка больше не работает.
pause
