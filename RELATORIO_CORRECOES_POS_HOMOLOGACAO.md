# Relatório de correções pós-homologação — System OS

**Data da consolidação:** 17/12/2026  
**Escopo:** QA-01 a QA-11 e PC-01 a PC-03, conforme `C:\projetos\homologacao-ref\PROBLEMAS_IDENTIFICADOS.md` e relatório consolidado de referência.  
**Branch/commit base:** `feat/joao-integracao-api`, commit `1038b8c` (as alterações documentais e os entregáveis desta Etapa 5 são apresentados ao final e ainda não estavam commitados na execução dos testes).  
**Ambiente:** Windows 11 Pro 10.0.26200, Git Bash, Node.js v24.22.1, npm 11.19.1, MySQL 8.0.46, Chrome 159.0.8154.59 (headless via `puppeteer-core`), bases descartáveis com dados fictícios e loopback. Detalhes e saídas em `RESULTADOS_TESTES_POS_CORRECOES.txt`.

Este relatório registra, para cada código, o problema observado na homologação, a decisão aprovada, a investigação, a causa, a solução implementada, os arquivos envolvidos, os critérios de aceite, os testes executados com resultados reais, as limitações e as pendências. Nenhum SQL `001`–`003` e nenhum código de negócio foram alterados na Etapa 5.

## Resumo dos resultados

| Suíte | Comando | Resultado real (17/12/2026) |
|---|---|---|
| Banco (001 isolado, referência das falhas esperadas) | `node database/test_schema_v3.js` | 26 regras atendidas, 3 falhas esperadas, 3 limites registrados; base descartável removida |
| Banco (001 + 002 + 003) | `node database/test_schema_v3.js database/001... database/002... database/003...` | **29/29 regras atendidas, 0 falhas, 3 limites**; base descartável removida |
| Backend | `npm test` em `backend/` | **40/40 testes, 0 falhas** (6 arquivos; bases `sysos_b2_test_*` criadas e removidas) |
| Front-end | `for f in tests/*.test.js; do node "$f" || exit 1; done` em `frontend/` | **10/10 arquivos aprovados** (`api-client`, `architecture`, `consistencia`, `correcoes`, `etapa3`, `etapa4`, `final-review`, `history`, `pesquisa`, `ux`) |
| E2E Bloco 5 | `npm run e2e:bloco5` em `backend/`, base descartável/porta 3100 | **8/8 etapas, 222 asserções, 0 falhas, 0 erros JavaScript**; evidências em `frontend/homologacao/evidencias-e2e/20261217111019/` |
| Sintaxe | `node --check` em `frontend/js/*.js`, `backend/src/**/*.js`, `backend/scripts/*.js`, `backend/tests/**/*.js`, `database/test_schema_v3.js`; parser PowerShell | **Todos aprovados** |

---

## QA-01 — E2E: contagem incompleta no histórico de funcionário

- **Problema:** o roteiro E2E original parou na etapa 8 porque a expectativa do histórico do técnico não incluía a OS de concorrência criada na etapa 7 (`[1,2,3,4,6]` esperado contra `[6,5,4,3,2,1]` retornado pela API). A API estava correta; a expectativa do teste estava desatualizada.
- **Decisão aprovada:** corrigir o roteiro para derivar a expectativa das OS efetivamente criadas pelo próprio teste (`ctx.os`), sem alterar o comportamento de histórico do sistema, e executar a suíte integralmente.
- **Investigação:** confronto das etapas 7–8 de `backend/tests/e2e/homologacao_bloco5.js` com a resposta de `GET /funcionarios/{id}/historico-os` e verificação independente no banco. A OS de concorrência pertence ao mesmo técnico e deve aparecer no histórico completo.
- **Causa:** lista esperada montada manualmente apenas com quatro OS finalizadas e a pendente, omitindo a OS de concorrência.
- **Solução:** expectativa derivada de `Object.values(ctx.os)`; descrição da asserção atualizada para refletir as OS do roteiro.
- **Arquivos:** `backend/tests/e2e/homologacao_bloco5.js`.
- **Critérios de aceite:** o E2E completa as 8 etapas sem falha; o histórico completo do técnico lista todas as OS do roteiro, incluindo a de concorrência; `finalizadas=true` continua listando somente finalizadas; nenhuma regra de negócio alterada.
- **Testes e resultados reais:** execução de 17/12/2026 em base descartável `sysos_e2e_stage5_*` e porta 3100: **8/8 etapas, 222 asserções, 0 falhas, 0 erros JavaScript**. Asserções específicas aprovadas na etapa 8: histórico do técnico contém as 4 finalizadas, a OS de concorrência e a pendente; filtro `finalizadas=true` e aba Últimos Atendimentos exibem somente finalizadas (inclusive arquivada).
- **Limitações e pendências:** nenhuma pendência funcional. A execução cobre dados fictícios em base descartável; aceite manual/visual final permanece com a equipe.

## QA-02 — Instalador aceita Node 20, mas o back-end exige 22

- **Problema:** o PowerShell considerava válido `major >= 20`, a documentação informava 20+ e `backend/package.json` declarava `>=22`; uma instalação podia prosseguir com versão fora do requisito.
- **Decisão aprovada:** padronizar o mínimo em **Node.js 22+** em instalador, inicializador, documentação e manifests; versões 20 e 21 devem ser recusadas com orientação de atualização.
- **Investigação:** comparação de `Get-NodeInfo` em `scripts/instalar-system-os.ps1`, checagem de versão em `scripts/iniciar-system-os.bat`, `README.md`, `scripts/README.md`, `package.json` da raiz e `backend/package.json`/`package-lock.json`.
- **Causa:** divergência entre o mínimo do instalador/documentação (20) e o `engines.node` da API (22).
- **Solução:** `Get-NodeInfo` passou a usar `$major -ge 22` com mensagens e oferta de instalação/atualização do Node.js LTS 22+; `iniciar-system-os.bat` recusa `NODE_MAJOR LSS 22`; documentação e manifests alinhados a `>=22`.
- **Arquivos:** `scripts/instalar-system-os.ps1`, `scripts/iniciar-system-os.bat`, `README.md`, `scripts/README.md`, `package.json`, `backend/package.json` (e `backend/package-lock.json` já existente).
- **Critérios de aceite:** todos os pontos verificam 22+; Node 20/21 são recusados com mensagem clara; Node 22/24 são aceitos; parser PowerShell sem erros.
- **Testes e resultados reais:** Na Etapa 1, parser PowerShell sem erros e simulações das checagens confirmaram Node 20/21 recusados e Node 22/24 aceitos. Na Etapa 5 (17/12/2026), o parser PowerShell de `scripts/instalar-system-os.ps1` foi executado novamente e retornou **PowerShell parser OK**; o ambiente utilizado tem Node v24.22.1.
- **Limitações e pendências:** não houve execução prática com instalações reais de Node 20/21 no Windows neste ambiente; essa validação prática integra o teste manual de reinstalação no Windows (ver PC-03).

## QA-03 — Paginação residual ao imprimir orçamentos

- **Problema:** PDFs A4 de orçamento pendente e aprovado tinham segunda folha quase vazia, contendo apenas resumo financeiro e/ou autoria de decisão, sem perda de valores.
- **Decisão aprovada:** revisar quebras e espaçamento da seção de orçamento em A4, compactando campos em linha rótulo/valor e preservando fontes, dados, tabelas extensas e cabeçalho de tabela repetido, sem juntar blocos a ponto de cortar itens longos.
- **Investigação:** análise dos PDFs de referência e do CSS de impressão (`frontend/css/print.css`), confronto com a estrutura de detalhamento da OS e com os estados sem orçamento, pendente, aprovado, reprovado, cortesia, recém-aberta, diagnóstico e arquivada.
- **Causa:** espaçamentos e blocos altos no CSS de impressão faziam o resumo financeiro/autoria cair sozinho na página seguinte.
- **Solução:** regras de impressão A4 revisadas com espaçamento compacto, campos em `grid` rótulo/valor e quebra controlada; fontes preservadas (9 pt no corpo, 8 pt em tabelas); dados cadastrais, equipamento, diagnóstico, orçamento, execução, resumo financeiro, justificativas, datas e autoria mantidos; orçamento extenso quebra naturalmente com cabeçalho repetido.
- **Arquivos:** `frontend/css/print.css`; testes em `frontend/tests/etapa4.test.js`.
- **Critérios de aceite:** orçamentos pendente/aprovado/reprovado e demais estados comuns cabem em uma página A4; OS extensa de 26 itens sem corte ou perda, com cabeçalho repetido; nenhum valor ou campo removido; impressão de etapas sem registro omitida conforme C17.
- **Testes e resultados reais:** teste `frontend/tests/etapa4.test.js` aprovado em 17/12/2026 (Etapa 5). Na Etapa 4 (17/12/2026), a evidência registrada no changelog foi geração de 11 PDFs A4 em pasta temporária com Chrome headless usando banco descartável e dados fictícios: 10 com uma página e o extenso com duas páginas, com os valores e campos esperados. A Etapa 5 não regenerou os PDFs.
- **Limitações e pendências:** conferência visual/impressão manual final da equipe permanece pendente; impressão física não foi testada.

## QA-04 — Documentos de continuidade misturam o ponto de partida com o estado integrado

- **Problema:** `CLAUDE.md` ainda descrevia o SQL como não executado, Node/Express como sugestões e mencionava seis suítes de front-end, embora o pacote já tivesse API implementada, migrações e resultado em MySQL 8.0.46; a pasta atual tem 10 arquivos de teste de front-end; o README estava focado apenas na V2.0 demonstrativa.
- **Decisão aprovada:** atualizar a documentação de estado e ambiente para a versão realmente implementada, sem apagar o histórico da V2.0 demonstrativa e sem alterar código de negócio ou SQLs.
- **Investigação:** leitura de `CLAUDE.md`, `README.md`, `backend/CONTRACT_API.md`, `CHANGELOG.md`, `frontend/BACKLOG.md`, `PLANO_EXECUCAO.md`, `scripts/README.md`, `backend/README_BLOCO2.md`, `database/README_BLOCO1.md`, rotas/implementação reais e suítes.
- **Causa:** documentação de continuidade congelada no ponto de partida do Bloco 0 e atualizada apenas parcialmente nos blocos seguintes.
- **Solução:** revisão documental completa na Etapa 5:
  - `CLAUDE.md`: arquitetura integrada, estado comprovado, perfis/permissões, autenticação/segurança, fluxo de OS, inativação/transferência, arquivamento, eventos (QA-10), consistência financeira C18/C19/C20, endereço imutável/locks, correções pós-homologação, testes atuais, diretrizes/restrições e pendências; histórico V1/V2 preservado.
  - `README.md`: requisitos Node 22+, MySQL 8.0.46, `.env`, instalação manual e instalador Windows, inicialização, provisionamento de Admin, recuperação de acesso, testes (banco, backend, front-end, E2E e sintaxe), documentação, limites e escopo.
  - `backend/CONTRACT_API.md`: status de contrato implementado, rotas reais incluindo `GET /funcionarios/cargos`, `Idempotency-Key`, classificação de eventos/autenticação e códigos HTTP, decisões e proposta 004.
  - `CHANGELOG.md`: consolidado com Etapas 1 a 5 sem perder o histórico anterior.
  - `frontend/BACKLOG.md`: classificação em resolvidos, ativos, adiados, descartados/fora do escopo e pendentes de validação, sem reintroduzir P023/P024 como pendências.
  - `database/README.md`: novo documento de tabelas, relacionamentos, restrições e preservação histórica.
- **Arquivos:** `CLAUDE.md`, `README.md`, `backend/CONTRACT_API.md`, `CHANGELOG.md`, `frontend/BACKLOG.md`, `database/README.md` (novo) e os três entregáveis da raiz.
- **Critérios de aceite:** documentos descrevem o estado real, citam comandos/versões/rotas existentes, distinguem histórico da V2.0 do estado integrado, não reintroduzem P023/P024 e mantêm o registro histórico anterior.
- **Testes e resultados reais:** revisão documental contra código e execução das suítes em 17/12/2026; conferência de existência dos arquivos e comandos documentados; todas as suítes referenciadas executadas com os resultados da tabela-resumo. Não há teste automatizado de documentação; a validação é por revisão técnica e confronto com o código.
- **Limitações e pendências:** aceite formal da equipe sobre a documentação consolidada permanece com os responsáveis.

## QA-05 — Arquivamento ocorre no primeiro clique, sem confirmação

- **Problema:** em OS finalizada não arquivada, um único clique em **Arquivar OS** enviava o POST e arquivava imediatamente, sem diálogo de confirmação; o contrato não prevê desarquivamento.
- **Decisão aprovada:** exigir confirmação personalizada antes do envio, com Cancelar/Arquivar OS, aviso de que a OS permanece no Histórico e não poderá ser desarquivada pela interface, foco inicial em Cancelar; cancelar não envia requisição nem gera evento; bloquear envios duplicados durante o processamento.
- **Investigação:** revisão de `apiArquivarOs` em `frontend/js/api-integration.js`, do fluxo de cliques e do modal compartilhado; reprodução do comportamento no roteiro I22.
- **Causa:** o botão chamava diretamente a API de arquivamento, sem etapa de confirmação.
- **Solução:** confirmação via gerenciador compartilhado de modais (`SystemOSModal`), com título da operação, código da OS, textos de aviso, botões Cancelar/Arquivar OS, foco inicial seguro, bloqueio de duplicidade e tratamento de erro/conflito dentro do próprio modal; permissão continua restrita a Administrador e OS Finalizada.
- **Arquivos:** `frontend/js/modal.js`, `frontend/js/api-integration.js`, `frontend/css/modal.css`, `frontend/tests/etapa3.test.js`; roteiro E2E adaptado em `backend/tests/e2e/homologacao_bloco5.js`.
- **Critérios de aceite:** clicar em Arquivar abre confirmação e não altera a OS; Cancelar não dispara requisição nem evento; confirmar envia um único POST e preserva status/dados/valores; não Administrador não arquiva; OS não finalizada continua bloqueada; envio duplicado bloqueado; não há desarquivamento.
- **Testes e resultados reais:** `frontend/tests/etapa3.test.js` aprovado em 17/12/2026; E2E de 17/12/2026 aprovado na etapa 4 com 40 asserções (inclui fluxo de impressão e arquivamento com confirmação), 8/8 etapas e 0 falhas.
- **Limitações e pendências:** não há desarquivamento por decisão/contrato; aceite visual/manual final com a equipe.

## QA-06 — Janela Redefinir Senha não contém o foco de teclado

- **Problema:** ao abrir **Redefinir Senha** pelo teclado, o foco permanecia no botão acionador e o Tab navegava por controles atrás do modal (seis Tabs fora do diálogo).
- **Decisão aprovada:** focar o primeiro controle seguro, prender Tab/Shift+Tab dentro do diálogo, bloquear o fundo, dar semântica de diálogo (`role="dialog"`, `aria-modal`, `aria-labelledby`) e devolver o foco ao acionador ao fechar; aplicar aos modais do sistema, condicionando Esc sem descartar dados preenchidos.
- **Investigação:** revisão dos diálogos nativos e customizados em `frontend/js/api-integration.js`, `actions.js`, `finalizacao.js`, `views.js`; reprodução no cenário N04.07.
- **Causa:** ausência de gerenciador de foco/teclado nos modais; `prompt/confirm` nativos e overlays sem contenção de foco.
- **Solução:** criado `SystemOSModal` em `frontend/js/modal.js` + `frontend/css/modal.css`, carregados em `index.html`: foco inicial seguro (Cancelar em confirmações), contenção de Tab/Shift+Tab, `inert`/`aria-hidden` no fundo, restauração de foco com fallback, Esc condicionado, listeners únicos sem acúmulo; todos os diálogos internos passaram a usar o componente, preservado apenas o diálogo nativo de impressão do navegador.
- **Arquivos:** `frontend/js/modal.js` (novo), `frontend/css/modal.css` (novo), `frontend/index.html`, `frontend/js/api-integration.js`, `frontend/js/actions.js`, `frontend/js/finalizacao.js`, `frontend/js/views.js`, `frontend/tests/etapa3.test.js`.
- **Critérios de aceite:** foco inicial no diálogo; Tab/Shift+Tab não escapa; fundo inerte; semântica e nomes acessíveis; foco restaurado ao acionador; Esc só fecha quando permitido; aberturas sucessivas sem listeners acumulados.
- **Testes e resultados reais:** `frontend/tests/etapa3.test.js` aprovado em 17/12/2026 (modal compartilhado, foco, ARIA, Tab/Shift+Tab, fundo inerte, fallback, ciclo de abertura, Esc durante processamento, erros); E2E de 17/12/2026 aprovado 8/8 com os diálogos personalizados, incluindo redefinição de senha/troca obrigatória na etapa 3 (26 asserções).
- **Limitações e pendências:** não houve auditoria formal de acessibilidade com leitor de tela; aceite manual final da equipe.

## QA-07 — Filtro por cargo não está disponível na listagem de funcionários

- **Problema:** a listagem de funcionários oferecia busca e situação, mas não seletor de cargo; o parâmetro de cargo do ensaio não restringia a listagem.
- **Decisão aprovada:** implementar e documentar o filtro por cargo: opções lidas do banco (sem lista fixa no front-end), combinado no servidor com busca, situação e paginação.
- **Investigação:** revisão de `frontend/js/funcionarios.js`, `api-integration.js`, `backend/src/cadastros/funcionarios-service.js` e `backend/src/rotas/funcionarios.js`; confronto com o contrato e D01.05/S08.
- **Causa:** ausência de rota de listagem de cargos e de tratamento do parâmetro `cargo` na consulta paginada; front-end sem campo de seleção no formulário de filtro.
- **Solução:**
  - Backend: `GET /funcionarios/cargos` autenticado, lê `cargo`/`nivel_acesso` na ordem cadastrada e devolve `{cargos:[...]}` com nomes de exibição acentuados; `GET /funcionarios` aceita `cargo` (nome exibido válido; inválido → 400) e combina `cargo`, `busca`, `status` e paginação no servidor antes de contar/paginar.
  - Front-end: seletor `#employee-cargo` com opção "Todos os cargos" preenchido pela API; filtros e limpeza reiniciam paginação e atualizam a contagem; no modo local o filtro também é combinado.
- **Arquivos:** `backend/src/cadastros/funcionarios-service.js`, `backend/src/rotas/funcionarios.js`, `frontend/js/api-integration.js`, `frontend/js/funcionarios.js`, `frontend/css/lists.css`, `backend/tests/bloco7_etapa3.test.js`, `frontend/tests/etapa3.test.js`.
- **Critérios de aceite:** `GET /funcionarios/cargos` exige sessão e retorna cargos do banco; opções não fixadas no HTML; filtro combina com busca/situação/paginação sobre todos os registros; filtrar/limpar reinicia paginação; cargo inválido → 400; barra de filtros não estoura em desktop/mobile.
- **Testes e resultados reais:** `npm test` de 17/12/2026: `bloco7_etapa3.test.js` aprovado (2 testes: cargos do banco e filtro combinado), total backend 40/40. `etapa3.test.js` aprovado em 17/12/2026. E2E de 17/12/2026 aprovado 8/8 como regressão de integração.
- **Limitações e pendências:** o E2E atual não exercita explicitamente o seletor de cargo; a cobertura é feita pelos testes de API (`bloco7`) e de front-end (`etapa3`). Aceite visual/manual final com a equipe.

## QA-08 — Tabelas exigem rolagem interna a 1024×768

- **Problema:** em 1024×768, Clientes/Funcionários (780 px em 762 px), OS extensa (813/758 px) e histórico (850/762 px) exigiam rolagem horizontal interna; alguns controles ficavam com fonte abaixo de 11 px. Não havia overflow no documento inteiro. Também observado: paginação residual com um único resultado e foco/altura de modal.
- **Decisão aprovada:** eliminar larguras mínimas fixas que causavam overflow, dar preferência a quebra controlada e ações sempre visíveis no desktop estreito, preservando legibilidade (fontes ≥ 11 px), ícones alinhados e paginação oculta quando não há múltiplas páginas.
- **Investigação:** medições em 10 resoluções na Etapa 4 (Chrome headless, banco descartável, dados fictícios) e revisão dos CSS `lists.css`, `clientes.css`, `design-system.css`, `ordens.css`, `polish.css`, `ux.css`, `modal.css` e do HTML de paginação.
- **Causa:** larguras mínimas fixas das tabelas/células, quebras de linha nas colunas de ação e componentes de paginação renderizados mesmo com 0/1 página; ícones inline sem alinhamento flex; modal sem limite de altura/rolagem interna.
- **Solução:**
  - CSS: remoção das larguras mínimas fixas; faixa estreita de desktop (851–1250 px) com layout fixo, quebra controlada de textos/badges e ações sempre visíveis; fontes mínimas de 11 px; filtro por cargo flexível; modais centralizados com `max-height` na viewport, rolagem interna do corpo e ações fixas (`position: sticky`).
  - Ícones SVG de ações principais, secundárias e de tabela alinhados com `inline-flex`, `gap` e centralização vertical.
  - Paginação ocultada quando a listagem está vazia ou tem apenas uma página, no modo local e no modo API (Clientes, Funcionários, Ordens de Serviço, Eventos e históricos).
- **Arquivos:** `frontend/css/lists.css`, `clientes.css`, `design-system.css`, `ordens.css`, `polish.css`, `ux.css`, `modal.css`; `frontend/js/api-integration.js`, `clientes.js`, `funcionarios.js`, `ordens.js`; `frontend/tests/etapa4.test.js` (e `modal.css`/`modal.js` da Etapa 3).
- **Critérios de aceite:** sem overflow horizontal interno desnecessário nas tabelas em 1024×768; ações visíveis; fontes ≥ 11 px; ícones alinhados; paginação oculta em vazio/uma página e visível com múltiplas; modais com rolagem interna e ações acessíveis; sem regressão de layout homologado.
- **Testes e resultados reais:** `frontend/tests/etapa4.test.js` aprovado em 17/12/2026 (regras de CSS, paginação, filtros, modais, impressão). Na Etapa 4 (17/12/2026), evidência registrada: 69 medições de responsividade em 10 resoluções (Clientes, Funcionários, OS, Eventos, perfis, orçamento, finalização e detalhe extenso) com 0 falhas de overflow horizontal/fontes/ícones; validação de paginação e filtro em 1024×768. E2E de 17/12/2026 aprovado 8/8.
- **Limitações e pendências:** as medições de 69 pontos foram da Etapa 4 e não foram repetidas na Etapa 5; a conferência visual manual final em navegador pela equipe permanece pendente; teste em aparelho físico está fora do escopo (P024).

## QA-09 — Tela de recuperação apresenta instruções contraditórias

- **Problema:** o painel esquerdo de “Esqueceu sua senha?” prometia receber instruções de redefinição por e-mail, enquanto o cartão orientava procurar o Administrador e desabilitava o envio; não havia envio real.
- **Decisão aprovada:** alinhar os textos dos dois lados e mensagens: recuperação autônoma desativada, orientação para procurar o Administrador e receber senha temporária com troca obrigatória no próximo acesso; remover menções a envio de link/instruções por e-mail.
- **Investigação:** revisão de `authView` em `frontend/js/views.js`, `submitForm` em `frontend/js/actions.js` e do fluxo de recuperação em `frontend/js/api-integration.js`; reprodução de A03.03/A03.04.
- **Causa:** texto do painel esquerdo herdado do fluxo demonstrativo antigo permaneceu após a decisão de desativar recuperação autônoma.
- **Solução:** textos do painel esquerdo, cartão, mensagem de erro/local e ação do modo local/api alinhados à orientação única; botão de envio desativado e sem confirmação falsa.
- **Arquivos:** `frontend/js/views.js`, `frontend/js/actions.js`, `frontend/js/api-integration.js`, `frontend/tests/etapa3.test.js`.
- **Critérios de aceite:** ambos os lados explicam o mesmo processo; nenhuma promessa de e-mail/link; envio desativado; mensagem de orientação ao Administrador e troca obrigatória coerente.
- **Testes e resultados reais:** `frontend/tests/etapa3.test.js` aprovado em 17/12/2026 (textos de recuperação nos dois lados, sem promessa de envio). E2E de 17/12/2026 aprovado 8/8 como regressão; a etapa 3 cobre troca obrigatória de senha.
- **Limitações e pendências:** recuperação autônoma por e-mail permanece fora de escopo nesta fase (P031, futuro); aceite visual final com a equipe.

## QA-10 — Escopo de eventos para Padrão precisa de decisão explícita

- **Problema:** qualquer usuário autenticado listava todos os eventos, incluindo eventos administrativos de funcionários, embora o checklist mencionasse eventos administrativos restritos. Além disso, login não gerava evento operacional (K03 parcial).
- **Decisão aprovada:** classificar eventos por tipo no servidor: `Administrador` vê tudo; `Padrão` vê somente allowlist operacional (clientes e OS), filtrada antes de contagem, paginação e filtros, inclusive no detalhe da OS; eventos administrativos, de segurança, autenticação e desconhecidos ficam restritos ao Administrador; auditar login bem-sucedido (`LOGIN_SUCESSO`), logout (`LOGOUT`) e falha (`LOGIN_MALSUSCEDIDO`) sem autores fictícios nem dados sensíveis, agrupando falhas repetidas por origem em janela de 60 s.
- **Investigação:** revisão de `backend/src/cadastros/eventos.js`, `consultas-service.js`, `funcionarios-service.js`, `auth/session-service.js`; verificação de L15 no contrato e no roteiro.
- **Causa:** ausência de classificação/allowlist por tipo de evento e de auditoria de autenticação; consultas de eventos sem filtro de visibilidade.
- **Solução:**
  - Allowlist explícita `EVENTOS_OPERACIONAIS` (eventos de cliente e OS) e helpers `eventoVisivelPara`/`filtroEventosVisiveis`; `Padrão` recebe filtro `tipo_evento IN (...)` aplicado no servidor antes de contagem, paginação e filtros; eventos de OS embutidos no detalhe também respeitam a visibilidade; autoria cadastral de funcionário só é devolvida ao Administrador.
  - Autenticação: eventos `LOGIN_SUCESSO`, `LOGOUT`, `LOGIN_MALSUSCEDIDO`; login/logout identificados usam usuário e snapshot do nome; falha registra sem `id_usuario`/`id_funcionario`/`autor_snapshot`; falhas por origem agrupadas em janela de 60 s (mapa em memória limitado); nunca registra senha, hash, token, CSRF, cookie ou corpo.
  - Tipos existentes alinhados aos nomes (`SENHA_ALTERADA`, `SENHA_REDEFINIDA_RECUPERACAO_LOCAL`, `FUNCIONARIO_SENHA_REDEFINIDA`, `ADMIN_INICIAL_CRIADO`).
- **Arquivos:** `backend/src/cadastros/eventos.js`, `backend/src/cadastros/consultas-service.js`, `backend/src/cadastros/funcionarios-service.js`, `backend/src/cadastros/clientes-service.js`, `backend/src/cadastros/ordens-service.js`, `backend/src/auth/session-service.js`, `backend/src/routes/sessions.js`, `backend/src/rotas/clientes.js`, `funcionarios.js`, `ordens.js`, `backend/tests/bloco6_etapa2.test.js`, `backend/CONTRACT_API.md`.
- **Critérios de aceite:** `Padrão` nunca vê eventos administrativos/segurança/autenticação/desconhecidos, inclusive por filtro direto ou detalhe de OS; `Administrador` vê tudo; contagem/paginação refletem o filtro; login/logout/falha auditados sem dados sensíveis; autoria cadastral de funcionário restrita ao Administrador; nenhuma senha/token em eventos ou logs.
- **Testes e resultados reais:** `npm test` de 17/12/2026: `bloco6_etapa2.test.js` — QA-10 aprovado (classificação por tipo, visibilidade do Padrão, eventos de autenticação e agrupamento de falhas), total backend 40/40. E2E de 17/12/2026 aprovado na etapa 8 (60 asserções): eventos carregados paginados, filtros por tipo, autoria C20 do técnico e do Administrador, eventos sem senhas; 8/8 etapas, 0 falhas.
- **Limitações e pendências:** o agrupamento de falhas de login por origem é em memória do processo (não compartilhado entre instâncias/reinícios); o limitador de tentativas também é local ao processo. A allowlist implementada deve receber confirmação formal final da equipe (decisão de produto) no aceite; não há pendência de código conhecida.

## QA-11 — Busca nominal com dígito retorna funcionários sem relação com o nome

- **Problema:** pesquisa por “Nome Inexistente Alfa 1” retornava dois funcionários porque o dígito “1” ativava correspondência parcial com documentos (CPF/CNPJ). Pesquisas por nome simples funcionavam.
- **Decisão aprovada:** buscar texto de forma completa ignorando caixa/acentuação em nome/fantasia/login etc.; tratar como consulta de documento apenas quando o termo inteiro é composto por dígitos e separadores válidos de CPF/CNPJ, não extraindo números de termos textuais.
- **Investigação:** reprodução nas massas fictícias, revisão das consultas de clientes/funcionários/OS e da função de busca local `frontend/js/core.js`; comparação com o comportamento do front-end local.
- **Causa:** detecção de documento baseada em presença de dígitos no termo, combinada com busca LIKE por dígitos extraídos, fazendo termos textuais com números casarem com documentos.
- **Solução:**
  - Backend: helpers `buscaEhDocumento` (termo inteiro composto por dígitos/separadores `[.\-/\s]` e contendo ao menos um dígito) e `digitosDocumento`; busca textual completa sem diferenciar caixa/acentuação em clientes (nome/fantasia), funcionários (nome/login) e OS (código/título/cliente); CPF/CNPJ com ou sem pontuação só consultam documentos no formato qualificado; termos como “Nome Inexistente Alfa 1” não disparam busca documental.
  - Front-end local alinhado ao mesmo critério.
- **Arquivos:** `backend/src/cadastros/common.js`, `clientes-service.js`, `funcionarios-service.js`, `ordens-service.js`, `backend/tests/bloco6_etapa2.test.js`, `frontend/js/core.js`, `frontend/js/clientes.js`, `funcionarios.js`, `ordens.js`, `frontend/tests/pesquisa.test.js`, `backend/CONTRACT_API.md`.
- **Critérios de aceite:** buscas simples por nome continuam funcionando; acentos/caixa não diferenciam; documentos com ou sem pontuação funcionam; termos textuais contendo dígitos não retornam documentos alheios; OS continuam pesquisáveis por código/título/cliente; comportamento do modo local alinhado.
- **Testes e resultados reais:** `npm test` de 17/12/2026: `bloco6_etapa2.test.js` — QA-11 aprovado, total 40/40. `frontend/tests/pesquisa.test.js` aprovado em 17/12/2026 (termo completo, acentos, documentos e nomes com números). E2E de 17/12/2026 aprovado 8/8 como regressão.
- **Limitações e pendências:** nenhuma pendência funcional; aceite final com a equipe.

---

## PC-01 — Criações duplicadas após resposta perdida (idempotência)

- **Problema:** investigação de P03.02/P04: duas criações HTTP independentes geram duas OS diferentes com códigos únicos (comportamento legítimo); o duplo clique normal pela interface não duplicou, mas o corte de rede antes de a requisição chegar ao trecho interrompido não garantia deduplicação se a gravação fosse efetivada e apenas a resposta se perdesse. **Vulnerabilidade confirmada na abertura de OS** (e estendida à lógica de criação): um reenvio após perda de resposta poderia criar OS/cadastro duplicado.
- **Decisão aprovada:** mitigar com idempotência opcional nas criações via cabeçalho `Idempotency-Key` em `POST /clientes`, `POST /funcionarios` e `POST /ordens-servico`; a mesma chave/usuário/rota/corpo devolve a resposta original (201, `Location`, ETag) com `Idempotent-Replayed: true` sem nova gravação nem evento; mesma chave com corpo diferente retorna 409 `IDEMPOTENCY_KEY_REUTILIZADA`; chaves diferentes permitem registros distintos; front-end reutiliza a chave após falha de rede. Persistência durável/multi-instância proposta em migração `004` (não aplicada; SQLs `001`–`003` intactos).
- **Investigação:** análise de ações com `If-Match` (não duplicam), unicidades de documento/login (não duplicam), rotas de criação e comportamento de reenvio no adaptador do front-end; definição de chave, fingerprint canônico do corpo e TTL.
- **Causa:** ausência de chave de idempotência nas operações de criação; perda de resposta de uma gravação já confirmada levava o cliente a reenviar e criar outro registro.
- **Solução:**
  - Middleware `createIdempotencyMiddleware` (`backend/src/middleware/idempotency.js`): valida chave (8–200 caracteres `[A-Za-z0-9._:-]`), calcula hash SHA-256 do corpo em JSON canônico (chaves ordenadas), guarda em `Map` por usuário/método/rota/chave com TTL de 24 h e limite de 5000 entradas, limpa expirados, reproduz 201 com corpo/headers relevantes (`etag`, `location`) e `Idempotent-Replayed: true`, devolve 409 para mesma chave com corpo diferente; aplicado em `POST /clientes`, `POST /funcionarios` (após `exigirAdmin`) e `POST /ordens-servico`.
  - Front-end: `api.js` envia `Idempotency-Key`; `api-integration.js` gera/reutiliza a chave em `executarCriacaoIdempotente` para cliente/funcionário/OS após falha de rede, evitando duplicação no reenvio.
  - Contrato documentado e migração `004` permanece como proposta pendente de aprovação.
- **Arquivos:** `backend/src/middleware/idempotency.js` (novo), `backend/src/app.js`, `backend/src/rotas/clientes.js`, `funcionarios.js`, `ordens.js`, `frontend/js/api.js`, `frontend/js/api-integration.js`, `frontend/js/api-adapter.js`, `backend/tests/bloco6_etapa2.test.js`, `frontend/tests/api-client.test.js`, `backend/CONTRACT_API.md`.
- **Critérios de aceite:** mesma chave + mesmo corpo → replay 201 sem nova escrita/evento e com `Idempotent-Replayed: true`; mesma chave + corpo diferente → 409; chaves diferentes permitem registros distintos; chave inválida → 400; ações com `If-Match` continuam protegidas por ETag/412; front-end reutiliza a chave em nova tentativa; nenhum SQL `001`–`003` alterado.
- **Testes e resultados reais:** `npm test` de 17/12/2026: `bloco6_etapa2.test.js` — PC-01 aprovado (idempotência de criações e proteção das ações por ETag), total backend 40/40. `frontend/tests/api-client.test.js` aprovado (cliente HTTP, CSRF, ETag/If-Match, erros e query; inclui envio de `Idempotency-Key`). E2E de 17/12/2026 aprovado 8/8 como regressão de integração.
- **Limitações e pendências:** **limitação explícita:** o controle é **em memória do processo** — perde-se em reinício da API e não é compartilhado entre múltiplas instâncias/processos. A persistência durável exige a migração `004` com tabela `idempotencia_requisicao` (chave composta, hash do corpo, resposta, `criada_em`/`expira_em`, bloqueio `SELECT ... FOR UPDATE`), **proposta e não aplicada**. A janela de 24 h pressupõe reenvio dentro do mesmo processo. Não há teste E2E específico de replay; cobertura automatizada é backend + cliente HTTP.

## PC-02 — Testes avançados de desempenho

- **Problema/escopo:** avaliar tempo de resposta, grandes volumes, crescimento de eventos, consultas simultâneas, índices e consumo de recursos.
- **Decisão aprovada:** **adiar formalmente os testes avançados de desempenho para versão futura**, registrando o adiamento no backlog; não executar nem implementar testes de carga/estresse agora.
- **Investigação:** não houve execução de carga/estresse nesta fase; a decisão foi registrada no backlog (`frontend/BACKLOG.md` — seção **Adiados por decisão aprovada**) e na documentação (`README.md`, `CLAUDE.md`, `CHANGELOG.md`, `backend/CONTRACT_API.md`).
- **Causa/contexto:** priorização do aceite das correções pós-homologação e validação funcional em ambiente isolado; desempenho avançado não era bloqueio para esta etapa.
- **Solução:** registro formal do adiamento com o escopo futuro explicitado (tempo de resposta, grandes volumes, crescimento de eventos, consultas simultâneas, índices e consumo de recursos). Nenhum código, script de carga ou benchmark foi criado.
- **Arquivos:** `frontend/BACKLOG.md`, `CLAUDE.md`, `README.md`, `CHANGELOG.md`, `backend/CONTRACT_API.md`, `RELATORIO_CORRECOES_POS_HOMOLOGACAO.md`, `RESULTADOS_TESTES_POS_CORRECOES.txt`, `MATRIZ_CORRECOES_HOMOLOGACAO.md`.
- **Critérios de aceite:** adiamento registrado formalmente com escopo, decisão e classificação no backlog; nenhum teste de carga/estresse executado ou implementado nesta fase; ausência de alegação de desempenho validado.
- **Testes e resultados reais:** **não executados por decisão aprovada** (nenhum resultado de carga/estresse deve ser atribuído a esta versão). As suítes funcionais da Etapa 5 foram executadas normalmente, sem medição de desempenho/carga.
- **Limitações e pendências:** pendência **adiada** para versão futura; deverá ser executada apenas após aprovação específica, com definição de metas, ambiente representativo e critérios de aceite próprios.

## PC-03 — Proteção da reinstalação (Windows)

- **Problema/risco:** reinstalação poderia sobrescrever `backend/.env`, perder credenciais/segredos, recriar ou resetar o Administrador, executar `DROP DATABASE`/reaplicar SQLs sobre banco populado, duplicar carga inicial ou deixar de recriar o atalho.
- **Decisão aprovada:** endurecer o instalador para reinstalação segura preservando dados e configurações; validar por análise estática e base descartável; **não considerar isso substituto do teste prático manual de reinstalação em Windows real**.
- **Investigação:** revisão de `scripts/instalar-system-os.ps1`, `scripts/iniciar-system-os.bat`, `scripts/README.md` e `backend/scripts/criar-admin-inicial.js`; verificação de ausência de `DROP DATABASE`/`DROP TABLE`/`TRUNCATE`, preservação de `.env`, checagem prévia de Administrador ativo, aplicação condicional de SQLs e recriação do atalho.
- **Causa:** versão anterior do instalador perguntava se deveria sobrescrever `.env`, não verificava Administrador ativo antes de provisionar e não garantia explicitamente a não reaplicação dos SQLs em banco já inicializado.
- **Solução:**
  - `backend/.env` existente é **sempre preservado** (sem pergunta nem sobrescrita), mantendo credenciais e `SESSION_SECRET`;
  - verificação de Administrador ativo antes de provisionar: se existir, a etapa é ignorada (não recria, não reseta, preserva credenciais/senha);
  - banco criado com `CREATE DATABASE IF NOT EXISTS`; se já possuir tabelas, `001`–`003` não são reaplicados, sem duplicar carga inicial; nenhum `DROP DATABASE`/`DROP TABLE`/`TRUNCATE`;
  - atalho `System-OS.lnk` criado/atualizado apontando para `scripts/iniciar-system-os.bat`;
  - Node.js 22+ integrado (QA-02); `criar-admin-inicial.js` recusa se já houver Administrador ativo e aceita modo bootstrap seguro por variáveis temporárias do processo filho.
- **Arquivos:** `scripts/instalar-system-os.ps1`, `scripts/iniciar-system-os.bat`, `scripts/README.md`, `README.md`, `backend/scripts/criar-admin-inicial.js` (suporte bootstrap), `backend/src/app.js` (`GET /api/v1/saude`), `CHANGELOG.md`.
- **Critérios de aceite:** reinstalação não executa `DROP`, não reaplica SQLs em banco populado, preserva `.env`/credenciais/Administrador/dados, recria o atalho; banco novo aplica `001`–`003` e provisiona Admin apenas quando ausente.
- **Testes e resultados reais (distinção explícita):**
  - **Análise estática / validação automatizada em ambiente isolado (realizada):** parser PowerShell de `scripts/instalar-system-os.ps1` sem erros (reexecutado em 17/12/2026: `PowerShell parser OK`); revisão estática confirmando ausência de `DROP` e o fluxo de preservação/checagem de Administrador; na Etapa 1, base descartável com aplicação real dos SQLs `001`–`003` via `mysql.exe` e bootstrap do Administrador testados; suítes de backend/front-end/E2E aprovadas; endpoint `/api/v1/saude` retornou `200 {"status":"ok"}` no servidor isolado usado no E2E de 17/12/2026.
  - **Teste prático manual de reinstalação em Windows real (NÃO realizado / pendente):** executar em Windows 10/11 com base fictícia vazia e já populada, `.env` existente, credenciais e Administrador preservados, execução do instalador sobre a instalação anterior, confirmação de que `001`–`003` não foram reaplicados, dados/eventos/endereços/OS intactos, atalho recriado e inicialização pelo atalho. **A análise estática não equivale a essa aprovação prática.**
- **Limitações e pendências:** **pendente de validação prática manual no Windows real**; resultado permanece "pendente de validação" na matriz até essa execução. Não há evidência real de reinstalação completa em Windows neste ambiente.

---

## Observações finais e pendências transversais

- **Não houve alteração de código de negócio nem dos SQLs `001`–`003` na Etapa 5**; as mudanças da etapa são documentais e os três entregáveis criados.
- **Backlog:** `frontend/BACKLOG.md` classifica os itens em resolvidos, ativos, adiados, pendentes de validação e fora do escopo; P023 e P024 não foram reintroduzidos como pendências.
- **Limitações transversais registradas no contrato:** idempotência em memória (PC-01/proposta 004), agrupamento de falhas de login e limitador de login locais ao processo, entrega segura de senhas temporárias, topologia de implantação/limitador compartilhado, backup/restauração e publicação; decisões futuras C05 e P031.
- **Aceite:** os testes automatizados/E2E em ambiente isolado não substituem o aceite manual/visual da equipe, a conferência de impressão, o teste prático de reinstalação em Windows real (PC-03) nem a aprovação de publicação.
