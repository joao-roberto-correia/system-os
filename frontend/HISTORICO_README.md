# System OS V1.14.1
Abra index.html no navegador ou com Live Server. Não exige instalação de dependências.
Login: demo@systemos.com / demo123.

- css/base.css: estilos da V1.0.
- css/refinement.css: identidade visual e refinamento de autenticação, navegação e dashboard.
- js/core.js: dados locais e componentes básicos.
- js/views.js: telas e componentes de interface.
- js/actions.js: operações e validações.
- js/app.js: roteamento e inicialização.
- assets/recovery.svg: ilustração vetorial local.

Os dados permanecem no localStorage (mesma chave da V1.0). A disponibilidade dos dados depende da origem do navegador. Login e recuperação são simulações. Não há conexão MySQL. As demais telas mantêm a implementação inicial. A sintaxe JavaScript foi verificada com Node; testes completos de navegador ainda são necessários. Use Shift+Alt+F no VS Code para formatar os arquivos JS, que ainda contêm trechos compactos herdados da V1.0.

## V1.2
Refinamento das três telas de referência. A ilustração foi recortada do protótipo fornecido. Inter é carregada via Google Fonts quando disponível, com fallback local. A base inicial contém 25 OS fictícias (8 abertas, 5 em andamento e 12 finalizadas). Dados existentes não são substituídos; para ver a nova base, abra em uma origem nova ou em um perfil privado. Não apague dados existentes sem backup. Login e recuperação continuam demonstrativos. As demais telas não foram redesenhadas.

## V1.2.1
- Botão de saída integrado ao perfil; estado vazio nas tabelas; ilustração SVG redesenhada com fundo transparente.
- Ajustes responsivos e de espaçamento em css/polish.css, sem alterar o armazenamento local.
- As demais telas e regras de negócio permanecem herdadas da V1.2. A autenticação é demonstrativa.

## V1.3 – Clientes
Abra index.html e entre com demo@systemos.com / demo123. O módulo Clientes inclui filtros, ordenação, paginação, cadastro PF/PJ, edição, perfil e histórico de OS. Dados persistidos em localStorage; não há integração MySQL nem autenticação real. Cadastros antigos podem conter documentos fictícios inválidos ou campos ausentes: corrija-os ao editar. Endereços são armazenados localmente por cliente; compartilhamento e deduplicação no banco serão implementados na integração. Não use dados pessoais reais.

## V1.3.1
Perfil de cliente refinado, histórico paginado, cópia de contatos, melhorias de listagem e formulários. Dados locais existentes não são migrados automaticamente. Ambiente demonstrativo sem MySQL.

## V1.4 – Funcionários
Listagem, filtros, paginação, cadastro, edição, perfil, status, exclusão protegida e histórico de OS. Nível de acesso derivado de uma tabela demonstrativa de cargos; usuário de acesso é apenas um identificador, sem senha ou autenticação real. Últimos atendimentos mostra OS finalizadas por ID decrescente (datas de demonstração incompletas). Dados novos fictícios aparecem em uma origem limpa; dados anteriores preservados. Não utilize dados reais. Sintaxe JS verificada; testes de navegador pendentes.

## V1.5
Cargos: Técnico, Atendente e Administrador. Níveis: Padrão e Administrador. Migração dos cargos antigos no localStorage, sem apagar registros.
Contas de demonstração: demo@systemos.com / demo123 (Padrão); admin@systemos.com / demo123 (Administrador). Somente o administrador pode cadastrar, editar ou excluir funcionários. Rotas e operações de escrita protegidas no front-end; consulta permanece disponível. Não constitui autenticação segura: integração com servidor ainda pendente.

## V1.6 — Ordens de Serviço
- Abertura, listagem paginada, filtros, detalhes e edição inicial. Dados locais fictícios.
- Conta padrão vinculada ao funcionário ID 1; administrador ao ID 3. Escolha de responsável na abertura; cliente e responsável não mudam na edição inicial.
- Somente responsável ou administrador pode editar OS não encerrada. Rotas antigas de etapas redirecionam à consulta; diagnóstico, orçamento e finalização serão desenvolvidos depois.
- Datas de novas OS automáticas; filtro por período ignora registros antigos sem data estruturada. Conservação obrigatória conforme SQL V2.1. Seção de loja apenas demonstrativa (não existe no SQL). Rascunho não implementado.
- Credenciais mantidas: admin@systemos.com / demo@systemos.com, senha demo123.
- Não constitui segurança de servidor; nenhuma alteração no MySQL.

## V1.6.1 — Correções
- Função tag compartilhada; listagem e detalhes restaurados. Validação visual reativa nos formulários de OS. Mensagens de bloqueio específicas e status padronizados. Atalhos de status do dashboard aplicam filtro exato. Datas estruturadas formatadas em pt-BR; datas fictícias antigas preservadas, sem inventar datas. Campos nativos de data dependem do idioma do navegador.
- Sem alterações no MySQL, nas credenciais ou nas regras de acesso.

## V1.7 — Diagnóstico técnico
- Registro e edição de diagnóstico único, descrição obrigatória e solução proposta opcional (até 2.000 caracteres cada, conforme SQL V2.1).
- Salvamento inicial avança automaticamente para Orçamento, sem alterar status Aberta; edição posterior não regride etapas. Retorno ao detalhamento. Datas automáticas e evento local.
- Somente administrador ou responsável pode registrar/editar em OS editável; consulta por demais usuários. OS encerradas bloqueadas. Dados antigos sem diagnóstico em etapas posteriores não são preenchidos artificialmente.
- Orçamento e finalização continuam indisponíveis. Sem rascunho separado, sem itens de orçamento nesta etapa, sem alterações MySQL. Autorização exclusivamente demonstrativa no navegador.

## V1.8 — Orçamento
- Abra uma OS, registre diagnóstico e acesse Elaborar orçamento no detalhamento.
- Adicione serviços/peças, quantidade inteira positiva e valor unitário não negativo (até duas casas). Salve pelo menos um item; total zero permitido. Valores em centavos no armazenamento local.
- Orçamento pendente pode ser editado pelo responsável ou administrador. Confirme a decisão no detalhamento; reprovação exige motivo. Após decisão, orçamento bloqueado, etapa Finalização; status Em andamento se aprovado, Aberta se reprovado. Finalização será implementada na V1.9.
- SQL V2.1 não alterado: status gerado por etapa incompatível com fluxo atual; motivo de reprovação não possui coluna própria; quantidade decimal no SQL, inteira na interface. Identidade da decisão é demonstrativa, não FK real de usuário.
- Dados legados preservados; OS demonstrativas antigas sem orçamento estruturado não recebem decisões fictícias.

## V1.8.1 — Autoria dos eventos
- A função central log registra o nome e o ID demonstrativo do funcionário autenticado no momento da ação. A listagem usa o autor armazenado, não a sessão atual nem um nome fixo.
- Eventos anteriores sem autoria estruturada permanecem intactos e exibem “Não registrado (legado)”. Nenhuma atribuição retroativa é inventada.
- Mesma chave localStorage, credenciais, regras de negócio e banco SQL. Identidade demonstrativa, sem garantia de auditoria no servidor.
- Sintaxe e testes automatizados de registro, troca de sessão, persistência e renderização validados em Node; homologação no navegador pendente.

## V1.9 — Finalização
- Orçamento aprovado: itens executados independentes, solução obrigatória, comparação financeira, acréscimo exige justificativa e confirmação. Alterações nos itens invalidam confirmação. Reprovado: motivo original e considerações obrigatórias, sem itens executados.
- Rascunho mantém status e etapa; itens presentes devem ser válidos. Encerramento confirmado muda para Finalizada/Concluída e bloqueia edição. Diagnóstico bloqueado após decisão. Eventos com autoria local.
- SQL V2.1 preservado: finalização existente é imutável e dispara encerramento ao inserir; não suporta rascunhos, itens executados independentes, autorização adicional ou autoria direta da finalização. Adequar antes integração. Autorização local é declaração do funcionário, não prova independente de consentimento.
- Testes de navegador pendentes. Dados legados sem orçamento decidido não são finalizados artificialmente.

## V1.9.1 — Correção financeira
- Remoção de itens chama diretamente a atualização da finalização, recalcula a diferença e invalida a autorização. No orçamento, mantém a atualização original.
- Antes de salvar, recalcula e compara a composição e justificativa com a confirmação registrada na sessão. Rascunhos anteriores permanecem compatíveis.
- Sem alterações no SQL ou nas chaves de armazenamento. Homologação no navegador pendente.

## V1.10
Consulte BACKLOG.md e CHANGELOG.md. Execute `node tests/consistencia.test.js` na raiz. Para testar o novo seed, use um perfil de navegador separado; não apague dados existentes sem backup.

## V1.11
Camada visual em css/design-system.css; consulte DESIGN_SYSTEM.md e CHECKLIST_V1.11.md. Mesma chave localStorage e credenciais. Preserve a origem do navegador para testar dados existentes.

## V1.11.1
Correção localizada C13 nas tabelas editáveis de orçamento e finalização. Consulte CHECKLIST_V1.11.1.md. Rolagem horizontal continua disponível em telas estreitas. Sem alteração de JavaScript, dados ou SQL.

## V1.12
Navegação direta, detalhamento expansível, impressão A4 e interface responsiva. Mesma origem e chave de armazenamento. Sem backend, sincronização ou modo offline novo. Consulte CHECKLIST_V1.12.md.

## V1.12.1
Correções C14–C17. Consulte CHECKLIST_V1.12.1.md. Testes Node: `node tests/correcoes.test.js`, `node tests/ux.test.js`, `node tests/consistencia.test.js`. Homologação visual pendente.

## V1.13
- js/storage.js: adaptador local síncrono, mesma chave system-os.
- css/print.css: regras de impressão extraídas de ux.css.
- Execute `node tests/architecture.test.js` e os três testes anteriores a partir da raiz.
- Consulte TECHNICAL_AUDIT.md para limitações e CHECKLIST_V1.13.md para homologação.

## V1.13.1
C14: distribuição proporcional das colunas em resolução reduzida. C18: histórico exibe orçamento pendente/aprovado/reprovado ou execução concluída; reprovação encerrada e cortesia exibem zero; ausência de dados não equivale a zero. Rascunhos não substituem valores aprovados. Sem alteração de armazenamento.

## V1.14 — Homologação geral
Candidata baseada na V1.13.1 homologada, sem mudanças em JS, CSS, HTML ou dados. Execute o CHECKLIST_V1.14.md em ambiente isolado. Cinco testes Node aprovados na preparação; homologação geral, impressão nativa e smartphone físico pendentes. Não utilizar em produção.

## V1.14.1
C19: histórico de funcionários reutiliza a regra financeira C18. C20: autoria de cadastro/edição usa a identidade demonstrativa da sessão; perfil de funcionário exibe data e autor quando disponíveis. Registros anteriores não são reescritos. P023/P024 excluídos do escopo ativo, sem homologação. Ver CHECKLIST_V1.14.1.md.
