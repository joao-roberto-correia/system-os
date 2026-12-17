@echo off
setlocal EnableExtensions
chcp 65001 >nul

set "SCRIPT_DIR=%~dp0"
for %%I in ("%SCRIPT_DIR%..") do set "PROJECT_ROOT=%%~fI"
set "BACKEND_DIR=%PROJECT_ROOT%\backend"
set "URL=http://127.0.0.1:3000"
set "SAUDE=%URL%/api/v1/saude"

if not exist "%BACKEND_DIR%\package.json" (
  echo [ERRO] Pasta backend nao encontrada em "%BACKEND_DIR%".
  pause
  exit /b 1
)
if not exist "%BACKEND_DIR%\.env" (
  echo [ERRO] Arquivo backend\.env nao encontrado.
  echo Execute primeiro: scripts\instalar-system-os.bat
  pause
  exit /b 1
)
where node >nul 2>nul
if errorlevel 1 (
  echo [ERRO] Node.js 22 ou superior nao encontrado no PATH.
  echo Execute primeiro: scripts\instalar-system-os.bat
  pause
  exit /b 1
)

set "NODE_VERSION="
for /f "delims=" %%V in ('node -v 2^>nul') do set "NODE_VERSION=%%V"
if not defined NODE_VERSION (
  echo [ERRO] Nao foi possivel determinar a versao do Node.js instalado.
  echo Instale ou atualize para Node.js 22 ou superior em https://nodejs.org.
  pause
  exit /b 1
)
set "NODE_NUM=%NODE_VERSION:v=%"
set "NODE_MAJOR="
for /f "tokens=1 delims=." %%A in ("%NODE_NUM%") do set "NODE_MAJOR=%%A"
set "NODE_MAJOR_INVALIDO="
for /f "delims=0123456789" %%X in ("%NODE_MAJOR%") do set "NODE_MAJOR_INVALIDO=1"
if not defined NODE_MAJOR set "NODE_MAJOR_INVALIDO=1"
if defined NODE_MAJOR_INVALIDO (
  echo [ERRO] Versao do Node.js invalida: %NODE_VERSION%. Requisito: Node.js 22 ou superior.
  echo Instale ou atualize o Node.js em https://nodejs.org.
  pause
  exit /b 1
)
if %NODE_MAJOR% LSS 22 (
  echo [ERRO] Node.js 22 ou superior e obrigatorio. Versao encontrada: %NODE_VERSION%.
  echo Atualize o Node.js em https://nodejs.org e execute o iniciador novamente.
  pause
  exit /b 1
)

rem Se o endpoint de saude ja responder 200 OK, o servidor ja esta ativo.
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri '%SAUDE%' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
if not errorlevel 1 goto :abrir

rem Se a porta 3000 estiver ocupada por outro processo, nao tenta iniciar outro servidor.
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "try { $c = New-Object System.Net.Sockets.TcpClient; $ar = $c.BeginConnect('127.0.0.1', 3000, $null, $null); if ($ar.AsyncWaitHandle.WaitOne(1000, $false)) { $c.EndConnect($ar); $c.Close(); exit 0 } else { $c.Close(); exit 1 } } catch { exit 1 }"
if not errorlevel 1 (
  echo [ERRO] A porta 3000 esta em uso, mas %SAUDE% nao respondeu 200 OK.
  echo Verifique o processo que ocupa a porta ou reinicie o servidor do System-OS.
  pause
  exit /b 1
)

echo Iniciando o servidor System-OS em segundo plano...
start "System-OS" /min /D "%BACKEND_DIR%" cmd.exe /k "node src/server.js"

echo Aguardando o servidor responder em %SAUDE% ...
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$ok = $false; for ($i = 0; $i -lt 60; $i++) { try { $r = Invoke-WebRequest -UseBasicParsing -Uri '%SAUDE%' -TimeoutSec 2; if ($r.StatusCode -eq 200) { $ok = $true; break } } catch { }; Start-Sleep -Milliseconds 500 }; if ($ok) { exit 0 } else { exit 1 }"
if errorlevel 1 (
  echo [ERRO] O servidor nao respondeu 200 OK em %SAUDE% dentro do tempo esperado.
  echo Abra a janela minimizada "System-OS" para ver o erro ou execute manualmente:
  echo   cd /d "%BACKEND_DIR%"
  echo   node src/server.js
  pause
  exit /b 1
)

:abrir
echo Abrindo System-OS...
set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE%" set "EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if exist "%EDGE%" goto :app_edge

set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if exist "%CHROME%" goto :app_chrome

start "" "%URL%"
goto :fim

:app_edge
start "" "%EDGE%" --app="%URL%"
goto :fim

:app_chrome
start "" "%CHROME%" --app="%URL%"

:fim
endlocal
exit /b 0
