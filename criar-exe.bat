@echo off
rem Cria o Tuga Feud.exe (portatil) na pasta dist, com o icone icon.ico.
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Precisas de instalar o Node.js - versao LTS: https://nodejs.org
  pause
  exit /b 1
)
if not exist node_modules (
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
set CSC_IDENTITY_AUTO_DISCOVERY=false
echo A criar o .exe - a primeira vez descarrega ferramentas e pode demorar alguns minutos...
call npm run dist
if errorlevel 1 (
  echo.
  echo Falhou com icone no .exe. A tentar sem editar o icone do ficheiro...
  call npx electron-builder --win portable -c.win.signAndEditExecutable=false
  if errorlevel 1 (
    echo.
    echo Falhou. Copia a mensagem de erro acima e envia-me.
    pause
    exit /b 1
  )
  echo.
  echo AVISO: o .exe foi criado mas o ficheiro pode ficar com o icone padrao do Electron.
  echo A janela do jogo continua a ter o teu icone. Para o ficheiro ter icone, ativa o
  echo Modo de programador do Windows ^(Definicoes - Sistema - Para programadores^) e corre outra vez.
)
echo.
echo Pronto! O ficheiro .exe esta na pasta dist.
start "" dist
pause
