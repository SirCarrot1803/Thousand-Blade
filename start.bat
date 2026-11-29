@echo off
title Van Kiem Quy Tong V2 - 3D Sword Swarm AI
echo ========================================================
echo   VAN KIEM QUY TONG V2 - HE THONG VAN KIEM 3D CHUAN
echo ========================================================
echo [1] Chay Web App 3D (Three.js WebGL2 + MediaPipe - Khuyen dung)
echo [2] Chay App Local ModernGL 3D Native (OpenGL 4.3 Core)
echo [3] Chay Bo Kiem Thu Tu Dong (Unit Tests + Benchmark)
echo ========================================================
set /p choice="Nhap lua chon (1, 2 hoac 3): "

set PYTHON_BIN=python
if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" (
    set PYTHON_BIN="%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
)

if "%choice%"=="1" (
    echo Dang khoi dong Web Server...
    %PYTHON_BIN% serve.py
) else if "%choice%"=="2" (
    echo Dang khoi dong Python ModernGL 3D Native...
    pushd python_app
    %PYTHON_BIN% main_moderngl.py
    popd
) else if "%choice%"=="3" (
    echo Dang chay kiem thu tu dong...
    node tests/run_all_tests.js
) else (
    echo Lua chon mac dinh: Chay Web App 3D...
    %PYTHON_BIN% serve.py
)
pause
