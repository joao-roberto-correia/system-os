# API — Bloco 2 (sessão, CSRF e autorização)

## Configuração local

Copie `.env.example` para `.env` e ajuste as credenciais do banco. Nunca versione `.env`. A API usa MySQL em UTC; `allowPublicKeyRetrieval` só é habilitado para host `127.0.0.1` ou `localhost`.

A tabela de sessões é uma migração própria do Bloco 2 e não altera o schema validado:

```bash
mysql -u USUARIO -p system_os_v3_0 < database/003_sessoes_bloco2.sql
```

Aplicar `003` apenas na base descartável de desenvolvimento/testes desta fase. Ela não substitui a base homologada e não deve ser aplicada em produção sem autorização.

## Executar

```bash
cd backend
npm ci
npm start
```

O servidor escuta `HOST:PORT` (por padrão `127.0.0.1:3000`). Em produção, `COOKIE_SECURE=true` é obrigatório.

## Testes de integração

A suíte cria uma base `sysos_b2_test_*` do zero, aplica `001`, `002` e `003`, testa a API HTTP real e remove a base. Usa as mesmas variáveis do teste do Bloco 1:

```bash
cd backend
export SYSOS_TEST_MYSQL_USER=usuario_de_teste
export SYSOS_TEST_MYSQL_PASSWORD='senha_do_usuario_de_teste'
# opcionais: SYSOS_TEST_MYSQL_HOST=127.0.0.1 e SYSOS_TEST_MYSQL_PORT=3306
npm test
```

Requer MySQL 8.0.46 local. A base descartável recebe dados fictícios; não use credenciais de produção.

## Recuperar a senha do Administrador único

Somente no servidor, em terminal interativo e com o `.env` configurado:

```bash
cd backend
npm run reset-admin
```

O comando pede o e-mail e a nova senha temporária sem eco. Ele não aceita senha por argumento, ativa a troca obrigatória, revoga as sessões do Administrador e registra a origem local no histórico. Não existe rota HTTP equivalente.

## Limitações desta etapa

- O limitador de tentativas é local ao processo. Com mais de uma instância será necessário armazenamento compartilhado.
- Ainda não há rotas de clientes, funcionários ou ordens de serviço; o bloqueio administrativo é comprovado por rota montada somente nos testes.
- A sessão usa tabela própria; deploy e backup precisam incluir a migração `003`.
