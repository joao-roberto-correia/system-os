# Auditoria somente leitura da interface — Bloco 0

Escopo: `frontend/index.html`, `frontend/css/*.css`, `frontend/assets/`, `frontend/js/views.js` e os renderizadores ativos chamados por `app.js` (`core.js`, `clientes.js`, `funcionarios.js`, `ordens.js`, `orcamentos.js`, `finalizacao.js`, `ux.js`). Comparação com `frontend/DESIGN_SYSTEM.md`, regras de interface do `CLAUDE.md` e relatório de homologação V1.14.1.

**Nada foi alterado.** A revisão foi estática, sem gerar novas capturas nem novos PDFs. As verificações de layout, toque e impressão já homologadas são citadas como evidência histórica do relatório V1.14.1, não como medição repetida nesta auditoria. A existência e o uso de ícones e imagens foram conferidos nos arquivos do projeto.

## 1. O que está conforme

| Item | Evidência | Situação |
|---|---|---|
| Ordem do menu | `views.js:2-3`: Abrir OS; Página Inicial; Clientes; Funcionários; Ordens de Serviço; Eventos do Sistema; rodapé com saída. | Ordem conforme. O rótulo de saída difere do texto do requisito; ver A01. |
| Identidade visual e tokens | `design-system.css:2-9,14`: prioridade, status e etapa com famílias distintas; títulos 22/20/16, corpo 14, rótulo 13, indicador 12; raios e foco. | Valores efetivos correspondem ao DESIGN_SYSTEM. As cores de etapa são sobrescritas na linha 14 para os tons aprovados de contraste, sem uniformizá-las. |
| Ícones | Nomes usados por `icon()` nos scripts: back, bell, copy, edit, eye, file, filter, folder, history, lock, logo, logout, mail, phone, plus, search, send, trash, user, users. Todos têm definição em `core.js`, `clientes.js` ou `funcionarios.js`. | Nenhum ícone usado está sem SVG. Alguns definidos não são usados; não é defeito visível. |
| Imagens | `assets/recovery.svg` é referenciado em `views.js:8` e existe. `assets/recovery.png` existe e não é referenciado. | Nenhum caminho local quebrado. |
| Fontes | `index.html:7` carrega Inter do Google Fonts; `base.css:2` define Segoe UI/Arial como fallback. | Funciona sem rede com a fonte alternativa, como previsto no DESIGN_SYSTEM. |
| Menu móvel e teclado | `ux.js:4-5`: botão, backdrop, fechamento ao navegar e Escape. CSS em `ux.css:3`. | Comportamento C16 preservado no código. |
| Toast | `ux.css:7`: `pointer-events:none`. | Não intercepta toque (C15). |
| Tabelas editáveis | `design-system.css:16-29`: seis colunas, mínimo 620 px e rolagem própria; `ux.css:3` converte para cartões em tela estreita. | Mantém C13 e a adaptação móvel homologada. |
| Impressão | `print.css:1-33`: A4, oculta navegação/ações, abre seções fechadas, força tabela e cabeçalho, evita quebra em linha e totais. | Regras compatíveis com as referências de 1/1/2/2/5 páginas. A contagem não foi remedida; evidência histórica em `homologacao/Relatorio_System_OS_V1.14.1.md:32-33`. |
| Responsividade | Pontos de quebra em 850 px, ajustes específicos de 851–1100 px e tabelas em cartões; relatório homologado testou 1440×1024, 1440×900, 1366×768, 1024×768, 390×844 e 360×800. | Sem evidência nova de overflow. O teste de 1024×768 consta no relatório, linha 32. |

## 2. Pontos de atenção

Os itens abaixo não pedem alteração imediata. Eles precisam ser decididos antes da integração porque o contrato, o banco e a tela usam vocabulário ou estados diferentes.

| ID | Gravidade | Achado | Evidência | Regra / impacto | Encaminhamento |
|---|---|---|---|---|---|
| A01 | Baixa | O rodapé do menu diz “Sair do sistema”, enquanto o requisito lista “Sair”. | `views.js:3` | Texto homologado difere da nomenclatura obrigatória. | Decidir se “Sair do sistema” é aceito como o item “Sair”; não alterar por conta própria. |
| A02 | Baixa | A página inicial aparece como “Visão Geral” no título, mas como “Página Inicial” no menu. | `app.js:1`, `views.js:2` | Pode ser título de conteúdo, não nome do menu. Não é conflito comprovado. | Confirmar na validação de nomenclatura. |
| A03 | Alta para integração | A interface usa etapa 0 “Abertura” e filtro por Abertura, mas o banco só persiste Diagnóstico, Orçamento, Finalização e Concluída. A barra de progresso tem quatro rótulos e termina em Finalização, sem posição “Concluída”. | `ordens.js:5,9,12`; `views.js:8`; `ux.js:7` (`steps(Math.min(r.etapa,4))`) | Depois da integração, o filtro “Abertura” não terá correspondência; a barra pode continuar mostrando Finalização como última etapa mesmo com a OS concluída. | Tratar Abertura como estado transitório da criação, nunca como valor da API. Revisar a barra no Bloco 5 mantendo o desenho homologado. |
| A04 | Alta para integração | “Arquivada” é usado como status em filtro, bloqueio de edição e detalhe. O banco mantém `Finalizada` e registra arquivamento em campo próprio. | `ordens.js:3,9,16`; `ux.js:7` | Consultar por status Arquivada não encontrará linha; o adaptador precisa derivar o rótulo e filtrar por status Finalizada + arquivamento. | Contrato expõe `status` + `arquivada`/`arquivadaEm`. Ajustar a derivação na integração. |
| A05 | Alta para integração | Os perfis de cliente e funcionário exibem “Excluir Cliente” e “Excluir Funcionário”. A exclusão é bloqueada se houver OS, mas não propõe desativação; funcionário excluído pode ter eventos e conta. | `clientes.js:33`; `funcionarios.js:14`; lógica em `actions.js:2` | Contraria a integração baseada em desativação e preservação de histórico, ainda que a V2.0 local bloqueie vínculo com OS. | Na integração, substituir por desativar/reativar ou ocultar. API não terá rota de exclusão. |
| A06 | Média | O telefone principal do funcionário é obrigatório no formulário, mas a regra diz que é opcional e o SQL permite nulo. | `funcionarios.js:11` | Impede cadastrar funcionário sem telefone, contrariando a regra. | Tornar opcional no Bloco 5; API aceita ausência. |
| A07 | Média | “Esqueceu sua senha?” promete enviar instruções por e-mail, mas o fluxo é apenas demonstrativo e nada é enviado. | `views.js:8`; `actions.js:2` | Ligar essa tela a uma API sem envio real daria falsa segurança. | Manter fora do contrato até definir entrega e token; ocultar ou marcar indisponível na integração. |
| A08 | Média | O formulário de funcionário não tem campo de senha; informa que a senha será definida na integração. | `funcionarios.js:11` | A criação de funcionário precisará de dados iniciais de acesso sem transformar o formulário em auto-serviço. | O contrato prevê conta criada pelo Administrador com senha inicial; adaptar o formulário só no Bloco 5. |
| A09 | Baixa | Há telas antigas em `views.js` (`person`, `profile`, `stage`, `details`, `opening`) que não são chamadas pelo roteador atual e usam campos antigos (`causa`, `servicos`, valor monetário decimal). | `views.js:8`; roteamento em `app.js:1` | Não afetam o usuário, mas podem induzir a integração a usar um modelo obsoleto. | Não usar como fonte de contrato; remover em limpeza futura autorizada. |
| A10 | Baixa | A cascata reúne oito CSS históricos; `design-system.css` diz ser “carregada por último”, mas `ux.css` e `print.css` são carregadas depois. | `index.html:8-15`; `design-system.css:1` | Não há falha visual confirmada: as camadas posteriores são intencionais para UX e impressão. Aumenta o risco de uma regra nova ser sobrescrita. | Registrar a ordem efetiva; não reorganizar sem teste visual. |
| A11 | Baixa | Estrelas de obrigatoriedade usam `style="color:red"` em vez do token de perigo. | `core.js:17`; `ordens.js:11` | Pequena inconsistência de design system, sem impacto de fluxo. | Corrigir apenas em manutenção visual aprovada. |

## 3. Nomenclatura de etapas e estados

O vocabulário visível está coerente com o fluxo homologado, mas não é idêntico ao modelo persistido:

- a barra de progresso tem “Abertura de OS”, “Diagnóstico”, “Orçamento” e “Finalização”; “Concluída” aparece como tag de etapa e no detalhamento, não como quinta posição da barra (`views.js:8`, `ordens.js:5`, `ux.js:7`);
- o status operacional usa Aberta, Em andamento, Finalizada e também Arquivada na filtragem e nos bloqueios;
- “Finalização” é a etapa 3; o status Finalizada e a etapa Concluída ocorrem juntos no encerramento. O texto “Finalizar OS” não deve ser confundido com entrar na etapa de finalização.

Essas diferenças são de apresentação e de derivação, não justificam mudar as regras nem o banco por si sós. Elas exigem que o adaptador não envie “Abertura” nem “Arquivada” como se fossem estados persistidos.

## 4. Impressão e responsividade: evidência e limite

O CSS de impressão contém as correções homologadas: impressão somente do detalhamento, abertura de `details`, tabelas com cabeçalho repetido, quebra de linhas, totais sem corte e supressão de ações. As regras de tela estreita removem a barra lateral e transformam tabelas em cartões, exceto o comportamento próprio das tabelas editáveis.

A V1.14.1 registra PDFs A4 de 1, 1, 2, 2 e 5 páginas para diagnóstico, orçamento pendente, aprovação, reprovação e OS extensa, além de ausência de overflow interno na listagem em 1024×768 e teste em dois tamanhos de celular emulado (`frontend/homologacao/Relatorio_System_OS_V1.14.1.md:32-33`). Como o código funcional da V2.0 é o mesmo, esses resultados são a referência atual. Esta auditoria não repetiu a geração dos PDFs nem o teste de navegador; qualquer alteração de CSS ou de marcação no Bloco 5 exigirá nova medição, sem alegação de teste em aparelho físico.

## 5. Encaminhamento

Antes do Bloco 1, a equipe deve confirmar A01/A02 (nomenclatura), A03/A04 (Abertura e arquivamento) e A05/A07 (exclusão e recuperação de senha). Nenhum desses pontos altera o SQL ou o front-end neste bloco. A03, A04, A05 e A06 passam a ser requisitos de adaptação do Bloco 5 e já estão refletidos no contrato da API.
