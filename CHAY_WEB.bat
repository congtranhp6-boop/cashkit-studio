@echo off
cd /d "%~dp0"
echo ================================================
echo   Dang khoi dong CashKit Studio tai http://localhost:3456
echo   Giu cua so nay mo khi dang dung web!
echo ================================================
start "" http://localhost:3456
npm start
pause
