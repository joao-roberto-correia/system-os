# Plano de execução — integração da API

Status: Blocos 0 a 5 concluídos; homologação E2E do Bloco 5 confirmada pela equipe em 16/12/2026 (8/8 etapas, 219 asserções, backend 29/29 e todas as suítes do front-end aprovadas).  
Referência: front-end V2.0 homologado como demonstração e SQL V3.0 validado em MySQL 8.0.46 descartável; publicação permanece manual e fora do escopo do commit.  
Documentos de apoio deste bloco: [análise do SQL](ANALISE_SQL_V3_0.md), [auditoria da interface](AUDITORIA_UI_BLOCO_0.md) e [contrato da API](backend/CONTRACT_API.md).

## 1. Regras que valem em todos os blocos

O produto continua sendo o V2.0 homologado. A integração substitui a persistência local por operações de servidor sem trocar framework de front-end, banco, identidade visual, nomenclatura, regras, permissões ou escopo sem autorização expressa. A V2.0 local permanece disponível como referência até a homologação da integração.

| Tema | Regra obrigatória |
|---|---|
| Interface | Preservar layout, densidade, cores, textos e as exceções já aceitas (C13 a C17). Não uniformizar as cores das etapas. |
| Dinheiro | Centavos inteiros no JavaScript e no JSON; `DECIMAL` no MySQL. Proibido calcular dinheiro com ponto flutuante. Respeitar `budgetItemValid` e `Number.isSafeInteger`: quantidade 1–99.999.999; valor unitário até 99.999.999,99; subtotal até 9.999.999.999,99. |
| Identidade | Usuário e funcionário vêm da sessão, nunca do corpo. O cliente não envia autoria, perfil, responsável de auditoria nem estado que só o servidor define. |
| Contas | Uma conta por funcionário, criada e controlada pelo Administrador. O identificador é um e-mail; telefone é opcional e não autentica. Senha somente com hash robusto; `senha_hash` nunca sai do banco. Conta criada ou redefinida exige troca de senha antes de operar. |
| Recuperação | O Administrador redefine a senha de outro funcionário com uma temporária, revogando as sessões e auditando sem registrar a senha. Não há recuperação autônoma nesta fase. O Administrador único sem acesso usa script local no servidor. |
| Permissões | Verificadas no servidor em cada operação. Administrador edita OS não encerradas; Padrão continua as próprias e consulta as demais; somente Administrador cadastra ou altera funcionários. |
| Transação | Cada operação que altera dados, incluindo o evento de auditoria, ocorre em uma transação. Qualquer erro faz rollback de tudo. |
| Concorrência | Bloquear a raiz antes de alterar dependentes com `SELECT ... FOR UPDATE`, em ordem fixa, e revalidar o estado depois do bloqueio. Trigger não substitui bloqueio. |
| Endereços | Decisão B: linhas imutáveis. Normalizar, localizar endereço equivalente comparando todos os campos (inclusive `complemento` nulo), inserir se não existir e trocar apenas a FK do cadastro. Nunca fazer `UPDATE` em endereço. Não apagar endereço referenciado nem fazer limpeza automática. Duplicatas físicas são toleradas. |
| Histórico | OS e eventos não são excluídos. Desativar cliente ou funcionário vinculado preserva OS, eventos e valores. Encerradas são somente consulta; arquivamento preserva os dados. |
| C18/C19 | Ausência não é zero. Sem orçamento e execução indisponível usam `null`; encerramento sem reparo usa zero; cortesia é zero somente depois de existir valor válido. Rascunho não substitui o orçamento aprovado. “Últimos Atendimentos” inclui somente finalizadas. |
| C20 | Autoria cadastral é persistida em evento com nome da época e precisa corresponder ao cadastro. Legado sem autoria continua desconhecido; não atribuir ao usuário atual. |
| Segurança | Consultas parametrizadas, sessão em cookie `HttpOnly`, proteção CSRF, HTTPS, segredos em ambiente, limitação de abuso, validação de entrada e logs sem senha, token ou dado pessoal desnecessário. |
| Escopo | P023/P024 continuam retirados. Teste em aparelho físico não é exigido; emulação móvel não autoriza afirmar teste físico. |

O SQL protege integridade estrutural, mas não sabe quem é o usuário nem se uma transição de negócio é permitida. Validação, autorização, ordenação de bloqueios e coerência entre itens, autorização e encerramento são responsabilidades da API.

## 2. Ordem de bloqueio e contrato de concorrência

Antes de implementar qualquer escrita, a API deverá adotar esta ordem. Competências diferentes podem criar novas raízes, nunca inverter a ordem de um agregado já bloqueado.

- **Cadastro de cliente ou funcionário:** bloquear a linha da pessoa (`cliente` ou `funcionario`) por chave primária. A partir dela, ler dados dependentes e eventos. Endereço novo é inserido, não bloqueado; endereço existente é somente lido. Duplicidade de documento ou login é decidida também pela restrição única do banco.
- **Fluxo da OS:** bloquear primeiro `ordem_servico`; depois `equipamento`, `diagnostico`, `orcamento` e seus itens, `finalizacao` e seus itens, nessa ordem. Itens são sempre alcançados pelo agregado bloqueado. As atualizações de etapa/status feitas por trigger ocorrem sobre a OS já bloqueada pela API.
- **Decisão:** com a OS bloqueada, bloquear e conferir o orçamento ainda pendente, seus itens e a etapa 2. Só então atualizar a decisão no orçamento. A trigger atualizará a OS na mesma transação.
- **Encerramento:** com a OS bloqueada, bloquear a finalização e ler seus itens atuais. Conferir orçamento decidido, regras de resultado, acréscimo e autorização vigente antes de atualizar para `Concluida`. A trigger encerrará a OS na mesma transação.
- **Evento:** inserido por último, na mesma transação, com usuário da sessão, vínculo aplicável e `autor_snapshot` do nome no momento da operação.

Ler sem bloqueio e depois gravar não é aceito. Se a leitura condicional feita pela trigger encontrar outro estado, a transação falha e a API devolve conflito, sem repetir parcialmente a operação. Deadlock ou timeout só pode provocar nova tentativa integral da transação, com limite pequeno; validação e conflito de negócio não são repetidos.

Cada agregado expõe versão opaca (ETag). A escrita exige `If-Match`; o servidor recalcula a versão sob o bloqueio e devolve 412 se a base do cliente estiver desatualizada. A versão evita sobrescrever alterações de outra sessão; o bloqueio evita que duas operações aprovem o mesmo orçamento, mudem itens durante o encerramento ou alterem uma OS já encerrada.

## 3. Blocos

### Bloco 0 — descoberta, análise e contrato

**Objetivo:** decidir o que será construído e com quais garantias.

**Entregas:** este plano, a análise do SQL V3.0, a auditoria somente leitura da interface e o contrato REST. Nenhum código de servidor, alteração de `frontend/` ou execução de banco.

**Saída:** achados classificados, divergências aceitas ou corrigidas antes do Bloco 1 e decisões pendentes respondidas. O contrato só é considerado fechado quando não houver comportamento implícito em etapa, arquivamento, autoria, dinheiro ou C18/C19.

**Limitação registrada:** não existe cópia do SQL V2.1 no repositório nem `frontend/README.md`; foram usados o `README.md` da raiz, os demais documentos e o SQL V3.0.

### Bloco 1 — validar o SQL em base descartável (concluído em 15/12/2026)

**Pré-condição:** achados e correções aprovados.

**Atividade:** executar o SQL V3.0 em MySQL 8.0.46 descartável, criado do zero, sem dados reais e sem reutilizar banco de desenvolvimento. A base de trabalho não é produção. O teste `database/test_schema_v3.js` cria uma base aleatória, reescreve somente o nome da base nas instruções de criação/uso, interpreta `DELIMITER` e remove a base ao final. O arquivo original não é alterado. Testar:

- criação e recriação do schema, nomes, `CHECK`, unicidades, FKs, `ON UPDATE` e triggers;
- cada transição de OS, diagnóstico, orçamento, decisão, rascunho, autorização, conclusão e arquivamento pelo caminho da API e por SQL direto, para conhecer o que o banco aceita além das regras;
- limites exatos de quantidade, valor, subtotal, texto e motivo, inclusive os valores máximos;
- duas conexões concorrentes: decisão simultânea, mudança de itens durante a decisão, duas conclusões, item durante o encerramento, edição após arquivamento e criação simultânea de código de OS;
- endereço: tentativa de `UPDATE`, troca de FK, endereço compartilhado, exclusão bloqueada por vínculo e igualdade com complemento nulo;
- views financeiras: orçamento sem itens, finalização em rascunho, reprovação encerrada e execução ausente;
- restauração de backup em instância limpa e comparação dos dados.

**Correções:** preservar `database/001_System_OS_Banco_V3_0_Workbench.sql` como referência. Cada lacuna que exigir mudança de SQL será proposta separadamente, com efeito, teste e reversão, e entrará em `database/002_revisao_v3_0.sql` depois de autorização. Estão aprovadas para essa revisão, se confirmadas pelos testes, `codigo_os NOT NULL` e o filtro de `vw_execucao_totais` para `estado = 'Concluida'`. A API continuará validando as mesmas regras mesmo quando o banco passar a garantir parte delas.

**Evidência registrada (15/12/2026):** execução local em MySQL 8.0.46 com `database/test_schema_v3.js`, conforme retorno da equipe: o `001` isolado atendeu 26 regras e apontou as 3 falhas esperadas (`codigo_os` anulável e `vw_execucao_totais` incluindo rascunho); o conjunto `001` + `002` passou com 29/29 regras atendidas e 0 falhas. Hashes SHA-256: `001` `643030f8b033b04ab0d7db4729509694883f3a6d7d0d09d95b6e3369b00904b1`; `002` `7d2d8899337399dc52cdbec23adf3763eebb04db2cd755287b6f2cdf739eddb2`. O teste não foi executado neste ambiente por ausência de servidor MySQL; os resultados são a execução local informada pela equipe. A revisão `002` contém somente as duas correções aprovadas: verificação que recusa `codigo_os` nulo antes do `NOT NULL` e recriação de `vw_execucao_totais` filtrando `estado = 'Concluida'`. O Bloco 1 está concluído; SQL aprovado para integração não significa publicado.

**Saída:** relatório de execução com versão do servidor, comandos, resultados reais, falhas encontradas, patch aprovado e limitações. SQL aprovado para integração não significa publicado.

**Reversão:** descartar a instância de teste. Nenhum dado de aplicação é migrado.

### Bloco 2 — estrutura da API, sessão e autorização (concluído em 15/12/2026)

**Pré-condição:** SQL do Bloco 1 aceito e decisões registradas: Node.js + Express + `mysql2/promise`, Argon2id para senha e sessões persistentes no MySQL pela migração `database/003_sessoes_bloco2.sql`.

**Atividade:** estrutura mínima por ambiente, pool de conexões com usuário de banco de privilégio mínimo, configuração sem segredo em arquivo versionado, validação, envelope de erro, identificador de requisição e logs sem dados sensíveis. Implementar login real por e-mail, logout, sessão, troca de senha, cookie, CSRF e limitação de tentativas. O usuário sai da conta pelo vínculo `usuario -> funcionario`; funcionário inativo não entra. Enquanto `deve_trocar_senha` estiver ativo, a sessão só consulta a si, troca a própria senha e sai. A redefinição administrativa gera temporária, revoga sessões do alvo e registra evento sem senha. O script `backend/scripts/reset-admin-senha.js` atende somente o Administrador único no servidor, sem rota nem autenticação alternativa.

**Testes obrigatórios:** credencial inválida com resposta genérica; sessão expirada e revogada; CSRF ausente; acesso direto a recurso alheio; Padrão tentando criar ou editar funcionário; injeção em filtros; senha nunca presente em resposta, argumento ou log; conta inativa; rotas operacionais bloqueadas até a troca obrigatória; troca da própria senha revogando as demais sessões; redefinição administrativa revogando todas as sessões do alvo; CLI recusando alvo que não seja Administrador e registrando a origem sem atribuir a ação ao usuário afetado.

**Evidência registrada (15/12/2026):** execução de `npm test` em MySQL 8.0.46 local pela equipe e em instância descartável isolada, conforme retorno e reprodução: 11/11 testes, 0 falhas. A suíte cobre login, credenciais inválidas genéricas, conta inativa, bloqueio por troca obrigatória, CSRF, troca de senha com revogação das demais sessões, releitura de cargo e situação, `exigirAdmin`, expiração por inatividade e absoluta, envelope/logs sanitizados, serviço da CLI e limite de login. A revisão corrigiu a ordem dos parâmetros da consulta de autenticação, que causava erro SQL e HTTP 500 em rotas autenticadas. Limitações registradas: o limitador de login é local ao processo; a rota administrativa é montada apenas no teste; a entrada oculta da CLI não é automatizada; `003` é migração explícita e não altera `001`/`002`.

**Saída:** nenhuma operação protegida pode ser executada sem sessão e permissão válidas. Rotas de negócio podem ainda não existir.

**Reversão:** desligar o serviço e remover segredos do ambiente de teste; não afeta a V2.0 local.

**Recuperação aprovada:** não há recuperação autônoma nesta fase. A tela “Esqueceu sua senha?” será preservada visualmente no Bloco 5, sem envio demonstrativo, e orientará procurar o Administrador. A recuperação por e-mail com token de uso único permanece no backlog para o futuro e não será ligada a um mecanismo improvisado.

### Bloco 3 — clientes, funcionários e endereços (concluído em 15/12/2026)

**Atividade:** implementar cadastros conforme o contrato. No mesmo agregado entram endereço, conta de funcionário, autoria e evento. Endereço equivalente é procurado com comparação nula-segura de todos os campos; se não existir, é inserido; a pessoa editada recebe a nova FK. Nunca há `UPDATE` nem exclusão automática de endereço. Não há rota para escolher endereço por id.

Criar funcionário e conta é uma transação (Administrador apenas). Alterar dados não troca login nem senha; redefinição de senha é ação administrativa separada, com temporária, revogação de sessões e evento. Cargo determina nível: Técnico e Atendente são Padrão; Administrador exige nível Administrador. Desativar funcionário revoga as sessões na mesma transação, impede novas atribuições e preserva OS, eventos e endereço. As OS não encerradas sob sua responsabilidade não são reatribuídas automaticamente: ficam pendentes e o Administrador as atribui a outro funcionário ativo por operação própria, bloqueada e auditada. A opção “Excluir” da interface será substituída por desativação, sem exclusão física.

**Testes:** documento e login duplicados, inclusive em concorrência; CPF/CNPJ inválido; PF/PJ com campos exclusivos; troca de endereço preservando o antigo para outro cliente; complemento nulo; endereço compartilhado; edição concorrente; desativação com OS; autoria de criação e alteração após renomear o funcionário; legado sem autoria.

**Evidência registrada (15/12/2026):** `npm test` em MySQL 8.0.46 descartável passou com 20/20 testes e 0 falhas (Bloco 2 com 11 e Bloco 3 com 9, incluindo oito cenários de cadastros). Foram comprovados PF/PJ e dígitos verificadores, endereço compartilhado e troca apenas de FK sem UPDATE, ETag com 428/412 e edição concorrente, criação e edição administrativa versus 403 Padrão, inativação com revogação de sessão e reatribuição condicional de OS, redefinição de senha com revogação e troca obrigatória, C20 após renomeação e legado sem autoria, além de todas as classificações C18/C19 com rascunho e arquivamento. A suíte também regrediu o Bloco 2 sem falhas.

**Saída:** C20 comprovada por evento e API; histórico e vínculos preservados.

**Reversão:** funcionalidade desligada por configuração, mantendo dados de teste isolados.

### Bloco 4 — ordens de serviço e finalização (concluído em 15/12/2026)

**Atividade:** implementar abertura e equipamento na mesma transação, código único gerado no servidor, diagnóstico único, orçamento único pendente, decisão imutável, finalização em rascunho, autorização adicional e conclusão, além de arquivamento. A API bloqueia e revalida conforme a seção 2.

Regras específicas:

- cliente e responsável não mudam pela edição inicial; código, etapa, status, autoria, datas de decisão e encerramento não são aceitos do cliente;
- salvar diagnóstico inicial avança a etapa para Orçamento; diagnóstico só é editável antes da decisão;
- orçamento decidido é imutável; itens usam centavos inteiros e os mesmos limites do front-end;
- decisão aprovada leva a Em andamento; reprovada mantém Aberta até o encerramento; ambas terminam Finalizada na etapa Concluída;
- finalização nasce como rascunho. Itens executados são independentes e só existem para orçamento aprovado. Reprovação encerra com considerações e zero itens;
- qualquer mudança efetiva de itens ou justificativa invalida a autorização anterior. Mudança sem acréscimo não exige autorização nova (C05 continua pendente). Concluir com total maior exige justificativa, autorização válida e correspondência com os dados atuais;
- encerrada só permite leitura e arquivamento; arquivamento só de finalizada e nunca desfaz encerramento;
- OS não é excluída. Evento registra abertura, alterações relevantes, decisão, autorização, conclusão e arquivamento com snapshot do autor.

**Testes:** duas sessões decidindo; item alterado entre autorização e conclusão; justificativa alterada após autorizar; acréscimo sem autorização; total igual ou menor sem nova autorização; reprovação com item; falta de solução ou considerações; código concorrente; OS encerrada; edição de cliente/responsável; arquivamento indevido; reconstrução de histórico após renomeação.

**Evidência registrada (15/12/2026):** `npm test` em MySQL 8.0.46 descartável passou com 28/28 testes e 0 falhas (11 do Bloco 2, 9 do Bloco 3 e 8 do Bloco 4). Foram comprovados fluxo feliz, reprovação até considerações, cortesia com item zero, rascunho fora da view financeira, invalidação de autorização por item/justificativa, preservação por reordenação, bloqueios após decisão e encerramento, arquivamento condicionado, concorrência de decisão/código com ETag, C20 e consultas de eventos/painel. A ordem de lock da reatribuição foi alinhada para OS → funcionários.

**Saída:** todas as transições válidas funcionam e nenhuma proibida é aceita, com evidência de banco e API.

**Reversão:** recurso desligado sem apagar OS ou eventos de teste; banco descartável é preservado apenas como evidência até o aceite.

### Bloco 5 — adaptação do front-end e homologação integrada (concluído em 16/12/2026)

**Pré-condição:** blocos anteriores aceitos e contrato estável.

**Atividade:** substituir gradualmente `dataStore` por um adaptador assíncrono, mantendo a V2.0 local como modo de referência. Cada tela trata carregamento, erro, validação por campo, sessão expirada, conflito 409/412 e tentativa novamente. Não há importação automática de `localStorage` nem alteração da chave `system-os`. A interface deixa de calcular regras que passam a ser do servidor, mas preserva a apresentação homologada. Ajustes de nomenclatura só ocorrem após aprovação dos achados do Bloco 0.

**Homologação:** duas contas reais em navegadores distintos; permissões; concorrência; primeiro acesso com troca obrigatória; redefinição administrativa; bloqueio após encerrar; C18/C19 incluindo zero, `null` e rascunho; C20; filtros e paginação; impressão e responsividade contra a referência homologada; backup e restauração; teste de restauração com integridade de eventos, endereços e OS. A tela “Esqueceu sua senha?” mantém a apresentação, sem envio, e orienta o contato com o Administrador. Suítes do front-end e verificação de sintaxe devem passar quando houver alteração de front-end. Evidências de navegador, API e banco ficam juntas.

**Evidência de implementação (15/12/2026):** front-end integrado ao cliente HTTP em `frontend/js/api.js`, adaptadores e integração operacional; Express serve `frontend/` na mesma origem; script local cria o primeiro Administrador. Validação automatizada: sintaxe de todos os JS, sete scripts de teste do front-end (seis suítes legadas e cliente HTTP) e 29/29 testes backend em MySQL 8.0.46, incluindo o teste de arquivos estáticos + API na mesma origem. Smoke em Chrome headless confirmou login, troca obrigatória, Página Inicial, listagem/criação de cliente, abertura de OS, diagnóstico, orçamento e decisão. O roteiro completo está em `frontend/HOMOLOGACAO_BLOCO5.md`.

**Evidência de homologação E2E (16/12/2026):** script `backend/tests/e2e/homologacao_bloco5.js` (`npm run e2e:bloco5`), executado em Chrome real `159.0.8154.59` (headless, via `puppeteer-core`) contra `http://127.0.0.1:3000` e base descartável `system_os_v3_0`, cobrindo as 8 etapas do roteiro: login/Home; clientes PF/PJ com endereço compartilhado, edição imutável e inativar/reativar; técnico com redefinição de senha, troca obrigatória e menu oculto para Padrão; fluxo feliz com orçamento, decisão, finalização, impressão A4/PDF, arquivamento; acréscimo com rascunho, bloqueio sem autorização, invalidação automática e reautorização; reprovação/permanência Aberta e cortesia; concorrência 412 entre duas abas; inativação do técnico com revogação imediata de sessão, reatribuição das OS pendentes ao Administrador, Painel, Eventos do Sistema (C20) e históricos financeiros C18/C19. Resultado: **8/8 etapas, 219 asserções, 0 falhas, 0 erros JavaScript**. Correções de UI/integração encontradas e aplicadas durante a execução: menu Funcionários oculto para perfil Padrão (`frontend/js/views.js`) e exibição do Resumo financeiro no detalhamento de OS decidida/encerrada (`frontend/js/api-integration.js`). Regressão: sintaxe e 7 arquivos de teste do front-end aprovados; backend 29/29 em MySQL 8.0.46. Evidências (relatório, JSON, capturas e PDF A4) em `frontend/homologacao/evidencias-e2e/20261216191200/`. Aceite confirmado pela equipe em 16/12/2026.

**Saída:** homologação integrada concluída e aceite registrado pela equipe, com limitações conhecidas (recuperação autônoma desativada; aceite visual/físico de impressão e dispositivo físico segmentados pelas decisões vigentes). Publicação não faz parte automática deste bloco.

**Reversão:** desligar o adaptador de API e voltar ao modo local preservado, sem migrar nem apagar a base local. Dados criados no servidor permanecem no servidor para exportação/restauração; não são copiados para o navegador.

## 4. Portões e evidências

Um bloco não começa com decisão apenas proposta. Cada encerramento entrega: mudança revisável, checklist, testes executados com resultado real, limitações, riscos e instrução de reversão. Falha não corrigida aparece no relatório; teste estático não é apresentado como integração validada. Nenhuma migração, exclusão, limpeza, publicação ou operação em produção ocorre sem autorização específica.

A documentação de cada bloco atualiza `CHANGELOG.md`, o inventário em `BACKLOG.md` e as decisões que alterarem o contrato. Os números de versão do SQL e do front-end continuam independentes.
