# Homologação do Bloco 5 — front-end V2 na API real

Este roteiro valida o sistema integrado na mesma origem. Use apenas base descartável de homologação; não aponte para produção.

## 1. Preparar a base e o servidor

1. Crie uma base nova aplicando `database/001_System_OS_Banco_V3_0_Workbench.sql`, depois `database/002_revisao_v3_0.sql` e `database/003_sessoes_bloco2.sql`.
2. Configure `backend/.env` a partir de `.env.example`, com `DB_NAME=system_os_v3_0`, usuário de teste e `COOKIE_SECURE=false` para HTTP local.
3. No terminal interativo, crie a primeira conta:

```bash
cd backend
npm run --silent criar-admin-inicial
```

O script pede nome, CPF válido, e-mail, endereço e senha (12–128 caracteres, sem eco). Ele recusa se já existir Administrador ativo.

4. Inicie a API e o front-end na mesma origem:

```bash
npm start
```

5. Abra `http://127.0.0.1:3000`. O front-end deve ser servido pelo Express e chamar `/api/v1` na mesma origem.

## 2. Autenticação e primeiro acesso

- [ ] Acessar `http://127.0.0.1:3000`: deve abrir a tela de login, sem dados demonstrativos.
- [ ] Informar e-mail e senha errada: mensagem genérica, sem revelar existência da conta.
- [ ] Entrar com o Administrador inicial: deve abrir a tela de **Alteração obrigatória de senha** antes de liberar o sistema.
- [ ] Tentar trocar o hash da URL ou navegar para `#clientes`: a tela obrigatória deve continuar bloqueando.
- [ ] Trocar por senha com menos de 12 caracteres: erro de política.
- [ ] Trocar usando a mesma senha atual: erro `SENHA_REPETIDA`.
- [ ] Trocar por senha válida e diferente: abrir a Página Inicial; recarregar o navegador e confirmar que a sessão continua ativa.
- [ ] Em `#recuperacao`, conferir visual preservado com o envio desativado e orientação para procurar o Administrador.

## 3. Clientes e endereços

- [ ] Cadastrar cliente PF com CPF inválido: erro destacado no campo.
- [ ] Cadastrar PF válido com todos os dados e endereço: perfil aberto, autoria do Administrador.
- [ ] Cadastrar PJ válido: campos de PJ aceitos e nascimento rejeitado.
- [ ] Cadastrar outro cliente com o mesmo endereço: reutilizar o endereço (conferir no banco que a FK é a mesma).
- [ ] Editar o endereço de um cliente: o registro antigo permanece para o outro cliente e a FK do editado muda; nenhum `UPDATE` em `endereco`.
- [ ] Abrir o mesmo cliente em duas abas, editar nas duas: a segunda gravação deve avisar conflito `412` e oferecer recarregar.
- [ ] Inativar e reativar cliente: não existe exclusão física; histórico permanece.
- [ ] Filtrar por nome/documento e status e navegar pela paginação.

## 4. Funcionários, acesso e reatribuição

- [ ] Como Administrador, cadastrar Técnico com e-mail de login e senha inicial: conta nasce com troca obrigatória.
- [ ] Fazer login com essa conta em outro navegador: troca obrigatória aparece antes do sistema.
- [ ] Como perfil Padrão, tentar acessar criação/edição de funcionário: acesso bloqueado.
- [ ] Administrador edita cargo do funcionário: nível derivado muda e a sessão já aberta passa a refletir o novo perfil na próxima ação.
- [ ] Usar **Redefinir Senha** no perfil: informar nova senha e confirmação; sessões do alvo são revogadas e próximo login exige troca.
- [ ] Abrir OS vinculada ao funcionário, inativar o funcionário: a sessão ativa cai e a interface lista as OS pendentes.
- [ ] Reatribuir a OS pendente para outro funcionário ativo: a OS muda de responsável e aparece o evento.
- [ ] Renomear um funcionário autor: eventos e autoria antigos mantêm o nome da época.

## 5. Ciclo completo da OS

- [ ] Abrir OS com cliente ativo, responsável, título, prioridade, problema e equipamento: código `OS-AAAA-NNNN`, etapa Diagnóstico, status Aberta.
- [ ] Salvar diagnóstico: OS avança para Orçamento; criar/editar item de orçamento com centavos e conferir totais.
- [ ] Aprovar orçamento: status Em andamento, etapa Finalização, orçamento bloqueado para edição.
- [ ] Tentar editar diagnóstico ou orçamento após decisão: bloqueio `409`.
- [ ] Salvar rascunho de finalização: OS continua Em andamento; conferir que não aparece em `vw_execucao_totais` como concluída.
- [ ] Finalizar OS: status Finalizada, etapa Concluída, resumo financeiro Executado ou Cortesia.
- [ ] Tentar editar OS encerrada: somente leitura; arquivar como Administrador e conferir que o resumo financeiro não muda.
- [ ] Abrir outra OS, reprovar orçamento com motivo: OS permanece Aberta na etapa Finalização; salvar considerações e concluir sem itens: resumo Encerrada sem reparo.
- [ ] Abrir OS com item R$ 0,00 e aprovar: conclusão mostra Cortesia.
- [ ] Fluxo de acréscimo: orçamento aprovado menor, execução maior, justificativa; concluir sem autorização deve falhar; autorizar acréscimo e concluir. Editar item ou justificativa depois deve remover a autorização exibida e exigir nova.
- [ ] Duas abas com a mesma OS decidindo ao mesmo tempo: uma vence e a outra recebe aviso `412`.
- [ ] Conferir impressão A4 preservada a partir do detalhe e das seções expandidas.
- [ ] Conferir C18/C19 nos históricos de cliente e funcionário, incluindo zero, cortesia, indisponível e arquivadas nos Últimos Atendimentos.
- [ ] Conferir autoria C20 em diagnóstico, decisão, autorização e finalização.
- [ ] Conferir `Eventos do Sistema` paginado e filtros; conferir o Painel com contagens e últimas OS não finalizadas.

## 6. Testes automatizados

```bash
# Front-end: sintaxe e suítes Node/VM
cd frontend
for f in js/*.js; do node --check "$f" || exit 1; done
for f in tests/*.test.js; do node "$f" || exit 1; done
```

```bash
# Backend: mesma origem + API, contra MySQL descartável 8.0.46
cd backend
export SYSOS_TEST_MYSQL_USER=usuario_de_teste
export SYSOS_TEST_MYSQL_PASSWORD='senha_do_usuario_de_teste'
npm test
```

Limitações conhecidas desta entrega: recuperação autônoma continua desativada; limitador de login é local ao processo; listas de seleção carregam até 100 registros e os históricos de perfil carregam a primeira página de até 100 itens; o aceite final de navegador e impressão permanece com a equipe.
