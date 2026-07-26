@echo off
chcp 65001 >nul
title KFS LoRa GPS System - Setup
cls
echo ===================================================
echo   KFS LoRa System Environment Setup
echo ===================================================
echo.

rem Check Python Installation
python --version >nul 2>&1
if errorlevel 1 goto NO_PYTHON

echo [INFO] Python detected. Installing required modules...
echo.
python -m pip install --upgrade pip
python -m pip install meshtastic pyserial websockets

echo.
echo ===================================================
echo   [SUCCESS] Setup completed successfully!
echo   You can now run run.bat to start the system.
echo ===================================================
echo.
pause
exit /b 0

:NO_PYTHON
echo [ERROR] Python is not installed or not added to PATH!
echo Please install Python from python.org and check 'Add python.exe to PATH'.
echo.
pause
exit /b 1
