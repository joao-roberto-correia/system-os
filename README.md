# System OS V2.0 | Front-end consolidado

Versão de referência baseada na V1.14.1 homologada. Aplicação demonstrativa para gestão de ordens de serviço. Não utilizar dados reais ou em produção.

## Executar
Abra a pasta no VS Code e use Live Server em index.html, ou execute `python -m http.server 8000` na raiz e acesse http://localhost:8000. Não exige dependências JavaScript. Preserve a mesma origem HTTP para acessar dados locais existentes; faça backup antes de qualquer mudança. Não limpe o armazenamento.

| Perfil | Login | Senha demonstrativa |
|---|---|---|
| Administrador | admin@systemos.com | demo123 |
| Padrão | demo@systemos.com | demo123 |

## Documentação
- RELATORIO_FINAL.md: desenvolvimento e resultados.
- TERMO_HOMOLOGACAO.md: registro técnico do escopo aprovado.
- ROADMAP_BACKEND.md: proposta da próxima fase.
- ARCHITECTURE.md, DATA_MODEL.md, BUSINESS_RULES.md, DESIGN_SYSTEM.md: referência técnica.
- BACKLOG.md: inventário e pendências de integração.
- CHANGELOG.md e HISTORICO_README.md: histórico.
- homologacao/: relatório e resultados originais da V1.14.1 (capturas e PDFs permanecem no ZIP de evidências original).

## Testes
Com Node.js instalado, execute `node tests/architecture.test.js`, `node tests/consistencia.test.js`, `node tests/correcoes.test.js`, `node tests/pesquisa.test.js`, `node tests/ux.test.js`, `node tests/history.test.js` e `node tests/final-review.test.js` na raiz.

## Limites
LocalStorage por origem, sessão demonstrativa, sem API, MySQL, autenticação segura ou sincronização. P023/P024 fora do escopo. Código funcional preservado byte a byte da V1.14.1.

## Instalação automática no Windows (API + MySQL)
Para instalar o System-OS em um computador Windows com duplo clique, use `scripts/instalar-system-os.bat`. O instalador verifica Node.js 22+ (versões 20 e 21 são recusadas com orientação para atualização), Git e MySQL, instala dependências do backend, gera `backend/.env` somente se ausente, aplica os SQLs `001`–`003` em banco novo, cria o Administrador inicial quando ainda não houver Administrador ativo e adiciona o atalho **System-OS** na Área de Trabalho. Em uma reinstalação, o banco `system_os_v3_0`, o `backend/.env`, as credenciais e o Administrador existentes são preservados, sem `DROP DATABASE` nem reexecução dos SQLs. O atalho executa `scripts/iniciar-system-os.bat`, que verifica Node.js 22+, inicia a API e abre o sistema no navegador.

Detalhes, segurança e limitações: [scripts/README.md](scripts/README.md).
