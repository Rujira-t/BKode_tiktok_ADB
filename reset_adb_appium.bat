@echo off
echo [1/5] Stop Node/Appium...
taskkill /F /IM node.exe >nul 2>nul

echo [2/5] Restart ADB...
adb kill-server
adb start-server

echo [3/5] Remove adb forwards...
adb forward --remove-all

echo [4/5] Force-stop Appium packages on all devices...
for /f "tokens=1" %%d in ('adb devices ^| findstr /R "device$"') do adb -s %%d shell am force-stop io.appium.uiautomator2.server
for /f "tokens=1" %%d in ('adb devices ^| findstr /R "device$"') do adb -s %%d shell am force-stop io.appium.uiautomator2.server.test
for /f "tokens=1" %%d in ('adb devices ^| findstr /R "device$"') do adb -s %%d shell am force-stop io.appium.settings

echo [5/5] Safe mode: UI2A_ENABLED=0 is now default in code.
echo Done. Start server again with: node server.js
pause
