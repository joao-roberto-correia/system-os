# Análise do SQL V3.0 frente ao front-end V2.0

Arquivo analisado: `database/001_System_OS_Banco_V3_0_Workbench.sql`.  
Método: leitura estática, confronto com `frontend/js/storage.js`, `clientes.js`, `funcionarios.js`, `ordens.js`, `orcamentos.js`, `finalizacao.js`, com as regras do `CLAUDE.md` e com os relatórios de homologação. **Nenhuma instrução SQL foi executada e nenhum arquivo do banco ou do front-end foi alterado.**

Limitações: não há cópia do SQL V2.1 no repositório para comparação; o candidato V3.0 só será validado no MySQL 8.0.46 no Bloco 1. Onde a regra depende de sessão, permissão ou autorização, a conclusão é sobre o que a API precisa garantir, não sobre uma falha de sintaxe ou de execução.

## 1. Resumo

O modelo relacional cobre as entidades do front-end com normalização adequada: pessoa, endereço compartilhado, OS, equipamento, diagnóstico, orçamento, itens, finalização, itens executados, conta e eventos. Os tipos monetários e os limites de itens correspondem aos cálculos do front-end. As maiores diferenças não são de coluna faltante, mas de **representação e de garantia**:

- a interface usa “Abertura” como posição transitória e “Arquivada” como status; o banco persiste quatro etapas e representa arquivamento por data;
- o banco não garante sozinho a ordem do fluxo, a imutabilidade do cliente/responsável, a invalidação da autorização adicional nem a serialização das corridas;
- as views financeiras transformam ausência em zero e a view de execução inclui rascunho;
- autoria com nome da época depende de eventos e snapshots, que precisam ser gravados pela API.

Nenhuma correção de SQL é proposta como aplicada. As que dependem de decisão estão separadas no fim.

## 2. Correspondência de entidades e campos

### 2.1 Cliente e endereço

| Front-end (`storage.js` / `clientes.js`) | SQL | Observação |
|---|---|---|
| `id` | `cliente.id_cliente` | Inteiro. |
| `tipo` “Pessoa Física”/“Pessoa Jurídica” | `tipo_cliente` `PF`/`PJ` | Conversão de vocabulário. |
| `doc` formatado | `cpf` ou `cnpj` | Separar por tipo e remover máscara. O front-end valida dígitos verificadores (`clientes.js:13`); o SQL só valida formato e exclusividade (`SQL:90-99`). A API deve repetir a validação completa. |
| `fantasia`, `inscricao`, `municipal` | `nome_fantasia`, `inscricao_estadual`, `inscricao_municipal` | Campos PJ. `chk_cliente_pf` exige que fiquem nulos em PF (`SQL:90-94`). |
| `nascimento` | `data_nascimento` | `DATE`; PJ exige nulo (`SQL:98`). |
| `telefone`, `telefone2`, `email` | `telefone_principal`, `telefone_adicional`, `email` | SQL aceita 10–15 dígitos (`SQL:100-103`); o front-end aceita 10 ou 11 (`clientes.js:15`). A API deve aplicar a regra mais restrita da interface. |
| campos de endereço | `endereco.cep`, `logradouro`, `numero`, `complemento`, `bairro`, `cidade`, `uf` | Endereço é entidade compartilhada e imutável, não colunas do cliente. |
| `status`, `obs` | `status`, `observacoes` | `Ativo`/`Inativo`. |
| `cadastro`, `atualizacao`, `atualizadoPor` | `data_cadastro`, `ultima_atualizacao`, `id_usuario_atualizacao` + eventos | Não há nome do autor na linha. O nome exibido deve vir do snapshot do evento; ver seção 5. |

Não há campo SQL para o id do endereço no front-end, e ele não deve ser exposto como escolha do cliente. `endereco.ultima_atualizacao ... ON UPDATE` (`SQL:55`) é inócuo na prática porque a trigger bloqueia qualquer `UPDATE` (`SQL:463-466`), mas é enganoso em uma tabela declarada imutável.

O comentário `SQL:42-44` orienta o backend a excluir endereço sem referências. Isso não é limpeza automática, mas contraria a orientação de não apagar endereços e não deve virar rotina. A FK padrão já impede excluir endereço referenciado; não há trigger de exclusão para os não referenciados.

### 2.2 Funcionário e conta

| Front-end (`funcionarios.js`) | SQL | Observação |
|---|---|---|
| `id`, `nome`, `doc`, `nascimento` | `funcionario.id_funcionario`, `nome`, `cpf`/`cnpj`, `data_nascimento` | O front-end tem um único `doc` e aceita CPF ou CNPJ (`funcionarios.js:13`); o SQL exige exatamente um dos dois (`SQL:132-135`). A API deve decidir a coluna pelo tipo do documento recebido, não pelo tamanho apenas. |
| `cargo`, `nivel` | `cargo.nome_cargo`, `nivel_acesso.nome_nivel` | O nível é derivado do cargo (`funcionarios.js:2`). O SQL não impede qualquer combinação cargo/nível (`SQL:27-36`). A API deve impor Técnico/Atendente → Padrão e Administrador → Administrador. |
| `login`, `status` | `usuario.login`, `funcionario.status` | `usuario` é único por funcionário (`SQL:153`) e o login é único (`SQL:152`). Conta inativa não deve autenticar; o SQL não tem status próprio em `usuario`. |
| senha | `usuario.senha_hash`, `deve_trocar_senha` | Não há senha no front-end desde a V2.0; o formulário diz que será definida na integração (`funcionarios.js:11`). Hash nunca retorna na API. |
| `telefone`, `telefone2`, `email` | `telefone_principal`, `telefone_adicional`, `email` | A regra diz telefone de funcionário opcional e o SQL permite nulo (`SQL:116`); o formulário ainda o marca obrigatório (`funcionarios.js:11`). Divergência de UI, não do SQL. |
| endereço | `id_endereco` | Mesma regra de endereço imutável. |
| `atualizadoPor`, `atualizacao` | `id_usuario_atualizacao` + eventos | Mesma lacuna de nome/autoria do cliente. |

O SQL não cria automaticamente a conta, não preenche autoria e não impede funcionário inativo de ter login válido; são obrigações transacionais da API. Não há seed de administrador real nem estrutura de sessão ou recuperação de senha, que serão decididas no Bloco 2.

### 2.3 Ordem de serviço e equipamento

| Front-end | SQL | Observação |
|---|---|---|
| `id`, `ano`, `OS-AAAA-NNN` derivado | `id_os`, `data_abertura`, `codigo_os` | O código agora deve vir do servidor. `codigo_os` é anulável e só tem unicidade (`SQL:176`), permitindo vários nulos e sem formato; a API precisa gerar e garantir o código. |
| `cliente`, `funcionario` | `id_cliente`, `id_funcionario` | Um cliente e um responsável. `trg_os_bu` não impede trocá-los antes de Concluída; a regra “não alterar pela edição inicial” é da API. |
| `titulo`, `problema`, `obs` | `titulo`, `descricao_problema`, `observacoes` | Mesmos limites do formulário. |
| `prioridade` “Média” | `prioridade` `Media` | Conversão de acento. |
| `etapa` 1–4; 0 exibido como Abertura | `etapa_atual` `Diagnostico`/`Orcamento`/`Finalizacao`/`Concluida` | O banco não persiste Abertura. A OS nasce em Diagnóstico (`SQL:172-173`, `SQL:335-337`). O front-end usa etapa 0 em `ordens.js:5,9,12` e `ux.js:7`. |
| `status` até `Arquivada` | `status` `Aberta`/`Em andamento`/`Finalizada` + `arquivado_em` | Não existe status Arquivada no banco. A interface o trata como status em `ordens.js:3,9,16` e `ux.js:7`; o adaptador deve derivá-lo de `arquivado_em`. |
| `aprovado`, `solucao` | derivados de `orcamento` e `finalizacao` | Não são colunas da OS; não devem ser aceitos como verdade independente. |
| `tipo`, `marca`, `modelo`, `serie`, `conservacao` | `equipamento.tipo_equipamento`, `marca`, `modelo`, `numero_serie`, `estado_conservacao` | Um equipamento por OS por `UNIQUE (id_os)` (`SQL:197`). Marca/modelo/série opcionais; tipo e conservação obrigatórios, coerente com o formulário. |
| `secao` (“Seção de Loja (demonstrativo)”) | — | Campo sem coluna e marcado como demonstrativo (`ordens.js:12`). Não deve ser incluído no contrato nem no schema sem decisão de produto. |

### 2.4 Diagnóstico, orçamento e finalização

| Front-end | SQL | Observação |
|---|---|---|
| `diagnostico`, `solucao_proposta`, datas | `diagnostico.descricao`, `solucao_proposta`, `data_diagnostico`, `ultima_atualizacao` | Diagnóstico único por OS (`SQL:210`). A API deve avançar a OS para Orçamento na primeira gravação; não há trigger para isso. |
| `orcamento.status`, `itens`, `observacoes`, datas | `orcamento.status`, `item_orcamento`, `observacoes`, datas | Um orçamento por OS (`SQL:226`). `data_criacao` e `ultima_atualizacao` são automáticas; decisão exige data e usuário (`SQL:231-235`). |
| item `tipo` “Serviço”/“Peça” | `tipo_item` `Servico`/`Peca` | Conversão de acento. |
| item `desc`, `q`, `centavos` | `descricao`, `quantidade`, `valor_unitario` | `valor_unitario` é `DECIMAL(10,2)` (`SQL:244`). O JSON deve transportar centavos inteiros; converter sem passar por ponto flutuante. |
| subtotal calculado | `subtotal` gerado | `ROUND(quantidade × valor, 2)` no orçamento (`SQL:245`) e multiplicação direta na execução (`SQL:279`). Os limites SQL (`SQL:249`, `SQL:281`) correspondem aos de `budgetItemValid` (`orcamentos.js:7`). |
| `finalizacao.estado` “Concluída” | `estado` `Concluida` | Conversão de acento. O resultado é obrigatório desde o rascunho e precisa ser compatível com a decisão (`SQL:467-472`). |
| `solucao`, `consideracoes`, `justificativa` | `solucao_aplicada`, `consideracoes`, `justificativa_acrescimo` | `solucao` é obrigatória só no encerramento aprovado; considerações no reprovado (`SQL:481-482`). |
| `autorizado`, `data_autorizacao`, autor da autorização | `data_autorizacao`, `id_usuario_autorizacao` | Não há booleano; presença dos dois campos representa confirmação. Nome do autor precisa vir de evento. |
| `atualizado`, `autor`, `funcionario_id` | `ultima_atualizacao`, `id_usuario_atualizacao` + eventos | A linha guarda só o último usuário, sem snapshot. |
| `data_finalizacao` | `data_finalizacao` | Obrigatória quando `Concluida` (`SQL:270`). A API deve preenchê-la na mesma atualização. |

A autorização adicional tem apenas data e usuário. Não há indicação de quais itens/justificativa ela confirma, nem revisão. A trigger verifica somente a presença da autorização quando o total supera o orçamento no momento de concluir (`SQL:483`). Se os itens ou a justificativa forem alterados depois de autorizar e os campos de autorização permanecerem preenchidos, o banco aceita a autorização antiga. A invalidação precisa ser feita pela API, comparando os dados efetivos e limpando os campos na mesma transação; ver seção 5.

### 2.5 Eventos e autoria

`eventos_sistema` guarda usuário, vínculos com OS/cliente/funcionário, `autor_snapshot`, tipo, descrição e data (`SQL:287-306`), e impede alteração e exclusão (`SQL:505-515`). É suficiente para C20 **se** a API gravar um evento em toda criação/alteração e usar o snapshot na exibição. O banco não preenche `autor_snapshot`, não garante evento por operação e aceita `id_usuario` nulo, o que é adequado para legado desconhecido.

Não há snapshot de nome em `orcamento`, `finalizacao` ou nas colunas de auditoria das pessoas. Portanto “Registrada por”, “autor” e “atualizado por” não podem ser reconstruídos pelo nome atual do funcionário; devem vir do evento correspondente. Se o evento não existir, a API devolve autoria desconhecida (`null`), não o nome de hoje.

## 3. O que o banco já garante e o que falta

| Regra | No SQL | Lacuna / responsabilidade |
|---|---|---|
| OS não exclui | trigger `SQL:351-355` | Garantido. |
| OS nasce em Diagnóstico | trigger `SQL:332-338` | Garantido. |
| OS concluída só arquiva | trigger `SQL:340-349` | Garantido para atualização da OS; arquivamento não registra autor no banco. |
| Concluir exige finalização concluída | trigger `SQL:346-347` | Garantido. |
| Avanço/retrocesso de etapa | `chk_os_fluxo` só combina etapa/status (`SQL:177-178`) | Não impede, por exemplo, Orçamento → Diagnóstico, ou Diagnóstico → Finalização com status Aberta. Só a API impede. |
| Cliente e responsável imutáveis na edição inicial | — | Só a API. |
| Diagnóstico bloqueado depois da decisão | `SQL:394`, `SQL:404` | Garantido. Não há bloqueio por etapa nem avanço automático da OS. |
| Orçamento decidido imutável | `SQL:420-422`; itens `SQL:441-460` | Garantido para updates/exclusões do orçamento e itens. Exclusão de orçamento ainda pendente é permitida (`SQL:433-439`). |
| Reprovação exige motivo | `SQL:426` | Garantido. |
| Decisão exige item | `SQL:427-430` | Garantido, mas não exige diagnóstico, etapa Orçamento nem OS ainda pendente de decisão além do status do próprio orçamento. |
| Decisão atualiza etapa/status | trigger `SQL:357-360` | Garantido, mas atualiza para Finalização sem conferir a etapa anterior. |
| Rascunho compatível com a decisão | `SQL:467-472` | Garantido. Itens executados só em rascunho aprovado (`SQL:492-503`). |
| Encerramento aprovado exige solução; reprovado exige considerações e zero itens | `SQL:481-482` | Garantido. |
| Acréscimo exige justificativa e autorização | `SQL:483` | Só confere presença no encerramento; não confirma que a autorização corresponde aos itens atuais. |
| Endereço imutável | trigger `SQL:463-466` | Garantido. Não há proteção contra exclusão de endereço sem vínculo. |
| Eventos imutáveis | `SQL:505-515` | Garantido. Criação de evento e autoria são responsabilidade da API. |
| OS e eventos preservados | FKs sem cascata e triggers | Exclusão de cliente/funcionário fica restrita por vínculos; a API deve preferir desativação. |

Nenhuma trigger usa `SELECT ... FOR UPDATE`. As verificações de procedimentos e triggers rodam na transação da operação, mas não ordenam a aquisição de bloqueios entre transações. Sem bloqueio explícito da OS e do agregado filho, duas sessões ainda podem ler estados compatíveis antes de a outra confirmar. O desenho de bloqueio está no plano; deve ser testado com duas conexões no Bloco 1.

## 4. Achados

Severidade considera o risco de a integração confiar no banco ou interpretar o dado errado. “API” indica que a correção pode ser feita sem alterar o schema; “SQL + API” indica que se recomenda avaliar uma garantia adicional no banco após aprovação.

| ID | Gravidade | Achado | Evidência | Encaminhamento |
|---|---|---|---|---|
| S01 | Alta | Mudança de etapa e transições de negócio não são monotônicas no banco; uma OS pode ir de Orçamento a Diagnóstico ou saltar para Finalização por atualização direta aceita pelo `CHECK`. | `SQL:177-178`, `SQL:340-349` | API bloqueia e valida a máquina de estados; avaliar triggers de transição no Bloco 1. |
| S02 | Alta | Orçamento pode ser criado e decidido sem diagnóstico e fora da etapa Orçamento; a trigger de decisão avança a OS para Finalização em qualquer etapa editável. | `SQL:408-415`, `SQL:417-431`, `SQL:357-360` | API confere etapa, diagnóstico e bloqueio; SQL + API para restringir no banco. |
| S03 | Alta | Autorização adicional não registra a versão dos itens/justificativa e não é invalidada pela trigger quando eles mudam. | `SQL:261-262`, `SQL:483`; `finalizacao.js:7-10` | API compara os dados efetivos, limpa a autorização em mudança e rejeita conclusão sem autorização vigente. SQL + API se a equipe quiser garantia no banco. |
| S04 | Alta | Verificações de decisão, itens e encerramento não têm bloqueio explícito; há janelas de corrida entre transações. | `SQL:357-360`, `SQL:441-460`, `SQL:473-489` | Aplicar o protocolo de `SELECT ... FOR UPDATE` do plano e testar duas conexões. |
| S05 | Alta | `vw_execucao_totais` não filtra estado e soma rascunhos como execução final. | `SQL:577`; regra em `CLAUDE.md` | Não usar a view como valor final; consultar finalização concluída. Avaliar corrigir a view no Bloco 1. |
| S06 | Alta | `vw_orcamento_totais` devolve zero mesmo sem itens; o consumidor pode confundir ausência com cortesia. | `SQL:568-575`; `CLAUDE.md` C18/C19 | API testa existência de orçamento e itens antes da soma; não expõe total zero de view vazia como cortesia. |
| S07 | Alta | Código da OS é anulável, sem formato e sem geração no banco. Vários nulos são aceitos pela unicidade. | `SQL:176` | Servidor gera no momento da criação, em transação, e testa colisão. Avaliar `NOT NULL` no Bloco 1. |
| S08 | Média | “Abertura” não é etapa persistida; o front-end a exibe como etapa 0, oferece filtro e barra de progresso que termina em Finalização, sem marcador de Concluída. | `SQL:172-173`; `ordens.js:5,9,12`; `views.js:8`; `ux.js:7` | Tratar Abertura como estado transitório da tela; contrato usa 1–4. Ajuste de interface no Bloco 5. |
| S09 | Média | “Arquivada” não é status SQL; é derivado de `arquivado_em`. | `SQL:174-175`; `ordens.js:3,9,16`; `ux.js:7` | API devolve `status` válido e `arquivada`/`arquivadaEm`; adaptador deriva o rótulo. |
| S10 | Média | Campo `secao` da OS não existe no schema e é demonstrativo. | `ordens.js:12` | Omitir do contrato e remover/ocultar na integração; não criar coluna sem decisão. |
| S11 | Média | Autoria com nome da época não é armazenada nas linhas de pessoa, orçamento, diagnóstico e finalização; só eventos permitem snapshot. Não há garantia de evento por operação. | `SQL:158-159`, `SQL:214`, `SQL:223`, `SQL:263`, `SQL:287-306` | API grava evento e snapshot em toda mutação; leitura usa o evento. Legado sem evento retorna desconhecido. |
| S12 | Média | Triggers não serializam nem garantem que o autor da decisão/finalização seja o usuário da sessão; `id_usuario` pode vir de qualquer chamada SQL válida. | `SQL:223-235`, `SQL:262-270` | API preenche somente a partir da sessão; autorização de endpoint. |
| S13 | Média | Cargo e nível não têm vínculo obrigatório no banco; qualquer cargo pode apontar para qualquer nível. | `SQL:27-36`, `SQL:120`; `funcionarios.js:2` | API impõe o mapa; avaliar constraint/trigger se necessário. |
| S14 | Média | Validação SQL de documentos é só formato; telefone aceita 10–15 enquanto o front-end aceita 10–11 e valida dígitos de CPF/CNPJ. | `SQL:90-104`, `SQL:132-140`; `clientes.js:13,15`; `funcionarios.js:13` | API valida formato, dígitos verificadores, tamanho e exclusividade por tipo. Não confiar apenas no `CHECK`. |
| S15 | Baixa | Views de cliente e funcionário não trazem inscrições PJ, nascimento, observações, datas e autoria necessárias à tela. | `SQL:546-566` | Não usar as views como DTO; consultar tabelas ou ampliar view com aprovação. |
| S16 | Baixa | Orçamento pendente pode ser excluído e item pode ser movido entre orçamentos pendentes. O front-end não oferece essas operações. | `SQL:433-439`, `SQL:447-453` | Não expor exclusão/movimentação; API substitui itens dentro do orçamento bloqueado. |
| S17 | Baixa | `ultima_atualizacao` de endereço tem `ON UPDATE`, mas a linha é imutável; comentário do schema sugere excluir endereço sem referência. | `SQL:42-44`, `SQL:55`, `SQL:463-466` | Manter endereço sem alteração; remover a orientação de exclusão da documentação do schema em revisão futura. |
| S18 | Baixa | `DATETIME` não guarda fuso e os defaults usam o relógio da sessão do banco; o front-end usa instantes ISO com fuso. | `SQL:54-55`, `SQL:81-82`, `SQL:167`; `clientes.js:15` | API fixa UTC na conexão e converte na borda; testar virada de dia no Bloco 1. |
| S19 | Informativa | Não há seed de administrador real, armazenamento de sessão nem recuperação de senha. | `SQL:532-541` | Decisão do Bloco 2; não usar as credenciais demonstrativas. |
| S20 | Informativa | O schema não é idempotente na reexecução: cria banco com `IF NOT EXISTS`, mas tabelas sem `IF NOT EXISTS`/`DROP`. | `SQL:5-7` e início das tabelas | Executar sempre em base descartável vazia; registrar no roteiro do Bloco 1. |
| S21 | Informativa | Os dados iniciais não têm transação e as views só refletem o que existir; não há problema para a carga inicial, mas falha no meio deixa estado parcial. | `SQL:522-541` | Validar a carga em base nova no Bloco 1. |

## 5. C18/C19 e visões: o que não pode ser lido como valor

`vw_orcamento_totais` usa `COALESCE(SUM(...),0)` (`SQL:570-572`) e `vw_execucao_totais` repete a soma com `COALESCE` sobre todas as finalizações (`SQL:577`). Zero produzido por ausência de linhas não é cortesia nem orçamento zerado. A existência precisa ser verificada primeiro:

1. verificar se existe orçamento para a OS;
2. verificar se os itens são válidos e somar em centavos;
3. verificar se existe finalização **concluída** para compor execução;
4. só então classificar zero como cortesia, encerramento sem reparo ou valor indisponível.

A regra homologada em `clientes.js:49-61` já diferencia `null` de zero: sem orçamento e execução indisponível devolvem `amount: null` e travessão; orçamento reprovado aberto mostra o valor orçado; encerramento reprovado devolve zero; orçamento aprovado zerado e execução zerada recebem “Cortesia”; rascunho não entra porque o estado da OS ainda não é Finalizada. O contrato da API reproduz essa tabela, sem consultar as views como fonte de presença.

## 6. Decisões necessárias antes do Bloco 1

1. **Garantias no banco.** A equipe aceita que ordem do fluxo, diagnóstico antes do orçamento, imutabilidade de cliente/responsável e invalidação de autorização sejam garantidas pela API com testes de concorrência, ou autoriza propor triggers/colunas adicionais? Recomendação: manter a API responsável e avaliar, após os testes, apenas as garantias que reduzam risco real; nenhuma alteração de schema sem aprovação.
2. **Código da OS.** Confirmar formato exibido e se `codigo_os` passará a `NOT NULL` com formato validado. Recomendação: servidor gera e nunca aceita do corpo; formato preserva a leitura atual.
3. **Arquivamento.** Definir quem arquiva e se a interface terá a ação. O banco só tem a data; o endpoint precisa de permissão e evento.
4. **Autoria.** Confirmar que toda escrita de cadastro/OS gera evento com snapshot e que legado sem evento aparece como desconhecido. Recomendação: sim, sem preencher retroativamente.
5. **Abertura e “secao”.** Confirmar que Abertura não será persistida e que `secao` demonstrativa sai do fluxo integrado.
6. **Exclusão de cadastros.** Confirmar substituição das ações “Excluir” por desativação. O banco preserva vínculos, mas a API não deve oferecer exclusão física.
7. **Fuso e recuperação de senha.** Fixar UTC na persistência e manter recuperação fora até haver mecanismo seguro de envio e token.

Esses pontos não alteram o SQL agora. Eles determinam o que o Bloco 1 deve testar e o que o contrato já pode afirmar sem depender de comportamento ainda não verificado no MySQL.
