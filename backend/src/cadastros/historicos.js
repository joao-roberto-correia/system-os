import { dbDateTimeToIso, pageResult, parsePagination } from './common.js';
import { carregarResumosFinanceiros } from './financeiro.js';

const ETAPAS = { Diagnostico: 1, Orcamento: 2, Finalizacao: 3, Concluida: 4 };
const PRIORIDADES = { Baixa: 'Baixa', Media: 'Média', Alta: 'Alta' };

function resumoOrdem(row) {
  return {
    id: Number(row.id_os),
    codigo: row.codigo_os,
    titulo: row.titulo,
    prioridade: PRIORIDADES[row.prioridade] || row.prioridade,
    etapa: ETAPAS[row.etapa_atual],
    status: row.status,
    dataAbertura: dbDateTimeToIso(row.data_abertura),
    arquivada: row.arquivado_em !== null,
    arquivadaEm: dbDateTimeToIso(row.arquivado_em),
    cliente: { id: Number(row.id_cliente), nome: row.cliente_nome },
    responsavel: { id: Number(row.id_funcionario), nome: row.responsavel_nome },
  };
}

export async function obterHistoricoOs(conn, { coluna, pessoaId, query, finalizadas }) {
  const colunasPermitidas = new Set(['o.id_cliente', 'o.id_funcionario']);
  if (!colunasPermitidas.has(coluna)) throw new Error('Coluna de histórico inválida');
  const { pagina, porPagina, offset } = parsePagination(query);
  let filtroFinalizadas = '';
  if (finalizadas === true) filtroFinalizadas = " AND o.status = 'Finalizada'";
  const where = `${coluna} = ?${filtroFinalizadas}`;
  const [totalRows] = await conn.query(
    `SELECT COUNT(*) AS total FROM ordem_servico o WHERE ${where}`, [pessoaId],
  );
  const [rows] = await conn.query(
    `SELECT o.id_os, o.codigo_os, o.titulo, o.prioridade, o.etapa_atual, o.status,
            o.data_abertura, o.arquivado_em, o.id_cliente, o.id_funcionario,
            c.nome AS cliente_nome, f.nome AS responsavel_nome
       FROM ordem_servico o
       JOIN cliente c ON c.id_cliente = o.id_cliente
       JOIN funcionario f ON f.id_funcionario = o.id_funcionario
      WHERE ${where}
      ORDER BY o.data_abertura DESC, o.id_os DESC
      LIMIT ? OFFSET ?`,
    [pessoaId, porPagina, offset],
  );
  const resumos = await carregarResumosFinanceiros(conn, rows.map((row) => row.id_os));
  const itens = rows.map((row) => ({
    ordem: resumoOrdem(row),
    resumoFinanceiro: resumos.get(Number(row.id_os)),
  }));
  return pageResult(itens, Number(totalRows[0].total), pagina, porPagina);
}
