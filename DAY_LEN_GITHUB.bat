@echo off
cd /d "%~dp0"
echo ================================================================
echo   DAY CODE CASHKIT STUDIO LEN GITHUB CUA BAN (DE DEPLOY 24/7)
echo ================================================================
echo.
echo Buoc 1: Mo https://github.com/new tao 1 repo moi ten la: cashkit-studio
echo         (Khong tick README, .gitignore hay License)
echo Buoc 2: Copy duong link repo (dang https://github.com/TEN_CUA_BAN/cashkit-studio.git)
echo.
set /p REPO_URL=Dan duong link GitHub repo cua ban vao day roi bam Enter: 
if "%REPO_URL%"=="" (
  echo Ban chua dan link GitHub!
  pause
  exit /b 1
)
git remote remove origin 2>nul
git remote add origin %REPO_URL%
git branch -M main
echo.
echo Dang day code len GitHub (neu hien bang dang nhap GitHub hay bam Sign in with browser)...
git push -u origin main
echo.
if %errorlevel% equ 0 (
  echo ================================================================
  echo   THANH CONG! Code da len GitHub cua ban!
  echo   Buoc cuoi de co link https://cashkit-studio.onrender.com chay 24/7 MIEN PHI:
  echo   1. Mo https://dashboard.render.com/blueprints
  echo   2. Dang nhap bang GitHub -^> Chon repo cashkit-studio -^> Bam Apply!
  echo ================================================================
) else (
  echo Co loi khi push. Kiem tra lai link repo hoac dang nhap GitHub cua ban.
)
pause
