# System OS — front-end V2.0 preservado + API integrada

Sistema de gestão de ordens de serviço para prestadores de informática de pequeno e médio porte. O **front-end V2.0 homologado** continua preservado como referência e modo local demonstrativo; a **API real** (Node.js/Express + MySQL 8.0.46) foi integrada nos Blocos 0 a 5 e recebeu as correções pós-homologação das Etapas 1 a 5 (ver `CHANGELOG.md` e `RELATORIO_CORRECOES_POS_HOMOLOGACAO.md`). Não utilizar dados reais sem aceite e publicação autorizados.

## Requisitos

- **Node.js 22 ou superior** (`engines.node: ">=22"` na raiz e em `backend/`). Versões 20 e 21 são recusadas pelo instalador e pelo inicializador.
- **npm** (testado com npm 11.19.1).
- **MySQL 8.0.46** local (a validação do schema e os testes exigem exatamente a versão 8.0.x 8.0.46; o teste recusa outra versão).
- **Google Chrome ou Microsoft Edge** apenas para a suíte E2E (`puppeteer-core`). O caminho pode ser indicado por `CHROME_PATH`.
- **Windows 10/11** apenas para os scripts de instalação/inicialização com duplo clique; a API e os testes também rodam em Linux/macOS.

## Constituição do repositório

- `frontend/`: HTML/CSS/JavaScript sem framework, preservado da V2.0. No modo API (padrão), `js/api.js`, `js/api-adapter.js` e `js/api-integration.js` consomem `/api/v1` na mesma origem. O modo local demonstrativo permanece com `?modo=local` (localStorage `system-os`, credenciais demo `admin@systemos.com` e `demo@systemos.com` / `demo123` — somente demonstração, nunca no servidor).
- `backend/`: API Express 5, `mysql2/promise`, Argon2id, sessões persistentes, CSRF, `helmet`, validações e scripts de provisionamento/recuperação.
- `database/`: `001_System_OS_Banco_V3_0_Workbench.sql` (original intacto), `002_revisao_v3_0.sql` (revisão aprovada), `003_sessoes_bloco2.sql` (tabela de sessões) e `test_schema_v3.js`. Tabelas, relacionamentos e restrições: `database/README.md`.
- `scripts/`: instalador e inicializador Windows (`instalar-system-os.bat/.ps1`, `iniciar-system-os.bat`). Detalhes em `scripts/README.md`.

## Instalação manual (API + MySQL)

1. **Instalar dependências do backend**
   ```bash
   cd backend
   npm ci
   ```
   (ou `npm install`).

2. **Configurar `backend/.env`**
   Copie `backend/.env.example` para `backend/.env` e ajuste as credenciais do MySQL. O `.env` não é versionado (está no `.gitignore`). Variáveis lidas por `backend/src/config.js`:

   | Variável | Uso |
   |---|---|
   | `NODE_ENV` | `development`, `test` ou `production`. Em produção `COOKIE_SECURE` deve ser `true`. |
   | `HOST` / `PORT` | Endereço e porta da API (padrão `127.0.0.1:3000`). |
   | `TRUST_PROXY` | `true`/`false` conforme proxy reverso confiável. |
   | `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Conexão MySQL; `DB_NAME` padrão `system_os_v3_0`. |
   | `COOKIE_SECURE` | `true` em HTTPS/produção; `false` somente em HTTP local. |
   | `SESSION_IDLE_MINUTES`, `SESSION_ABSOLUTE_HOURS` | Expiração por inatividade (30 min) e absoluta (8 h). |
   | `LOGIN_RATE_WINDOW_MINUTES`, `LOGIN_RATE_MAX` | Janela e limite de tentativas de login por origem (padrão 15 min / 10). |
   | `ARGON2_MEMORY_KIB`, `ARGON2_TIME_COST`, `ARGON2_PARALLELISM` | Parâmetros do hash Argon2id. |

   O instalador Windows também grava um `SESSION_SECRET` aleatório no `.env` gerado e preserva o arquivo em reinstalações.

3. **Criar o banco e aplicar os SQLs, nesta ordem**
   Em um MySQL 8.0.46 novo (a base descartável de desenvolvimento/testes; não executar em produção sem autorização):
   ```bash
   mysql -u root -p < database/001_System_OS_Banco_V3_0_Workbench.sql
   mysql -u root -p system_os_v3_0 < database/002_revisao_v3_0.sql
   mysql -u root -p system_os_v3_0 < database/003_sessoes_bloco2.sql
   ```
   O `001` cria/usa `system_os_v3_0`; `002` e `003` são aplicados sobre esse schema. Não há migração automática de dados locais do navegador. Para validar em outra base descartável, use `test_schema_v3.js` (seção Testes).

4. **Provisionar o Administrador inicial**
   ```bash
   cd backend
   npm run criar-admin-inicial
   ```
   O comando interativo solicita nome, CPF, e-mail, endereço e senha temporária (12–128 caracteres, digitada sem eco), cria endereço, funcionário, usuário com hash e evento `ADMIN_INICIAL_CRIADO`. Recusa se já existir Administrador ativo. A conta nasce com troca obrigatória de senha.

5. **Iniciar a API e acessar o sistema**
   ```bash
   cd backend
   npm start
   ```
   Acesse `http://127.0.0.1:3000` (o Express serve `frontend/` e a API na mesma origem). Saúde pública: `GET /api/v1/saude` → `200 {"status":"ok"}`. Para usar o modo local demonstrativo sem API, sirva `frontend/` por HTTP e acrescente `?modo=local` à URL (não há migração entre os modos).

## Instalação automática no Windows (API + MySQL)

Para instalar com duplo clique, execute `scripts/instalar-system-os.bat`. Em resumo, o instalador:

- verifica Node.js 22+ (recusa 20/21), Git e MySQL (com oferta de instalação via winget/MSI);
- instala dependências do backend (`npm install --omit=dev`);
- valida a conexão root do MySQL e gera `backend/.env` **somente se ausente** (preserva `.env`, credenciais e segredos existentes);
- cria `system_os_v3_0` com `CREATE DATABASE IF NOT EXISTS` (sem `DROP DATABASE`) e aplica `001`–`003` apenas em banco novo; em banco já inicializado não reaplica nem duplica dados;
- verifica se já existe Administrador ativo; se não houver, solicita os dados e provisiona o Administrador inicial (a senha temporária nunca é gravada em disco nem exibida);
- cria/atualiza o atalho **System-OS** na Área de Trabalho, que executa `scripts/iniciar-system-os.bat` (verifica `/api/v1/saude`, inicia `node src/server.js` se necessário e abre o sistema no navegador).

Detalhes, segurança e limitações: [scripts/README.md](scripts/README.md). A reinstalação está protegida na análise estática e em base descartável, mas **o teste prático de reinstalação em Windows real ainda está pendente de validação manual da equipe (PC-03)**.

## Provisionamento e recuperação de acesso

- **Login:** exclusivamente por e-mail; telefone de funcionário é opcional e não autentica. Conta criada ou redefinida pelo Administrador nasce com `deve_trocar_senha`; nesse estado a sessão só consulta a si, troca a própria senha e sai.
- **Redefinição administrativa:** o Administrador redefine a senha de outro funcionário com senha temporária, revoga as sessões do alvo e registra evento sem gravar a senha.
- **Recuperação autônoma:** desativada nesta fase. A tela “Esqueceu sua senha?” apenas orienta procurar o Administrador; recuperação por e-mail com token está no backlog (P031).
- **Administrador único sem acesso:** somente no servidor, com `.env` configurado e terminal interativo:
  ```bash
  cd backend
  npm run reset-admin
  ```
  O script pede e-mail e nova senha temporária sem eco, ativa troca obrigatória, revoga sessões e registra origem do sistema. Não aceita senha por argumento, não há rota HTTP equivalente, senha mestra ou bypass.
- **Provisionamento inicial por CLI:** `npm run criar-admin-inicial` (interativo; também aceita modo não interativo por variáveis temporárias do processo filho usado pelo instalador).

## Testes

Pré-requisitos: MySQL 8.0.46 local acessível por TCP, usuário com permissão para criar/remover bases descartáveis, e variáveis `SYSOS_TEST_MYSQL_USER` e `SYSOS_TEST_MYSQL_PASSWORD` (a senha pode ser vazia, mas a variável deve existir). Opcionais: `SYSOS_TEST_MYSQL_HOST` (somente local, salvo `--allow-remote` no teste do banco) e `SYSOS_TEST_MYSQL_PORT`.

```bash
export SYSOS_TEST_MYSQL_USER=usuario_de_teste
export SYSOS_TEST_MYSQL_PASSWORD='senha_do_usuario_de_teste'
```

- **Banco (base aleatória descartável, removida ao final):**
  ```bash
  # 001 isolado: 26 atendidas, 3 falhas esperadas da revisão 002
  node database/test_schema_v3.js

  # schema completo aprovado 001 + 002 + 003: 29/29 e 3 limites
  node database/test_schema_v3.js \
    database/001_System_OS_Banco_V3_0_Workbench.sql \
    database/002_revisao_v3_0.sql \
    database/003_sessoes_bloco2.sql
  ```
  Opções: `--keep` preserva a base para diagnóstico; `--allow-remote` libera host não local explicitamente descartável. Requer `npm ci` em `database/`.

- **Backend (6 arquivos, 40 testes; cria e remove bases `sysos_b2_test_*`):**
  ```bash
  cd backend
  npm test
  ```

- **Front-end (10 arquivos de teste + verificação sintática):**
  ```bash
  cd frontend
  for f in tests/*.test.js; do node "$f" || exit 1; done
  for f in js/*.js; do node --check "$f" || exit 1; done
  ```
  Arquivos: `api-client`, `architecture`, `consistencia`, `correcoes`, `etapa3`, `etapa4`, `final-review`, `history`, `pesquisa`, `ux`.

- **E2E do Bloco 5 (navegador real via Chrome/Edge + `puppeteer-core`):** crie uma base descartável com `001`–`003`, suba a API nela em porta alternativa e execute, dentro de `backend/`:
  ```bash
  PORT=3100 DB_NAME=base_descartavel DB_USER=... DB_PASSWORD=... \
    E2E_BASE_URL=http://127.0.0.1:3100 npm run e2e:bloco5
  ```
  O roteiro cobre 8 etapas (login, clientes, funcionários, fluxo feliz com impressão/arquivamento, acréscimo/autorização, reprovação/cortesia, concorrência 412, inativação/transferência/painel/eventos/C18/C19). Evidências (PNG, PDF A4, JSON, relatório) vão para `frontend/homologacao/evidencias-e2e/<runId>/`. Última execução em 17/12/2026: **8/8 etapas, 222 asserções, 0 falhas, 0 erros JavaScript**.

- **Validação sintática adicional:** `node --check` em `backend/src/**/*.js`, `backend/scripts/*.js`, `backend/tests/**/*.js` e `database/test_schema_v3.js`; parser do PowerShell para `scripts/instalar-system-os.ps1`.

Resultados reais da consolidação pós-homologação: `RESULTADOS_TESTES_POS_CORRECOES.txt`.

## Documentação

- `CLAUDE.md`: instruções de continuidade e regras vigentes.
- `CHANGELOG.md`: histórico de versões, blocos e correções pós-homologação (Etapas 1 a 5).
- `backend/CONTRACT_API.md`: contrato real da API (rotas, DTOs, erros, eventos, idempotência, decisões).
- `database/README.md`: tabelas, relacionamentos, restrições e preservação histórica.
- `frontend/BACKLOG.md`: inventário e pendências classificadas (resolvidos, ativos, adiados, descartados e pendentes de validação).
- `PLANO_EXECUCAO.md`, `ANALISE_SQL_V3_0.md`, `AUDITORIA_UI_BLOCO_0.md`: planejamento e análises dos Blocos 0–5.
- `frontend/ARCHITECTURE.md`, `DATA_MODEL.md`, `BUSINESS_RULES.md`, `DESIGN_SYSTEM.md`, `RELATORIO_FINAL.md`, `TERMO_HOMOLOGACAO.md`, `ROADMAP_BACKEND.md`: referência histórica do front-end V2.0.
- `frontend/homologacao/`: relatórios e evidências da V1.14.1 e execuções E2E recentes.
- `RELATORIO_CORRECOES_POS_HOMOLOGACAO.md`, `MATRIZ_CORRECOES_HOMOLOGACAO.md`, `RESULTADOS_TESTES_POS_CORRECOES.txt`: entregáveis da Etapa 5.

## Limites e escopo

- **P023** (cancelamento nativo de impressão) e **P024** (smartphone físico) estão fora do escopo por decisão do responsável; não são bloqueios. Testes móveis são emulação; não alegar teste físico.
- **PC-02** (testes avançados de desempenho: tempo de resposta, grandes volumes, crescimento de eventos, consultas simultâneas, índices e consumo de recursos) está **adiado por decisão aprovada** para versão futura; não foi executado nem implementado nesta fase.
- **PC-01:** a idempotência atual é em memória do processo (TTL 24 h); persistência entre reinícios/múltiplas instâncias depende da migração `004`, proposta e não aplicada. SQLs `001`–`003` permanecem intactos.
- **PC-03:** teste prático manual de reinstalação em Windows real permanece pendente; análise estática não equivale a essa validação.
- Limitador de tentativas de login é local ao processo; entrega segura de senhas temporárias, topologia de implantação, backup/restauração e publicação seguem pendentes de aprovação e validação.
- A V2.0 é front-end demonstrativo homologado preservado; a V3.0 é banco validado em base descartável MySQL 8.0.46, não banco homologado para produção.
