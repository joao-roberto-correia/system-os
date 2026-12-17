param(
  [string]$DesktopDir = ''
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $ProjectRoot 'backend'
$DatabaseDir = Join-Path $ProjectRoot 'database'
$EnvFile = Join-Path $BackendDir '.env'
$DbName = 'system_os_v3_0'
$DbHost = '127.0.0.1'
$DbPort = '3306'
$DbUser = 'root'
$SqlFiles = @(
  '001_System_OS_Banco_V3_0_Workbench.sql',
  '002_revisao_v3_0.sql',
  '003_sessoes_bloco2.sql'
)

if (-not $DesktopDir) {
  $DesktopDir = [Environment]::GetFolderPath('Desktop')
}

$mysqlRootPassword = ''
$adminSenha = ''
$adminSenhaConfirm = ''

function Write-Titulo {
  param([string]$Mensagem)
  Write-Host ''
  Write-Host "=== $Mensagem ===" -ForegroundColor Cyan
}

function Write-Passo {
  param([string]$Mensagem)
  Write-Host "[*] $Mensagem" -ForegroundColor Cyan
}

function Write-Ok {
  param([string]$Mensagem)
  Write-Host "[OK] $Mensagem" -ForegroundColor Green
}

function Write-Aviso {
  param([string]$Mensagem)
  Write-Host "[!] $Mensagem" -ForegroundColor Yellow
}

function Write-Erro {
  param([string]$Mensagem)
  Write-Host "[ERRO] $Mensagem" -ForegroundColor Red
}

function Test-Administrador {
  $identidade = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identidade)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Atualizar-Path {
  $machinePath = [Environment]::GetEnvironmentVariable('Path', 'Machine')
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  $partes = @()
  if ($machinePath) { $partes += $machinePath }
  if ($userPath) { $partes += $userPath }
  if ($partes.Count -gt 0) { $env:Path = ($partes -join ';') }
}

function Reiniciar-ComoAdministrador {
  param([string]$Motivo)
  Write-Aviso $Motivo
  $resposta = Read-Host 'Deseja reiniciar o instalador como Administrador? (S/N)'
  if ($resposta -notmatch '^[Ss]') {
    throw 'Operação cancelada: privilégios de Administrador são necessários.'
  }
  $argumentos = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-NoExit', '-File', "`"$PSCommandPath`"")
  if ($DesktopDir) { $argumentos += @('-DesktopDir', "`"$DesktopDir`"") }
  Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $argumentos | Out-Null
  Write-Host 'O instalador foi reaberto em uma nova janela com privilégios de Administrador.' -ForegroundColor Yellow
  exit 99
}

function Garantir-Administrador {
  param([string]$Motivo)
  if (-not (Test-Administrador)) { Reiniciar-ComoAdministrador $Motivo }
}

function Executar-Winget {
  param(
    [string]$Id,
    [string]$Nome
  )
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    throw "winget não encontrado. Instale $Nome manualmente e execute o instalador novamente."
  }
  Garantir-Administrador "A instalação de $Nome via winget requer privilégios de Administrador."
  Write-Passo "Instalando $Nome via winget ($Id). Isso pode levar alguns minutos..."
  & winget install --id $Id --exact --silent --accept-package-agreements --accept-source-agreements
  if ($LASTEXITCODE -ne 0) {
    throw "Falha ao instalar $Nome via winget (código $LASTEXITCODE)."
  }
  Atualizar-Path
  Write-Ok "$Nome instalado via winget."
}

function Add-NodeAoPath {
  $pastas = @()
  if ($env:ProgramFiles) { $pastas += (Join-Path $env:ProgramFiles 'nodejs') }
  if (${env:ProgramFiles(x86)}) { $pastas += (Join-Path ${env:ProgramFiles(x86)} 'nodejs') }
  foreach ($pasta in $pastas) {
    if (-not (Test-Path -LiteralPath (Join-Path $pasta 'node.exe'))) { continue }
    $atual = ($env:Path -split ';') | ForEach-Object { $_.Trim().TrimEnd('\') }
    if ($atual -notcontains $pasta.TrimEnd('\')) {
      $env:Path = "$pasta;$env:Path"
    }
  }
}

function Atualizar-PathNode {
  Atualizar-Path
  Add-NodeAoPath
}

function Get-NodeLtsMsiUrl {
  $urlPadrao = 'https://nodejs.org/dist/v22.14.0/node-v22.14.0-x64.msi'
  try {
    $indice = Invoke-RestMethod -Uri 'https://nodejs.org/dist/index.json' -UseBasicParsing -TimeoutSec 30
    foreach ($item in $indice) {
      if (-not $item.lts) { continue }
      $versao = [string]$item.version
      if ($versao -notmatch '^v\d+\.\d+\.\d+$') { continue }
      $arquivos = @($item.files)
      if ($arquivos.Count -gt 0 -and ($arquivos -notcontains 'win-x64-msi')) { continue }
      return "https://nodejs.org/dist/$versao/node-$versao-x64.msi"
    }
  } catch {
    Write-Aviso "Não foi possível consultar a lista oficial de versões do Node.js: $($_.Exception.Message)"
  }
  return $urlPadrao
}

function Instalar-NodeViaMsi {
  Garantir-Administrador 'A instalação do Node.js LTS via instalador MSI requer privilégios de Administrador.'
  $url = Get-NodeLtsMsiUrl
  $arquivoMsi = Join-Path $env:TEMP ("system-os-node-lts-" + [Guid]::NewGuid().ToString('N') + '.msi')
  try {
    Write-Passo "Baixando Node.js LTS de $url..."
    try {
      Invoke-WebRequest -Uri $url -OutFile $arquivoMsi -UseBasicParsing -TimeoutSec 300
    } catch {
      Write-Aviso "Não foi possível baixar o instalador do Node.js: $($_.Exception.Message)"
      return $false
    }
    Write-Passo 'Instalando Node.js LTS via msiexec (silencioso)...'
    try {
      $processo = Start-Process -FilePath 'msiexec.exe' -ArgumentList @('/i', "`"$arquivoMsi`"", '/qn', '/norestart') -Wait -PassThru
    } catch {
      Write-Aviso "Falha ao executar o instalador MSI do Node.js: $($_.Exception.Message)"
      return $false
    }
    if ($processo.ExitCode -notin @(0, 3010)) {
      Write-Aviso "O instalador MSI do Node.js retornou código $($processo.ExitCode)."
      return $false
    }
    Atualizar-PathNode
    Write-Ok 'Node.js LTS instalado via MSI oficial.'
    return $true
  } finally {
    if (Test-Path -LiteralPath $arquivoMsi) {
      Remove-Item -LiteralPath $arquivoMsi -Force -ErrorAction SilentlyContinue
    }
  }
}

function Instalar-NodeLts {
  param([string]$Nome = 'Node.js LTS')

  if (Get-Command winget -ErrorAction SilentlyContinue) {
    try {
      Executar-Winget -Id 'OpenJS.NodeJS.LTS' -Nome $Nome
      Atualizar-PathNode
      return $true
    } catch {
      Write-Aviso "Instalação via winget não concluída: $($_.Exception.Message)"
      Write-Aviso 'Tentando instalação direta pelo instalador MSI oficial do Node.js LTS...'
    }
  } else {
    Write-Aviso 'winget não encontrado. Tentando instalação direta pelo instalador MSI oficial do Node.js LTS...'
  }

  if (Instalar-NodeViaMsi) {
    return $true
  }

  Write-Host ''
  Write-Aviso 'Não foi possível instalar o Node.js automaticamente (winget e download do MSI falharam).'
  Write-Host '  Baixe e instale manualmente o Node.js LTS em: https://nodejs.org' -ForegroundColor Yellow
  Write-Host '  Após concluir a instalação, pressione Enter para revalidar o Node.js.' -ForegroundColor Yellow
  [void](Read-Host 'Pressione Enter após instalar o Node.js')
  Atualizar-PathNode
  return $false
}

function Get-NodeInfo {
  $comando = Get-Command node.exe -ErrorAction SilentlyContinue
  if (-not $comando) { $comando = Get-Command node -ErrorAction SilentlyContinue }
  if (-not $comando) { return $null }
  $exe = $null
  if ($comando.Source) { $exe = $comando.Source } elseif ($comando.Path) { $exe = $comando.Path }
  if (-not $exe) { return $null }
  $versaoTexto = ''
  try { $versaoTexto = ((& $exe -v 2>$null) | Out-String).Trim() } catch { return $null }
  $major = 0
  if ($versaoTexto -match '^v(\d+)\.') { $major = [int]$Matches[1] }
  return [pscustomobject]@{ Exe = $exe; Versao = $versaoTexto; Valido = ($major -ge 22) }
}

function Find-MysqlExe {
  $comando = Get-Command mysql.exe -ErrorAction SilentlyContinue
  if ($comando) {
    if ($comando.Source) { return $comando.Source }
    if ($comando.Path) { return $comando.Path }
  }
  $caminhoPadrao = 'C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe'
  if (Test-Path -LiteralPath $caminhoPadrao) { return $caminhoPadrao }
  $base = 'C:\Program Files\MySQL'
  if (Test-Path -LiteralPath $base) {
    $pastas = Get-ChildItem -LiteralPath $base -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending
    foreach ($pasta in $pastas) {
      $candidato = Join-Path $pasta.FullName 'bin\mysql.exe'
      if (Test-Path -LiteralPath $candidato) { return $candidato }
    }
  }
  return $null
}

function Find-MysqlService {
  $servico = Get-Service -Name 'MySQL80' -ErrorAction SilentlyContinue
  if ($servico) { return $servico }
  return (Get-Service -Name 'MySQL*' -ErrorAction SilentlyContinue | Select-Object -First 1)
}

function Ler-SenhaSegura {
  param([string]$Prompt)
  $segura = Read-Host -Prompt $Prompt -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($segura)
  try {
    return [Runtime.InteropServices.Marshal]::PtrToStringUni($bstr)
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  }
}

function Test-CpfValido {
  param([string]$Cpf)
  if ($Cpf -notmatch '^\d{11}$' -or $Cpf -match '^(\d)\1{10}$') { return $false }
  for ($n = 9; $n -le 10; $n++) {
    $soma = 0
    for ($i = 0; $i -lt $n; $i++) {
      $soma += [int]::Parse([string]$Cpf[$i]) * ($n + 1 - $i)
    }
    $resto = $soma % 11
    $digito = if ($resto -lt 2) { 0 } else { 11 - $resto }
    if ([int]::Parse([string]$Cpf[$n]) -ne $digito) { return $false }
  }
  return $true
}

function New-SessionSecret {
  $bytes = New-Object byte[] 48
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $rng.GetBytes($bytes)
  } finally {
    if ($rng) { $rng.Dispose() }
  }
  return (($bytes | ForEach-Object { $_.ToString('x2') }) -join '')
}

function ConvertTo-DotenvValue {
  param([string]$Valor)
  if ($Valor -match "[\r\n]") {
    throw 'Valor inválido para o arquivo .env (contém quebra de linha).'
  }
  return "'" + $Valor + "'"
}

function Invoke-MysqlComando {
  param(
    [string]$MySqlExe,
    [string[]]$Argumentos,
    [string]$Senha
  )
  $anterior = $env:MYSQL_PWD
  try {
    $env:MYSQL_PWD = $Senha
    $saida = & $MySqlExe @Argumentos 2>&1
    $codigo = $LASTEXITCODE
    return [pscustomobject]@{
      Codigo = $codigo
      Saida = (($saida | Out-String).Trim())
    }
  } finally {
    if ($null -eq $anterior) {
      Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue
    } else {
      $env:MYSQL_PWD = $anterior
    }
  }
}

function Invoke-MysqlArquivo {
  param(
    [string]$MySqlExe,
    [string[]]$Argumentos,
    [string]$Senha,
    [string]$Caminho
  )
  $anterior = $env:MYSQL_PWD
  try {
    $env:MYSQL_PWD = $Senha
    $processo = Start-Process -FilePath $MySqlExe -ArgumentList $Argumentos -RedirectStandardInput $Caminho -NoNewWindow -PassThru -Wait
    return $processo.ExitCode
  } finally {
    if ($null -eq $anterior) {
      Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue
    } else {
      $env:MYSQL_PWD = $anterior
    }
  }
}

try {
  Write-Titulo 'Instalação do System-OS'

  if (-not (Test-Path -LiteralPath (Join-Path $BackendDir 'package.json'))) {
    throw "Pasta backend não encontrada em $BackendDir."
  }
  foreach ($arquivoSql in $SqlFiles) {
    $caminhoSql = Join-Path $DatabaseDir $arquivoSql
    if (-not (Test-Path -LiteralPath $caminhoSql)) {
      throw "Arquivo SQL obrigatório não encontrado: $caminhoSql"
    }
  }

  # 1. Ferramentas: Node.js 22+, Git e MySQL
  Write-Titulo 'Verificação de pré-requisitos'

  $nodeInfo = Get-NodeInfo
  if (-not $nodeInfo -or -not $nodeInfo.Valido) {
    if (-not $nodeInfo) {
      Write-Aviso 'Node.js não encontrado. O System-OS exige Node.js 22 ou superior.'
    } else {
      Write-Aviso "Node.js encontrado, mas a versão $($nodeInfo.Versao) é anterior à v22. O System-OS exige Node.js 22 ou superior."
    }
    $resp = Read-Host 'Deseja instalar/atualizar o Node.js LTS (22 ou superior) agora? (S/N)'
    if ($resp -notmatch '^[Ss]') { throw 'Node.js 22 ou superior é obrigatório para continuar. Atualize em https://nodejs.org e execute novamente.' }
    Instalar-NodeLts -Nome 'Node.js LTS' | Out-Null
    Atualizar-PathNode
    $nodeInfo = Get-NodeInfo
    if (-not $nodeInfo -or -not $nodeInfo.Valido) {
      $versaoDetectada = if ($nodeInfo) { " Versão detectada: $($nodeInfo.Versao)." } else { '' }
      throw "Node.js 22 ou superior não foi localizado após a instalação.$versaoDetectada Instale manualmente a partir de https://nodejs.org (versão 22 ou superior) e execute o instalador novamente."
    }
  }
  Write-Ok "Node.js $($nodeInfo.Versao) em $($nodeInfo.Exe)"

  $gitCmd = Get-Command git.exe -ErrorAction SilentlyContinue
  if (-not $gitCmd) { $gitCmd = Get-Command git -ErrorAction SilentlyContinue }
  if ($gitCmd) {
    $gitVersao = ''
    try { $gitVersao = ((& git --version 2>$null) | Out-String).Trim() } catch { $gitVersao = 'versão desconhecida' }
    Write-Ok "Git encontrado: $gitVersao"
  } else {
    Write-Aviso 'Git não encontrado. Não é obrigatório para executar o System-OS, mas é recomendado para desenvolvimento e atualizações.'
  }

  $mysqlExe = Find-MysqlExe
  $mysqlService = Find-MysqlService
  if (-not $mysqlExe -and -not $mysqlService) {
    Write-Aviso 'MySQL Server não encontrado (cliente mysql.exe e serviço MySQL80 ausentes).'
    $resp = Read-Host 'Deseja instalar o MySQL Server via winget agora? (S/N)'
    if ($resp -notmatch '^[Ss]') { throw 'MySQL Server é obrigatório para continuar.' }
    Executar-Winget -Id 'Oracle.MySQL' -Nome 'MySQL Server'
    $mysqlExe = Find-MysqlExe
    $mysqlService = Find-MysqlService
    if (-not $mysqlExe) {
      throw 'MySQL foi instalado, mas mysql.exe não foi localizado. Verifique C:\Program Files\MySQL\MySQL Server 8.0\bin\ ou o PATH.'
    }
  }
  if (-not $mysqlExe) {
    throw 'Cliente mysql.exe não encontrado. Verifique o PATH ou C:\Program Files\MySQL\MySQL Server 8.0\bin\.'
  }
  Write-Ok "mysql.exe localizado em $mysqlExe"

  if ($mysqlService) {
    if ($mysqlService.Status -ne [System.ServiceProcess.ServiceControllerStatus]::Running) {
      Write-Passo "Iniciando serviço MySQL '$($mysqlService.Name)'..."
      if (-not (Test-Administrador)) {
        Reiniciar-ComoAdministrador "O serviço MySQL '$($mysqlService.Name)' está parado e iniciá-lo requer privilégios de Administrador."
      }
      try {
        Start-Service -Name $mysqlService.Name
        $mysqlService.WaitForStatus([System.ServiceProcess.ServiceControllerStatus]::Running, [TimeSpan]::FromSeconds(30))
      } catch {
        throw "Não foi possível iniciar o serviço MySQL '$($mysqlService.Name)': $($_.Exception.Message)"
      }
    }
    Write-Ok "Serviço MySQL '$($mysqlService.Name)' em execução."
  } else {
    Write-Aviso "Serviço MySQL80 não localizado; será usada a conexão local via $mysqlExe."
  }

  # 2. Dependências do backend
  Write-Titulo 'Dependências do backend'
  $npmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
  if (-not $npmCmd) { $npmCmd = Get-Command npm -ErrorAction SilentlyContinue }
  if (-not $npmCmd) { throw 'npm não encontrado. Reinstale o Node.js.' }
  $npmExe = if ($npmCmd.Source) { $npmCmd.Source } else { $npmCmd.Path }
  Push-Location $BackendDir
  try {
    Write-Passo 'Executando npm install --omit=dev em backend...'
    & $npmExe install --omit=dev
    if ($LASTEXITCODE -ne 0) { throw "npm install --omit=dev falhou (código $LASTEXITCODE)." }
    Write-Ok 'Dependências instaladas.'
  } finally {
    Pop-Location
  }

  # 3. Senha do root e validação da conexão MySQL
  Write-Titulo 'Conexão com o MySQL local'
  $mysqlBaseArgs = @(
    "--host=$DbHost",
    "--port=$DbPort",
    "--user=$DbUser",
    '--protocol=TCP',
    '--default-character-set=utf8mb4',
    '--batch',
    '--skip-column-names'
  )
  $conectado = $false
  for ($tentativa = 1; $tentativa -le 3; $tentativa++) {
    $mysqlRootPassword = Ler-SenhaSegura 'Senha do usuário root do MySQL local: '
    if (-not $mysqlRootPassword) {
      Write-Aviso 'A senha do root não pode ficar vazia.'
      continue
    }
    $teste = Invoke-MysqlComando -MySqlExe $mysqlExe -Argumentos ($mysqlBaseArgs + @('-e', 'SELECT 1;')) -Senha $mysqlRootPassword
    if ($teste.Codigo -eq 0 -and $teste.Saida -match '1') {
      $conectado = $true
      break
    }
    Write-Aviso "Não foi possível conectar ao MySQL como root (tentativa $tentativa de 3)."
    if ($tentativa -eq 3) {
      throw "Falha ao conectar ao MySQL local. Verifique o serviço MySQL80, a porta 3306 e a senha do root. Detalhe: $($teste.Saida)"
    }
  }
  if (-not $conectado) { throw 'Falha ao validar a conexão com o MySQL.' }
  Write-Ok 'Conexão com o MySQL validada.'

  # 4. Arquivo .env (existente é sempre preservado: credenciais e segredos atuais)
  Write-Titulo 'Configuração do backend (.env)'
  if (Test-Path -LiteralPath $EnvFile) {
    Write-Aviso 'O arquivo backend\.env já existe e será preservado (credenciais do banco e SESSION_SECRET atuais).'
  } else {
    $sessionSecret = New-SessionSecret
    $linhasEnv = @(
      'NODE_ENV=development',
      'HOST=127.0.0.1',
      'PORT=3000',
      'TRUST_PROXY=false',
      '',
      'DB_HOST=127.0.0.1',
      'DB_PORT=3306',
      'DB_USER=root',
      "DB_PASSWORD=$(ConvertTo-DotenvValue $mysqlRootPassword)",
      'DB_NAME=system_os_v3_0',
      '',
      'COOKIE_SECURE=false',
      "SESSION_SECRET=$(ConvertTo-DotenvValue $sessionSecret)",
      '',
      'SESSION_IDLE_MINUTES=30',
      'SESSION_ABSOLUTE_HOURS=8',
      '',
      'LOGIN_RATE_WINDOW_MINUTES=15',
      'LOGIN_RATE_MAX=10',
      '',
      'ARGON2_MEMORY_KIB=19456',
      'ARGON2_TIME_COST=2',
      'ARGON2_PARALLELISM=1'
    )
    $utf8SemBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($EnvFile, (($linhasEnv -join "`r`n") + "`r`n"), $utf8SemBom)
    $sessionSecret = ''
    Write-Ok 'backend\.env gerado com SESSION_SECRET aleatório.'
  }

  # 5. Banco de dados e scripts SQL 001, 002 e 003
  Write-Titulo 'Banco de dados'
  $sqlCriarBanco = 'CREATE DATABASE IF NOT EXISTS `' + $DbName + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;'
  $criacao = Invoke-MysqlComando -MySqlExe $mysqlExe -Argumentos ($mysqlBaseArgs + @('-e', $sqlCriarBanco)) -Senha $mysqlRootPassword
  if ($criacao.Codigo -ne 0) {
    throw "Não foi possível criar/verificar o banco $DbName. Detalhe: $($criacao.Saida)"
  }
  $consultaTabelas = "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '$DbName';"
  $contagem = Invoke-MysqlComando -MySqlExe $mysqlExe -Argumentos ($mysqlBaseArgs + @('-e', $consultaTabelas)) -Senha $mysqlRootPassword
  if ($contagem.Codigo -ne 0) {
    throw "Não foi possível inspecionar o banco $DbName. Detalhe: $($contagem.Saida)"
  }
  $totalTabelas = 0
  if ($contagem.Saida -match '(\d+)') { $totalTabelas = [int]$Matches[1] }
  if ($totalTabelas -gt 0) {
    Write-Aviso "O banco $DbName já contém $totalTabelas tabela(s). Os SQLs 001–003 não serão reaplicados para preservar dados existentes."
  } else {
    Write-Passo "Banco $DbName criado. Aplicando scripts SQL na ordem 001, 002, 003..."
    $sqlArgs = $mysqlBaseArgs + @("--database=$DbName")
    foreach ($arquivoSql in $SqlFiles) {
      $caminhoSql = Join-Path $DatabaseDir $arquivoSql
      Write-Passo "Aplicando $arquivoSql..."
      $codigoSql = Invoke-MysqlArquivo -MySqlExe $mysqlExe -Argumentos $sqlArgs -Senha $mysqlRootPassword -Caminho $caminhoSql
      if ($codigoSql -ne 0) {
        throw "Falha ao aplicar $arquivoSql (código $codigoSql)."
      }
      Write-Ok "$arquivoSql aplicado."
    }
  }

  # 6. Dados do Administrador inicial (preserva Administrador já existente)
  Write-Titulo 'Administrador inicial'
  $consultaAdmin = "SELECT COUNT(*) FROM funcionario f JOIN cargo c ON c.id_cargo = f.id_cargo JOIN nivel_acesso n ON n.id_nivel_acesso = c.id_nivel_acesso WHERE f.status = 'Ativo' AND c.nome_cargo = 'Administrador' AND n.nome_nivel = 'Administrador';"
  $adminsExistentes = Invoke-MysqlComando -MySqlExe $mysqlExe -Argumentos ($mysqlBaseArgs + @("--database=$DbName", '-e', $consultaAdmin)) -Senha $mysqlRootPassword
  if ($adminsExistentes.Codigo -ne 0) {
    throw "Não foi possível verificar o Administrador existente no banco $DbName. Detalhe: $($adminsExistentes.Saida)"
  }
  $totalAdmins = 0
  if ($adminsExistentes.Saida -match '(\d+)') { $totalAdmins = [int]$Matches[1] }
  $adminProvisionado = $false
  if ($totalAdmins -gt 0) {
    Write-Aviso 'Já existe Administrador ativo no banco. A criação do Administrador inicial será ignorada; credenciais e senha atuais serão preservadas.'
  } else {
    $adminNome = ''
    while (-not $adminNome -or $adminNome.Length -gt 150) {
      $adminNome = (Read-Host 'Nome completo do Administrador').Trim()
      if (-not $adminNome -or $adminNome.Length -gt 150) { Write-Aviso 'Informe um nome válido (até 150 caracteres).' }
    }
    $adminCpf = ''
    while (-not (Test-CpfValido $adminCpf)) {
      $adminCpf = (Read-Host 'CPF do Administrador (11 dígitos)') -replace '\D', ''
      if (-not (Test-CpfValido $adminCpf)) { Write-Aviso 'CPF inválido. Informe os 11 dígitos de um CPF válido.' }
    }
    $adminEmail = ''
    while ($adminEmail -notmatch '^[^@\s]+@[^@\s]+\.[^@\s]+$') {
      $adminEmail = (Read-Host 'E-mail de acesso do Administrador').Trim().ToLowerInvariant()
      if ($adminEmail -notmatch '^[^@\s]+@[^@\s]+\.[^@\s]+$') { Write-Aviso 'Informe um e-mail válido.' }
    }
    $adminCep = ''
    while ($adminCep -notmatch '^\d{8}$') {
      $adminCep = (Read-Host 'CEP do Administrador (8 dígitos)') -replace '\D', ''
      if ($adminCep -notmatch '^\d{8}$') { Write-Aviso 'O CEP deve ter 8 dígitos.' }
    }
    $adminLogradouro = (Read-Host 'Logradouro').Trim()
    while (-not $adminLogradouro) { $adminLogradouro = (Read-Host 'Logradouro').Trim(); if (-not $adminLogradouro) { Write-Aviso 'Informe o logradouro.' } }
    $adminNumero = (Read-Host 'Número').Trim()
    while (-not $adminNumero) { $adminNumero = (Read-Host 'Número').Trim(); if (-not $adminNumero) { Write-Aviso 'Informe o número.' } }
    $adminComplemento = (Read-Host 'Complemento (opcional)').Trim()
    $adminBairro = (Read-Host 'Bairro').Trim()
    while (-not $adminBairro) { $adminBairro = (Read-Host 'Bairro').Trim(); if (-not $adminBairro) { Write-Aviso 'Informe o bairro.' } }
    $adminCidade = (Read-Host 'Cidade').Trim()
    while (-not $adminCidade) { $adminCidade = (Read-Host 'Cidade').Trim(); if (-not $adminCidade) { Write-Aviso 'Informe a cidade.' } }
    $adminUf = ''
    while ($adminUf -notmatch '^[A-Z]{2}$') {
      $adminUf = (Read-Host 'UF (2 letras)').Trim().ToUpperInvariant()
      if ($adminUf -notmatch '^[A-Z]{2}$') { Write-Aviso 'Informe a UF com 2 letras.' }
    }
    while ($true) {
      $adminSenha = Ler-SenhaSegura 'Senha temporária do Administrador (12 a 128 caracteres): '
      if ($adminSenha.Length -lt 12 -or $adminSenha.Length -gt 128) {
        Write-Aviso 'A senha temporária deve ter entre 12 e 128 caracteres.'
        continue
      }
      $adminSenhaConfirm = Ler-SenhaSegura 'Confirme a senha temporária: '
      if ($adminSenha -ne $adminSenhaConfirm) {
        Write-Aviso 'As senhas não coincidem. Tente novamente.'
        $adminSenhaConfirm = ''
        continue
      }
      break
    }

    if (-not (Test-Path -LiteralPath $EnvFile)) {
      throw 'backend\.env não encontrado. Não é possível provisionar o Administrador sem a configuração do banco.'
    }
    Write-Passo 'Provisionando Administrador inicial...'
    $chavesAmbiente = @(
      'SYSOS_ADMIN_BOOTSTRAP',
      'SYSOS_ADMIN_NOME',
      'SYSOS_ADMIN_CPF',
      'SYSOS_ADMIN_EMAIL',
      'SYSOS_ADMIN_CEP',
      'SYSOS_ADMIN_LOGRADOURO',
      'SYSOS_ADMIN_NUMERO',
      'SYSOS_ADMIN_COMPLEMENTO',
      'SYSOS_ADMIN_BAIRRO',
      'SYSOS_ADMIN_CIDADE',
      'SYSOS_ADMIN_UF',
      'SYSOS_ADMIN_SENHA'
    )
    $anteriores = @{}
    foreach ($chave in $chavesAmbiente) {
      $anteriores[$chave] = [Environment]::GetEnvironmentVariable($chave, 'Process')
    }
    try {
      $env:SYSOS_ADMIN_BOOTSTRAP = '1'
      $env:SYSOS_ADMIN_NOME = $adminNome
      $env:SYSOS_ADMIN_CPF = $adminCpf
      $env:SYSOS_ADMIN_EMAIL = $adminEmail
      $env:SYSOS_ADMIN_CEP = $adminCep
      $env:SYSOS_ADMIN_LOGRADOURO = $adminLogradouro
      $env:SYSOS_ADMIN_NUMERO = $adminNumero
      $env:SYSOS_ADMIN_COMPLEMENTO = $adminComplemento
      $env:SYSOS_ADMIN_BAIRRO = $adminBairro
      $env:SYSOS_ADMIN_CIDADE = $adminCidade
      $env:SYSOS_ADMIN_UF = $adminUf
      $env:SYSOS_ADMIN_SENHA = $adminSenha
      Push-Location $BackendDir
      try {
        $nodeExePath = $nodeInfo.Exe
        & $nodeExePath 'scripts/criar-admin-inicial.js'
        if ($LASTEXITCODE -ne 0) {
          throw "Falha ao provisionar o Administrador inicial (código $LASTEXITCODE)."
        }
      } finally {
        Pop-Location
      }
    } finally {
      foreach ($chave in $chavesAmbiente) {
        if ($null -eq $anteriores[$chave]) {
          [Environment]::SetEnvironmentVariable($chave, $null, 'Process')
        } else {
          [Environment]::SetEnvironmentVariable($chave, $anteriores[$chave], 'Process')
        }
      }
      $adminSenha = ''
      $adminSenhaConfirm = ''
    }
    Write-Ok 'Administrador inicial criado com troca de senha obrigatória no primeiro acesso.'
    $adminProvisionado = $true
  }

  # 7. Atalho na Área de Trabalho
  Write-Titulo 'Atalho na Área de Trabalho'
  $iniciarBat = Join-Path $PSScriptRoot 'iniciar-system-os.bat'
  if (-not (Test-Path -LiteralPath $iniciarBat)) {
    throw "Script de inicialização não encontrado: $iniciarBat"
  }
  if (-not (Test-Path -LiteralPath $DesktopDir)) {
    New-Item -ItemType Directory -Path $DesktopDir -Force | Out-Null
  }
  $atalhoPath = Join-Path $DesktopDir 'System-OS.lnk'
  $wsh = New-Object -ComObject WScript.Shell
  $atalho = $wsh.CreateShortcut($atalhoPath)
  $atalho.TargetPath = $iniciarBat
  $atalho.WorkingDirectory = $ProjectRoot
  $atalho.Description = 'System-OS'
  $atalho.Save()
  Write-Ok "Atalho criado em $atalhoPath"

  Write-Titulo 'Instalação concluída'
  Write-Host 'System-OS instalado com sucesso.' -ForegroundColor Green
  Write-Host 'Para iniciar: use o atalho "System-OS" na Área de Trabalho ou execute scripts\iniciar-system-os.bat.'
  Write-Host 'Endereço: http://127.0.0.1:3000'
  if ($adminProvisionado) {
    Write-Host "Login inicial: $adminEmail (será solicitada a troca da senha temporária no primeiro acesso)."
  } else {
    Write-Host 'Administrador existente preservado. Use as credenciais atuais para entrar.'
  }
  exit 0
} catch {
  Write-Host ''
  Write-Erro $_.Exception.Message
  exit 1
} finally {
  $mysqlRootPassword = ''
  $adminSenha = ''
  $adminSenhaConfirm = ''
  Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue
}
