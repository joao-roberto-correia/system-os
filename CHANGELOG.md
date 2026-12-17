# Histórico

## Correções pós-homologação — Etapa 5: consolidação final (17/12/2026)
- QA-04: documentação técnica alinhada ao estado realmente implementado — `CLAUDE.md` (arquitetura integrada, regras vigentes, perfis/permissões, fluxo de OS, autenticação/segurança, inativação/transferência, arquivamento, eventos, consistência financeira, diretrizes e restrições), `README.md` (Node.js 22+, MySQL 8.0.46, `.env`, instalador, inicialização, provisionamento de Admin, recuperação de acesso e testes), `backend/CONTRACT_API.md` (status implementado, rotas reais incluindo `GET /funcionarios/cargos`, `Idempotency-Key`, classificação de eventos/funcionários/autenticação e códigos HTTP), `frontend/BACKLOG.md` (resolvidos, ativos, adiados, descartados e pendentes de validação; P023/P024 não reintroduzidos como pendências) e novo `database/README.md` (tabelas, relacionamentos, restrições e preservação histórica). Histórico anterior preservado.
- PC-02: testes avançados de desempenho formalmente adiados por decisão aprovada para versão futura (tempo de resposta, grandes volumes, crescimento de eventos, consultas simultâneas, índices e consumo de recursos); nenhum teste de carga/estresse executado ou implementado nesta etapa.
- Entregáveis criados na raiz: `RELATORIO_CORRECOES_POS_HOMOLOGACAO.md`, `RESULTADOS_TESTES_POS_CORRECOES.txt` e `MATRIZ_CORRECOES_HOMOLOGACAO.md`, com relato individual de QA-01 a QA-11 e PC-01 a PC-03 (PC-01 com a limitação em memória e proposta 004; PC-03 distinguindo análise estática de teste prático manual no Windows).
- Validação final em ambiente isolado (17/12/2026): banco `001` isolado 26 atendidas/3 falhas esperadas e `001`+`002`+`003` **29/29** regras atendidas, 0 falhas, 3 limites; backend `npm test` **40/40** em bases descartáveis MySQL 8.0.46; front-end **10/10 arquivos** de `frontend/tests/*.test.js` aprovados; E2E `npm run e2e:bloco5` **8/8 etapas, 222 asserções, 0 falhas, 0 erros JavaScript** em base descartável/porta 3100 (evidências em `frontend/homologacao/evidencias-e2e/20261217111019/`); `node --check` de todo o JavaScript pertinente e parser PowerShell aprovados. Nenhuma alteração de código de negócio ou dos SQLs `001`–`003` nesta etapa. Pendências: PC-03 (teste prático manual de reinstalação em Windows real), PC-02 (adiado), proposta 004, aceite final da equipe e conferência visual/impressão.

## Correções pós-homologação — Etapa 4 (17/12/2026)
- QA-08: removidas as larguras mínimas fixas das tabelas de Clientes, Funcionários, Ordens de Serviço, Eventos/Histórico, perfis, dashboard e orçamento editável; faixa estreita de desktop (851–1250 px) com layout fixo, quebra controlada de textos/badges e ações sempre visíveis, sem fontes inferiores a 11 px. Ícones SVG de ações principais, secundárias e de tabela alinhados com `inline-flex`, `gap` e centralização vertical; filtro por cargo (QA-07) flexível e sem estouro da barra em desktop/mobile. Paginação ocultada quando a listagem está vazia ou tem apenas uma página, tanto no modo local quanto na API (Clientes, Funcionários, Ordens de Serviço, Eventos e históricos). Modais centralizados com `max-height` na viewport, rolagem interna do corpo e ações fixas (sticky) acessíveis. Revisado `frontend/css/lists.css`, `clientes.css`, `design-system.css`, `ordens.css`, `polish.css`, `ux.css`, `modal.css` e JS de paginação (`api-integration.js`, `clientes.js`, `funcionarios.js`, `ordens.js`).
- QA-03: impressão A4 revisada com espaçamento compacto e campos em linha rótulo/valor (`grid`), preservando fontes (9 pt no corpo, 8 pt em tabelas), dados cadastrais, equipamento, diagnóstico, orçamento, execução, resumo financeiro, justificativas, datas e autoria. Orçamentos pendente/aprovado/reprovado, finalizações com execução/sem reparo/acréscimo/cortesia, OS recém-aberta, em diagnóstico e arquivada passaram a ocupar uma única página A4; a OS extensa de 26 itens quebra naturalmente em duas páginas com cabeçalho de tabela repetido, sem corte ou perda de informação.
- Validação: `node --check` em todos os JS alterados; backend 40/40 em MySQL 8.0.46 com schemas descartáveis; 10 arquivos de `frontend/tests/*.test.js` aprovados, incluindo `etapa4.test.js`. Validação em Chrome headless com banco descartável e dados fictícios: 69 medições de responsividade (10 resoluções em Clientes, Funcionários, Ordens de Serviço, Eventos, perfis, orçamento, finalização e detalhe extenso) com 0 falhas de overflow horizontal/fontes/ícones; paginação oculta em 1 página/vazio e visível com múltiplas páginas; filtro por cargo validado em 1024×768; modais centralizados nas 10 resoluções e com rolagem interna e ações acessíveis; 11 PDFs A4 gerados em pasta temporária (10 com 1 página e o extenso com 2), todos com os valores e campos esperados. SQLs `001`–`003` não alterados. Conferência visual manual final e aceite seguem com a equipe.

## Correções pós-homologação — Etapa 3 (17/12/2026)
- QA-06: gerenciador compartilhado de modais e foco (`frontend/js/modal.js`, `frontend/css/modal.css`) com foco inicial seguro (Cancelar em confirmações), contenção de Tab/Shift+Tab, bloqueio do fundo (`inert`/`aria-hidden`), restauração de foco à origem com fallback, Esc condicionado sem descartar dados preenchidos, `role="dialog"`, `aria-modal="true"` e `aria-labelledby`, e listeners únicos sem acúmulo após aberturas sucessivas. Revisadas redefinição de senha, transferência de OS, confirmação de encerramento, conflito 412 e confirmações do modo local; diálogos nativos internos removidos, preservado o diálogo de impressão do navegador.
- QA-05: arquivamento de OS passa por confirmação personalizada com título da operação, código da OS, aviso de permanência no Histórico e de que não poderá ser desarquivada pela interface, botões Cancelar/Arquivar OS e foco inicial em Cancelar. Somente Administrador e OS Finalizada; cancelar não envia requisição nem gera evento; envios duplicados são bloqueados durante o processamento; POST único preserva status `Finalizada`, dados e valores; sem desarquivamento.
- QA-07: filtro por cargo na listagem de funcionários alimentado por `GET /funcionarios/cargos`, lido da tabela `cargo` (sem opções fixas no front-end), com opção "Todos os cargos"; `GET /funcionarios` combina no servidor `cargo`, `busca`, `status` e paginação sobre todos os registros; filtrar e limpar reiniciam a paginação e atualizam a contagem.
- QA-09: textos da recuperação de senha alinhados nos dois lados da tela e nas mensagens: recuperação autônoma desativada, procurar o Administrador para receber uma senha temporária com troca obrigatória no próximo acesso; removidas menções contraditórias a envio de link/instruções por e-mail.
- Validação: `node --check`; backend 40/40 em MySQL 8.0.46 com schemas descartáveis; 9 arquivos de `frontend/tests/*.test.js` aprovados, incluindo `etapa3.test.js` (QA-05/06/07/09 e API de cargos no backend). SQLs `001`–`003` não alterados. Roteiro E2E ajustado para os diálogos personalizados, não executado nesta etapa.

## Correções pós-homologação — Etapa 2 (17/12/2026)
- QA-10: classificação de eventos no backend por allowlist de tipos operacionais; `Administrador` vê tudo e `Padrão` vê somente eventos operacionais de clientes/OS, filtrado antes de contagem, paginação e filtros, inclusive no detalhe da OS. Eventos administrativos, de segurança, autenticação e desconhecidos ficam restritos ao Administrador; autoria cadastral de funcionário também só é devolvida ao Administrador. Login bem-sucedido (`LOGIN_SUCESSO`), logout (`LOGOUT`) e falha (`LOGIN_MALSUSCEDIDO`) são auditados sem autores fictícios nem senhas/tokens/cookies; falhas repetidas por origem são agrupadas em janela de 60 s.
- QA-11: busca textual completa ignorando caixa/acentuação em clientes (nome/fantasia), funcionários (nome/login) e OS (código/título/cliente); CPF/CNPJ com ou sem pontuação só consultam documentos quando o termo inteiro é composto por dígitos e separadores válidos. Termos como “Nome Inexistente Alfa 1” não extraem mais números para busca documental. Front-end local alinhado ao mesmo critério.
- PC-01: investigação confirmou que criações protegidas por documento/login único e ações com `If-Match` não duplicam; a abertura de OS sem chave podia duplicar após gravação com resposta perdida. Implementada idempotência opcional via `Idempotency-Key` em `POST /clientes`, `POST /funcionarios` e `POST /ordens-servico` (replay 201 com mesma OS/cadastro, 409 para mesma chave com corpo diferente; chaves diferentes permitem OS parecidas). Front-end reutiliza a chave após falha de rede. Persistência durável/multi-instância proposta em migração `004` pendente de aprovação; SQL `001`–`003` não alterados.
- Validação: `node --check`; backend 37/37 em MySQL 8.0.46 com schemas descartáveis; 8 arquivos de `frontend/tests/*.test.js` aprovados, incluindo novos testes de eventos, busca e idempotência.

## Correções pós-homologação — Etapa 1 (17/12/2026)
- QA-01: roteiro E2E `backend/tests/e2e/homologacao_bloco5.js` passou a derivar a expectativa do histórico do técnico das OS criadas pelo próprio roteiro (`ctx.os`), incluindo a OS de concorrência da etapa 7. Nenhuma alteração no comportamento do histórico do sistema.
- QA-02: requisito mínimo de Node.js padronizado em **22+** em `scripts/instalar-system-os.ps1` (`Get-NodeInfo`), `scripts/iniciar-system-os.bat` (recusa 20/21 e aceita 22+), `README.md`, `scripts/README.md` e `package.json` (raiz e `backend/`, além do `package-lock.json` já existente).
- PC-03: instalador endurecido para reinstalação sem perda: preserva `backend/.env` existente sem sobrescrever, verifica Administrador ativo antes de provisionar (não recria nem reseta), mantém banco e SQLs sem `DROP`, sem duplicar carga inicial, e recria o atalho. Validação estática e em base descartável; teste prático de reinstalação no Windows real pendente.
- Validação da Etapa 1: `node --check` e parser PowerShell sem erros; `npm test` no backend 33/33 em MySQL 8.0.46 com schemas descartáveis; `npm run e2e:bloco5` 8/8 etapas, 221 asserções, 0 falhas em schema descartável na porta 3100; simulações confirmaram Node 20/21 recusados e Node 22/24 aceitos nos scripts. SQLs `001`–`003` não foram alterados.

## Regra definitiva de inativação de clientes e funcionários (16/12/2026)
- Clientes: inativação permitida sem OS ou somente com OS `Finalizada`/arquivada; bloqueada com HTTP 409 `CLIENTE_COM_ORDENS_NAO_CONCLUIDAS` para OS aberta, em andamento, orçamento reprovado aguardando finalização ou finalização em rascunho. Cliente inativo não recebe nova OS, permanece consultável e reativável; sem exclusão física ou transferência de OS.
- Funcionários: substituída a trava por qualquer OS pela regra de OS não concluídas (`FUNCIONARIO_COM_ORDENS_NAO_CONCLUIDAS`). Preservadas as travas `AUTO_INATIVACAO`, `ULTIMO_ADMINISTRADOR` e `ULTIMO_ADMINISTRADOR_CARGO`; sessões revogadas e login bloqueado ao inativar; reativação preserva credenciais, cargo e histórico.
- Transferência: `POST /ordens-servico/{id}/responsavel` passa a aceitar responsável atual ativo ou inativo, permitindo transferir pendências antes da inativação; mantém autoria, diagnóstico, orçamento e financeiro e audita responsável anterior/novo, autor e data/hora.
- Front-end: botões de situação desabilitados com título em conflitos 409; modal existente oferece transferência das OS não concluídas ao tentar inativar funcionário bloqueado, ocultando o próprio funcionário como destino.
- Concorrência: locks de funcionário ordenados por ID (ator + alvo) evitam deadlocks entre inativação/edição e abertura/reassignação de OS; abertura de OS e inativação permanecem serializadas pela linha raiz.
- Validação real: backend 33/33 em MySQL 8.0.46 (base descartável), `node --check` e todas as suítes de `frontend/tests/*.test.js` aprovadas. SQL `001`–`003` inalterados. Documentação atualizada em `CLAUDE.md`, `frontend/BUSINESS_RULES.md`, `frontend/BACKLOG.md`, `backend/CONTRACT_API.md` e `CHANGELOG.md`.
## Acabamento de listagens e status de clientes (16/12/2026)
- Clientes exibem badge Ativo/Inativo na listagem (antes de Ações) e no cabeçalho do perfil, no mesmo padrão de Funcionários; o adaptador aceita `status`, `situacao` ou `ativo`.
- Tabelas de Clientes, Funcionários e Ordens de Serviço com células `vertical-align: middle`, colunas textuais à esquerda, Status/Total de OS/Nível de Acesso centralizados e Ações à direita; ações em container flex com botão de edição 28×28px; telefone vazio sem ícone e filtros em linha única.

## Instalação automática no Windows (16/12/2026)
- Scripts `scripts/instalar-system-os.bat` e `scripts/instalar-system-os.ps1`: verificam Node.js 20+ (mínimo elevado para 22+ em 17/12/2026), Git e MySQL (com oferta de instalação silenciosa via winget), executam `npm install --omit=dev`, validam a senha do root no MySQL, geram `backend/.env` (com `SESSION_SECRET` via `System.Security.Cryptography.RandomNumberGenerator` e confirmação antes de sobrescrever), criam `system_os_v3_0` e aplicam `001`–`003` em ordem via `mysql.exe`, provisionam o Administrador inicial sem gravar a senha em disco e criam o atalho `System-OS.lnk` na Área de Trabalho.
- `scripts/iniciar-system-os.bat`: verifica `/api/v1/saude`, inicia `node src/server.js` em janela minimizada quando necessário, aguarda `200 OK` e abre o sistema em modo app do Edge/Chrome ou navegador padrão.
- `backend/src/app.js` ganhou `GET /api/v1/saude` (público, sem dados de negócio) e `backend/scripts/criar-admin-inicial.js` aceita modo bootstrap seguro por variáveis de ambiente temporárias do processo filho.
- Validação: parser PowerShell sem erros; endpoint de saúde 200 em porta alternativa; bootstrap testado em schema descartável; SQLs reais `001`–`003` aplicados via `mysql.exe` em schema descartável; backend 29/29 e front-end aprovados. Nenhum teste foi executado contra o banco `system_os_v3_0` atual e os SQLs `001`–`003` permanecem intactos. Documentação em `scripts/README.md`.

## Bloco 5 — E2E automatizado no navegador real (16/12/2026)
- Script `backend/tests/e2e/homologacao_bloco5.js` (`npm run e2e:bloco5`), com Chrome via `puppeteer-core` (devDependency), valida as 8 etapas do roteiro contra `http://127.0.0.1:3000`: login/Home, clientes PF/PJ e endereço imutável, técnico com troca obrigatória, fluxo feliz com impressão A4/arquivamento, acréscimo com invalidação de autorização, reprovação/cortesia, concorrência 412 e inativação com revogação/reatribuição/auditoria.
- Execução aprovada: **8/8 etapas, 219 asserções, 0 falhas**; evidências (PNG, PDF A4, JSON e relatório) em `frontend/homologacao/evidencias-e2e/`.
- Correções de UI encontradas durante a execução: menu **Funcionários** oculto para perfil Padrão (`frontend/js/views.js`); **Resumo financeiro** do detalhamento exibido também em OS sem bloco de ações/decidida ou encerrada (`frontend/js/api-integration.js`).
- Acabamento visual (16/12/2026): ícones SVG padronizados no estilo Lucide (`viewBox` 24, traço 1.75) com classes `.sys-icon`, `.sys-icon-sm`, `.sys-icon-md`, `.sys-icon-nav` e `.sys-icon-lg` em `frontend/css/icons.css`; badges de 36/44px com ícone 20px; botões de ação (Editar, Inativar/Reativar, Redefinir Senha, Imprimir, Arquivar, Voltar), abas, ações rápidas, copiar e cabeçalhos de cards alinhados sem alterar ids, handlers, textos, SQL ou regras. Validação: suítes do front-end aprovadas e E2E 8/8 (219 asserções) em Chrome real.
- Regressão: sintaxe e 7 arquivos de teste do front-end aprovados; backend 29/29 em MySQL 8.0.46. Aceite manual/visual final segue com a equipe.

## Bloco 5 — front-end na API real e homologação (implementação concluída; aceite manual pendente)
- Cliente HTTP central com cookie de sessão, CSRF em memória, ETag/If-Match, tratamento de 401/403/409/412/422 e modo local preservado para referência.
- Rotas, listagens paginadas/filtradas, cadastros, ciclo completo de OS, troca obrigatória de senha, redefinição administrativa, inativação com OS pendentes e reatribuição usam a API real.
- Express passa a servir `frontend/` na mesma origem; script CLI local `criar-admin-inicial` provisiona o primeiro Administrador sem credencial padrão.
- Validação: sintaxe do front-end, suítes legadas + cliente HTTP, backend 29/29 em MySQL 8.0.46 e smoke em Chrome headless. Roteiro em `frontend/HOMOLOGACAO_BLOCO5.md`. Aceite de navegador/impressão da equipe ainda pendente.

## Bloco 4 — ciclo de vida de OS, eventos e painel (concluído em 15/12/2026)
- Abertura com código `OS-AAAA-NNNN`, listagem filtrada, detalhe completo com ETag e permissões, dados iniciais/equipamento, diagnóstico, orçamento, decisão, rascunho, autorização de acréscimo, conclusão e arquivamento.
- Bloqueio da OS e validação de `If-Match` em todas as mutações; eventos com snapshot na mesma transação; C18 no detalhe, listagem e painel.
- Consultas `GET /eventos` e `GET /painel/resumo`. Ordem de lock da reatribuição alinhada para OS antes dos funcionários.
- Validação em MySQL 8.0.46: 28/28 testes, 0 falhas na suíte completa dos Blocos 2 a 4. Nenhuma alteração em `frontend/` ou nos SQLs `001`–`003`.

## Bloco 3 — cadastros, endereços imutáveis e reatribuição de OS (concluído em 15/12/2026)
- Clientes e funcionários com listagem, detalhe, criação, edição por ETag/If-Match, situação, senha administrativa, histórico financeiro C18/C19 e eventos C20 com snapshot.
- Endereços compartilhados localizados por comparação nula-segura; edição troca apenas a FK, sem UPDATE ou DELETE de endereço.
- Reatribuição condicional de OS de responsável inativo por Administrador, com leitura mínima da OS para ETag.
- Validação em MySQL 8.0.46: 20/20 testes e 0 falhas na suíte combinada dos Blocos 2 e 3. Nenhuma alteração em `frontend/` ou nos SQLs `001`–`003`.

## Bloco 2 — estrutura da API, sessão, CSRF e autorização (concluído em 15/12/2026)
- API Express com `mysql2/promise` em UTC, Argon2id, cookie `sysos_sid` (`HttpOnly`, `SameSite=Strict`, `Secure` em HTTPS), CSRF global, limitação de login por origem, envelope de erros e logs sanitizados.
- Migração `database/003_sessoes_bloco2.sql`: tabela `sessao` com hash SHA-256 do token, CSRF, último uso e expiração; revogação imediata. `001` e `002` permanecem intactos.
- Login exclusivamente por e-mail, respostas genéricas para credencial inadequada/conta inativa, bloqueio `TROCA_SENHA_OBRIGATORIA`, troca da própria senha revogando as demais sessões e redefinição local por CLI com origem do sistema.
- Validação em MySQL 8.0.46: 11/11 testes, 0 falhas. Limitações: limitador local ao processo, rota administrativa exercitada somente em teste e entrada oculta da CLI não automatizada.

## Bloco 1 — validação do SQL V3.0 (concluído em 15/12/2026)
- Execução local em MySQL 8.0.46, conforme retorno da equipe: `001` isolado com 26 regras atendidas e 3 falhas esperadas; `001` + `002` com 29/29 regras atendidas e 0 falhas.
- Revisão `database/002_revisao_v3_0.sql` (SHA-256 `7d2d8899337399dc52cdbec23adf3763eebb04db2cd755287b6f2cdf739eddb2`): `codigo_os NOT NULL` com recusa prévia de registros nulos e filtro `estado = 'Concluida'` na view de execução. `001` permaneceu intacto (SHA-256 `643030f8b033b04ab0d7db4729509694883f3a6d7d0d09d95b6e3369b00904b1`).
- `001_System_OS_Banco_V3_0_Workbench.sql` e o front-end permanecem intactos. Bloco 1 concluído; próximo passo é o Bloco 2.

## V1.13 (candidata)
- Extração da persistência e dos estilos de impressão de UX.
- Ajustes residuais C14/C17; validação visual pendente.
- Testes de perfil PJ, armazenamento, escape e totais.
- Sem alterações SQL ou de regras operacionais.

## V1.11.1 — homologada
- C13: largura mínima específica e distribuição fixa das colunas nas tabelas editáveis; ações visíveis como objetivo em 1440 px.
- Sem alterações de JavaScript, SQL ou armazenamento.
- V1.11 aprovada com ressalva C13 (23 de 24 testes integralmente aprovados). 
## V1.11 — aguardando homologação
- Camada CSS compartilhada, indicadores semânticos, progresso conectado e comparação financeira.
- Ajustes de contraste, formulários, tabelas, botões, cards e confirmações.
- Sem mudança nas regras de negócio, SQL ou armazenamento.
- Testes Node executados; homologação visual e regressão no navegador pendentes.
## V1.10 — homologada
- Datas estruturadas para novas OS e seed; filtro DD/MM/AAAA; ordenação cronológica.
- Seed com diagnóstico, orçamento e finalização coerentes para etapas avançadas.
- Toast único; mensagens de acesso por motivo; paginação vazia sem controles.
- Entrada monetária com vírgula ou ponto decimal, sem separador de milhares; centavos inteiros.
- Validação local dos itens e limpeza de mensagens residuais.
- Revisão CPF/CNPJ numéricos e limpeza do documento ao mudar tipo de cliente.
- Sem alteração SQL, sem sobrescrever registros existentes.
- Testes Node de helpers e sintaxe; homologação de navegador pendente.
## V1.9.1
- Recálculo e invalidação de autorização após remoção de itens. Ressalva visual de mensagem residual.

## V1.12
- Navegação direta à etapa autorizada, consulta secundária, detalhamento expansível e impressão A4.
- Compactação desktop, menu mobile, tabelas em cards e controles adaptados ao toque.
- Sem mudanças nas regras financeiras, persistência ou SQL. Homologação visual e operacional pendente.

## V1.12.1 — aguardando reteste
- C14: ação secundária por ícone acessível no desktop; texto mantido no mobile.
- C15: toast informativo não intercepta interações.
- C16: fechamento explícito do menu em todas as opções.
- C17: omissão de etapas sem registro na impressão, redução de espaçamentos e duplicações, preservação do estado expansível.
- Sem alteração de SQL, persistência ou regras operacionais.

## V1.13.1
C14: distribuição proporcional das colunas em resolução reduzida. C18: histórico exibe orçamento pendente/aprovado/reprovado ou execução concluída; reprovação encerrada e cortesia exibem zero; ausência de dados não equivale a zero. Rascunhos não substituem valores aprovados. Sem alteração de armazenamento.

## V1.14
- Congelamento funcional da V1.13.1; atualização documental e checklist HG01–HG14.
- C14, C18, P011 e P013 registrados como homologados conforme relatório anterior.
- P023 e P024 pendentes de validação real.

## V1.14.1
- C19: valores e natureza financeira nas duas abas do histórico de funcionários.
- C20: autoria da sessão nos cadastros de clientes e funcionários; exibição no perfil de funcionário.
- P023/P024 retirados do escopo ativo por decisão do responsável.
- Sem migração de dados ou alteração de regras financeiras.

## V2.0 — 14/12/2026
Consolidação documental da V1.14.1 homologada (38/38). Nenhuma alteração funcional, visual, de dados ou SQL. P023/P024 fora do escopo.
