# Roadmap proposto | Próxima fase

A sequência abaixo é proposta para aprovação, sem prazo ou tecnologia definitiva impostos. Referência: MySQL V2.1 e front-end V2.0. Nenhuma implementação de servidor nesta entrega.

| Etapa | Trabalho | Critério de saída |
|---|---|---|
| B01 | Auditar SQL V2.1 e mapear entidades locais | Matriz campo a campo; regras e incompatibilidades documentadas |
| B02 | Revisar modelo relacional | Status após reprovação, motivo, itens executados, rascunhos, autorizações, autoria; migrações testadas em banco isolado |
| B03 | Estruturar API (Node.js/Express e mysql2 como opção) | Configuração por ambiente, conexão, validação, erros e testes |
| B04 | Autenticação e autorização | Senhas com hash seguro, sessões, permissões por recurso no servidor, auditoria |
| B05 | Clientes e funcionários | CRUD, vínculos, endereços compartilhados, desativação e integridade |
| B06 | Fluxo de OS | Transações, diagnóstico, orçamento, decisão, execução e encerramento; valores exatos |
| B07 | Integração do front-end | Adaptador assíncrono, estados de carregamento/erro, persistência e concorrência |
| B08 | Homologação integrada | Testes API, banco, segurança, regressão, backup/restauração e aceite antes de produção |

## Prioridade imediata
B01: comparar o SQL real com DATA_MODEL.md, BUSINESS_RULES.md e BACKLOG.md. Não alterar banco original. Definir política de migração de dados locais (dados demonstrativos não devem ser importados automaticamente). P023/P024 permanecem fora do escopo, salvo nova decisão.
