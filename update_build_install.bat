@echo off
setlocal

REM Run this script from any branch in this repository.
cd /d "%~dp0"

echo ==========================================
echo Expense Manager - Update, Build and Install
echo ==========================================

where git >nul 2>&1
if errorlevel 1 (
    echo ERROR: Git was not found in PATH.
    goto :fail
)

where adb >nul 2>&1
if errorlevel 1 (
    echo ERROR: adb was not found in PATH. Add Android platform-tools to PATH.
    goto :fail
)

echo.
echo [1/5] Stashing tracked and untracked local changes...
git stash push -u -m "auto-stash before updating new_ui"
if errorlevel 1 goto :fail

echo.
echo [2/5] Switching to new_ui...
git switch new_ui
if errorlevel 1 goto :fail

echo.
echo [3/5] Pulling latest new_ui from origin...
git pull --ff-only origin new_ui
if errorlevel 1 goto :fail

echo.
echo [4/5] Building debug APK...
call "%~dp0build-apk.bat"
if errorlevel 1 goto :fail

set "APK=%~dp0android\app\build\outputs\apk\debug\app-debug.apk"
if not exist "%APK%" (
    echo ERROR: APK was not found at "%APK%".
    goto :fail
)

echo.
echo [5/5] Installing APK on the connected Android device...
adb install -r "%APK%"
if errorlevel 1 goto :fail

echo.
echo ==========================================
echo UPDATE, BUILD AND INSTALL SUCCESSFUL
echo ==========================================
exit /b 0

:fail
echo.
echo ERROR: Operation failed. Review the messages above.
exit /b 1
