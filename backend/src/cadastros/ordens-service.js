import { errors } from '../errors.js';
import { withTransaction } from '../db.js';
import { assertActorAtivo, assertIfMatch, dbDateTimeToIso, eventActor, makeEtag } from './common.js';
import { EVENTO, registrarEvento, ultimoEventoId } from './eventos.js';

const ETAPAS = { Diagnostico: 1, Orcamento: 2, Finalizacao: 3, Concluida: 4 };
const PRIORIDADES = { Baixa: 'Baixa', Media: 'Média', Alta: 'Alta' };

async function carregarEstadoOs(conn, id) {
  const [osRows] = await conn.query(
    `SELECT o.*, c.nome AS cliente_nome, f.nome AS responsavel_nome, f.status AS responsavel_status
       FROM ordem_servico o
       JOIN cliente c ON c.id_cliente = o.id_cliente
       JOIN funcionario f ON f.id_funcionario = o.id_funcionario
      WHERE o.id_os = ?`,
    [id],
  );
  if (!osRows[0]) throw errors.naoEncontrado();
  const [equip] = await conn.query('SELECT * FROM equipamento WHERE id_os = ?', [id]);
  const [diag] = await conn.query('SELECT * FROM diagnostico WHERE id_os = ?', [id]);
  const [orc] = await conn.query('SELECT * FROM orcamento WHERE id_os = ?', [id]);
  const itensOrc = orc[0]
    ? (await conn.query('SELECT * FROM item_orcamento WHERE id_orcamento = ? ORDER BY id_item', [orc[0].id_orcamento]))[0]
    : [];
  const [fin] = await conn.query('SELECT * FROM finalizacao WHERE id_os = ?', [id]);
  const itensFin = fin[0]
    ? (await conn.query('SELECT * FROM item_finalizacao WHERE id_finalizacao = ? ORDER BY id_item', [fin[0].id_finalizacao]))[0]
    : [];
  const eventoId = await ultimoEventoId(conn, 'id_os', id);
  return {
    os: osRows[0], equipamento: equip[0] || null, diagnostico: diag[0] || null,
    orcamento: orc[0] || null, itensOrcamento: itensOrc,
    finalizacao: fin[0] || null, itensFinalizacao: itensFin, eventoId,
  };
}

function etagEstado(estado) {
  return makeEtag([
    'os', estado.os.id_os, estado.os.id_cliente, estado.os.id_funcionario,
    estado.os.data_abertura, estado.os.titulo, estado.os.descricao_problema,
    estado.os.observacoes, estado.os.prioridade, estado.os.etapa_atual, estado.os.status,
    estado.os.arquivado_em, estado.os.codigo_os, estado.os.ultima_atualizacao,
    estado.equipamento, estado.diagnostico, estado.orcamento, estado.itensOrcamento,
    estado.finalizacao, estado.itensFinalizacao, estado.eventoId,
  ]);
}

function dtoOs(estado) {
  const row = estado.os;
  return {
    id: Number(row.id_os),
    codigo: row.codigo_os,
    titulo: row.titulo,
    descricaoProblema: row.descricao_problema,
    observacoes: row.observacoes,
    prioridade: PRIORIDADES[row.prioridade] || row.prioridade,
    etapa: ETAPAS[row.etapa_atual],
    status: row.status,
    dataAbertura: dbDateTimeToIso(row.data_abertura),
    arquivada: row.arquivado_em !== null,
    arquivadaEm: dbDateTimeToIso(row.arquivado_em),
    cliente: { id: Number(row.id_cliente), nome: row.cliente_nome },
    responsavel: {
      id: Number(row.id_funcionario), nome: row.responsavel_nome, status: row.responsavel_status,
    },
  };
}

function validarReatribuicao(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw errors.requisicaoInvalida('O corpo deve ser um objeto JSON.');
  }
  const campos = [];
  for (const chave of Object.keys(body)) {
    if (chave !== 'responsavelId') {
      campos.push({ campo: chave, codigo: 'CAMPO_NAO_PERMITIDO', mensagem: 'Campo não permitido.' });
    }
  }
  if (!Number.isSafeInteger(body.responsavelId) || body.responsavelId < 1) {
    campos.push({ campo: 'responsavelId', codigo: 'TIPO_INVALIDO', mensagem: 'Informe um funcionário ativo.' });
  }
  if (campos.length) throw errors.validacao('Reatribuição inválida.', campos);
  return body.responsavelId;
}

export function createOrdensService({ pool }) {
  async function detalhe(auth, id) {
    const estado = await carregarEstadoOs(pool, id);
    return { ordem: dtoOs(estado), etag: etagEstado(estado) };
  }

  async function reatribuir(auth, id, body, ifMatch) {
    const novoResponsavelId = validarReatribuicao(body);
    return withTransaction(pool, async (conn) => {
      const [inicial] = await conn.query(
        'SELECT id_funcionario FROM ordem_servico WHERE id_os = ?', [id],
      );
      if (!inicial[0]) throw errors.naoEncontrado();
      const ids = [...new Set([Number(inicial[0].id_funcionario), novoResponsavelId])]
        .sort((a, b) => a - b);
      const marks = ids.map(() => '?').join(',');
      const [funcionarios] = await conn.query(
        `SELECT id_funcionario, nome, status FROM funcionario
          WHERE id_funcionario IN (${marks}) ORDER BY id_funcionario FOR UPDATE`,
        ids,
      );
      const porId = new Map(funcionarios.map((row) => [Number(row.id_funcionario), row]));
      const [osRows] = await conn.query(
        'SELECT id_os, id_funcionario, etapa_atual, status, arquivado_em FROM ordem_servico WHERE id_os = ? FOR UPDATE',
        [id],
      );
      if (!osRows[0]) throw errors.naoEncontrado();
      const os = osRows[0];
      if (!porId.has(Number(os.id_funcionario))) {
        throw errors.conflito('CONFLITO_DE_ESTADO', 'O responsável da OS mudou durante a operação.');
      }
      const estado = await carregarEstadoOs(conn, id);
      assertIfMatch(ifMatch, etagEstado(estado));
      await assertActorAtivo(conn, auth);

      if (os.etapa_atual === 'Concluida' || os.status === 'Finalizada' || os.arquivado_em !== null) {
        throw errors.conflito('OS_ENCERRADA', 'OS encerrada não pode ser reatribuída.');
      }
      const atual = porId.get(Number(os.id_funcionario));
      const destino = porId.get(novoResponsavelId);
      if (atual.status !== 'Inativo') {
        throw errors.conflito('CONFLITO_DE_ESTADO', 'A reatribuição só se aplica a responsável inativo.');
      }
      if (!destino || destino.status !== 'Ativo' || novoResponsavelId === Number(os.id_funcionario)) {
        throw errors.validacao('Destino inválido.', [{
          campo: 'responsavelId',
          codigo: 'FORMATO_INVALIDO',
          mensagem: 'Escolha outro funcionário ativo.',
        }]);
      }

      await conn.query(
        'UPDATE ordem_servico SET id_funcionario = ? WHERE id_os = ?',
        [novoResponsavelId, id],
      );
      const ator = eventActor(auth);
      await registrarEvento(conn, {
        idUsuario: ator.idUsuario, idOs: id, snapshot: ator.snapshot,
        tipo: EVENTO.OS_RESPONSAVEL,
        descricao: `Responsável alterado de ${atual.nome} para ${destino.nome}.`,
      });
      const novoEstado = await carregarEstadoOs(conn, id);
      return { ordem: dtoOs(novoEstado), etag: etagEstado(novoEstado) };
    });
  }

  return { detalhe, reatribuir };
}
