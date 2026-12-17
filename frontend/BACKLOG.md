# Backlog consolidado V2.0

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
| C05 | Mudança de escopo sem acréscimo | Decisão futura |

## Integração: decisões aprovadas
| ID | Pendência | Situação |
|---|---|---|
| P025 | Validar SQL V3.0 em base descartável e separar correções em `002_revisao_v3_0.sql` | Concluído no Bloco 1 (29/29 em 15/12/2026) |
| P026 | Login exclusivo por e-mail e troca obrigatória no primeiro acesso | Concluído no Bloco 2 (11/11 em 15/12/2026) |
| P027 | Redefinição administrativa de senha com senha temporária, revogação de sessões e auditoria | Concluído no Bloco 3 (20/20 em 15/12/2026) |
| P028 | Recuperação local do Administrador único por script CLI, sem senha mestra nem bypass | Concluído no Bloco 2 (serviço testado; entrada oculta não automatizada) |
| P029 | Preservar a tela “Esqueceu sua senha?” orientando procurar o Administrador | Concluído no Bloco 5 (envio desativado; E2E 16/12/2026) |
| P030 | Desativar funcionário por situação das OS, revogar sessões e transferir pendentes | Concluído e refinado em 16/12/2026: bloqueio apenas por OS não concluídas; transferência para funcionário ativo com auditoria; travas de auto/último Admin; reativação preservando credenciais, cargo e histórico |
| P031 | Recuperação autônoma de senha por e-mail | Futuro, sem implementação nesta fase |

## Front-end: inventário histórico
| ID | Pendência | Situação |
|---|---|---|
| P001 | Datas | Implementação V1.10; legados sem data permanecem sem data |
| P002 | Dados demonstrativos | Seed revisado; instalações existentes preservadas |
| P003 | Cores de prioridade | Validado nos testes V1.11 |
| P004 | Filtros de data | Implementação V1.10 |
| P005 | Impressão | V1.12 |
| P007 | CPF/CNPJ | Revisão V1.10; formato numérico atual do projeto |
| P009 | Paginação e estados vazios | Implementação V1.10 |
| P011 | Perfil PJ | Homologada V1.13.1 (front-end) |
| P012 | Responsividade | V1.12 |
| P013 | Valores das OS | Homologada V1.13.1 (front-end) |
| P014 | Liberação das etapas | Homologada front-end |
| P015 | Status automáticos | Homologada front-end |
| P016 | Continuidade e consulta | V1.12 |
| P017 | Notificações | Implementação V1.10 |
| P018 | Acesso restrito | Revisão V1.10 |
| P019 | Detalhamento por etapas | V1.12 |
| C06 | Refinamento finalização | Validada V1.11.1 |
| C07 | Alinhamento confirmações | Validado nos testes V1.11 |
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

Bloco 5 concluído em 16/12/2026: homologação E2E em Chrome real com 8/8 etapas e 219 asserções aprovadas, backend 29/29 e todas as suítes do front-end aprovadas; evidências em `frontend/homologacao/evidencias-e2e/20261216191200/`. A desativação de clientes vinculados permanece implementada sem exclusão física e com histórico preservado. Segurança operacional, backup e restauração seguem como verificações antes de publicação.
