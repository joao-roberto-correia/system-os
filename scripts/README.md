# Scripts de instalação e inicialização — Windows

Estes scripts permitem preparar o System-OS em um computador Windows com MySQL local e abrir o sistema com duplo clique.

## Arquivos

- `instalar-system-os.bat`: aciona o instalador PowerShell com `-ExecutionPolicy Bypass` e mantém a janela aberta ao final.
- `instalar-system-os.ps1`: verifica/instala pré-requisitos, instala dependências do backend, gera `backend/.env`, aplica os SQLs `001`–`003` na ordem correta, provisiona o Administrador inicial e cria o atalho **System-OS** na Área de Trabalho.
- `iniciar-system-os.bat`: verifica `/api/v1/saude`, inicia `node src/server.js` em janela minimizada quando necessário, aguarda `200 OK` e abre `http://127.0.0.1:3000` em modo app do Edge/Chrome (ou no navegador padrão).

## Pré-requisitos

- Windows 10/11 com PowerShell e `winget` (para instalação automática opcional).
- Node.js 20 ou superior. Se faltar, o instalador oferece instalar o pacote `OpenJS.NodeJS.LTS` via `winget`.
- MySQL Server local (serviço `MySQL80` ou similar) e cliente `mysql.exe` no PATH ou em `C:\Program Files\MySQL\MySQL Server 8.0\bin\`. Se faltar, o instalador oferece instalar `Oracle.MySQL` via `winget`.
- Git é verificado; se ausente, o instalador apenas avisa (não é necessário para executar o sistema).
- Privilégios de Administrador são solicitados apenas quando a instalação de pacotes ou o início do serviço MySQL exigir.

## O que o instalador faz

1. Executa `npm install --omit=dev` em `backend/`.
2. Solicita a senha do usuário `root` do MySQL local e valida a conexão antes de prosseguir.
3. Se `backend/.env` existir, pergunta antes de sobrescrever. O arquivo gerado contém `PORT=3000`, `HOST=127.0.0.1`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME=system_os_v3_0` e `SESSION_SECRET` aleatório gerado com `System.Security.Cryptography.RandomNumberGenerator`.
4. Cria o banco `system_os_v3_0` se não existir e aplica, nesta ordem:
   - `database/001_System_OS_Banco_V3_0_Workbench.sql`
   - `database/002_revisao_v3_0.sql`
   - `database/003_sessoes_bloco2.sql`
   
   Se o banco já possuir tabelas, os SQLs não são reaplicados (para preservar dados existentes).
5. Solicita os dados do Administrador inicial (nome completo, CPF, e-mail, endereço e senha temporária de 12 a 128 caracteres) e chama `backend/scripts/criar-admin-inicial.js` em modo não interativo por variáveis de ambiente temporárias do processo filho. A senha temporária nunca é gravada em disco nem exibida; o primeiro login exige troca de senha.
6. Cria o atalho `System-OS.lnk` na Área de Trabalho apontando para `scripts/iniciar-system-os.bat`.

## Uso

1. Dê duplo clique em `scripts\instalar-system-os.bat`.
2. Responda aos prompts no terminal.
3. Após a conclusão, use o atalho **System-OS** na Área de Trabalho ou execute `scripts\iniciar-system-os.bat`.
4. No primeiro acesso, entre com o e-mail do Administrador e a senha temporária informada; o sistema solicitará a definição de uma nova senha.

## Segurança e observações

- O `.env` contém segredos locais e não deve ser versionado (já está no `.gitignore`).
- As senhas do MySQL e do Administrador são solicitadas de forma oculta e não são gravadas em logs nem em arquivos temporários. A senha do Administrador é passada apenas pelo ambiente do processo filho e descartada em seguida.
- O instalador não executa `DROP DATABASE` nem apaga dados; em um banco já inicializado ele apenas avisa e preserva as tabelas.
- O endpoint `GET /api/v1/saude` é público, não consulta dados de negócio e retorna `200 OK` com `{ "status": "ok" }` para o inicializador.
- Para instalar do zero em outro computador, copie/clone o projeto (sem `backend/node_modules` e sem `backend/.env`) e execute o instalador.
