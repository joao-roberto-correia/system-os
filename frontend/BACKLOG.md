# Backlog consolidado V2.0

## Correções pós-homologação — classificação (Etapa 5, 17/12/2026)

### Resolvidos
| Código | Item | Evidência / observação |
|---|---|---|
| QA-01 | E2E: expectativa do histórico do técnico inclui a OS de concorrência criada pelo próprio roteiro | Roteiro ajustado em `backend/tests/e2e/homologacao_bloco5.js`; E2E 8/8, 222 asserções, 0 falhas em 17/12/2026 |
| QA-02 | Node.js mínimo padronizado em 22+ | `scripts/instalar-system-os.ps1`, `scripts/iniciar-system-os.bat`, `README.md`, `scripts/README.md`, `package.json` (raiz/backend) e `engines.node`; parser PowerShell e simulação das checagens aprovados |
| QA-03 | Impressão A4 sem folha residual em orçamentos | `frontend/css/print.css` e testes `etapa4`; evidência de geração de PDFs A4 em Chrome headless da Etapa 4 (10 com 1 página e extensa com 2) |
| QA-04 | Documentação alinhada ao estado integrado | `CLAUDE.md`, `README.md`, `backend/CONTRACT_API.md`, `CHANGELOG.md`, `database/README.md`, `frontend/BACKLOG.md` e relatórios da Etapa 5; Etapa 5 executou novamente as suítes |
| QA-05 | Arquivamento com confirmação personalizada | `frontend/js/modal.js`, `api-integration.js`, `modal.css`; cancelar não envia requisição/evento; testes `etapa3` e E2E etapa 4 aprovados |
| QA-06 | Foco contido no modal Redefinir Senha | Gerenciador de modais com Tab/Shift+Tab, `inert`, `aria-modal`, restauração de foco e Esc condicionado; testes `etapa3` aprovados |
| QA-07 | Filtro por cargo em Funcionários | `GET /funcionarios/cargos` lido da tabela `cargo`; filtro combinado no servidor; backend `bloco7` 2/2 e front-end `etapa3` aprovados |
| QA-08 | Tabelas sem rolagem interna excessiva em 1024×768 | CSS de listagens/design system/modais e paginação oculta em vazio/uma página; `etapa4` aprovado; medições headless da Etapa 4 (69 medições, 0 falhas) |
| QA-09 | Textos de recuperação coerentes | Ambos os lados orientam procurar o Administrador; sem promessa de envio de e-mail; `etapa3` aprovado |
| QA-10 | Escopo de eventos por perfil e auditoria de autenticação | Allowlist operacional para Padrão, eventos administrativos/segurança/autenticação exclusivos do Administrador; `LOGIN_SUCESSO`, `LOGOUT`, `LOGIN_MALSUSCEDIDO`; backend `bloco6` e E2E etapa 8 aprovados |
| QA-11 | Busca nominal com dígito não retorna documentos alheios | Busca textual completa (caixa/acentos) e documento só para termo composto por dígitos/separadores válidos; `bloco6` e `pesquisa.test.js` aprovados |

### Ativos (decisão, aprovação ou evolução futura)
| ID | Pendência | Situação |
|---|---|---|
| PC-01 | Idempotência durável e multi-instância das criações | Vulnerabilidade de duplicação na abertura de OS confirmada e **mitigada** com `Idempotency-Key` opcional nas três criações (replay 201, corpo diferente 409, `Idempotent-Replayed`). A implementação é **em memória do processo** (TTL 24 h); a persistência durável/multi-instância está na **proposta de migração `004`**, pendente de aprovação e não aplicada. `001`–`003` intactos. |
| C05 | Mudança de escopo sem acréscimo | Decisão futura; não exigir autorização adicional para mudança sem acréscimo enquanto não decidido |
| P031 | Recuperação autônoma de senha por e-mail | Futuro; sem implementação nesta fase. A tela “Esqueceu sua senha?” só orienta procurar o Administrador |
| — | Entrega segura de senhas temporárias, topologia de implantação e limitador de login compartilhado | Pontos abertos registrados em `backend/CONTRACT_API.md`; limitador de login atual é local ao processo |
| — | Backup, restauração e publicação | Verificações e aprovação antes de publicação; nada publicado automaticamente |

### Adiados por decisão aprovada
| ID | Pendência | Situação |
|---|---|---|
| PC-02 | Testes avançados de desempenho | **Adiado para versão futura** por decisão aprovada. Escopo a executar apenas quando autorizado: tempo de resposta, grandes volumes, crescimento de eventos, consultas simultâneas, índices e consumo de recursos. Nenhum teste de carga/estresse foi executado ou implementado nesta etapa. |

### Pendentes de validação
| ID | Pendência | Situação |
|---|---|---|
| PC-03 | Reinstalação segura no Windows real | Instalador endurecido e validado estaticamente (parser PowerShell, preservação de `.env`, verificação de Administrador ativo, ausência de `DROP`/reaplicação de SQLs, recriação do atalho) e em base descartável; **teste prático manual de reinstalação em Windows 10/11 real ainda pendente** (análise estática não substitui essa validação) |
| — | Aceite final manual/visual e de impressão das correções | Conferência visual/impressão final (QA-03, QA-05, QA-06, QA-08) e confirmação formal da allowlist de eventos (QA-10) com a equipe; testes automatizados/E2E aprovados não substituem o aceite |

### Descartados / fora do escopo
Nenhum item novo foi descartado nesta fase. Permanecem fora do escopo, por decisão anterior do responsável e sem obrigação futura, os itens P023 e P024; não devem ser reabertos como pendências ou bloqueios.

## Integração: concluída no Bloco 5 (16/12/2026)
| ID | Pendência | Situação |
|---|---|---|
| P006 | Permissões servidor | Concluído no Bloco 5 (E2E 8/8, 219 asserções em 16/12/2026; backend 29/29) |
| P008 | Endereços compartilhados | Concluído no Bloco 5 (E2E 8/8 em 16/12/2026; imutabilidade conferida no banco) |
| P010 | Proteção de clientes vinculados | Concluído e refinado em 16/12/2026: inativação permitida sem OS ou só finalizadas/arquivadas; bloqueada com OS não concluídas; sem exclusão física, histórico preservado e reativação |
| P020 | Autor do diagnóstico | Concluído no Bloco 4 (28/28 em 15/12/2026) |
| P021 | Status no banco | Concluído no Bloco 4 (API sobre trigger validada) |
| P022 | Motivo de reprovação | Concluído no Bloco 4 (28/28 em 15/12/2026) |
| C01 | Itens executados independentes | Concluído no Bloco 4 (28/28 em 15/12/2026) |
| C02 | Rascunhos | Concluído no Bloco 4 (28/28 em 15/12/2026) |
| C03 | Autorizações adicionais | Concluído no Bloco 4 (28/28 em 15/12/2026) |
| C04 | Autoria finalização | Concluído no Bloco 4 (28/28 em 15/12/2026) |
| C05 | Mudança de escopo sem acréscimo | Decisão futura (ver seção Ativos acima) |

## Integração: decisões aprovadas
| ID | Pendência | Situação |
|---|---|---|
| P025 | Validar SQL V3.0 em base descartável e separar correções em `002_revisao_v3_0.sql` | Concluído no Bloco 1 (29/29 em 15/12/2026; revalidado em 17/12/2026 com 002+003) |
| P026 | Login exclusivo por e-mail e troca obrigatória no primeiro acesso | Concluído no Bloco 2 (11/11 em 15/12/2026) |
| P027 | Redefinição administrativa de senha com senha temporária, revogação de sessões e auditoria | Concluído no Bloco 3 (20/20 em 15/12/2026) |
| P028 | Recuperação local do Administrador único por script CLI, sem senha mestra nem bypass | Concluído no Bloco 2 (serviço testado; entrada oculta não automatizada) |
| P029 | Preservar a tela “Esqueceu sua senha?” orientando procurar o Administrador | Concluído no Bloco 5 (envio desativado; E2E 16/12/2026) |
| P030 | Desativar funcionário por situação das OS, revogar sessões e transferir pendentes | Concluído e refinado em 16/12/2026: bloqueio apenas por OS não concluídas; transferência para funcionário ativo com auditoria; travas de auto/último Admin; reativação preservando credenciais, cargo e histórico |
| P031 | Recuperação autônoma de senha por e-mail | Futuro, sem implementação nesta fase (ver seção Ativos acima) |

## Front-end: inventário histórico
| ID | Pendência | Situação |
|---|---|---|
| P001 | Datas | Implementação V1.10; legados sem data permanecem sem data |
| P002 | Dados demonstrativos | Seed revisado; instalações existentes preservadas |
| P003 | Cores de prioridade | Validado nos testes V1.11 |
| P004 | Filtros de data | Implementação V1.10 |
| P005 | Impressão | V1.12 |
| P007 | CPF/CNPJ | Revisão V1.10; formato numérico atual do projeto |
| P009 | Paginação e estados vazios | Implementação V1.10; paginação oculta em vazio/uma página revisada em Etapa 4 (QA-08) |
| P011 | Perfil PJ | Homologada V1.13.1 (front-end) |
| P012 | Responsividade | V1.12; correções de desktop estreito revisadas em Etapa 4 (QA-08) |
| P013 | Valores das OS | Homologada V1.13.1 (front-end) |
| P014 | Liberação das etapas | Homologada front-end |
| P015 | Status automáticos | Homologada front-end |
| P016 | Continuidade e consulta | V1.12 |
| P017 | Notificações | Implementação V1.10 |
| P018 | Acesso restrito | Revisão V1.10 |
| P019 | Detalhamento por etapas | V1.12 |
| C06 | Refinamento finalização | Validada V1.11.1 |
| C07 | Alinhamento confirmações | Validado nos testes V1.11; modais padronizados em Etapa 3 (QA-05/QA-06) |
| C08 | Campos monetários | Implementação V1.10 |
| C09 | Validação junto aos campos | Revisão V1.10 |
| C10/C12 | Mensagens residuais | Implementação V1.10 |
| C11 | Distinção orçamento e execução | Validado nos testes V1.11 |
| DV01 | Tipografia | Validado nos testes V1.11 |
| DV02 | Botões | Validado nos testes V1.11 |
| DV03 | Formulários e espaçamentos | Validado nos testes V1.11 |
| DV04 | Tabelas | Validada V1.11.1 |
| DV05 | Indicador de progresso | Validado nos testes V1.11 |
| DV06 | Ícones, cards e notificações | Validado nos testes V1.11 |
| DV07 | Design System | Validado nos testes V1.11 |
| C13 | Transbordamento das tabelas editáveis | Homologada V1.11.1 |
| UX01 | Reduzir rolagem vertical em formulários extensos | V1.12 |
| UX02 | Organizar detalhamento de OS encerradas | V1.12 |
| UX03 | Aproveitar espaço em 1440 × 900 | V1.12 |
| UX04 | Revisitar densidade das listagens | V1.12 |
| UX05 | Navegação mobile | Homologada em emulação V1.13.1 |
| UX06 | Cards e formulários para toque | Homologada em emulação V1.13.1 |
| UX07 | Fluxo completo em smartphones | Aprovado em emulação V1.12 |
| C14 | Compactação das ações da listagem OS | Homologada V1.13.1; 0 px de rolagem em 1024 × 768; linhas de 78 px aceitas |
| C15 | Toast intercepta toques | Homologada V1.12.1 |
| C16 | Menu mobile permanece aberto na rota ativa | Homologada V1.12.1 |
| C17 | Refinamento da impressão A4 | Homologada V1.13 |
| C18 | Valor da OS no histórico PF/PJ | Homologada V1.13.1 |
| C19 | Valores no histórico de funcionários | Homologada V1.14.1 |
| C20 | Autoria de atualização de clientes e funcionários | Homologada V1.14.1 |

CT01–CT07 homologados no escopo implementado. HG01–HG14: checklist V1.14 e correções V1.14.1. P023/P024 fora do escopo por decisão do responsável, sem aprovação ou obrigação futura.

Bloco 5 concluído em 16/12/2026: homologação E2E em Chrome real com 8/8 etapas e 219 asserções aprovadas, backend 29/29 e todas as suítes do front-end aprovadas; evidências em `frontend/homologacao/evidencias-e2e/20261216191200/`. A desativação de clientes vinculados permanece implementada sem exclusão física e com histórico preservado.

Etapa 5 concluída em 17/12/2026 (consolidação documental e testes finais): banco 29/29 com `001`–`003`, backend 40/40, 10 arquivos de teste do front-end aprovados, E2E 8/8 com 222 asserções e 0 falhas em base descartável/porta 3100, `node --check` e parser PowerShell aprovados; evidências em `frontend/homologacao/evidencias-e2e/20261217111019/`. Detalhes em `RELATORIO_CORRECOES_POS_HOMOLOGACAO.md`, `RESULTADOS_TESTES_POS_CORRECOES.txt` e `MATRIZ_CORRECOES_HOMOLOGACAO.md`. Segurança operacional, backup e restauração seguem como verificações antes de publicação.
