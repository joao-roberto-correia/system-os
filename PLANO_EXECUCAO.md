# Plano de execução — integração da API

Status: proposta para aprovação da equipe.  
Referência: front-end V2.0 homologado como demonstração e SQL V3.0 candidato, ainda não executado no MySQL.  
Documentos de apoio deste bloco: [análise do SQL](ANALISE_SQL_V3_0.md), [auditoria da interface](AUDITORIA_UI_BLOCO_0.md) e [contrato da API](backend/CONTRACT_API.md).

## 1. Regras que valem em todos os blocos

O produto continua sendo o V2.0 homologado. A integração substitui a persistência local por operações de servidor sem trocar framework de front-end, banco, identidade visual, nomenclatura, regras, permissões ou escopo sem autorização expressa. A V2.0 local permanece disponível como referência até a homologação da integração.

| Tema | Regra obrigatória |
|---|---|
| Interface | Preservar layout, densidade, cores, textos e as exceções já aceitas (C13 a C17). Não uniformizar as cores das etapas. |
| Dinheiro | Centavos inteiros no JavaScript e no JSON; `DECIMAL` no MySQL. Proibido calcular dinheiro com ponto flutuante. Respeitar `budgetItemValid` e `Number.isSafeInteger`: quantidade 1–99.999.999; valor unitário até 99.999.999,99; subtotal até 9.999.999.999,99. |
| Identidade | Usuário e funcionário vêm da sessão, nunca do corpo. O cliente não envia autoria, perfil, responsável de auditoria nem estado que só o servidor define. |
| Contas | Uma conta por funcionário, criada e controlada pelo Administrador. Senha somente com hash robusto; `senha_hash` nunca sai do banco. |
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

### Bloco 1 — validar o SQL em base descartável

**Pré-condição:** achados e correções aprovados.

**Atividade:** executar o SQL V3.0 em MySQL 8.0.46 descartável, criado do zero, sem dados reais e sem reutilizar banco de desenvolvimento. A base de trabalho não é produção. Testar:

- criação e recriação do schema, nomes, `CHECK`, unicidades, FKs, `ON UPDATE` e triggers;
- cada transição de OS, diagnóstico, orçamento, decisão, rascunho, autorização, conclusão e arquivamento pelo caminho da API e por SQL direto, para conhecer o que o banco aceita além das regras;
- limites exatos de quantidade, valor, subtotal, texto e motivo, inclusive os valores máximos;
- duas conexões concorrentes: decisão simultânea, mudança de itens durante a decisão, duas conclusões, item durante o encerramento, edição após arquivamento e criação simultânea de código de OS;
- endereço: tentativa de `UPDATE`, troca de FK, endereço compartilhado, exclusão bloqueada por vínculo e igualdade com complemento nulo;
- views financeiras: orçamento sem itens, finalização em rascunho, reprovação encerrada e execução ausente;
- restauração de backup em instância limpa e comparação dos dados.

**Correções:** cada lacuna que exigir mudança de SQL será proposta separadamente, com efeito, teste e reversão, e só aplicada depois de autorização. A API continuará validando as mesmas regras mesmo quando o banco passar a garantir parte delas.

**Saída:** relatório de execução com versão do servidor, comandos, resultados reais, falhas encontradas, patch aprovado e limitações. SQL aprovado para integração não significa publicado.

**Reversão:** descartar a instância de teste. Nenhum dado de aplicação é migrado.

### Bloco 2 — estrutura da API, sessão e autorização

**Pré-condição:** SQL do Bloco 1 aceito e escolha registrada de tecnologia, biblioteca de hash, armazenamento de sessão e implantação. Node/Express/mysql2 continuam sugestões até essa decisão.

**Atividade:** estrutura mínima por ambiente, pool de conexões com usuário de banco de privilégio mínimo, configuração sem segredo em arquivo versionado, validação, envelope de erro, identificador de requisição e logs sem dados sensíveis. Implementar login real, logout, sessão, troca de senha, cookie, CSRF e limitação de tentativas. O usuário sai da conta pelo vínculo `usuario -> funcionario`; funcionário inativo não entra.

**Testes obrigatórios:** credencial inválida com resposta genérica; sessão expirada e revogada; CSRF ausente; acesso direto a recurso alheio; Padrão tentando criar ou editar funcionário; injeção em filtros; senha nunca presente em resposta ou log; conta inativa; troca de senha revogando sessões conforme decisão.

**Saída:** nenhuma operação protegida pode ser executada sem sessão e permissão válidas. Rotas de negócio podem ainda não existir.

**Reversão:** desligar o serviço e remover segredos do ambiente de teste; não afeta a V2.0 local.

**Decisão em aberto:** recuperação de senha fica fora até existir definição de envio e token de uso único. A tela demonstrativa atual não será ligada a um mecanismo improvisado.

### Bloco 3 — clientes, funcionários e endereços

**Atividade:** implementar cadastros conforme o contrato. No mesmo agregado entram endereço, conta de funcionário, autoria e evento. Endereço equivalente é procurado com comparação nula-segura de todos os campos; se não existir, é inserido; a pessoa editada recebe a nova FK. Nunca há `UPDATE` nem exclusão automática de endereço. Não há rota para escolher endereço por id.

Criar funcionário e conta é uma transação (Administrador apenas). Alterar dados não troca login nem senha; redefinição de senha é ação administrativa separada. Cargo determina nível: Técnico e Atendente são Padrão; Administrador exige nível Administrador. Desativar pessoa preserva OS, eventos e endereço. A opção “Excluir” da interface será substituída por desativação na integração, sem exclusão física.

**Testes:** documento e login duplicados, inclusive em concorrência; CPF/CNPJ inválido; PF/PJ com campos exclusivos; troca de endereço preservando o antigo para outro cliente; complemento nulo; endereço compartilhado; edição concorrente; desativação com OS; autoria de criação e alteração após renomear o funcionário; legado sem autoria.

**Saída:** C20 comprovada por evento e API; histórico e vínculos preservados.

**Reversão:** funcionalidade desligada por configuração, mantendo dados de teste isolados.

### Bloco 4 — ordens de serviço e finalização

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

**Saída:** todas as transições válidas funcionam e nenhuma proibida é aceita, com evidência de banco e API.

**Reversão:** recurso desligado sem apagar OS ou eventos de teste; banco descartável é preservado apenas como evidência até o aceite.

### Bloco 5 — adaptação do front-end e homologação integrada

**Pré-condição:** blocos anteriores aceitos e contrato estável.

**Atividade:** substituir gradualmente `dataStore` por um adaptador assíncrono, mantendo a V2.0 local como modo de referência. Cada tela trata carregamento, erro, validação por campo, sessão expirada, conflito 409/412 e tentativa novamente. Não há importação automática de `localStorage` nem alteração da chave `system-os`. A interface deixa de calcular regras que passam a ser do servidor, mas preserva a apresentação homologada. Ajustes de nomenclatura só ocorrem após aprovação dos achados do Bloco 0.

**Homologação:** duas contas reais em navegadores distintos; permissões; concorrência; recuperação de sessão; bloqueio após encerrar; C18/C19 incluindo zero, `null` e rascunho; C20; filtros e paginação; impressão e responsividade contra a referência homologada; backup e restauração; teste de restauração com integridade de eventos, endereços e OS. Suítes do front-end e verificação de sintaxe devem passar quando houver alteração de front-end. Evidências de navegador, API e banco ficam juntas.

**Saída:** aceite formal da equipe com limitações conhecidas. Publicação não faz parte automática deste bloco.

**Reversão:** desligar o adaptador de API e voltar ao modo local preservado, sem migrar nem apagar a base local. Dados criados no servidor permanecem no servidor para exportação/restauração; não são copiados para o navegador.

## 4. Portões e evidências

Um bloco não começa com decisão apenas proposta. Cada encerramento entrega: mudança revisável, checklist, testes executados com resultado real, limitações, riscos e instrução de reversão. Falha não corrigida aparece no relatório; teste estático não é apresentado como integração validada. Nenhuma migração, exclusão, limpeza, publicação ou operação em produção ocorre sem autorização específica.

A documentação de cada bloco atualiza `CHANGELOG.md`, o inventário em `BACKLOG.md` e as decisões que alterarem o contrato. Os números de versão do SQL e do front-end continuam independentes.
