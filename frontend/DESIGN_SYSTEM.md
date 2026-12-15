# System OS — Design System V1.11
Referência: wireframes originais e paleta aprovada. A camada design-system.css é carregada após os estilos existentes. Refatoração integral reservada à V1.13.

## Fundamentos
Inter (Google Fonts quando disponível), Segoe UI/Arial como fallback. Fundo #F2F4F7, superfície branca, menu #111827, ação #193887, texto #1E293B, auxiliar #64748B, borda #DBE3EF. Títulos de página 22px, seção 20px, subtítulo 16px, corpo 14px, rótulos 13px, indicadores 12px. Autenticação mantém escala própria. Cards 10px de raio, botões 9px, espaçamento base 16px.

## Indicadores (fundo / texto)
- Prioridade baixa #DFF2E7 / #08783F; média #D9EFF8 / #176987; alta #FFDADA / #B91C1C.
- Aberta #FFF0BD / #855500; Em andamento #E5EAF6 / #193887; Finalizada #DCE6FA / #315A99.
- Diagnóstico #D9E7FF / #0049D6; Orçamento #EDD9FF / #7030D0; Finalização #FFDFC8 / #A83D00; Concluída #D1F3E4 / #08783F. Abertura neutra azul. Textos de três etapas ligeiramente escurecidos para contraste.
- Decisão pendente amarela, aprovada verde, reprovada vermelha. Reprovação não é etapa. Texto sempre presente.

## Componentes
Primário azul, secundário branco, destrutivo vermelho suave, desabilitado com opacidade. Foco visível. Ícones SVG existentes; dimensões específicas de contexto preservadas. Tabelas com alinhamento vertical, números tabulares e rolagem. Progresso com conexões, etapa atual e concluídas distintas. Checkbox nativo com accent-color e rótulo alinhado. Resumo financeiro distingue orçamento aprovado e execução, mantendo IDs usados pelo cálculo. Notificação única herdada da V1.10.

## Limites
Não modifica dados, permissões, fluxo, SQL ou cálculos. Responsividade completa e impressão serão revistas na V1.12. Contraste e aparência devem ser confirmados no navegador. Não há autenticação real.

## V1.11.1 — tabelas editáveis
Orçamento e finalização usam distribuição fixa das seis colunas e largura mínima específica de 620 px, preservando a rolagem em telas estreitas. As demais tabelas mantêm seus padrões.
