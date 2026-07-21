@echo off
title KFS LoRa GPS System - 자동 환경 세팅
cls
echo ===================================================
echo   KFS LoRa 시스템 필수 환경 자동 설치 스크립트
echo ===================================================
echo.

rem 파이썬 설치 여부 확인
python --version >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [에러] 파이썬(Python)이 설치되어 있지 않거나 환경변수(PATH)에 등록되지 않았습니다!
    echo 파이썬 공식 홈페이지(python.org)에서 다운로드 후,
    echo 설치 시 하단의 "Add python.exe to PATH"를 반드시 체크하고 설치해 주세요.
    echo.
    pause
    exit /b
)

echo [진행] 파이썬이 감지되었습니다. 필수 통신 모듈 설치를 시작합니다...
echo.
python -m pip install --upgrade pip
python -m pip install meshtastic pyserial websockets

echo.
echo ===================================================
echo   [성공] 모든 설치가 완료되었습니다!
echo   이제 run.bat을 실행하시면 정상 작동합니다.
echo ===================================================
pause
