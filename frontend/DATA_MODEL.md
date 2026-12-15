# Dados do front-end
A chave localStorage system-os contém JSON com clientes, funcionarios, os e eventos. A sessão de demonstração usa sessionStorage auth. Clientes possuem id, nome, doc, tipo e contatos/endereço; PJ usa fantasia, inscricao e municipal. OS referencia cliente e funcionario por id, possui etapa numérica, status, prioridade, abertura, diagnóstico, orçamento e finalização. Orçamento e execução possuem itens com tipo, desc, q e centavos (inteiros); subtotal = q × centavos. A finalização preserva o orçamento original. Não é uma representação relacional completa do MySQL. Nenhuma migração foi introduzida.

## Consolidação V2.0
Código funcional idêntico à V1.14.1. Homologação relatada: 38/38 verificações, seis suítes aprovadas. C19 reutiliza a regra financeira C18; C20 registra a identidade demonstrativa da sessão em clientes e funcionários, sem reatribuir legados. As limitações de servidor e persistência permanecem. Observações de versões anteriores acima são históricas.
