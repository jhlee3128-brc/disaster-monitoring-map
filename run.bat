@echo off
title LoRa GPS Tracking System Launcher
cls

echo ============================================================
echo   Starting KFS LoRa GPS Real-Time Tracking System...
echo ============================================================
echo.

rem 1. Start USB Serial Bridge Daemon in Background (No Console Window)
rem This will also automatically spawn the pythonw HTTP Server on port 8000.
echo [INFO] Launching back-end services in background...
start /b pythonw meshtastic_bridge.py

rem 2. Safe delay using ping loop (2 seconds)
echo [INFO] Initializing system...
ping 127.0.0.1 -n 3 >nul

rem 3. Launch browser Map in App Mode
echo [INFO] Launching tracking map browser (App Mode)...
reg query "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe" >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    start msedge --app="http://localhost:8000/index.html"
    goto :browser_launched
)
reg query "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe" >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    start chrome --app="http://localhost:8000/index.html"
    goto :browser_launched
)
start "" "http://localhost:8000/index.html"
:browser_launched

echo [INFO] Launcher finished. Closing...
exit
