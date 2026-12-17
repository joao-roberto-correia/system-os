# Contrato da API — implementado (Blocos 0 a 5 e correções pós-homologação)

Base: `/api/v1`  
Status: **contrato implementado e validado em ambiente isolado** (Blocos 0 a 5 concluídos; correções pós-homologação Etapas 1 a 5). Este documento mantém o registro das decisões tomadas; qualquer alteração futura de rota, DTO, evento ou código de erro deve atualizá-lo junto com os testes. A publicação em produção permanece fora do escopo e depende de aceite da equipe.  
Complementa: [plano de execução](../PLANO_EXECUCAO.md), [análise do SQL](../ANALISE_SQL_V3_0.md), [auditoria da interface](../AUDITORIA_UI_BLOCO_0.md), [documentação do banco](../database/README.md) e [relatório de correções](../RELATORIO_CORRECOES_POS_HOMOLOGACAO.md).

Este contrato descreve o que a API recebe, devolve e garante. Decisões registradas: Node.js 22+ + Express 5 + `mysql2/promise`, Argon2id para senha e sessões persistentes em MySQL (`database/003_sessoes_bloco2.sql`). Onde a decisão depender de aprovação, ela está indicada; não há comportamento implícito. Desde o Bloco 5, o mesmo servidor Express entrega os arquivos estáticos de `frontend/`, sem CORS; o navegador acessa a API por `/api/v1` na mesma origem, mantendo cookie `SameSite=Strict` e CSRF em memória. Sessão, CSRF, autorização, cadastros, endereços imutáveis, ciclo completo de OS, eventos, painel, front-end integrado e E2E estão implementados; rotas, visibilidade de eventos, busca, `Idempotency-Key` e `GET /funcionarios/cargos` refletem o código atual.

## 1. Convenções gerais

- JSON UTF-8, `Content-Type: application/json`. Respostas de erro usam o envelope da seção 9.
- Recursos e campos em português, `camelCase`, sem acento no nome da chave. Valores de domínio usam o vocabulário do front-end, inclusive acentos.
- Identificadores são inteiros positivos. Datas com hora são instantes ISO 8601 em UTC (`2026-12-14T18:30:00.000Z`). O banco grava UTC e a API converte na borda. Campos de data sem hora usam `AAAA-MM-DD`; filtros por data são interpretados no fuso de negócio `America/Fortaleza`.
- Dinheiro é sempre inteiro em centavos, em campo com sufixo `Centavos`. A API não aceita `12.34`, string monetária, fórmula ou valor negativo. Arredondamento não é feito na borda: o item já chega em centavos e o subtotal é calculado com inteiros.
- Campo opcional ausente ou vazio é normalizado para `null` quando o domínio permite ausência. Campo obrigatório vazio é erro 422. Campos desconhecidos são rejeitados; em especial, `usuarioId`, `funcionarioId`, `autor`, `perfil`, `senhaHash`, `id`, `etapa`, `codigo`, datas de decisão e datas de encerramento nunca são aceitos do corpo quando o servidor os determina. `status` de pessoa só é aceito na rota própria de situação, nunca no cadastro ou na edição.
- Listagens usam `pagina` (padrão 1) e `porPagina` (padrão 20, máximo 100) e devolvem `{ "itens": [], "pagina": 1, "porPagina": 20, "total": 0 }`.
- Toda escrita em agregado existente exige `If-Match` com o ETag recebido na última leitura. O ETag é opaco, não é credencial e cobre cliente, funcionário ou a OS e seus filhos. Falta de `If-Match` gera 428; versão diferente gera 412. O servidor recalcula a versão depois de bloquear a raiz. Respostas de escrita devolvem o novo `ETag`.
- Operações de sessão (entrar, sair e trocar a própria senha) e criações não usam `If-Match`. Leituras de histórico e listagens não têm ETag.
- Criações (`POST /clientes`, `POST /funcionarios`, `POST /ordens-servico`) aceitam `Idempotency-Key` opcional (8–200 caracteres `[A-Za-z0-9._:-]`). A mesma chave, do mesmo usuário, na mesma rota e com o mesmo corpo devolve a resposta criada (201, corpo, `Location` e ETag) com `Idempotent-Replayed: true`, sem nova gravação nem evento. A mesma chave com corpo diferente retorna 409 `IDEMPOTENCY_KEY_REUTILIZADA`. Chaves diferentes continuam permitindo registros distintos, inclusive duas OS parecidas. Nesta etapa o controle é em memória do processo (TTL de 24 h); persistência entre reinícios ou múltiplas instâncias exige migração própria a aprovar.

## 2. Sessão, CSRF e autorização

O login cria sessão no servidor. O identificador de conta é sempre um e-mail; o campo mantém o nome `login` na API e em `usuario.login`, mas não aceita usuário arbitrário nem telefone. Telefone de funcionário é opcional e nunca autentica. O navegador recebe somente cookie `sysos_sid`, `HttpOnly`, `Secure` em HTTPS, `SameSite=Strict`, restrito ao caminho da API. O identificador de sessão não é aceito no corpo nem guardado em `localStorage`. Operações autenticadas que alteram estado exigem `X-CSRF-Token`, obtido ao criar ou consultar a sessão e mantido apenas em memória. A API é mesma origem; não há CORS aberto.

A identidade é sempre `sessão -> usuario -> funcionario`. Cargo, nível e status do funcionário são lidos do cadastro a cada requisição, não ficam congelados na sessão: mudar o cargo altera a permissão na próxima chamada, e desativar bloqueia as chamadas seguintes. Conta de funcionário inativo é recusada no login com a mesma mensagem genérica de credencial inválida. Logout revoga a sessão.

Auditoria de autenticação: login bem-sucedido, logout e tentativa de login malsucedida geram eventos `LOGIN_SUCESSO`, `LOGOUT` e `LOGIN_MALSUSCEDIDO`. Login e logout identificados usam o usuário e o snapshot do nome; a falha não atribui autoria (`id_usuario`, `id_funcionario` e `autor_snapshot` nulos). Demais eventos de segurança/senha são `SENHA_ALTERADA` (troca pela própria conta), `SENHA_REDEFINIDA_RECUPERACAO_LOCAL` (origem do sistema na CLI), `FUNCIONARIO_SENHA_REDEFINIDA` (redefinição administrativa) e `ADMIN_INICIAL_CRIADO` (provisionamento local). Nenhum evento, resposta ou log registra senha, hash, token de sessão/CSRF, cookie ou corpo integral da requisição. Falhas repetidas da mesma origem são agrupadas em uma janela de 60 s, além do limitador de tentativas de login (mapa em memória do processo; com múltiplas instâncias exigirá armazenamento compartilhado).

Visibilidade de eventos (classificação pelo tipo, nunca pela descrição): somente `Administrador` vê tudo. O perfil `Padrão` vê apenas tipos operacionais da allowlist (`CLIENTE_CRIADO`, `CLIENTE_ATUALIZADO`, `CLIENTE_SITUACAO_ALTERADA` e os eventos de OS: `OS_ABERTA`, `OS_DADOS_INICIAIS_ATUALIZADOS`, `OS_DIAGNOSTICO_SALVO`, `OS_ORCAMENTO_SALVO`, `OS_ORCAMENTO_DECIDIDO`, `OS_FINALIZACAO_RASCUNHO_SALVO`, `OS_AUTORIZACAO_ACRESCIMO`, `OS_CONCLUIDA`, `OS_ARQUIVADA` e `OS_RESPONSAVEL_REATRIBUIDO`). Eventos administrativos de funcionários (`FUNCIONARIO_*`), eventos de segurança/senha, eventos de autenticação, `ADMIN_INICIAL_CRIADO` e tipos desconhecidos são visíveis exclusivamente para `Administrador`. O filtro é aplicado no servidor antes da contagem, paginação e filtros, inclusive em `GET /eventos`, nos filtros por tipo/OS/cliente/funcionário e na lista de eventos do detalhe da OS. A autoria cadastral de funcionário também só é devolvida ao `Administrador`; a de cliente é operacional para ambos. O evento de autenticação sem usuário identificado não aparece como autoria de ninguém.

Conta criada pelo Administrador e conta redefinida por ele nascem com `deve_trocar_senha` ativo. O login nesse estado cria apenas uma sessão limitada: antes da troca, a API permite consultar a própria sessão, trocar a própria senha e sair. Qualquer outra rota é recusada com `TROCA_SENHA_OBRIGATORIA` antes de ler ou alterar o recurso. A exigência não é contornada por cargo: um Administrador com troca pendente também não administra nem consulta dados de negócio. Troca da própria senha exige a atual, aplica a política, grava o novo hash, limpa a exigência e revoga as outras sessões, mantendo a sessão que fez a troca. Redefinição administrativa exige permissão e versão do cadastro, grava uma senha temporária no alvo, ativa a exigência e revoga todas as sessões desse funcionário. Nenhuma senha é devolvida pela API ou gravada em evento.

Persistência e expiração da sessão: a migração `database/003_sessoes_bloco2.sql`, aplicada explicitamente depois de `001` e `002`, cria `sessao` com o hash SHA-256 do token em `BINARY(32)`, `csrf_token`, datas de criação, último uso e expiração. O cookie leva apenas o token aleatório; o banco não guarda o valor original. Valores iniciais configuráveis por ambiente: inatividade de 30 minutos e duração absoluta de 8 horas. O uso renova a inatividade, com registro de último uso possivelmente agrupado, mas não estende a duração absoluta; `Max-Age` do cookie acompanha a duração absoluta. Sessão expirada, revogada ou de funcionário inativo deixa de autenticar imediatamente. Senhas usam Argon2id. O limitador de login é local ao processo nesta etapa e conta falhas por origem, sem bloquear o e-mail; com múltiplas instâncias exigirá armazenamento compartilhado.

| Recurso | Leitura | Criação/alteração |
|---|---|---|
| Sessão | Sessão atual autenticada | Login público; logout e troca da própria senha autenticados |
| Clientes | Qualquer funcionário autenticado | Qualquer funcionário autenticado; autoria vem da sessão |
| Funcionários e contas | Qualquer funcionário autenticado | Somente Administrador |
| Ordens de serviço | Qualquer funcionário autenticado | Qualquer funcionário pode abrir. Editar dados, diagnóstico, orçamento, decisão e finalização somente Administrador ou o responsável atual, enquanto não encerrada; etapa e estado também precisam permitir a ação |
| Arquivamento | Qualquer funcionário autenticado | Administrador (aprovado e implementado; somente OS Finalizada, com confirmação na interface) |
| Eventos e painel | Qualquer funcionário autenticado | Sem escrita pública; eventos nascem das operações |
| Históricos | Qualquer funcionário autenticado | Sem escrita |

Permissão é verificada no servidor a cada ação. A resposta de detalhe pode trazer `permissoes` para a tela decidir o que exibir, mas isso não substitui a verificação. A tabela descreve o acesso depois de satisfeita a troca obrigatória de senha; durante essa exigência vale apenas o conjunto limitado descrito acima.

Desativar funcionário revoga todas as suas sessões na mesma transação e o retira das atribuições disponíveis. As OS ainda não encerradas sob sua responsabilidade não são redistribuídas automaticamente: permanecem com o responsável histórico e ficam sinalizadas para tratamento. O Administrador pode atribuí-las, uma a uma, a outro funcionário ativo em rota própria, com bloqueio da OS, revalidação e evento. OS encerradas ou arquivadas não podem ser reatribuídas. A revogação invalida chamadas seguintes; uma operação concorrente que já tenha lido a sessão deve conferir novamente o status do funcionário sob a transação antes de confirmar a escrita.

## 3. Mapeamento SQL — API — front-end

### 3.1 Pessoas e endereço

| SQL | JSON da API | Front-end V2.0 |
|---|---|---|
| `cliente.id_cliente`, `funcionario.id_funcionario` | `id` | `id` |
| `tipo_cliente` `PF`/`PJ` | `tipoCliente`: `"Pessoa Física"`/`"Pessoa Jurídica"` | `tipo` |
| `cpf`/`cnpj` | `documento: {tipo:"CPF"|"CNPJ", numero:"somente dígitos"}` | `doc` mascarado |
| `nome` | `nome` | `nome` |
| `nome_fantasia` | `nomeFantasia` | `fantasia` |
| `inscricao_estadual`, `inscricao_municipal` | `inscricaoEstadual`, `inscricaoMunicipal` | `inscricao`, `municipal` |
| `data_nascimento` | `dataNascimento` | `nascimento` |
| `telefone_principal`, `telefone_adicional` | `telefone`, `telefoneAdicional` | `telefone`, `telefone2` |
| `email` | `email` | `email` |
| `observacoes` | `observacoes` | `obs` |
| `status` | `status`: `"Ativo"`/`"Inativo"` | `status` |
| `id_endereco` + `endereco.*` | `endereco` aninhado; o id não é exposto | campos `cep`, `logradouro`, `numero`, `complemento`, `bairro`, `cidade`, `uf` |
| `data_cadastro`, `ultima_atualizacao` | `criadoEm`, `atualizadoEm` | `cadastro`, `atualizacao` |
| `id_usuario_atualizacao` + eventos | `autoria: {criadoPor, atualizadoPor}` | `atualizadoPor` |
| `cargo.nome_cargo`, `nivel_acesso.nome_nivel` | `cargo`, `nivel` (nível somente leitura) | `cargo`, `nivel` |
| `usuario.login`, `deve_trocar_senha` | `login`, `exigirTrocaSenha` | `login` |

`documento` é a única forma de enviar CPF/CNPJ; documento formatado não é aceito. Em cliente, PF exige CPF e PJ exige CNPJ. Em funcionário, o tipo enviado decide entre `cpf` e `cnpj`; o outro fica nulo.

### 3.2 OS e filhos

| SQL | JSON da API | Front-end V2.0 |
|---|---|---|
| `ordem_servico.id_os`, `codigo_os` | `id`, `codigo` (servidor) | `id`, código calculado |
| `data_abertura` | `dataAbertura` | `abertura` |
| `titulo`, `descricao_problema`, `observacoes` | `titulo`, `problema`, `observacoes` | iguais |
| `prioridade` `Baixa`/`Media`/`Alta` | `"Baixa"`/`"Média"`/`"Alta"` | `prioridade` |
| `etapa_atual` | `etapa`: 1 Diagnóstico, 2 Orçamento, 3 Finalização, 4 Concluída | `etapa` numérica |
| `status` | `"Aberta"`/`"Em andamento"`/`"Finalizada"` | `status` |
| `arquivado_em` | `arquivada` booleano e `arquivadaEm`; não altera `status` | interface usa status “Arquivada” |
| `equipamento.*` | `equipamento: {tipo, marca, modelo, serie, conservacao}` | `tipo`, `marca`, `modelo`, `serie`, `conservacao` |
| `diagnostico.descricao`, `solucao_proposta` | `descricao`, `solucaoProposta` | `diagnostico`, `solucao_proposta` |
| `diagnostico.data_diagnostico`, `ultima_atualizacao` | `dataDiagnostico`, `atualizadoEm` | `data_diagnostico`, `diagnostico_atualizado` |
| `orcamento.status` | `"Pendente"`/`"Aprovado"`/`"Reprovado"` | `orcamento.status` |
| `orcamento.motivo_reprovacao`, `data_decisao` | `motivoReprovacao`, `dataDecisao` | `motivo_reprovacao`, `data_decisao` |
| `orcamento.id_usuario_decisao` + evento | `registradaPor: Autor|null` | `usuario_decisao` e `funcionario_decisao` |
| `item_orcamento.tipo_item` | `"Serviço"`/`"Peça"` | `tipo` |
| `descricao`, `quantidade` | `descricao`, `quantidade` | `desc`, `q` |
| `valor_unitario`, `subtotal` `DECIMAL` | `valorUnitarioCentavos`, `subtotalCentavos` inteiros | `centavos`, subtotal calculado |
| `finalizacao.estado` | `"Rascunho"`/`"Concluída"` | `estado` |
| `resultado` | `"Reparo executado"`/`"Sem reparo"` | `resultado` |
| `solucao_aplicada`, `consideracoes`, `justificativa_acrescimo` | `solucaoAplicada`, `consideracoes`, `justificativaAcrescimo` | `solucao`, `consideracoes`, `justificativa` |
| `data_autorizacao`, `id_usuario_autorizacao` + evento | `autorizacaoAdicional: {confirmada:true, data, registradaPor}` ou `null` | `autorizado`, `data_autorizacao`, autor |
| `data_finalizacao` | `dataFinalizacao` | `data_finalizacao` |
| `ultima_atualizacao`, `id_usuario_atualizacao` + evento | `atualizadoEm`, `atualizadoPor` | `atualizado`, `autor` |
| `eventos_sistema` | seção 3.4 | `db.eventos` |

`secao` não existe neste contrato. `aprovado` e `solucao` no nível da OS também não: são derivados de `orcamento.status` e `finalizacao.solucaoAplicada`. O ETag da OS cobre todos os filhos.

### 3.3 Documento, endereço e autoria

```json
"documento": { "tipo": "CPF", "numero": "12345678909" }
```

```json
"endereco": {
  "cep": "60000000",
  "logradouro": "Rua de Exemplo",
  "numero": "100",
  "complemento": null,
  "bairro": "Centro",
  "cidade": "Fortaleza",
  "uf": "CE"
}
```

CEP e UF são normalizados; texto é aparado e espaços internos repetidos são reduzidos. Opcional vazio vira `null`; complemento ausente e complemento vazio são o mesmo valor lógico. A comparação de equivalência usa todos os campos, com igualdade nula-segura, e a collation do schema. O id do endereço nunca é enviado nem aceito.

`Autor` é `{ "usuarioId": 7, "nome": "Nome na época" }`. O nome vem do snapshot do evento correspondente, nunca do cadastro atual. Sem evento ou snapshot, o autor é `null`. Autoria desconhecida não é preenchida com o usuário da sessão.

### 3.4 Evento

```json
{
  "id": 120,
  "dataHora": "2026-12-14T18:30:00.000Z",
  "tipoEvento": "orcamento_decidido",
  "descricao": "OS-2026-000081: orçamento aprovado",
  "autor": { "usuarioId": 7, "nome": "Nome na época" },
  "ordemServicoId": 81,
  "clienteId": 2,
  "funcionarioId": 7
}
```

O evento é somente leitura pela API. A descrição não contém senha, token nem dados pessoais além do necessário ao histórico.

## 4. Recursos

### 4.1 Cliente

```json
{
  "id": 2,
  "tipoCliente": "Pessoa Física",
  "nome": "João da Silva",
  "documento": { "tipo": "CPF", "numero": "12345678909" },
  "nomeFantasia": null,
  "inscricaoEstadual": null,
  "inscricaoMunicipal": null,
  "dataNascimento": "1990-05-20",
  "telefone": "85912345678",
  "telefoneAdicional": null,
  "email": "joao@example.com",
  "endereco": { "cep": "60000000", "logradouro": "Rua de Exemplo", "numero": "100", "complemento": null, "bairro": "Centro", "cidade": "Fortaleza", "uf": "CE" },
  "observacoes": null,
  "status": "Ativo",
  "criadoEm": "2026-12-14T18:00:00.000Z",
  "atualizadoEm": "2026-12-14T18:00:00.000Z",
  "autoria": {
    "criadoPor": { "usuarioId": 3, "nome": "Administrador" },
    "atualizadoPor": { "usuarioId": 3, "nome": "Administrador" }
  }
}
```

Escrita de cliente usa os mesmos campos, sem `id`, `status`, datas e autoria. A criação sempre nasce `Ativo`; em alteração, o corpo é completo (substituição) e `status` só muda pela rota própria. PF não aceita dados de PJ; PJ não aceita nascimento. Telefones são dígitos com 10 ou 11 posições; e-mail, quando presente, é validado. O limite de cada texto está na seção 8.

### 4.2 Funcionário

```json
{
  "id": 7,
  "nome": "Nome do Funcionário",
  "documento": { "tipo": "CPF", "numero": "12345678909" },
  "dataNascimento": null,
  "cargo": "Técnico",
  "nivel": "Padrão",
  "telefone": null,
  "telefoneAdicional": null,
  "email": "funcionario@example.com",
  "endereco": { "cep": "60000000", "logradouro": "Rua de Exemplo", "numero": "100", "complemento": null, "bairro": "Centro", "cidade": "Fortaleza", "uf": "CE" },
  "status": "Ativo",
  "login": "funcionario@example.com",
  "exigirTrocaSenha": true,
  "criadoEm": "2026-12-14T18:00:00.000Z",
  "atualizadoEm": "2026-12-14T18:00:00.000Z",
  "autoria": { "criadoPor": null, "atualizadoPor": null }
}
```

Telefone é opcional. `nivel` é derivado no servidor e não é aceito na escrita. A criação recebe também `acesso: { "login": "nome@exemplo.com", "senhaInicial": "..." }`; o login é um e-mail e ambos são obrigatórios. A conta nasce na mesma transação, com hash da senha e troca obrigatória no primeiro acesso. O funcionário é criado `Ativo`; situação só muda pela rota própria. A senha inicial não é devolvida. Alteração de funcionário não altera login nem senha.

A redefinição administrativa não pede nem aceita a senha atual do funcionário. Define uma senha temporária sujeita à mesma política, ativa `exigirTrocaSenha`, revoga todas as sessões do funcionário e registra o evento com o Administrador da sessão. A confirmação de digitação da temporária pertence à interface; o servidor recebe apenas a nova senha. A senha temporária não é devolvida nem registrada em log ou evento.

### 4.3 Ordem de serviço

Resumo:

```json
{
  "id": 81,
  "codigo": "OS-2026-000081",
  "dataAbertura": "2026-12-14T18:00:00.000Z",
  "cliente": { "id": 2, "nome": "João da Silva" },
  "responsavel": { "id": 7, "nome": "Nome do Funcionário" },
  "titulo": "Manutenção - Memória RAM",
  "prioridade": "Alta",
  "status": "Aberta",
  "etapa": 1,
  "arquivada": false,
  "arquivadaEm": null
}
```

Detalhe acrescenta:

```json
{
  "equipamento": { "tipo": "Notebook", "marca": "Acer", "modelo": "Aspire 5", "serie": null, "conservacao": "Bom estado" },
  "problema": "Notebook não liga",
  "observacoes": null,
  "diagnostico": null,
  "orcamento": null,
  "finalizacao": null,
  "resumoFinanceiro": { "situacao": "sem_orcamento", "rotulo": "Sem orçamento", "valorCentavos": null },
  "permissoes": { "editarDados": true, "salvarDiagnostico": true, "salvarOrcamento": false, "decidirOrcamento": false, "salvarFinalizacao": false, "arquivar": false }
}
```

`codigo` é gerado uma vez e nunca muda. Abertura não é etapa: etapa 1 é Diagnóstico e 4 é Concluída. Arquivada é um estado derivado, não um status alternativo.

Diagnóstico:

```json
{ "id": 15, "descricao": "Diagnóstico técnico", "solucaoProposta": null, "dataDiagnostico": "2026-12-14T18:10:00.000Z", "atualizadoEm": "2026-12-14T18:10:00.000Z", "atualizadoPor": { "usuarioId": 7, "nome": "Nome da época" } }
```

Orçamento:

```json
{
  "id": 22,
  "status": "Pendente",
  "observacoes": null,
  "dataCriacao": "2026-12-14T18:20:00.000Z",
  "itens": [
    { "id": 1, "tipo": "Serviço", "descricao": "Troca de memória", "quantidade": 1, "valorUnitarioCentavos": 12000, "subtotalCentavos": 12000 }
  ],
  "motivoReprovacao": null,
  "dataDecisao": null,
  "registradaPor": null,
  "atualizadoEm": "2026-12-14T18:20:00.000Z"
}
```

Escrita de item usa `{ "tipo", "descricao", "quantidade", "valorUnitarioCentavos" }`; `id` e `subtotalCentavos` são somente leitura.

Finalização:

```json
{
  "id": 9,
  "estado": "Rascunho",
  "resultado": "Reparo executado",
  "itens": [
    { "id": 4, "tipo": "Serviço", "descricao": "Troca de memória", "quantidade": 1, "valorUnitarioCentavos": 12000, "subtotalCentavos": 12000 }
  ],
  "solucaoAplicada": null,
  "consideracoes": null,
  "justificativaAcrescimo": null,
  "autorizacaoAdicional": null,
  "dataFinalizacao": null,
  "atualizadoEm": "2026-12-14T18:30:00.000Z",
  "atualizadoPor": { "usuarioId": 7, "nome": "Nome da época" }
}
```

`estado` “Concluída” exige `dataFinalizacao`. `autorizacaoAdicional` não é aceita como campo de escrita; é resultado da rota própria. `resultado` é derivado do orçamento e imutável na finalização.

## 5. Rotas

A coluna “Erros próprios” complementa a tabela geral da seção 9. Todas as escritas autenticadas exigem CSRF; todas as escritas em recurso existente exigem `If-Match`, salvo indicação.

### 5.1 Sessão

| Método e rota | Permissão | Corpo | Resposta | Observações |
|---|---|---|---|---|
| `POST /sessoes` | Pública | `{login, senha}`, com `login` contendo um e-mail | 201 `{usuario:{id, funcionarioId, nome, login, cargo, nivel, exigirTrocaSenha}, csrfToken}` + cookie | Credencial errada, conta inexistente ou inativa: 401 genérico. Com troca pendente, a sessão nasce limitada. Limitação de tentativas: 429. |
| `GET /sessoes/atual` | Autenticada | — | 200 `{usuario, csrfToken}` | Permitida também com troca pendente; informa `exigirTrocaSenha`. |
| `DELETE /sessoes/atual` | Autenticada | — | 204 | Permitida com troca pendente. Revoga e limpa cookie. |
| `POST /sessoes/senha` | Autenticada | `{senhaAtual, senhaNova}` | 204 | Permitida com troca pendente. Confere a atual, aplica política, grava novo hash, zera exigência de troca e revoga as outras sessões, mantendo esta. Senha atual errada: 401. |

Com troca pendente, essas três rotas autenticadas e o login são as únicas alcançáveis; a API não entrega dados do recurso pedido nas demais. Não há rota de recuperação autônoma nesta fase. A tela correspondente apenas orienta procurar o Administrador; recuperação por e-mail com token de uso único fica para definição futura.

Para o Administrador único sem acesso, o procedimento é local: `backend/scripts/reset-admin-senha.js` roda no servidor, exige acesso às credenciais do banco e identifica um Administrador ativo, aplica a política de senha, ativa a troca obrigatória, revoga suas sessões e registra um evento de origem “recuperação local”. A senha é lida sem aparecer em argumentos, histórico de shell ou log. O script não cria sessão, não usa senha mestra e não é exposto por HTTP. O evento não atribui a ação ao Administrador afetado nem a outro usuário: a origem do sistema é distinta de autoria humana.

### 5.2 Clientes

| Método e rota | Permissão | Corpo / consulta | Resposta | Transação e regras |
|---|---|---|---|---|
| `GET /clientes` | Autenticada | `busca`, `status`, `pagina`, `porPagina` | 200 página de resumos com `id`, `nome`, `documento`, `telefone`, `status`, `totalOrdens` | Consulta sem bloqueio. Busca textual completa, sem diferenciar caixa/acentuação, em nome e nome fantasia. CPF/CNPJ com ou sem pontuação são tratados como documento somente quando o termo inteiro contém apenas dígitos e separadores válidos; números dentro de termos textuais não disparam busca por documento. |
| `POST /clientes` | Autenticada | Cliente completo, sem campos de servidor; `Idempotency-Key` opcional | 201 cliente + `Location` + ETag | Transação: normaliza, procura endereço equivalente, insere endereço se ausente, insere cliente, evento. Documento duplicado: 409. Com a mesma `Idempotency-Key` e o mesmo corpo, devolve a criação original sem duplicar. |
| `GET /clientes/{id}` | Autenticada | — | 200 cliente + ETag | 404 se não existir. |
| `PUT /clientes/{id}` | Autenticada | Cliente completo, sem status de ciclo de vida | 200 cliente + ETag | Bloqueia cliente. Troca de endereço só por nova FK; nunca atualiza endereço. Evento na mesma transação. 412/409. |
| `PATCH /clientes/{id}/situacao` | Autenticada | `{status:"Ativo"|"Inativo"}` | 200 cliente + ETag | Bloqueia cliente. Inativar é permitido sem OS ou somente com OS finalizadas/arquivadas; com OS aberta, em andamento, orçamento reprovado aguardando finalização ou finalização em rascunho retorna 409 `CLIENTE_COM_ORDENS_NAO_CONCLUIDAS`. Não exclui eventos nem transfere OS; cliente inativo não recebe nova OS e pode ser reativado. Evento. |
| `GET /clientes/{id}/historico-os` | Autenticada | `pagina`, `porPagina` | 200 página de `{ordem, resumoFinanceiro}` | Todas as OS do cliente, inclusive arquivadas. Ordenação recente primeiro. C18 por item. |

Não existe `DELETE /clientes/{id}`. O cliente não escolhe `idEndereco`.

### 5.3 Funcionários e contas

| Método e rota | Permissão | Corpo / consulta | Resposta | Transação e regras |
|---|---|---|---|---|
| `GET /funcionarios` | Autenticada | `busca`, `cargo`, `status`, `pagina`, `porPagina` | 200 página de resumos | Sem senha. Filtros combinados no servidor sobre todos os registros: busca textual completa, sem diferenciar caixa/acentuação, em nome e login; documento somente quando o termo inteiro é composto por dígitos e separadores válidos; `cargo` aceita o nome de exibição do cargo existente e `status` aceita `Ativo`/`Inativo`. Cargo inválido retorna 400. |
| `GET /funcionarios/cargos` | Autenticada | — | 200 `{cargos: ["Técnico", ...]}` | Lista os cargos existentes lidos da tabela `cargo`, na ordem cadastrada, sem opções fixas no front-end. |
| `POST /funcionarios` | Administrador | Funcionário + `acesso:{login, senhaInicial}`; `Idempotency-Key` opcional | 201 funcionário + ETag + `Location` | Transação: endereço, funcionário, usuário com hash, evento. Login/documento duplicado: 409. Senha nunca volta. A mesma `Idempotency-Key` com o mesmo corpo devolve o cadastro original sem recriar conta/evento. |
| `GET /funcionarios/{id}` | Autenticada | — | 200 funcionário + ETag | Sem `senha_hash`. |
| `PUT /funcionarios/{id}` | Administrador | Dados completos, sem login, senha, nível ou status de ciclo de vida | 200 + ETag | Bloqueia funcionário e recalcula nível pelo cargo. Não altera conta. Evento. |
| `PATCH /funcionarios/{id}/situacao` | Administrador | `{status:"Ativo"|"Inativo"}` | 200 + ETag | Bloqueia funcionário (locks ordenados com o ator). Inativar é permitido sem OS ou somente com OS finalizadas/arquivadas; com OS não concluída retorna 409 `FUNCIONARIO_COM_ORDENS_NAO_CONCLUIDAS`. Preserva travas `AUTO_INATIVACAO`, `ULTIMO_ADMINISTRADOR` e revoga todas as sessões na mesma transação; impede login e novas atribuições, não altera OS/histórico. Reativar preserva credenciais, cargo e vínculos. Evento. |
| `POST /funcionarios/{id}/senha` | Administrador | `{senhaNova}` | 204 + ETag | Bloqueia funcionário e exige `If-Match`. Define senha temporária, ativa a troca obrigatória, revoga todas as sessões do funcionário e registra evento sem senha. A confirmação de digitação é feita na interface. |
| `GET /funcionarios/{id}/historico-os` | Autenticada | `finalizadas=true|false`, paginação | 200 página de `{ordem, resumoFinanceiro}` | `finalizadas=true` é “Últimos Atendimentos”: somente Finalizada, inclusive arquivada; nunca rascunho. C19 igual a C18. |

Não existe `DELETE /funcionarios/{id}`. Listagens de clientes e funcionários devolvem `{itens, pagina, porPagina, total, totalPaginas}`; os históricos usam a mesma página com `itens: [{ordem, resumoFinanceiro}]`. Ao inativar, a resposta inclui `ordensNaoEncerradasPendentes: {total, itens: [{id, codigo, titulo, etapa, status}]}`. Eventos cadastrais usam os tipos `CLIENTE_CRIADO`, `CLIENTE_ATUALIZADO`, `CLIENTE_SITUACAO_ALTERADA`, `FUNCIONARIO_CRIADO`, `FUNCIONARIO_ATUALIZADO`, `FUNCIONARIO_SITUACAO_ALTERADA` e `FUNCIONARIO_SENHA_REDEFINIDA`; inativação e reativação de ambos geram evento de situação, e transferências geram `OS_RESPONSAVEL_REATRIBUIDO`; todos preservam `autor_snapshot`. A leitura de autoria ignora eventos de sistema sem usuário; legado sem evento devolve `null`.

### 5.4 Ordens de serviço

| Método e rota | Permissão | Corpo / consulta | Resposta | Transação e regras |
|---|---|---|---|---|
| `GET /ordens-servico` | Autenticada | `busca`, `status`, `etapa`, `prioridade`, `arquivada`, `abertaDe`, `abertaAte`, `ordenar=recentes|antigas|prioridade`, paginação | 200 página de resumos | Filtro “Arquivada” da tela vira `status=Finalizada&arquivada=true`. Busca textual completa, sem diferenciar caixa/acentuação, em código OS, título e nome do cliente; códigos com números são preservados literalmente. |
| `POST /ordens-servico` | Autenticada | `{clienteId, responsavelId?, titulo, prioridade, problema, observacoes?, equipamento:{tipo, marca?, modelo?, serie?, conservacao}}`; `Idempotency-Key` opcional | 201 detalhe + ETag + `Location` | Responsável ausente é o funcionário da sessão; se informado, precisa estar ativo. Cliente ativo. Código gerado no servidor, sem colisão. Insere OS e equipamento na mesma transação; etapa 1, status Aberta. Evento. A mesma `Idempotency-Key` com o mesmo corpo devolve a mesma OS sem duplicar; chaves diferentes permitem duas OS legítimas parecidas. |
| `GET /ordens-servico/{id}` | Autenticada | — | 200 detalhe + ETag | Inclui filhos e `permissoes`. |
| `PUT /ordens-servico/{id}/dados-iniciais` | Responsável ou Administrador | `{titulo, prioridade, problema, observacoes, equipamento}` | 200 detalhe + ETag | Bloqueia OS. Só não encerrada. `clienteId`, `responsavelId` ou tentativa de mudá-los: 422. Não altera etapa. Evento das mudanças. |
| `POST /ordens-servico/{id}/responsavel` | Administrador | `{responsavelId}` | 200 detalhe + ETag | Bloqueia OS e exige `If-Match`. Só não encerrada; responsável atual ativo ou inativo (inclusive transferência antes da inativação) e destino ativo diferente. Preserva autoria, diagnóstico, orçamento, financeiro e dados iniciais; registra evento `OS_RESPONSAVEL_REATRIBUIDO` com responsável anterior, novo responsável, autor e data/hora. Recomendado usar o mesmo endpoint para transferir pendências antes de inativar funcionário. |
| `GET /ordens-servico/{id}/diagnostico` | Autenticada | — | 200 diagnóstico + ETag da OS, ou 404 | 404 de “não registrado” tem código próprio. |
| `PUT /ordens-servico/{id}/diagnostico` | Responsável ou Administrador | `{descricao, solucaoProposta?}` | 200 diagnóstico + ETag da OS | Bloqueia OS. Permite criar na etapa 1 ou editar na etapa 2 com orçamento ausente/pendente. Primeira gravação avança a etapa para 2; não muda status. Bloqueado após decisão. Evento. |
| `GET /ordens-servico/{id}/orcamento` | Autenticada | — | 200 orçamento + ETag da OS, ou 404 | Inclui totais em centavos por item, não só o total geral. |
| `PUT /ordens-servico/{id}/orcamento` | Responsável ou Administrador | `{observacoes?, itens:[{tipo,descricao,quantidade,valorUnitarioCentavos}]}` | 200 orçamento + ETag da OS | Bloqueia OS e orçamento. Exige etapa 2, diagnóstico e orçamento ausente ou pendente. Substitui todos os itens na mesma transação; pelo menos um item válido. Status permanece Pendente. Bloqueia decisão concorrente pelo lock da OS. Evento. |
| `POST /ordens-servico/{id}/orcamento/decisao` | Responsável ou Administrador | `{decisao:"Aprovado"|"Reprovado", motivoReprovacao?}` | 200 detalhe + ETag | Bloqueia OS e orçamento. Exige etapa 2, diagnóstico, orçamento pendente e itens válidos. Reprovado exige motivo de 1–1000 caracteres; Aprovado não aceita motivo. A decisão e a autoria vêm da sessão. Trigger atualiza etapa/status. Segunda decisão: 409. Evento. |
| `GET /ordens-servico/{id}/finalizacao` | Autenticada | — | 200 finalização + ETag da OS, ou 404 | Rascunho ou concluída. |
| `PUT /ordens-servico/{id}/finalizacao/rascunho` | Responsável ou Administrador | `{itens:[ItemExecutado], solucaoAplicada?, consideracoes?, justificativaAcrescimo?}` | 200 finalização + ETag | Bloqueia OS e finalização. Exige etapa 3 e orçamento decidido. Cria rascunho compatível se não existir; não conclui. Para aprovado, itens podem ser qualquer lista válida (inclusive vazia no rascunho); para reprovado, precisam ser vazios. Alteração efetiva de itens ou justificativa limpa a autorização anterior na mesma transação; os mesmos valores preservam. Não aceita estado, resultado, datas nem autorização. Evento. |
| `POST /ordens-servico/{id}/finalizacao/autorizacao` | Responsável ou Administrador | `{confirmada:true}` | 200 finalização + ETag | Bloqueia OS e finalização. Exige rascunho aprovado com itens válidos, total executado maior que o aprovado e justificativa não vazia. Registra data e usuário da sessão e evento. Sem acréscimo: 422. Mudança posterior de itens/justificativa exige nova autorização. |
| `POST /ordens-servico/{id}/finalizacao/concluir` | Responsável ou Administrador | `{}` | 200 detalhe encerrado + ETag | Exige rascunho existente, já gravado, e `If-Match`. Bloqueia OS e finalização. Aprovado exige solução e itens válidos; reprovado exige considerações e lista vazia. Acréscimo exige autorização vigente. Define `dataFinalizacao` e passa a Concluída; a trigger encerra a OS. Sem rascunho, autorização necessária ausente ou OS já encerrada: 409. Evento. Os dados finais não são aceitos no corpo. |
| `POST /ordens-servico/{id}/arquivamento` | Administrador | `{}` | 200 detalhe + ETag | Bloqueia OS. Só Finalizada não arquivada. Define `arquivadaEm`; não muda status, etapa nem filhos. Evento. 409 se não finalizada (`OS_NAO_FINALIZADA`) ou já arquivada (`JA_ARQUIVADA`). A interface exige confirmação personalizada antes de enviar (QA-05). |

Não existe rota de exclusão de OS. Diagnóstico, orçamento e finalização não têm rotas de exclusão. A finalização sempre nasce por `PUT .../rascunho`; concluir sem rascunho não é permitido. Todas as rotas de OS descritas acima estão implementadas desde o Bloco 4; a reatribuição de responsável grava `OS_RESPONSAVEL_REATRIBUIDO` e é exclusiva do Administrador. O código gerado usa `OS-AAAA-NNNN`. Eventos de OS têm tipos `OS_ABERTA`, `OS_DADOS_INICIAIS_ATUALIZADOS`, `OS_DIAGNOSTICO_SALVO`, `OS_ORCAMENTO_SALVO`, `OS_ORCAMENTO_DECIDIDO`, `OS_FINALIZACAO_RASCUNHO_SALVO`, `OS_AUTORIZACAO_ACRESCIMO`, `OS_CONCLUIDA`, `OS_ARQUIVADA` e `OS_RESPONSAVEL_REATRIBUIDO`, todos com snapshot do autor.

### 5.5 Consultas

| Método e rota | Permissão | Consulta | Resposta |
|---|---|---|---|
| `GET /eventos` | Autenticada | `tipoEvento`, `ordemServicoId`, `clienteId`, `funcionarioId`, `de`, `ate`, paginação | 200 página de eventos, mais recentes primeiro. | Para `Administrador`, todos os eventos. Para `Padrão`, somente a allowlist operacional (clientes e OS), filtrada no servidor antes de contagem, paginação e filtros. Tipos administrativos, de segurança, de autenticação e desconhecidos nunca aparecem para `Padrão`, mesmo via filtro direto ou eventos do detalhe da OS. |
| `GET /painel/resumo` | Autenticada | — | 200 `{contagens:{abertas, emAndamento, finalizadas}, ultimasAbertas:[resumos]}`. Contagem por status SQL; arquivadas continuam em `finalizadas`. `ultimasAbertas` traz até quatro não finalizadas. |

## 6. C18/C19 — resumo financeiro

Todo histórico e detalhe devolve:

```json
"resumoFinanceiro": {
  "situacao": "aprovado",
  "rotulo": "Aprovado",
  "valorCentavos": 12000
}
```

A API determina a existência antes de somar. Lista vazia, item inválido, orçamento ausente ou execução não concluída não são convertidos em zero. Rascunho de finalização é ignorado para valor final. Arquivamento não muda o resumo.

| Condição, na ordem de precedência | `situacao` | `valorCentavos` | `rotulo` |
|---|---|---|---|
| OS finalizada com orçamento reprovado | `encerrada_sem_reparo` | `0` | Encerrada sem reparo |
| OS finalizada com orçamento aprovado, execução concluída e itens válidos, soma maior que zero | `executado` | soma executada | Executado |
| OS finalizada com orçamento aprovado, execução concluída e soma válida igual a zero | `cortesia` | `0` | Cortesia |
| OS finalizada sem execução concluída, sem orçamento aprovado ou com execução inválida/ausente | `valor_executado_indisponivel` | `null` | Valor executado indisponível |
| OS não finalizada e sem orçamento | `sem_orcamento` | `null` | Sem orçamento |
| OS não finalizada, orçamento existe, mas itens ausentes/inválidos | `valor_indisponivel` | `null` | Valor indisponível |
| OS não finalizada; orçamento reprovado, itens válidos | `orcamento_reprovado` | soma orçada, inclusive zero | Orçamento reprovado |
| OS não finalizada; orçamento pendente ou aprovado, itens válidos, soma maior que zero | `orcado` (pendente) ou `aprovado` (aprovado) | soma orçada | Orçado ou Aprovado |
| OS não finalizada; orçamento pendente ou aprovado, soma válida igual a zero | `cortesia` | `0` | Cortesia |

“Itens válidos” exige lista não vazia, quantidades inteiras positivas, centavos inteiros não negativos e soma segura dentro dos limites. Orçamento reprovado não vira “Cortesia” só porque o valor é zero; encerramento reprovado sempre usa zero. Um rascunho de finalização com total diferente não altera a linha de orçamento aprovado enquanto a OS não estiver finalizada.

O histórico do cliente contém todas as OS. O do funcionário contém todas quando `finalizadas=false`; “Últimos Atendimentos” envia `finalizadas=true` e só inclui Finalizada, incluindo arquivadas.

## 7. Datas, versão e concorrência

- Criações recebem datas do servidor. O cliente nunca define `dataAbertura`, `dataDecisao`, `dataAutorizacao` ou `dataFinalizacao`.
- O ETag é um SHA-256 opaco do estado persistido do agregado (dados, endereço, conta quando houver e último evento) no momento da leitura, recalculado sob bloqueio na escrita. O cliente só o devolve em `If-Match`; `*` não é aceito como versão. Não há fórmula pública.
- A ordem de bloqueio é: cliente ou funcionário; ou OS, depois equipamento, diagnóstico, orçamento/itens, finalização/itens. Evento por último, na mesma transação.
- Diagnóstico, orçamento, decisão, rascunho, autorização, conclusão e arquivamento bloqueiam a OS antes de qualquer leitura condicional. Orçamento e finalização também são bloqueados quando existem.
- Duas escritas com a mesma versão: uma vence, a outra recebe 412 se a versão mudou, ou 409 se o estado já não permite a ação. A API não aplica parcialmente a segunda.
- Endereço nunca é atualizado. Na troca, o servidor procura equivalente com todos os campos e `complemento` tratado como nulo, cria se necessário e altera só a FK da pessoa bloqueada. Duplicatas físicas concorrentes são aceitas; não há deduplicação global.
- A comparação que invalida autorização usa o conjunto de itens (tipo, descrição aparada, quantidade e valor unitário) e a justificativa aparada. Reordenar itens sem mudar conteúdo não conta como alteração; acrescentar, remover ou mudar qualquer um desses dados, ou a justificativa, invalida a autorização.

## 8. Validação e limites

| Campo | Regra |
|---|---|
| Nome de pessoa | Obrigatório, até 150 caracteres. |
| Documento | CPF com 11 dígitos ou CNPJ com 14, dígitos verificadores válidos, único por tipo no cliente e no funcionário. PF/PJ não misturam campos. |
| Fantasia / inscrições / observações | Até 150 / 30 / 30 caracteres; observações do cliente até 1000. Somente PJ para fantasia e inscrições. |
| Telefone de cliente | Obrigatório, 10 ou 11 dígitos; adicional opcional com a mesma regra. Funcionário: ambos opcionais. |
| E-mail | Opcional, formato válido, até 254 caracteres. |
| Endereço | CEP com 8 dígitos, logradouro até 150, número até 20, complemento até 100, bairro e cidade até 100, UF válida com 2 letras. Todos obrigatórios exceto complemento. |
| Login | Obrigatório, único sem diferenciar maiúsculas, até 150 caracteres; recomendado usar o e-mail corporativo, pois a tela atual pede e-mail. |
| Senha | Política confirmada: 12 a 128 caracteres; nunca registrada em log ou resposta. A nova senha deve ser diferente da atual. |
| OS | Título até 150; problema e observações até 1000; prioridade Baixa/Média/Alta; tipo de equipamento até 100 e obrigatório; marca/modelo/série até 100 e opcionais; conservação até 500 e obrigatória. |
| Diagnóstico | Descrição obrigatória até 2000; solução proposta até 2000. |
| Orçamento | Observações até 1000; pelo menos um item. Descrição do item 1–500; tipo Serviço/Peça; quantidade inteira 1–99.999.999; valor unitário 0–9.999.999.999 centavos; subtotal no máximo 999.999.999.999 centavos. |
| Decisão | Reprovação exige motivo de 1–1000 caracteres; aprovação mantém motivo nulo. |
| Finalização | Itens com as mesmas regras do orçamento; para reprovada, lista vazia. Solução e considerações até 2000; justificativa até 1000. Aprovada encerrada exige solução; reprovada encerrada exige considerações. |
| Strings e JSON | Sem campos desconhecidos; números monetários e quantidades são números JSON inteiros, não strings. |

## 9. Erros

Formato único:

```json
{
  "erro": {
    "codigo": "VALIDACAO",
    "mensagem": "Não foi possível salvar o orçamento.",
    "campos": [
      { "campo": "itens[0].valorUnitarioCentavos", "codigo": "FORA_DO_LIMITE", "mensagem": "Valor unitário acima do permitido." }
    ],
    "requisicaoId": "req-..."
  }
}
```

`campos` é omitido quando não há erro de campo. Em 409, `erro.motivo` traz o código específico de estado; nos demais casos o campo é omitido. Mensagem nunca contém SQL, pilha, credencial, token ou detalhe de infraestrutura.

| HTTP | `erro.codigo` típico | Quando | Tratamento na interface |
|---|---|---|---|
| 400 | `REQUISICAO_INVALIDA` | JSON malformado, tipo incompatível, parâmetro inválido. | Aviso genérico; não reenviar automaticamente. |
| 401 | `NAO_AUTENTICADO`, `CREDENCIAIS_INVALIDAS` | Sem sessão, sessão expirada, login inválido ou senha atual errada. | Login ou mensagem de credencial, sem revelar existência de conta. |
| 403 | `SEM_PERMISSAO`, `CONTA_INATIVA`, `TROCA_SENHA_OBRIGATORIA`, `CSRF_INVALIDO` | Autenticado sem permissão, conta desativada durante a sessão, troca de senha pendente em rota bloqueada ou token CSRF ausente/inválido. | Aviso de acesso; sessão inválida volta ao login, CSRF exige recarregar a sessão; troca pendente abre a alteração de senha. |
| 404 | `NAO_ENCONTRADO`, `DIAGNOSTICO_NAO_REGISTRADO`, `ORCAMENTO_NAO_REGISTRADO`, `FINALIZACAO_NAO_REGISTRADA` | Recurso inexistente ou subrecurso ainda não criado. | Estado vazio, não erro global. |
| 409 | `CONFLITO_DE_ESTADO` com `motivo`: `OS_ENCERRADA`, `ORCAMENTO_DECIDIDO`, `ORCAMENTO_JA_DECIDIDO`, `RASCUNHO_AUSENTE`, `AUTORIZACAO_ADICIONAL_NECESSARIA`, `AUTORIZACAO_DESATUALIZADA`, `OS_NAO_FINALIZADA`, `JA_ARQUIVADA`, `DOCUMENTO_DUPLICADO`, `LOGIN_DUPLICADO`, `IDEMPOTENCY_KEY_REUTILIZADA`, `AUTO_INATIVACAO`, `ULTIMO_ADMINISTRADOR`, `ULTIMO_ADMINISTRADOR_CARGO`, `CLIENTE_COM_ORDENS_NAO_CONCLUIDAS`, `FUNCIONARIO_COM_ORDENS_NAO_CONCLUIDAS` | Estado atual não permite a operação, mesmo com versão atual. | Mostrar motivo, recarregar o recurso e oferecer ação possível. |
| 412 | `VERSAO_DESATUALIZADA` | `If-Match` não corresponde ao estado atual. | Recarregar; preservar texto digitado quando possível; não sobrescrever automaticamente. |
| 415 | `FORMATO_NAO_SUPORTADO` | Conteúdo não JSON. | Aviso técnico genérico. |
| 422 | `VALIDACAO`, `CAMPO_NAO_PERMITIDO`, `TRANSICAO_INVALIDA`, `ITEM_INVALIDO`, `MOTIVO_OBRIGATORIO`, `SOLUCAO_OBRIGATORIA`, `CONSIDERACOES_OBRIGATORIAS`, `ACRESCIMO_SEM_JUSTIFICATIVA` | Regra de negócio ou campo inválido, inclusive tentativa de enviar cliente/responsável na edição inicial ou campo de ator. | Erro no campo quando houver `campos`; senão aviso e foco no primeiro campo. |
| 428 | `PRECONDICAO_OBRIGATORIA` | Falta `If-Match` em escrita de recurso existente. | Falha de implementação do adaptador; não repetir sem buscar versão. |
| 429 | `LIMITE_REQUISICOES` | Abuso ou tentativas excessivas. | Respeitar `Retry-After`; não repetir em laço. |
| 500 | `ERRO_INTERNO` | Falha não tratada. | Aviso genérico e nova tentativa manual; registrar identificador. |
| 503 | `INDISPONIVEL` | Banco ou serviço temporariamente indisponível. | Aviso temporário; nova tentativa manual após `Retry-After`. |

Autorização negada para editar OS de outro responsável usa 403. Os estados de negócio que impedem a ação usam 409, não 403. Validação de forma e regra de campo usa 422; JSON quebrado usa 400.

## 10. Decisões aprovadas e pontos ainda abertos

Aprovados no Bloco 0: arquivamento pelo Administrador; desativação sem `DELETE`; eventos com snapshot e autoria desconhecida para legado; telefone de funcionário opcional; documento determinado por `documento.tipo`; login exclusivamente por e-mail; troca obrigatória após criação ou redefinição; redefinição administrativa com revogação; recuperação local do Administrador único por CLI; tela de recuperação preservada sem envio, com recuperação autônoma futura; tratamento explícito das OS de funcionário inativado. O SQL original permanece intacto; as garantias adicionais aprovadas para estudo entram em arquivo de revisão depois do Bloco 1.

Continuam abertos: forma segura de entrega das senhas temporárias fora do sistema e topologia de implantação, inclusive limitador compartilhado se houver mais de uma instância. Qualquer outra garantia de banco além das correções já aprovadas precisa de proposta e teste próprios.

Correções pós-homologação aplicadas e documentadas em [RELATORIO_CORRECOES_POS_HOMOLOGACAO.md](../RELATORIO_CORRECOES_POS_HOMOLOGACAO.md): visibilidade de eventos por allowlist e auditoria de autenticação (QA-10); busca textual/documental revisada (QA-11); `Idempotency-Key` nas criações com controle em memória do processo (PC-01); filtro de funcionários por cargo com `GET /funcionarios/cargos` (QA-07). Os códigos HTTP de erro (400, 401, 403, 404, 409 com `motivo`, 412, 415, 422, 428, 429, 500, 503) e o envelope da seção 9 permanecem os mesmos, acrescidos de `IDEMPOTENCY_KEY_REUTILIZADA` e dos motivos de inativação/administração já listados.

Proposta pendente de aprovação (não aplicada; SQL `001`–`003` intactos): persistir a idempotência em nova migração `004` com tabela `idempotencia_requisicao` contendo chave composta `(id_usuario, metodo, rota, idempotency_key)`, hash do corpo, status HTTP, corpo/headers da resposta, `criada_em` e `expira_em`, preenchida na mesma transação da criação e bloqueada com `SELECT ... FOR UPDATE`. Isso cobriria reinícios e múltiplas instâncias; a implementação atual em memória cobre o processo único local e o cenário de queda de conexão sem reinício. O adiamento dos testes avançados de desempenho (PC-02) está registrado no backlog e não altera este contrato.
