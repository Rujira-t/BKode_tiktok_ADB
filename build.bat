@echo off
setlocal EnableDelayedExpansion

cd /d "%~dp0"
title Blue Viral Portable Builder

echo.
echo ============================================================
echo   Blue Viral Portable Builder
echo ============================================================
echo   New clean build from the current source and functions
echo.

powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\build-portable.ps1" -FreshBuild %*
set "BUILD_EXIT_CODE=%ERRORLEVEL%"

echo.
if "%BUILD_EXIT_CODE%"=="0" (
  echo [SUCCESS] Build completed.
  set /p "BUILD_OUTPUT="<"%~dp0.portable-build\last-release-path.txt"
  echo Output: !BUILD_OUTPUT!
  echo Generated media: %%USERPROFILE%%\Documents\Blue Viral\Generated Media
) else (
  echo [FAILED] Build exited with code %BUILD_EXIT_CODE%.
)
echo.

if /I not "%BLUE_VIRAL_NO_PAUSE%"=="1" pause
exit /b %BUILD_EXIT_CODE%
