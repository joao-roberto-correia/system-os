# System OS V1.14.1 | Relatório de homologação do frontend

**Resultado: 38 de 38 verificações aprovadas. Seis de seis arquivos automatizados passaram. Não foram encontrados novos defeitos nem registradas falhas de JavaScript nas sessões executadas.**

## C19: valores no histórico de funcionários

As duas abas passaram. **Ordens de Serviço** mostrou todos os registros vinculados; **Últimos Atendimentos** mostrou apenas os finalizados. A matriz foi conferida com clientes PF e PJ, em bases independentes. Nos casos modernos, as OS foram criadas pela interface; o legado sem dados financeiros veio da base demonstrativa da V1.8, preservado na mesma origem até a versão testada.

| Cenário | Valor | Rótulo no histórico | Últimos Atendimentos |
| --- | ---: | --- | --- |
| Sem orçamento | — | Sem orçamento | Não: OS não finalizada |
| Pendente | R$ 123,79 | Orçado | Não: OS não finalizada |
| Aprovado | R$ 123,79 | Aprovado | Não: OS não finalizada |
| Reprovado pendente | R$ 123,79 | Orçamento reprovado | Não: OS não finalizada |
| Finalizada aprovada | R$ 123,79 | Executado | Sim |
| Finalizada com acréscimo | R$ 137,06 | Executado | Sim |
| Finalizada reprovada | R$ 0,00 | Encerrada sem reparo | Sim |
| Cortesia | R$ 0,00 | Cortesia | Sim |
| Rascunho | R$ 123,79 | Aprovado | Não: OS não finalizada |
| Legado sem dados financeiros | — | Valor executado indisponível | Sim |

Nos históricos do cliente e na aba geral do funcionário, as duas páginas mostraram cinco e quatro OS; os links abriram o detalhamento correto. No rascunho, o histórico continuou exibindo R$ 123,79 do orçamento aprovado, não os R$ 137,06 que ainda estavam em edição. Nos encerramentos com acréscimo, o valor executado foi R$ 137,06; o orçamento original continuou em R$ 123,79.

## C20: autoria das atualizações

O perfil e o evento correspondente passaram a identificar o mesmo autor ao cadastrar e editar clientes: Administrador OS ou Técnico OS, conforme a conta demonstrativa. Ao editar como Padrão um cliente antes atualizado pelo Administrador, o perfil passou a indicar o autor do novo salvamento. Cadastros e edições de funcionários pelo Administrador também vieram com data e autor compatíveis com o evento. O Padrão pôde consultar o perfil, mas não editar funcionários. A recarga preservou a atribuição. Nos registros legados sem data e sem autor, a interface exibiu traço e não acrescentou autoria. A correção não reatribui registros históricos.

## Regressão, impressão e atualização

- Aprovação e reprovação até o encerramento, rascunho e preservação do orçamento original conferidos.
- Criei os dados de migração na V1.14 e troquei para a V1.14.1 na mesma URL, origem e perfil do Chromium. A base permaneceu idêntica, inclusive após recarregar: **5 clientes, 12 funcionários, 26 OS e 7 eventos**; o rascunho retomou textos e R$ 125,00.
- Testei quatro tamanhos de desktop (1440 × 1024, 1440 × 900, 1366 × 768 e 1024 × 768) e dois de celular emulado (390 × 844 e 360 × 800). A listagem geral não apresentou rolagem horizontal interna nem ações cortadas nos tamanhos desktop.
- Os PDFs de diagnóstico, orçamento pendente, aprovação, reprovação e OS extensa ficaram em A4, com 1, 1, 2, 2 e 5 páginas. Conferi os dados financeiros, os limites da página e a restauração das seções após gerar o PDF. Os 26 itens do cenário extenso constam tanto no orçamento quanto na execução.

## Problemas e limites

Nenhum problema encontrado no escopo desta rodada. **P023 e P024 estão fora do escopo por decisão do responsável**, não foram contados como bloqueios nem são critérios de aprovação. Este relatório cobre a aplicação demonstrativa no Chromium, não uma integração de servidor.

## Evidências

- `Checklist_38_itens.csv`: resultado por verificação.
- `Matriz_C19_C18.csv` e `Autoria_C20.csv`: valores, rótulos, autores e horários.
- `Testes_automatizados.txt` e `Resultados_navegador.txt`: resultados técnicos.
- `Capturas/`: históricos e perfis, eventos, regressão e migração. A numeração final identifica a sequência de rolagem quando a tela não coube em uma captura.
- `PDFs/`: cinco arquivos de impressão.

Usei apenas dados fictícios e cópias de teste. Os dois pacotes originais foram preservados.
