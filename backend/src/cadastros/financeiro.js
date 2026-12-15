const LIMITE_QUANTIDADE = 99_999_999n;
const LIMITE_UNITARIO = 9_999_999_999n;
const LIMITE_SUBTOTAL = 999_999_999_999n;

export function decimalParaCentavos(valor) {
  const texto = String(valor);
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(texto);
  if (!match) return null;
  const fracao = (match[2] || '').padEnd(2, '0');
  return BigInt(match[1]) * 100n + BigInt(fracao);
}

export function somaItensValidos(itens) {
  if (!Array.isArray(itens) || itens.length === 0) return null;
  const centavos = [];
  let total = 0n;
  for (const item of itens) {
    const tipo = item.tipo_item;
    const descricao = typeof item.descricao === 'string' ? item.descricao.trim() : '';
    const quantidade = Number(item.quantidade);
    const unitario = decimalParaCentavos(item.valor_unitario);
    if (!['Servico', 'Peca'].includes(tipo) || descricao.length < 1 || descricao.length > 500
      || !Number.isInteger(quantidade) || quantidade < 1 || BigInt(quantidade) > LIMITE_QUANTIDADE
      || unitario === null || unitario < 0n || unitario > LIMITE_UNITARIO) {
      return null;
    }
    const subtotal = BigInt(quantidade) * unitario;
    if (subtotal > LIMITE_SUBTOTAL) return null;
    total += subtotal;
    if (total > LIMITE_SUBTOTAL || total > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    centavos.push(Number(subtotal));
  }
  return Number(total);
}

export function classificarFinancas(ordem, orcamento, itensOrcamento, finalizacao, itensExecucao) {
  const finalizada = ordem.status === 'Finalizada';
  if (finalizada && orcamento?.status === 'Reprovado') {
    return { situacao: 'encerrada_sem_reparo', rotulo: 'Encerrada sem reparo', valorCentavos: 0 };
  }
  if (finalizada) {
    if (orcamento?.status === 'Aprovado' && finalizacao?.estado === 'Concluida') {
      const soma = somaItensValidos(itensExecucao);
      if (soma !== null) {
        if (soma > 0) return { situacao: 'executado', rotulo: 'Executado', valorCentavos: soma };
        return { situacao: 'cortesia', rotulo: 'Cortesia', valorCentavos: 0 };
      }
    }
    return { situacao: 'valor_executado_indisponivel', rotulo: 'Valor executado indisponível', valorCentavos: null };
  }
  if (!orcamento) return { situacao: 'sem_orcamento', rotulo: 'Sem orçamento', valorCentavos: null };
  const soma = somaItensValidos(itensOrcamento);
  if (soma === null) return { situacao: 'valor_indisponivel', rotulo: 'Valor indisponível', valorCentavos: null };
  if (orcamento.status === 'Reprovado') {
    return { situacao: 'orcamento_reprovado', rotulo: 'Orçamento reprovado', valorCentavos: soma };
  }
  if (orcamento.status === 'Pendente' || orcamento.status === 'Aprovado') {
    if (soma === 0) return { situacao: 'cortesia', rotulo: 'Cortesia', valorCentavos: 0 };
    if (orcamento.status === 'Pendente') return { situacao: 'orcado', rotulo: 'Orçado', valorCentavos: soma };
    return { situacao: 'aprovado', rotulo: 'Aprovado', valorCentavos: soma };
  }
  return { situacao: 'valor_indisponivel', rotulo: 'Valor indisponível', valorCentavos: null };
}

export async function carregarResumosFinanceiros(conn, osIds) {
  const ids = [...new Set(osIds.map(Number))];
  const resultado = new Map();
  if (ids.length === 0) return resultado;
  const marks = ids.map(() => '?').join(',');
  const [ordens] = await conn.query(
    `SELECT id_os, status FROM ordem_servico WHERE id_os IN (${marks})`, ids,
  );
  const [orcamentos] = await conn.query(
    `SELECT id_orcamento, id_os, status FROM orcamento WHERE id_os IN (${marks})`, ids,
  );
  const [itensOrc] = await conn.query(
    `SELECT i.id_orcamento, i.tipo_item, i.descricao, i.quantidade, i.valor_unitario
       FROM item_orcamento i JOIN orcamento o ON o.id_orcamento = i.id_orcamento
      WHERE o.id_os IN (${marks}) ORDER BY i.id_item`, ids,
  );
  const [finalizacoes] = await conn.query(
    `SELECT id_finalizacao, id_os, estado FROM finalizacao WHERE id_os IN (${marks})`, ids,
  );
  const [itensExec] = await conn.query(
    `SELECT i.id_finalizacao, i.tipo_item, i.descricao, i.quantidade, i.valor_unitario
       FROM item_finalizacao i JOIN finalizacao f ON f.id_finalizacao = i.id_finalizacao
      WHERE f.id_os IN (${marks}) ORDER BY i.id_item`, ids,
  );

  const orcPorOs = new Map(orcamentos.map((row) => [Number(row.id_os), row]));
  const itensOrcPorOrc = new Map();
  for (const item of itensOrc) {
    const id = Number(item.id_orcamento);
    if (!itensOrcPorOrc.has(id)) itensOrcPorOrc.set(id, []);
    itensOrcPorOrc.get(id).push(item);
  }
  const finPorOs = new Map(finalizacoes.map((row) => [Number(row.id_os), row]));
  const itensExecPorFin = new Map();
  for (const item of itensExec) {
    const id = Number(item.id_finalizacao);
    if (!itensExecPorFin.has(id)) itensExecPorFin.set(id, []);
    itensExecPorFin.get(id).push(item);
  }

  for (const ordem of ordens) {
    const id = Number(ordem.id_os);
    const orcamento = orcPorOs.get(id) || null;
    const finalizacao = finPorOs.get(id) || null;
    resultado.set(id, classificarFinancas(
      ordem,
      orcamento,
      orcamento ? itensOrcPorOrc.get(Number(orcamento.id_orcamento)) || [] : [],
      finalizacao,
      finalizacao ? itensExecPorFin.get(Number(finalizacao.id_finalizacao)) || [] : [],
    ));
  }
  return resultado;
}
