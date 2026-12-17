# Relatório E2E — Homologação Bloco 5

- Execução: 2026-12-17T11:10:30.308Z
- Base: http://127.0.0.1:3100 (sysos_e2e_stage5_mxrgiplk@127.0.0.1:3306)
- Navegador: Chrome/159.0.8154.59
- Administrador: Administrador E2E 5819449 (admin.e2e.1797505819449@systemos.local) — temporário criado para o teste
- Resultado: 8/8 etapas aprovadas, 222 asserções verificadas, 0 falhas

## Correções de UI/integração aplicadas durante a homologação

- `frontend/js/views.js`: o menu **Funcionários** passou a ser ocultado para perfis que não são Administrador (permanece visível para Administrador; o backend continua autorizando no servidor).
- `frontend/js/api-integration.js`: o **Resumo financeiro** do detalhamento da OS passou a ser exibido também quando a seção não possui `<div class="actions">` (OS decidida/encerrada), garantindo os rótulos C18/C19 Executado, Cortesia, Encerrada sem reparo e Sem orçamento no detalhe.

Observações: execução em Chrome real headless contra o servidor local e base descartável `system_os_v3_0`; o roteiro cria um Administrador temporário e dados fictícios identificados por sufixo numérico. O estado legado "Valor executado indisponível" não existe nesta base e não foi fabricado; os demais estados C18/C19 foram exercitados pela API, pelo banco e pela interface. O aceite manual/visual final e a impressão física continuam com a equipe.

## Etapa 1 — Login como Administrador e carregamento da Página Inicial

Status: **aprovado**

- [x] POST /api/v1/sessoes retornou 201
- [x] Sessão exige troca de senha? não
- [x] Sessão autenticada em memória com CSRF
- [x] Perfil da sessão é Administrador
- [x] Menu lateral contém "Página Inicial" para Administrador
- [x] Menu lateral contém "Clientes" para Administrador
- [x] Menu lateral contém "Funcionários" para Administrador
- [x] Menu lateral contém "Ordens de Serviço" para Administrador
- [x] Menu lateral contém "Eventos do Sistema" para Administrador
- [x] Menu contém "Abrir OS" e "Sair do sistema"
- [x] Página Inicial cumprimenta o Administrador autenticado
- [x] Página Inicial exibe os três cartões de contagem

Evidências principais:
- `adminSessao`: `{"id":1,"funcionarioId":1,"nome":"Administrador E2E 5819449","login":"admin.e2e.1797505819449@systemos.local","cargo":"Administrador","nivel":"Administrador","exigirTrocaSenha":false}`
- `urlInicial`: `"http://127.0.0.1:3100/#home"`

## Etapa 2 — Clientes: PF e PJ com endereço compartilhado, edição imutável, inativar/reativar

Status: **aprovado**

- [x] Cadastro PF retornou 201
- [x] Cliente PF persistido com CPF, tipo PF e status Ativo
- [x] Endereço inicial do PF persistido
- [x] Evento CLIENTE_CRIADO registra autoria do Administrador (C20)
- [x] Perfil do PF exibe autoria do Administrador
- [x] Cadastro PJ retornou 201
- [x] Cliente PJ persistido com CNPJ e tipo PJ
- [x] PF e PJ compartilham a mesma FK de endereço
- [x] Endereço equivalente cadastrado uma única vez
- [x] Formulário de edição carrega o endereço atual do PF
- [x] PUT do cliente PF retornou 200
- [x] Perfil do PF exibe o novo logradouro
- [x] Endereço antigo permanece imutável (nenhum UPDATE)
- [x] FK do PF aponta para um novo endereço
- [x] FK e dados do PJ permanecem intactos
- [x] Novo endereço do PF gravado com os campos editados
- [x] Perfil do PJ continua exibindo o endereço original
- [x] Botão de situação do PF inicia como "Inativar Cliente"
- [x] PATCH de inativação retornou 200
- [x] Cliente PF inativado sem exclusão física
- [x] Evento de inativação registra autor Administrador (C20)
- [x] PATCH de reativação retornou 200
- [x] Cliente PF reativado mantendo o registro
- [x] Evento de reativação registra autor Administrador (C20)

Evidências principais:
- `idsCompartilhados`: `{"pfId":1,"pjId":2,"idEndereco":2}`
- `endereco`: `{"original":{"cep":"62910000","logradouro":"Rua Compartilhada E2E Editada 05819448","numero":"549","complemento":"Sala 448","bairro":"Centro","cidade":"Aracati","uf":"CE"},"pjIntacto":{"cep":"62910000","logradouro":"Rua Compartilhada E2E 05819448","numero":"548","complemento":"Sala 448","bairro":"Centro","cidade":"Aracati","uf":"CE"},"idEnderecoOriginalPJ":2,"idEnderecoNovoPF":3}`

## Etapa 3 — Funcionários: técnico Padrão, redefinição de senha, troca obrigatória e menu oculto

Status: **aprovado**

- [x] Nível derivado automaticamente como Padrão
- [x] Cadastro de funcionário retornou 201
- [x] Técnico criado ativo, cargo Técnico, nível Padrão
- [x] Conta criada com login por e-mail e troca de senha obrigatória
- [x] Senha inicial armazenada como hash (não texto puro)
- [x] Evento FUNCIONARIO_CRIADO com autoria do Administrador (C20)
- [x] Perfil do técnico exibe cargo Técnico, nível Padrão e login
- [x] Modal valida confirmação divergente antes de enviar
- [x] Redefinição administrativa de senha retornou 204
- [x] Nova senha temporária armazenada como hash diferente
- [x] Evento de redefinição auditado sem registrar senha
- [x] Nenhuma sessão ativa do técnico após redefinição (antes do primeiro acesso)
- [x] Senha inicial deixa de funcionar após redefinição (401)
- [x] Mensagem de erro genérica sem revelar existência da conta
- [x] Login com senha temporária retornou 201 com exigência de troca
- [x] Tela obrigatória de alteração de senha exibida antes do sistema
- [x] Navegar para #clientes continua bloqueado pela troca obrigatória
- [x] API recusa rota de negócio durante troca obrigatória (403 TROCA_SENHA_OBRIGATORIA)
- [x] Nova senha curta é recusada pela política (12–128)
- [x] Nova senha igual à atual é recusada
- [x] Troca de senha do primeiro acesso retornou 204
- [x] Técnico autenticado como Padrão após a troca
- [x] Exigência de troca de senha removida no banco
- [x] Menu Funcionários oculto para perfil Padrão
- [x] Demais itens permanecem no menu do Padrão
- [x] Padrão não acessa o formulário de cadastro de funcionário

Evidências principais:
- `tecnico`: `{"id":2,"usuarioId":2,"login":"tecnico.e2e.05819448@systemos.local","menus":["Página Inicial","Clientes","Ordens de Serviço","Eventos do Sistema"]}`

## Etapa 4 — Ciclo completo da OS (Fluxo Feliz), impressão A4 e arquivamento

Status: **aprovado**

- [x] Código da OS gerado pelo servidor no padrão OS-AAAA-NNNN
- [x] OS criada com cliente PF, responsável técnico, etapa Diagnóstico e status Aberta
- [x] Equipamento persistido na mesma transação da OS
- [x] Evento OS_ABERTA registrado com autoria
- [x] Detalhamento exibe título, status Aberta e etapa Diagnóstico
- [x] Salvar diagnóstico avança a OS para Orçamento mantendo status Aberta
- [x] Diagnóstico único persistido
- [x] Evento de diagnóstico com autoria (C20)
- [x] Total do orçamento calculado na tela (R$ 200,00)
- [x] Subtotal de serviços na tela (R$ 150,00)
- [x] Subtotal de peças na tela (R$ 50,00)
- [x] Orçamento único salvo como Pendente com 2 itens
- [x] Valores monetários persistidos em DECIMAL com centavos corretos
- [x] Detalhamento exibe resumo financeiro "Orçado — R$ 200,00"
- [x] Aprovação move OS para Em andamento / Finalização
- [x] Decisão registra usuário da sessão e mantém orçamento bloqueado
- [x] Detalhamento após aprovação exibe Aprovado e R$ 200,00
- [x] Botão de edição do orçamento não é exibido após decisão
- [x] Evento de decisão do orçamento com autoria (C20)
- [x] Acesso direto à edição de diagnóstico após decisão é bloqueado com retorno ao detalhamento
- [x] Finalização pré-carrega 2 itens do orçamento aprovado
- [x] Total executado inicial igual ao aprovado (R$ 200,00)
- [x] Finalização conclui a OS (Finalizada / Concluída)
- [x] Finalização registra resultado "Reparo executado" e itens executados
- [x] Resumo financeiro retornado pela conclusão é Executado R$ 200,00
- [x] Eventos de rascunho e conclusão registrados com autoria (C20)
- [x] Detalhamento finalizado exibe status Finalizada e resumo Executado — R$ 200,00
- [x] Vista de detalhe oferece botão Imprimir
- [x] Botão Imprimir aciona window.print()
- [x] Evento beforeprint expande todas as seções e afterprint restaura o estado
- [x] Mídia de impressão oculta menu, cabeçalho e botões e exibe cabeçalho de impressão
- [x] Mídia de impressão mantém os corpos das seções visíveis
- [x] Vista de impressão gera PDF A4 válido
- [x] Resumo financeiro antes do arquivamento é Executado 20000
- [x] Arquivamento exige confirmação personalizada com código e aviso de Histórico
- [x] Arquivamento retornou 200
- [x] OS arquivada preserva status Finalizada e preenche arquivado_em
- [x] Resumo financeiro não muda após arquivamento (Executado 20000)
- [x] Evento OS_ARQUIVADA com autoria do Administrador (C20)
- [x] Detalhamento pós-arquivamento mantém Executado — R$ 200,00

Evidências principais:
- `osFeliz`: `{"id":1,"codigo":"OS-2026-0001","paginasImpressao":5,"pdf":"frontend\\homologacao\\evidencias-e2e\\20261217111019\\04-impressao-os-fluxo-feliz.pdf"}`

## Etapa 5 — Acréscimo de valor: rascunho 150, bloqueio sem autorização, autorização, edição para 160 e reautorização

Status: **aprovado**

- [x] Total do orçamento calculado na tela (R$ 100,00)
- [x] Finalização inicia com item de R$ 100,00 do orçamento
- [x] Acréscimo para R$ 150,00 calcula diferença de R$ 50,00
- [x] Checkbox de autorização inicia desmarcado
- [x] Salvar rascunho de finalização retornou 200
- [x] Rascunho mantém OS Em andamento / Finalização e não encerra
- [x] Rascunho persiste item de R$ 150,00, justificativa e nenhuma autorização
- [x] Detalhamento do rascunho exibe "Autorização adicional Não confirmada"
- [x] Retomada carrega item de R$ 150,00 e justificativa
- [x] Retomada inicia com autorização desmarcada
- [x] Conclusão sem autorização é bloqueada com mensagem de justificativa/autorização
- [x] Bloqueio não dispara confirmação nem chamada de conclusão
- [x] OS continua em rascunho sem autorização após tentativa bloqueada
- [x] Rascunho não aparece como concluído no resumo financeiro
- [x] Autorização adicional retornou 200
- [x] Autorização registra data e autor da sessão
- [x] Evento de autorização adicional com autoria (C20)
- [x] Detalhamento exibe autorização confirmada pelo Administrador
- [x] Retomada após autorização recarrega checkbox marcado
- [x] Editar item para R$ 160,00 recalcula diferença para R$ 60,00 e desmarca autorização local
- [x] Segundo rascunho salvo com sucesso
- [x] Servidor invalida automaticamente a autorização anterior ao mudar o item para R$ 160,00
- [x] Detalhamento volta a exibir "Autorização adicional Não confirmada"
- [x] Formulário reaberto com autorização desmarcada após invalidação
- [x] Reautorização retornou 200
- [x] Nova autorização gera novo evento auditado
- [x] Finalização reaberta reconhece a nova autorização marcada
- [x] Total executado final é R$ 160,00
- [x] OS com acréscimo conclui como Finalizada / Concluída
- [x] Execução persistida com R$ 160,00 e resumo financeiro Executado 16000
- [x] Orçamento original permanece intacto em R$ 100,00
- [x] Detalhamento do acréscimo exibe Executado — R$ 160,00

Evidências principais:
- `osAcrescimo`: `{"id":2,"codigo":"OS-2026-0002","resumo":{"situacao":"executado","rotulo":"Executado","valorCentavos":16000},"autorizacoes":2}`

## Etapa 6 — Reprovação com motivo (permanece Aberta) e fluxo de Cortesia (R$ 0,00)

Status: **aprovado**

- [x] Total do orçamento calculado na tela (R$ 300,00)
- [x] Reprovação sem motivo é bloqueada na interface
- [x] Decisão de reprovação retornou 200
- [x] Reprovação mantém OS Aberta na etapa Finalização
- [x] Motivo da reprovação persistido
- [x] Detalhamento exibe status Aberta, etapa Finalização e Orçamento reprovado
- [x] Evento de reprovação registra autoria (C20)
- [x] Finalização de reprovada não oferece itens executados
- [x] Encerramento reprovado sem considerações é bloqueado
- [x] OS reprovada encerra como Finalizada / Concluída com resultado "Sem reparo" e zero itens
- [x] Resumo financeiro de reprovada encerrada é Encerrada sem reparo com valor zero
- [x] Detalhamento exibe Encerrada sem reparo — R$ 0,00
- [x] Total do orçamento calculado na tela (R$ 0,00)
- [x] Orçamento de R$ 0,00 pendente é exibido como Cortesia
- [x] Finalização da cortesia inicia com total executado R$ 0,00
- [x] OS cortesia conclui como Finalizada / Concluída
- [x] Item executado de cortesia permanece com valor zero
- [x] Resumo financeiro da cortesia é Cortesia com valor zero
- [x] Detalhamento exibe Cortesia — R$ 0,00

Evidências principais:
- `reprovacao`: `{"id":3,"codigo":"OS-2026-0003","resumo":{"situacao":"encerrada_sem_reparo","rotulo":"Encerrada sem reparo","valorCentavos":0}}`
- `cortesia`: `{"id":4,"codigo":"OS-2026-0004","resumo":{"situacao":"cortesia","rotulo":"Cortesia","valorCentavos":0}}`

## Etapa 7 — Concorrência em duas abas na mesma OS: gravação da aba 1 vence e aba 2 recebe 412

Status: **aprovado**

- [x] Aba 1 carregou o título original
- [x] As duas abas mantêm o mesmo ETag inicial da OS
- [x] Aba 1 gravou com sucesso (200)
- [x] Título da Aba 1 persistido
- [x] Aba 2 com ETag antigo recebe HTTP 412
- [x] Tratamento visual exibe toast de alteração por outra sessão
- [x] Confirmação visual oferece recarregar a versão atualizada
- [x] Gravação da Aba 2 não sobrescreve a da Aba 1
- [x] Apenas uma atualização foi registrada na auditoria

Evidências principais:
- `concorrencia`: `{"osId":5,"etagInicial":"\"EYifJyO9KT5_kdLutHUR7IgTS1IlA2g9CKroQAFwMeg\"","statusAba1":200,"statusAba2":412,"dialogo":"Dados desatualizadosOs dados foram alterados por outra pessoa. Deseja recarregar a versão atualizada?Continuar nesta telaRecarregar","tituloPersistido":"Concorrencia E2E 05819448 Original Aba 1"}`

## Etapa 8 — Inativação bloqueada com OS não concluída (409) e transferência, inativação válida sem OS, Painel, Eventos e C18/C19

Status: **aprovado**

- [x] Sessão do técnico continua ativa na segunda janela antes da inativação
- [x] Técnico Padrão salva diagnóstico da própria OS com sucesso
- [x] Evento do diagnóstico registra o técnico como autor real (C20)
- [x] OS pendente permanece Aberta (etapa Orçamento) para o teste de inativação
- [x] Técnico possui OS não encerradas pendentes (inclui a OS designada)
- [x] Há sessão persistida do técnico antes da inativação
- [x] Perfil do técnico oferece "Inativar Funcionário" para Administrador
- [x] Inativação do técnico com OS não concluída é recusada com HTTP 409 FUNCIONARIO_COM_ORDENS_NAO_CONCLUIDAS
- [x] Botão Inativar fica desabilitado com título explicativo após 409
- [x] Funcionário técnico permanece Ativo após bloqueio
- [x] Sessão do técnico não é revogada quando a inativação é recusada
- [x] Nenhum evento de inativação é registrado no bloqueio
- [x] API mantém a sessão do técnico válida após o bloqueio
- [x] OS pendente permanece vinculada ao técnico bloqueado
- [x] Modal de transferência lista a OS não concluída do técnico
- [x] Cadastro do técnico sem OS retornou 201
- [x] Técnico sem OS criado ativo
- [x] Inativação válida de técnico sem OS retorna 200 com status Inativo
- [x] Inativação válida não abre modal de transferência
- [x] Técnico sem OS marcado como Inativo no banco
- [x] Evento de inativação válida com autoria do Administrador (C20)
- [x] Técnico inativado não possui OS vinculada
- [x] OS pendente permanece sob responsabilidade do técnico ativo
- [x] Nenhuma reatribuição foi registrada para a OS pendente
- [x] GET /painel/resumo retornou 200
- [x] Contagens do Painel na API conferem com o banco
- [x] Cartões do Painel exibem as contagens formatadas
- [x] Painel mantém somente OS não finalizadas em "Abertas e em Andamento"
- [x] Tabela do Painel lista as mesmas OS abertas da API
- [x] Tela de eventos carrega primeira página paginada
- [x] Paginação exibe "1 / N"
- [x] Navegação para a página 2 carrega registros diferentes
- [x] Filtro de eventos por tipo funciona e exibe autoria do técnico (C20)
- [x] Evento de arquivamento aparece no filtro com autor Administrador
- [x] Eventos do Sistema não expõem senhas
- [x] API de eventos preserva snapshot do técnico mesmo após tentativa de inativação bloqueada
- [x] Eventos cadastrais dos clientes têm autoria do Administrador (C20)
- [x] Eventos administrativos do técnico têm autoria do Administrador; troca da própria senha tem autoria do técnico (C20)
- [x] Somente o diagnóstico executado pelo técnico tem autoria dele; demais eventos são do Administrador (C20)
- [x] API do histórico do cliente retorna os 6 atendimentos
- [x] C18/C19 cliente — Executado (20000)
- [x] C18/C19 cliente — Executado (16000)
- [x] C18/C19 cliente — Encerrada sem reparo (0)
- [x] C18/C19 cliente — Cortesia (0)
- [x] C18/C19 cliente — Sem orçamento (traço)
- [x] C18/C19 cliente — Sem orçamento (traço)
- [x] Perfil do cliente lista os 6 atendimentos na paginação local
- [x] UI histórico cliente — Executado: R$ 200,00
- [x] UI histórico cliente — Executado: R$ 160,00
- [x] UI histórico cliente — Encerrada sem reparo: R$ 0,00
- [x] UI histórico cliente — Cortesia: R$ 0,00
- [x] UI histórico cliente — Sem orçamento: —
- [x] UI histórico cliente — Sem orçamento: —
- [x] Histórico do técnico contém todas as OS do roteiro vinculadas a ele (4 finalizadas, concorrência e pendente)
- [x] Filtro finalizadas=true do histórico confirma somente Finalizadas
- [x] Aba Últimos Atendimentos exibe somente as 4 OS finalizadas do técnico
- [x] OS arquivada permanece listada nos Últimos Atendimentos com valor Executado
- [x] Últimos Atendimentos exibe Cortesia — R$ 0,00
- [x] Últimos Atendimentos exibe Encerrada sem reparo — R$ 0,00
- [x] Últimos Atendimentos exibe Executado — R$ 160,00

Evidências principais:
- `pendentesAntes`: `[{"id_os":5,"codigo_os":"OS-2026-0005"},{"id_os":6,"codigo_os":"OS-2026-0006"}]`
- `auditoria`: `{"painel":{"api":{"abertas":2,"emAndamento":0,"finalizadas":4},"db":{"abertas":2,"emAndamento":0,"finalizadas":4},"cartoes":[{"titulo":"OS ABERTAS","valor":"02"},{"titulo":"EM ANDAMENTO","valor":"00"},{"titulo":"FINALIZADAS","valor":"04"}]},"eventos":{"total":48,"filtroDiagnostico":[["17/12/2026, 08:10:29","Tecnico E2E 05819448","OS_DIAGNOSTICO_SALVO","Diagnóstico salvo."],["17/12/2026, 08:10:27","Administrador E2E 5819449","OS_DIAGNOSTICO_SALVO","Diagnóstico salvo."],["17/12/2026, 08:10:27","Administrador E2E 5819449","OS_DIAGNOSTICO_SALVO","Diagnóstico salvo."]]},"historicoCliente":{"1":{"situacao":"executado","rotulo":"Executado","valorCentavos":20000},"2":{"situacao":"executado","rotulo":"Executado","valorCentavos":16000},"3":{"situacao":"encerrada_sem_reparo","rotulo":"Encerrada sem reparo","valorCentavos":0},"4":{"situacao":"cortesia","rotulo":"Cortesia","valorCentavos":0},"5":{"si`
