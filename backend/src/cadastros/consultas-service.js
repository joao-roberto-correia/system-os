import { errors } from '../errors.js';
import { filtroEventosVisiveis } from './eventos.js';
import { dbDateTimeToIso, pageResult, parsePagination } from './common.js';
import { carregarResumosFinanceiros } from './financeiro.js';
import { dtoResumoOs } from './ordens-service.js';

function inteiroQuery(valor, campo) {
  if (valor === undefined || valor === '') return null;
  if (!/^\d+$/.test(String(valor))) throw errors.requisicaoInvalida(`${campo} inválido.`);
  const n = Number(valor);
  if (!Number.isSafeInteger(n) || n < 1) throw errors.requisicaoInvalida(`${campo} inválido.`);
  return n;
}

function dataQuery(valor, campo, fimDoDia = false) {
  if (valor === undefined || valor === '') return null;
  let data;
  if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    const [a, m, d] = valor.split('-').map(Number);
    data = new Date(Date.UTC(a, m - 1, d, fimDoDia ? 23 : 0, fimDoDia ? 59 : 0, fimDoDia ? 59 : 0, fimDoDia ? 999 : 0));
  } else {
    data = new Date(valor);
  }
  if (Number.isNaN(data.getTime())) throw errors.requisicaoInvalida(`${campo} inválido.`);
  return data;
}

function dtoEvento(row) {
  let autor = null;
  if (row.id_usuario !== null) {
    autor = { usuarioId: Number(row.id_usuario), nome: row.autor_snapshot ?? null };
  } else if (row.autor_snapshot) {
    autor = { usuarioId: null, nome: row.autor_snapshot };
  }
  return {
    id: Number(row.id_evento),
    dataHora: dbDateTimeToIso(row.data_hora),
    tipoEvento: row.tipo_evento,
    descricao: row.descricao,
    autor,
    ordemServicoId: row.id_os === null ? null : Number(row.id_os),
    clienteId: row.id_cliente === null ? null : Number(row.id_cliente),
    funcionarioId: row.id_funcionario === null ? null : Number(row.id_funcionario),
  };
}

export function createConsultasService({ pool }) {
  async function listarEventos(auth, query) {
    const { pagina, porPagina, offset } = parsePagination(query);
    const visibilidade = filtroEventosVisiveis(auth);
    const condicoes = [visibilidade.sql];
    const params = [...visibilidade.params];
    if (query.tipoEvento !== undefined && query.tipoEvento !== '') {
      if (typeof query.tipoEvento !== 'string' || query.tipoEvento.length > 80) {
        throw errors.requisicaoInvalida('tipoEvento inválido.');
      }
      condicoes.push('tipo_evento = ?');
      params.push(query.tipoEvento);
    }
    const osId = inteiroQuery(query.ordemServicoId, 'ordemServicoId');
    if (osId) { condicoes.push('id_os = ?'); params.push(osId); }
    const clienteId = inteiroQuery(query.clienteId, 'clienteId');
    if (clienteId) { condicoes.push('id_cliente = ?'); params.push(clienteId); }
    const funcionarioId = inteiroQuery(query.funcionarioId, 'funcionarioId');
    if (funcionarioId) { condicoes.push('id_funcionario = ?'); params.push(funcionarioId); }
    const de = dataQuery(query.de, 'de');
    if (de) { condicoes.push('data_hora >= ?'); params.push(de); }
    const ate = dataQuery(query.ate, 'ate', true);
    if (ate) { condicoes.push('data_hora <= ?'); params.push(ate); }
    const where = condicoes.join(' AND ');
    const [totalRows] = await pool.query(
      `SELECT COUNT(*) AS total FROM eventos_sistema WHERE ${where}`, params,
    );
    const [rows] = await pool.query(
      `SELECT * FROM eventos_sistema
        WHERE ${where}
        ORDER BY data_hora DESC, id_evento DESC
        LIMIT ? OFFSET ?`,
      [...params, porPagina, offset],
    );
    return pageResult(rows.map(dtoEvento), Number(totalRows[0].total), pagina, porPagina);
  }

  async function resumoPainel(auth) {
    const [contagemRows] = await pool.query(
      'SELECT status, COUNT(*) AS total FROM ordem_servico GROUP BY status',
    );
    const contagens = { abertas: 0, emAndamento: 0, finalizadas: 0 };
    for (const row of contagemRows) {
      if (row.status === 'Aberta') contagens.abertas = Number(row.total);
      else if (row.status === 'Em andamento') contagens.emAndamento = Number(row.total);
      else if (row.status === 'Finalizada') contagens.finalizadas = Number(row.total);
    }
    const [ultimas] = await pool.query(
      `SELECT o.*, c.nome AS cliente_nome, f.nome AS responsavel_nome, f.status AS responsavel_status
         FROM ordem_servico o
         JOIN cliente c ON c.id_cliente = o.id_cliente
         JOIN funcionario f ON f.id_funcionario = o.id_funcionario
        WHERE o.status <> 'Finalizada'
        ORDER BY o.data_abertura DESC, o.id_os DESC
        LIMIT 4`,
    );
    const resumos = await carregarResumosFinanceiros(pool, ultimas.map((row) => row.id_os));
    return {
      contagens,
      ultimasAbertas: ultimas.map((row) => ({
        ...dtoResumoOs(row),
        resumoFinanceiro: resumos.get(Number(row.id_os)),
      })),
    };
  }

  return { listarEventos, resumoPainel };
}
