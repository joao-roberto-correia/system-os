# Validação do schema V3.0 — Bloco 1

> **Nota de estado (17/12/2026):** documento histórico da validação do schema. Para a documentação atual de tabelas, relacionamentos, restrições e preservação histórica, consulte [`README.md`](README.md) nesta pasta. Os comandos de teste continuam válidos; o schema completo aplicado pela API inclui `002_revisao_v3_0.sql` e `003_sessoes_bloco2.sql`.

`test_schema_v3.js` executa o SQL candidato em uma base MySQL descartável. Não usa a base `system_os_v3_0` de trabalho e não altera o arquivo original.

## Requisitos

- Node.js e `npm ci` nesta pasta.
- MySQL 8.0.46 acessível por TCP.
- Usuário com permissão para criar e remover a base aleatória `sysos_v3_test_*`. Não use uma conta de produção. Um usuário de teste com privilégios restritos a esse prefixo é suficiente.

## Execução

No Git Bash, a partir da raiz do projeto:

```bash
cd database
npm ci
export SYSOS_TEST_MYSQL_USER=usuario_de_teste
export SYSOS_TEST_MYSQL_PASSWORD='senha_do_usuario_de_teste'
# opcionais:
export SYSOS_TEST_MYSQL_HOST=127.0.0.1
export SYSOS_TEST_MYSQL_PORT=3306
node test_schema_v3.js
```

A senha pode ser vazia em instalação local, mas a variável precisa existir. O destino remoto é recusado, salvo com `--allow-remote` para um servidor explicitamente descartável.

Opções:

- `--keep`: conserva a base aleatória para diagnóstico; sem a opção, ela é removida no fim, inclusive após falha.
- `--allow-remote`: permite destino que não seja `localhost`, `127.0.0.1` ou `::1`.
- Arquivos SQL adicionais, em ordem, para aplicar uma revisão sobre o mesmo schema: `node test_schema_v3.js 001_System_OS_Banco_V3_0_Workbench.sql 002_revisao_v3_0.sql`. O primeiro arquivo deve criar a base; os testes de regras aprovadas continuam os mesmos.

## Resultado

O relatório separa regras atendidas, regras não atendidas e limites que pertencem à API. Contra o SQL original são esperadas falhas para `codigo_os` anulável e para a view de execução incluir rascunho; elas evidenciam as correções que só podem entrar na revisão separada. Uma execução sem falhas é necessária, mas não suficiente, para considerar a integração validada: permissões, sessões, autenticação e o protocolo transacional da API precisam ser testados nela.
