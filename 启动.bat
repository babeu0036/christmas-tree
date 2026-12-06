@echo off
title christmas tree
cd /d "%~dp0"

where powershell >nul 2>nul
if errorlevel 1 (
    echo.
    echo   PowerShell not found on this system.
    echo   Double-click "christmas.html" instead - it needs no server.
    echo.
    pause
    exit /b 1
)

echo.
echo   Starting local server ...
echo   If the browser does not open by itself, use the address printed below.
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1" %*

echo.
echo   Server stopped. Press any key to close.
pause
