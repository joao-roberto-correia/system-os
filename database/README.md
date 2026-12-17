# Banco de dados — System OS V3.0 (MySQL 8.0.46)

Documentação do schema relacional aplicado pela API integrada. Este arquivo descreve **tabelas, relacionamentos, restrições e preservação histórica**; não altera nem substitui os SQLs.

## Arquivos e ordem de aplicação

| Arquivo | Papel | Situação |
|---|---|---|
| `001_System_OS_Banco_V3_0_Workbench.sql` | Schema candidato original: tabelas de apoio, pessoas, endereço compartilhado, OS e filhos, eventos, triggers, views e carga inicial. Cria/usa `system_os_v3_0` (utf8mb4_0900_ai_ci). | **Preservado intacto.** SHA-256 `643030f8b033b04ab0d7db4729509694883f3a6d7d0d09d95b6e3369b00904b1`. Não editar. |
| `002_revisao_v3_0.sql` | Revisão aprovada: verifica recusa de `codigo_os` nulo e altera `ordem_servico.codigo_os` para `NOT NULL`; recria `vw_execucao_totais` filtrando `f.estado = 'Concluida'`. | Aplicar depois do `001`, na mesma base. SHA-256 `7d2d8899337399dc52cdbec23adf3763eebb04db2cd755287b6f2cdf739eddb2`. |
| `003_sessoes_bloco2.sql` | Migração do Bloco 2: tabela `sessao` com hash SHA-256 do token, CSRF, datas de criação/último uso/expiração e FK para `usuario`. | Aplicar depois do `001` e `002`. SHA-256 `d3b89b48eb291ff3…` (conferido na execução de 17/12/2026). |
| `test_schema_v3.js` | Valida o schema em base aleatória descartável `sysos_v3_test_*`, reescrevendo apenas o nome do schema em memória, interpretando `DELIMITER` e removendo a base ao final. Exporta `splitSqlScript` e `rewriteForSchema` para as suítes. | Ver `README_BLOCO1.md` e a seção Testes do `README.md` da raiz. |

**Proposta pendente (não aplicada):** migração `004` com tabela `idempotencia_requisicao` para persistir `Idempotency-Key` entre reinícios/múltiplas instâncias (chave composta `id_usuario, metodo, rota, idempotency_key` e hash do corpo). Enquanto não aprovada, `001`–`003` permanecem inalterados e a idempotência é em memória do processo. Também não há migração de dados do front-end local (localStorage `system-os`).

## Visão geral das tabelas

### 1. Apoio
- **`estado`** — `uf` (PK) e `nome` (único). Carga inicial das 27 UFs; referenciado por `endereco.uf`.
- **`nivel_acesso`** — `id_nivel_acesso` (PK), `nome_nivel` (único). Carga inicial: `Padrão` e `Administrador`.
- **`cargo`** — `id_cargo` (PK), `nome_cargo` (único), `id_nivel_acesso` (FK → `nivel_acesso`). Carga inicial: `Técnico` e `Atendente` no nível `Padrão`; `Administrador` no nível `Administrador`. O nível é derivado do cargo; a API também valida essa coerência.

### 2. Endereço compartilhado (N:1, imutável)
- **`endereco`** — `id_endereco` (PK), `cep` (8 dígitos, `CHECK`), `logradouro`, `numero`, `complemento` (nulo permitido), `bairro`, `cidade`, `uf` (FK → `estado`), datas de cadastro/atualização.
- Um endereço pode ser referenciado por vários `cliente` e `funcionario` (N:1). A decisão B determina **linhas imutáveis**: `trg_endereco_bu` bloqueia qualquer `UPDATE`. A API normaliza os campos, procura equivalente comparando todos os campos (inclusive `complemento` nulo), cria se não existir e troca apenas a FK da pessoa editada.
- Não há `UPDATE` nem rotina de exclusão de endereço. Endereço referenciado é protegido pela FK; o comentário do `001` sobre apagar endereço sem vínculo **não** é adotado (não fazer limpeza automática). Duplicatas físicas concorrentes são toleradas.

### 3. Pessoas e contas
- **`cliente`** — `id_cliente` (PK), `tipo_cliente` (`PF`/`PJ`), `nome`, `cpf`/`cnpj` (únicos e mutuamente exclusivos por `CHECK`), campos PJ (`nome_fantasia`, `inscricao_estadual`, `inscricao_municipal`), `data_nascimento` (somente PF), telefones, e-mail, `id_endereco` (FK), `observacoes`, `status` (`Ativo`/`Inativo`), datas e `id_usuario_atualizacao` (FK → `usuario`, adicionado por `ALTER`).
  - `chk_cliente_pf`, `chk_cliente_pj`, `chk_cliente_telefones`, `chk_cliente_email` restringem formato e exclusividade. Dígitos verificadores de CPF/CNPJ são validados pela API.
- **`funcionario`** — `id_funcionario` (PK), `nome`, exatamente um entre `cpf` e `cnpj` (`chk_funcionario_documento`), `data_nascimento`, telefones opcionais, e-mail, `id_endereco` (FK), `id_cargo` (FK → `cargo`), `status` (`Ativo`/`Inativo`), datas e `id_usuario_atualizacao` (FK → `usuario`).
  - `chk_funcionario_telefones` aceita `NULL`; `uq_funcionario_cpf`/`uq_funcionario_cnpj` impedem duplicidade.
- **`usuario`** — `id_usuario` (PK), `login` (único; e-mail), `senha_hash` (Argon2id; nunca exposto pela API), `id_funcionario` (único, FK → `funcionario`; uma conta por funcionário), `deve_trocar_senha` (padrão `TRUE`), `data_criacao`, `ultima_atualizacao`.
  - Conta criada/redefinida nasce com troca obrigatória. Status do funcionário é verificado na autenticação; não existe status separado na conta.

### 4. Ordem de serviço e filhos (agregado)
- **`ordem_servico`** — `id_os` (PK), `id_cliente` (FK), `id_funcionario` (FK; responsável atual), `data_abertura`, `titulo`, `descricao_problema`, `observacoes`, `prioridade` (`Baixa`/`Media`/`Alta`), `etapa_atual` (`Diagnostico`/`Orcamento`/`Finalizacao`/`Concluida`), `status` (`Aberta`/`Em andamento`/`Finalizada`), `arquivado_em`, `codigo_os` (formato `OS-AAAA-NNNN`, único; `NOT NULL` após `002`), datas.
  - `chk_os_fluxo` combina etapa/status permitidos: Diagnóstico/Orçamento → Aberta; Finalização → Aberta ou Em andamento; Concluída → Finalizada. `chk_os_arquivo` só permite `arquivado_em` com status `Finalizada`.
- **`equipamento`** — 1:1 com OS (`id_os` único, FK). `tipo_equipamento`, `marca`, `modelo`, `numero_serie`, `estado_conservacao`, datas. Trigger bloqueia exclusão/edição indevida conforme o estado da OS.
- **`diagnostico`** — 0:1 com OS (`id_os` único, FK). `descricao`, `solucao_proposta`, `data_diagnostico`, `ultima_atualizacao`, `id_usuario_atualizacao` (FK). Bloqueado após decisão do orçamento (`trg_diagnostico_bi/bu/bd`).
- **`orcamento`** — 0:1 com OS (`id_os` único, FK). `status` (`Pendente`/`Aprovado`/`Reprovado`), `observacoes`, `motivo_reprovacao`, `data_criacao`, `data_decisao`, `id_usuario_decisao` (FK → `usuario`), `ultima_atualizacao`.
  - `chk_orcamento_decisao` exige coerência entre status/decisão/motivo. Triggers impedem alteração de orçamento decidido e exclusão indevida; `trg_orcamento_au` atualiza etapa/status da OS na decisão (Aprovado → Finalização/Em andamento; Reprovado → Finalização/Aberta).
- **`item_orcamento`** — N:1 com `orcamento` (FK). `tipo_item` (`Servico`/`Peca`), `descricao`, `quantidade`, `valor_unitario DECIMAL(10,2)`, `subtotal` gerado/`ROUND(quantidade × valor, 2)`. `chk_item_quantidade` limita quantidade a 1–99.999.999 e subtotal a 9.999.999.999,99; `chk_item_valor` exige valor ≥ 0. Triggers protegem itens de orçamento decidido.
- **`finalizacao`** — 0:1 com OS (`id_os` único, FK). `estado` (`Rascunho`/`Concluida`), `resultado` (`Reparo executado`/`Sem reparo`), `solucao_aplicada`, `consideracoes`, `justificativa_acrescimo`, `data_autorizacao`, `id_usuario_autorizacao` (FK), `data_finalizacao`, `ultima_atualizacao`, `id_usuario_atualizacao` (FK).
  - `CHECK`s exigem par autorização/data, e `Rascunho` sem `data_finalizacao` ou `Concluida` com `data_finalizacao` e usuário. Triggers exigem coerência com a decisão do orçamento, itens vazios em reprovação, solução/considerações no encerramento e presença de justificativa/autorização quando houver acréscimo. A **invalidação da autorização** ao mudar itens/justificativa é responsabilidade da API (o schema não compara versões de itens).
  - `trg_finalizacao_au` encerra a OS (`Concluida`/`Finalizada`) quando `estado` passa a `Concluida`.
- **`item_finalizacao`** — N:1 com `finalizacao` (FK). `tipo_item`, `descricao`, `quantidade`, `valor_unitario DECIMAL(10,2)`, `subtotal`. `CHECK` de quantidade/valor/subtotal. Triggers restringem itens a rascunho de orçamento aprovado e protegem finalização concluída.

### 5. Eventos (histórico imutável)
- **`eventos_sistema`** — `id_evento` (PK), `id_usuario` (FK opcional; nulo para falha de login/legado/sistema), `id_os`, `id_cliente`, `id_funcionario` (FKs opcionais), `autor_snapshot` (nome da época), `tipo_evento`, `descricao`, `data_hora`.
  - `trg_eventos_bu` e `trg_eventos_bd` bloqueiam `UPDATE` e `DELETE`: eventos são imutáveis e não são excluídos. A API grava o evento na mesma transação da operação, por último, com o autor da sessão e snapshot; legado sem evento devolve autoria desconhecida (`null`), nunca o usuário atual.
  - Tipos operacionais visíveis ao perfil Padrão (allowlist): `CLIENTE_CRIADO`, `CLIENTE_ATUALIZADO`, `CLIENTE_SITUACAO_ALTERADA` e eventos de OS (`OS_ABERTA`, `OS_DADOS_INICIAIS_ATUALIZADOS`, `OS_DIAGNOSTICO_SALVO`, `OS_ORCAMENTO_SALVO`, `OS_ORCAMENTO_DECIDIDO`, `OS_FINALIZACAO_RASCUNHO_SALVO`, `OS_AUTORIZACAO_ACRESCIMO`, `OS_CONCLUIDA`, `OS_ARQUIVADA`, `OS_RESPONSAVEL_REATRIBUIDO`). Eventos administrativos de funcionário, segurança/senha, autenticação (`LOGIN_SUCESSO`, `LOGOUT`, `LOGIN_MALSUSCEDIDO`), provisionamento (`ADMIN_INICIAL_CRIADO`) e desconhecidos são exclusivos do Administrador (QA-10).
  - O evento não guarda senha, hash, token, CSRF, cookie nem corpo integral.

### 6. Sessões (migração `003`)
- **`sessao`** — `id_sessao_hash BINARY(32)` (PK; SHA-256 do token), `id_usuario` (FK → `usuario`), `csrf_token CHAR(43) ascii_bin`, `criada_em`, `ultimo_uso_em`, `expira_em DATETIME(6)`. Índices por usuário e expiração. O cookie leva apenas o token aleatório; o banco não guarda o valor original. Logout, troca de senha, redefinição administrativa e inativação revogam sessões.

## Relacionamentos (resumo)

```
estado 1---N endereco 1---N cliente
                      1---N funcionario 1---1 usuario
cargo N---1 nivel_acesso; funcionario N---1 cargo
cliente 1---N ordem_servico N---1 funcionario(responsavel)
ordem_servico 1---1 equipamento
ordem_servico 1---0..1 diagnostico
ordem_servico 1---0..1 orcamento 1---N item_orcamento
ordem_servico 1---0..1 finalizacao 1---N item_finalizacao
usuario 1---N sessao
eventos_sistema N---0..1 usuario / ordem_servico / cliente / funcionario
```

## Restrições e garantias

**Garantido pelo schema/triggers:** unicidades (documento, login, conta por funcionário, um registro filho por OS), `CHECK`s de formato e limites monetários/quantidades, FKs sem cascata, imutabilidade de endereço e eventos, bloqueio de exclusão de OS e de seus filhos, transições e imutabilidades estruturais (OS nasce em Diagnóstico; decisão atualiza etapa/status; orçamento decidido imutável; encerramento atualiza OS; rascunho não encerra), `codigo_os NOT NULL` (002) e `vw_execucao_totais` apenas `Concluida` (002).

**Responsabilidade da API (não substituída pelo SQL):** autenticação, autorização por cargo/perfil/sessão, revalidação de vínculo ativo, leitura/bloqueio com `SELECT ... FOR UPDATE` na ordem do agregado, `If-Match`/ETag, validações de negócio e dígitos verificadores, alteração de etapa para Orçamento ao salvar diagnóstico, invalidação de autorização adicional, arquivamento apenas pelo Administrador, regras de inativação/transferência, idempotência de criações, gravação de eventos/autoria e consistência financeira C18/C19. O teste de schema registra 3 limites estruturais: autorização não vinculada à versão dos itens, ausência de sessões/permissões no schema original e dependência do protocolo de bloqueio da API na concorrência.

**Views:** `vw_cliente_completo`, `vw_funcionario_completo`, `vw_orcamento_totais` (totais de orçamento por OS, sem transformar ausência em zero no uso pela API) e `vw_execucao_totais` (revisada em 002 para considerar somente finalização `Concluida`). A API não trata rascunho como valor final e aplica a precedência de C18/C19 antes de somar.

## Preservação histórica

- **OS e eventos não são excluídos:** `trg_os_bd` e `trg_eventos_bd` recusam `DELETE`; o contrato não oferece rota de exclusão de OS, diagnóstico, orçamento ou finalização.
- **Arquivamento não apaga:** grava `arquivado_em` em OS `Finalizada`, preserva status operacional, etapa, filhos, eventos e valores; não há desarquivamento previsto.
- **Encerramento é definitivo:** OS em etapa `Concluida`/status `Finalizada` só permite leitura e arquivamento; orçamento decidido e finalização concluída são imutáveis.
- **Inativação é mudança de status:** clientes e funcionários nunca são apagados; inativar preserva OS, histórico, endereço, eventos, credenciais, cargo e vínculos. Funcionário inativo tem sessões revogadas, mas reativação preserva acesso e vínculo conforme regras da API.
- **Endereço histórico:** linhas nunca são atualizadas nem removidas; a edição de endereço cria/localiza outra linha e troca apenas a FK, preservando o vínculo anterior com terceiros.
- **Autoria histórica:** snapshots em `eventos_sistema.autor_snapshot` e vínculos `id_usuario_atualizacao`/`id_usuario_decisao`/`id_usuario_autorizacao` preservam quem realizou cada operação mesmo após renomear ou inativar o funcionário; ausência de evento/legado permanece desconhecida e não é reatribuída.
- **Backup/restauração:** como sessões estão em `sessao` (003), o backup do schema deve incluir essa tabela. Nenhuma rotina de limpeza automática de endereços, eventos, OS ou sessões é executada por este projeto sem decisão específica.

## Validação recente (17/12/2026, MySQL 8.0.46, bases descartáveis)

- `001` isolado: 26 regras atendidas, 3 falhas esperadas que motivaram a revisão `002` (`codigo_os` anulável e view de execução incluindo rascunho), 3 limites registrados.
- `001` + `002` + `003`: **29/29 regras atendidas, 0 falhas, 3 limites registrados**; base descartável removida ao final. Detalhes em `RESULTADOS_TESTES_POS_CORRECOES.txt`.
