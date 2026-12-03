@echo off
rem Starts broke on Windows without Docker: double-click it. The work is in deploy\local\start.ts.
chcp 65001 >nul
title broke
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto nonode
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 26 ? 0 : 1)"
if errorlevel 1 goto oldnode

node deploy\local\start.ts
if errorlevel 1 pause
exit /b

:nonode
echo.
echo Manca Node.js. Si apre la pagina per scaricarlo: installa la versione LTS,
echo poi fai di nuovo doppio clic su run-broke.
echo.
start "" https://nodejs.org
pause
exit /b 1

:oldnode
echo.
echo Node.js è troppo vecchio: serve la versione 26 o più nuova.
echo Si apre la pagina per scaricarlo: installa la versione LTS,
echo poi fai di nuovo doppio clic su run-broke.
echo.
start "" https://nodejs.org
pause
exit /b 1
