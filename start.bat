@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
title 기기로움 (MJC_Final_project) - 백엔드 및 프론트엔드 통합 실행기

cd /d "%~dp0"
set "ROOT=%~dp0"

echo ================================================================
echo   [기기로움 / MJC_Final_project] 백엔드(3000) + 프론트(8080) 실행
echo ================================================================
echo.

:: 1. Node.js / npm 확인
where npm >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
    echo [오류] npm이 감지되지 않았습니다. Node.js v20.12.0 이상을 설치해 주세요.
    pause
    exit /b 1
)

:: 2. backend/.env 존재 여부 확인 (내용 출력 금지)
if not exist "%ROOT%backend\.env" (
    echo [오류] backend\.env 파일이 없습니다.
    echo backend\.env.example 을 복사해 backend\.env 를 만든 뒤 DB_PASSWORD 등을 입력해 주세요.
    pause
    exit /b 1
)

:: 3. node_modules 누락 시 자동 설치
if not exist "%ROOT%backend\node_modules" (
    echo [안내] 백엔드 패키지가 없어 npm install 을 실행합니다...
    pushd "%ROOT%backend"
    call npm install
    if %ERRORLEVEL% NEQ 0 (
        popd
        pause
        exit /b 1
    )
    popd
)

if not exist "%ROOT%front\node_modules" (
    echo [안내] 프론트엔드 패키지가 없어 npm ci --legacy-peer-deps 를 실행합니다...
    pushd "%ROOT%front"
    call npm ci --legacy-peer-deps
    if %ERRORLEVEL% NEQ 0 (
        popd
        pause
        exit /b 1
    )
    popd
)

:: 4. 기존 3000 / 8080 포트 프로세스 정리 (포트 충돌 방지)
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":3000 " ^| findstr "LISTENING"') do (
    if not "%%a"=="0" taskkill /F /PID %%a >nul 2>nul
)
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":8080 " ^| findstr "LISTENING"') do (
    if not "%%a"=="0" taskkill /F /PID %%a >nul 2>nul
)

:: 5. 백엔드(3000) 실행 및 포트 준비 대기 (최대 15초)
echo [1/2] 백엔드 API 서버 실행 중... (http://127.0.0.1:3000)
start "Gikiroum Backend (Port 3000)" /D "%ROOT%backend" cmd /k "chcp 65001 >nul & npm run start"

for /L %%i in (1,1,15) do (
    netstat -aon | findstr ":3000 " | findstr "LISTENING" >nul 2>nul
    if !ERRORLEVEL! EQU 0 goto :BACKEND_READY
    ping 127.0.0.1 -n 2 >nul
)
echo [경고] 백엔드 포트 3000 대기가 시간 초과되었습니다. Backend 창을 확인해 주세요.
:BACKEND_READY

:: 6. 프론트엔드(8080) 실행 및 컴파일 완료 대기 (최대 40초)
echo [2/2] 프론트엔드 웹 서버 실행 중... (http://127.0.0.1:8080)
start "Gikiroum Frontend (Port 8080)" /D "%ROOT%front" cmd /k "chcp 65001 >nul & npm run serve"

for /L %%i in (1,1,40) do (
    netstat -aon | findstr ":8080 " | findstr "LISTENING" >nul 2>nul
    if !ERRORLEVEL! EQU 0 goto :FRONTEND_READY
    ping 127.0.0.1 -n 2 >nul
)
echo [경고] 프론트엔드 포트 8080 대기가 시간 초과되었습니다. Frontend 창을 확인해 주세요.
:FRONTEND_READY

echo.
echo [완료] 기본 브라우저에서 http://127.0.0.1:8080 을 엽니다...
start "" "http://127.0.0.1:8080"

echo.
echo ================================================================
echo   - 웹사이트 주소 : http://127.0.0.1:8080
echo   - DB 헬스체크   : http://127.0.0.1:3000/api/health/db
echo   - 종료하려면 새로 열린 Backend / Frontend 콘솔 창을 닫으세요.
echo ================================================================
pause
exit /b 0