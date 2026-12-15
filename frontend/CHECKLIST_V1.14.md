# System OS V1.14 — Homologação geral

Candidata a V2.0 do front-end demonstrativo. Usar dados fictícios, cópia isolada e mesma origem HTTP para testes de atualização. Não apagar dados existentes. Registrar navegador, sistema, resolução, resultado (aprovado/parcial/reprovado/bloqueado), passos, esperado, observado e evidência por item. Contas: admin@systemos.com e demo@systemos.com, senha demo123. Autenticação apenas demonstrativa.

## HG01 — Autenticação e permissões
- [ ] Login válido/inválido, saída, recuperação demonstrativa e acesso direto sem sessão.
- [ ] Administrador e Padrão: menus, operações permitidas e bloqueadas, inclusive rotas diretas; OS própria, de terceiro e encerrada.
## HG02 — Página inicial
- [ ] Indicadores conferidos contra registros, filtros por status, recentes e atalhos para cada perfil.
## HG03 — Clientes
- [ ] Cadastrar e editar PF/PJ, validar documentos e obrigatórios, contatos e endereço; pesquisar, filtrar, ordenar, paginar, consultar histórico e estados vazios.
- [ ] Verificar exclusão/desativação conforme implementação e proteção de vínculos; registrar divergências sem alterar regras.
## HG04 — Funcionários
- [ ] Cadastrar, editar e consultar os três cargos; nível derivado, status, histórico, filtros, paginação e proteção de vínculos; Padrão sem operações administrativas.
## HG05 — Abertura de OS
- [ ] Abrir com ambos os perfis, validar obrigatórios, cliente, responsável, equipamento, prioridade, data, identificador e edição permitida.
## HG06 — Diagnóstico
- [ ] Salvar, editar, validar campos e limites; avançar etapa mantendo Aberta; bloquear edição após decisão.
## HG07 — Orçamento
- [ ] Adicionar/editar/remover serviços e peças, quantidades, centavos, totais e cortesia; salvar pendente, aprovar e reprovar; preservar orçamento decidido.
## HG08 — Finalização
- [ ] Aprovação: Em andamento, execução igual e diferente do orçamento, acréscimo com justificativa e autorização; bloquear acréscimo não autorizado; salvar/retomar rascunho.
- [ ] Reprovação: Aberta até encerramento, considerações obrigatórias, zero executado; ambos fluxos Finalizada/Concluída e somente consulta.
## HG09 — Históricos e eventos
- [ ] Históricos PF/PJ e funcionários, paginação e acesso ao detalhe; repetir dez cenários C18 da V1.13.1; verificar eventos e ausência de edição/exclusão pela interface.
## HG10 — Impressão (P023)
- [ ] Gerar cinco PDFs A4: diagnóstico, pendente, finalizada aprovada, reprovada e extensa; conferir dados, páginas, cortes e restauração de seções.
- [ ] Abrir diálogo nativo de impressão, cancelar manualmente, verificar restauração e repetir impressão. Simulação de eventos não substitui este teste.
## HG11 — Responsividade (P024)
- [ ] Desktop 1440×1024, 1440×900, 1366×768, 1024×768; medir C14 e verificar ações, indicadores e C13.
- [ ] Emular 768×1024, 430×932, 390×844, 360×800 e paisagem; menu, filtros, formulários, toasts e fluxo completo.
- [ ] Em smartphone físico, registrar modelo, SO e navegador; testar login, navegação, abertura, diagnóstico, orçamento, finalização e consulta por toque. Usar servidor local acessível na rede de teste, sem dados reais. Se indisponível, marcar bloqueado, não aprovado por emulação.
## HG12 — Persistência
- [ ] Criar registros e rascunho na V1.13.1, atualizar na mesma origem para V1.14, comparar conteúdo e contagens, recarregar, sair e entrar novamente.
- [ ] Executar cinco arquivos tests/*.test.js com Node e verificar sintaxe de js/*.js; monitorar console no navegador.
## HG13 — Usabilidade e acessibilidade
- [ ] Navegação por teclado, foco, Escape, rótulos, legibilidade, caracteres especiais, mensagens de validação, estados vazios e notificações; repetir C15/C16.
## HG14 — Documentação e backlog
- [ ] Conferir instruções, credenciais demonstrativas, arquitetura, regras, modelo de dados e backlog; separar pendências de integração das falhas do front-end.

## Evidências e decisão
Entregar relatório por HG, contagens, CSV de medições, capturas representativas, cinco PDFs, saídas dos testes Node e registro dos testes físicos/nativos. Informar limitações e não substituir testes bloqueados por aprovação. Falhas funcionais, perda de dados ou regressões relevantes exigem correção e reteste antes da V2.0. Pendências de ambiente devem ser avaliadas explicitamente. V2.0 não significa sistema pronto para produção: API, banco e segurança real permanecem futuros.

Nota V1.14.1: checklist histórico; P023/P024 foram retirados do escopo ativo. Usar CHECKLIST_V1.14.1.md para reteste.
