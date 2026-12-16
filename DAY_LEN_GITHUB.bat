@echo off
cd /d "%~dp0"
echo ================================================================
echo   DAY CODE CASHKIT STUDIO LEN GITHUB (congtranhp6-boop/cashkit-studio)
echo ================================================================
echo.
git remote remove origin 2>nul
git remote add origin https://github.com/congtranhp6-boop/cashkit-studio.git
git branch -M main
echo Dang day code len https://github.com/congtranhp6-boop/cashkit-studio ...
echo (Neu hien cua so dang nhap GitHub, hay bam "Sign in with your browser"!)
echo.
git push -u origin main
echo.
if %errorlevel% equ 0 (
  echo ================================================================
  echo   THANH CONG! Code da len GitHub cua ban!
  echo   Dang mo Render.com de deploy 24/7 MIEN PHI...
  echo   Tren Render: Dang nhap GitHub -^> Chon cashkit-studio -^> Bam Apply!
  echo ================================================================
  start "" https://dashboard.render.com/blueprints
) else (
  echo Co loi khi push. Hay dam bao ban da bam nut xanh "Create repository" tren GitHub!
)
pause
