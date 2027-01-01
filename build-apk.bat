@echo off
setlocal
cd /d "%~dp0"

echo ==========================================
echo Expense Manager - Android 17 APK Builder
echo ==========================================

where node >nul 2>&1
if errorlevel 1 goto :missing_node
where npm >nul 2>&1
if errorlevel 1 goto :missing_node
where java >nul 2>&1
if errorlevel 1 goto :missing_java

REM Resolve Android SDK from environment variables, then Windows default.
if defined ANDROID_HOME set "SDK_DIR=%ANDROID_HOME%"
if not defined SDK_DIR if defined ANDROID_SDK_ROOT set "SDK_DIR=%ANDROID_SDK_ROOT%"
if not defined SDK_DIR if exist "%LOCALAPPDATA%\Android\Sdk\platforms" set "SDK_DIR=%LOCALAPPDATA%\Android\Sdk"

if not defined SDK_DIR goto :missing_sdk

echo Android SDK: "%SDK_DIR%"
echo.

REM Android Studio may install API 37 platform packages as android-37.0 or android-37.1.
set "API37_JAR="
for %%P in (android-37 android-37.0 android-37.1) do (
    if not defined API37_JAR if exist "%SDK_DIR%\platforms\%%P\android.jar" set "API37_JAR=%SDK_DIR%\platforms\%%P\android.jar"
)

if not defined API37_JAR (
    echo ERROR: Android SDK Platform API 37 was not found.
    echo Checked android-37, android-37.0 and android-37.1.
    echo SDK path: "%SDK_DIR%"
    echo Install Android 17 API 37 using Android Studio SDK Manager.
    goto :fail
)

echo Found Android 17 platform: "%API37_JAR%"
echo.

echo [1/4] Installing dependencies...
call npm ci --ignore-scripts
if errorlevel 1 goto :fail

echo.
echo [2/4] Building web assets...
call npm run build
if errorlevel 1 goto :fail

echo.
echo [3/4] Synchronizing Capacitor...
call npx cap sync android
if errorlevel 1 goto :fail

echo.
echo [4/4] Building Android APK...
pushd android
call gradlew.bat assembleDebug
set BUILD_RESULT=%ERRORLEVEL%
popd

if not "%BUILD_RESULT%"=="0" goto :fail

set "APK=%~dp0android\app\build\outputs\apk\debug\app-debug.apk"

echo.
echo ==========================================
echo BUILD SUCCESSFUL
echo ==========================================
if exist "%APK%" (
    echo APK: "%APK%"
    exit /b 0
)

echo ERROR: Build completed but APK was not found.
goto :fail

:missing_node
echo ERROR: Install a supported Node.js LTS release and reopen Command Prompt.
goto :fail

:missing_java
echo ERROR: Install JDK 21 and configure PATH.
goto :fail

:missing_sdk
echo ERROR: Android SDK not found. Set ANDROID_HOME or ANDROID_SDK_ROOT.
goto :fail

:fail
echo.
echo BUILD FAILED. Review the error messages above.
pause
exit /b 1
