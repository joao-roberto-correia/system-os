@echo off
setlocal
chcp 65001 >nul

echo ==========================================
echo  System-OS - Instalador para Windows
echo ==========================================
echo.

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalar-system-os.ps1" %*
set "EXITCODE=%ERRORLEVEL%"

echo.
if "%EXITCODE%"=="99" (
  echo O instalador foi reaberto com privilegios de Administrador.
  echo Continue a instalacao na nova janela aberta.
  pause
  exit /b 0
)
if not "%EXITCODE%"=="0" (
  echo.
  echo [ERRO] A instalacao nao foi concluida. Codigo: %EXITCODE%
  echo Leia as mensagens acima e corrija o problema antes de tentar novamente.
  pause
  exit /b %EXITCODE%
)

echo Instalacao concluida. Pressione qualquer tecla para fechar.
pause >nul
exit /b 0
