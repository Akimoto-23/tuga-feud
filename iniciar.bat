@echo off
rem Arranca o Tuga Feud (duplo clique). Na primeira vez instala as dependencias e o Electron.
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Precisas de instalar o Node.js - versao LTS: https://nodejs.org
  pause
  exit /b 1
)
if not exist node_modules (
  echo A instalar as dependencias - so na primeira vez...
  call npm install
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
if not exist node_modules\msedge-tts (
  echo A instalar as dependencias novas - so uma vez...
  call npm install
)
if not exist node_modules\electron\path.txt (
  echo A descarregar o Electron - so na primeira vez, pode demorar...
  call node node_modules\electron\install.js
)
if not exist node_modules\electron\path.txt (
  echo.
  echo O Electron nao ficou instalado. Apaga a pasta node_modules\electron e corre este ficheiro outra vez.
  echo Se continuar a falhar, verifica a ligacao a internet e o antivirus.
  pause
  exit /b 1
)
call npm start
echo.
echo O jogo terminou.
pause
