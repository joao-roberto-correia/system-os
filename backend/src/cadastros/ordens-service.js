import { AppError, errors } from '../errors.js';
import { withTransaction } from '../db.js';
import {
  assertActorAtivo, assertIfMatch, dbDateTimeToIso, eventActor, likeContains, makeEtag,
  pageResult, parsePagination,
} from './common.js';
import {
  EVENTO, autorDoUltimoEventoOs, filtroEventosVisiveis, registrarEvento, ultimoEventoId,
} from './eventos.js';
import {
  carregarResumosFinanceiros, decimalParaCentavos, somaItensValidos,
} from './financeiro.js';
import {
  validateAutorizacao, validateCorpoVazio, validateDadosIniciais, validateDecisao,
  validateDiagnostico, validateFinalizacaoWrite, validateOrcamentoWrite, validateOsCreate,
} from './os-validators.js';

const ETAPAS = { Diagnostico: 1, Orcamento: 2, Finalizacao: 3, Concluida: 4 };
const ETAPAS_REVERSO = { 1: 'Diagnostico', 2: 'Orcamento', 3: 'Finalizacao', 4: 'Concluida' };
const PRIORIDADES = { Baixa: 'Baixa', Media: 'Média', Alta: 'Alta' };
const PRIORIDADES_BANCO = new Map([['Baixa', 'Baixa'], ['Média', 'Media'], ['Alta', 'Alta']]);
const TIPOS_DTO = { Servico: 'Serviço', Peca: 'Peça' };

function cents(value) {
  const n = decimalParaCentavos(value);
  return n === null ? null : Number(n);
}

function itemDto(row) {
  return {
    id: Number(row.id_item),
    tipo: TIPOS_DTO[row.tipo_item] || row.tipo_item,
    descricao: row.descricao,
    quantidade: Number(row.quantidade),
    valorUnitarioCentavos: cents(row.valor_unitario),
    subtotalCentavos: cents(row.subtotal),
  };
}

function dtoEquipamento(row) {
  if (!row) return null;
  return {
    tipo: row.tipo_equipamento,
    marca: row.marca,
    modelo: row.modelo,
    serie: row.numero_serie,
    conservacao: row.estado_conservacao,
  };
}

export function dtoResumoOs(row) {
  return {
    id: Number(row.id_os),
    codigo: row.codigo_os,
    dataAbertura: dbDateTimeToIso(row.data_abertura),
    cliente: { id: Number(row.id_cliente), nome: row.cliente_nome },
    responsavel: {
      id: Number(row.id_funcionario), nome: row.responsavel_nome,
      ...(row.responsavel_status ? { status: row.responsavel_status } : {}),
    },
    titulo: row.titulo,
    prioridade: PRIORIDADES[row.prioridade] || row.prioridade,
    status: row.status,
    etapa: ETAPAS[row.etapa_atual],
    arquivada: row.arquivado_em !== null,
    arquivadaEm: dbDateTimeToIso(row.arquivado_em),
  };
}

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
    os: osRows[0],
    equipamento: equip[0] || null,
    diagnostico: diag[0] || null,
    orcamento: orc[0] || null,
    itensOrcamento: itensOrc,
    finalizacao: fin[0] || null,
    itensFinalizacao: itensFin,
    eventoId,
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

async function bloquearOs(conn, id) {
  const [rows] = await conn.query('SELECT id_os FROM ordem_servico WHERE id_os = ? FOR UPDATE', [id]);
  if (!rows[0]) throw errors.naoEncontrado();
}

function assertPodeEditar(auth, os) {
  if (!auth.isAdmin && Number(auth.usuario.funcionarioId) !== Number(os.id_funcionario)) {
    throw errors.semPermissao();
  }
}

function osEncerrada(os) {
  return os.etapa_atual === 'Concluida' || os.status === 'Finalizada' || os.arquivado_em !== null;
}

function assertNaoEncerrada(os) {
  if (osEncerrada(os)) throw errors.conflito('OS_ENCERRADA', 'OS encerrada é somente leitura.');
}

function permissoes(auth, estado) {
  const os = estado.os;
  const editavel = !osEncerrada(os);
  const pode = auth.isAdmin || Number(auth.usuario.funcionarioId) === Number(os.id_funcionario);
  const orcamentoPendenteOuAusente = !estado.orcamento || estado.orcamento.status === 'Pendente';
  const somaOrc = estado.orcamento ? somaItensValidos(estado.itensOrcamento) : null;
  return {
    editarDados: editavel && pode,
    salvarDiagnostico: editavel && pode && (
      (os.etapa_atual === 'Diagnostico' && !estado.diagnostico)
      || (os.etapa_atual === 'Orcamento' && orcamentoPendenteOuAusente)
    ),
    salvarOrcamento: editavel && pode && os.etapa_atual === 'Orcamento'
      && Boolean(estado.diagnostico) && orcamentoPendenteOuAusente,
    decidirOrcamento: editavel && pode && os.etapa_atual === 'Orcamento'
      && Boolean(estado.diagnostico) && estado.orcamento?.status === 'Pendente' && somaOrc !== null,
    salvarFinalizacao: editavel && pode && os.etapa_atual === 'Finalizacao'
      && Boolean(estado.orcamento) && estado.orcamento.status !== 'Pendente'
      && (!estado.finalizacao || estado.finalizacao.estado === 'Rascunho'),
    arquivar: auth.isAdmin && os.etapa_atual === 'Concluida' && os.status === 'Finalizada'
      && os.arquivado_em === null,
  };
}

async function autoresOs(conn, id) {
  return {
    diagnostico: await autorDoUltimoEventoOs(conn, id, [EVENTO.OS_DIAGNOSTICO]),
    decisao: await autorDoUltimoEventoOs(conn, id, [EVENTO.OS_DECISAO]),
    autorizacao: await autorDoUltimoEventoOs(conn, id, [EVENTO.OS_AUTORIZACAO]),
    finalizacao: await autorDoUltimoEventoOs(conn, id, [
      EVENTO.OS_FINALIZACAO_RASCUNHO, EVENTO.OS_AUTORIZACAO, EVENTO.OS_CONCLUIDA,
    ]),
  };
}

function dtoDiagnostico(row, autor) {
  if (!row) return null;
  return {
    id: Number(row.id_diagnostico),
    descricao: row.descricao,
    solucaoProposta: row.solucao_proposta,
    dataDiagnostico: dbDateTimeToIso(row.data_diagnostico),
    atualizadoEm: dbDateTimeToIso(row.ultima_atualizacao),
    atualizadoPor: autor,
  };
}

function dtoOrcamento(row, itens, autorDecisao) {
  if (!row) return null;
  return {
    id: Number(row.id_orcamento),
    status: row.status,
    observacoes: row.observacoes,
    dataCriacao: dbDateTimeToIso(row.data_criacao),
    itens: itens.map(itemDto),
    motivoReprovacao: row.motivo_reprovacao,
    dataDecisao: dbDateTimeToIso(row.data_decisao),
    registradaPor: row.status !== 'Pendente' ? autorDecisao : null,
    atualizadoEm: dbDateTimeToIso(row.ultima_atualizacao),
  };
}

function dtoFinalizacao(row, itens, autores) {
  if (!row) return null;
  const confirmada = row.data_autorizacao !== null && row.id_usuario_autorizacao !== null;
  return {
    id: Number(row.id_finalizacao),
    estado: row.estado === 'Concluida' ? 'Concluída' : row.estado,
    resultado: row.resultado,
    itens: itens.map(itemDto),
    solucaoAplicada: row.solucao_aplicada,
    consideracoes: row.consideracoes,
    justificativaAcrescimo: row.justificativa_acrescimo,
    autorizacaoAdicional: confirmada ? {
      confirmada: true,
      data: dbDateTimeToIso(row.data_autorizacao),
      registradaPor: autores.autorizacao,
    } : null,
    dataFinalizacao: dbDateTimeToIso(row.data_finalizacao),
    atualizadoEm: dbDateTimeToIso(row.ultima_atualizacao),
    atualizadoPor: autores.finalizacao,
  };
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

async function eventosRecentes(conn, idOs, auth, limite = 20) {
  const visibilidade = filtroEventosVisiveis(auth);
  const [rows] = await conn.query(
    `SELECT * FROM eventos_sistema WHERE id_os = ? AND ${visibilidade.sql}
      ORDER BY data_hora DESC, id_evento DESC LIMIT ?`,
    [idOs, ...visibilidade.params, limite],
  );
  return rows.map(dtoEvento);
}

async function dtoDetalhe(conn, estado, auth) {
  const row = estado.os;
  const id = Number(row.id_os);
  const autores = await autoresOs(conn, id);
  const resumos = await carregarResumosFinanceiros(conn, [id]);
  const resumo = dtoResumoOs(row);
  return {
    ...resumo,
    responsavel: resumo.responsavel,
    problema: row.descricao_problema,
    descricaoProblema: row.descricao_problema,
    observacoes: row.observacoes,
    equipamento: dtoEquipamento(estado.equipamento),
    diagnostico: dtoDiagnostico(estado.diagnostico, autores.diagnostico),
    orcamento: dtoOrcamento(estado.orcamento, estado.itensOrcamento, autores.decisao),
    finalizacao: dtoFinalizacao(estado.finalizacao, estado.itensFinalizacao, autores),
    resumoFinanceiro: resumos.get(id),
    permissoes: permissoes(auth, estado),
    eventos: await eventosRecentes(conn, id, auth),
  };
}

function eventoAtor(auth) {
  return eventActor(auth);
}

async function registrarEventoOs(conn, auth, idOs, tipo, descricao, agora) {
  const ator = eventoAtor(auth);
  await registrarEvento(conn, {
    idUsuario: ator.idUsuario, idOs, snapshot: ator.snapshot, tipo, descricao, dataHora: agora,
  });
}

async function bloquearFuncionarios(conn, ids) {
  const unicos = [...new Set(ids.map(Number))].sort((a, b) => a - b);
  const marks = unicos.map(() => '?').join(',');
  const [rows] = await conn.query(
    `SELECT id_funcionario, nome, status FROM funcionario
      WHERE id_funcionario IN (${marks}) ORDER BY id_funcionario FOR UPDATE`,
    unicos,
  );
  return new Map(rows.map((r) => [Number(r.id_funcionario), r]));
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

function queryInteiro(valor, campo) {
  if (valor === undefined || valor === '') return null;
  if (!/^\d+$/.test(String(valor))) throw errors.requisicaoInvalida(`${campo} inválido.`);
  const n = Number(valor);
  if (!Number.isSafeInteger(n) || n < 1) throw errors.requisicaoInvalida(`${campo} inválido.`);
  return n;
}

function somaValida(itens) {
  return somaItensValidos(itens);
}

function assinaturaItens(itensDto) {
  return JSON.stringify(itensDto
    .map((i) => [i.tipo_item, i.descricao.trim(), Number(i.quantidade), Number(decimalParaCentavos(i.valor_unitario))])
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
}

function assinaturaItensDb(rows) {
  return JSON.stringify(rows
    .map((i) => [i.tipo_item, String(i.descricao).trim(), Number(i.quantidade), Number(decimalParaCentavos(i.valor_unitario))])
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
}

export function createOrdensService({ pool, clock = () => new Date() }) {
  const now = () => {
    const v = clock();
    return v instanceof Date ? v : new Date(v);
  };

  async function listar(auth, query) {
    const { pagina, porPagina, offset } = parsePagination(query);
    const condicoes = ['1=1'];
    const params = [];
    const busca = typeof query.busca === 'string' ? query.busca.trim() : '';
    if (busca) {
      const padrao = likeContains(busca);
      condicoes.push('(o.codigo_os LIKE ? OR o.titulo LIKE ? OR c.nome LIKE ?)');
      params.push(padrao, padrao, padrao);
    }
    if (query.status !== undefined && query.status !== '') {
      if (!['Aberta', 'Em andamento', 'Finalizada'].includes(query.status)) {
        throw errors.requisicaoInvalida('status inválido.');
      }
      condicoes.push('o.status = ?');
      params.push(query.status);
    }
    if (query.etapa !== undefined && query.etapa !== '') {
      const etapa = ETAPAS_REVERSO[String(query.etapa)];
      if (!etapa) throw errors.requisicaoInvalida('etapa inválida.');
      condicoes.push('o.etapa_atual = ?');
      params.push(etapa);
    }
    if (query.prioridade !== undefined && query.prioridade !== '') {
      const prioridade = PRIORIDADES_BANCO.get(query.prioridade);
      if (!prioridade) throw errors.requisicaoInvalida('prioridade inválida.');
      condicoes.push('o.prioridade = ?');
      params.push(prioridade);
    }
    if (query.arquivada !== undefined && query.arquivada !== '') {
      if (!['true', 'false'].includes(query.arquivada)) throw errors.requisicaoInvalida('arquivada inválido.');
      condicoes.push(query.arquivada === 'true' ? 'o.arquivado_em IS NOT NULL' : 'o.arquivado_em IS NULL');
    }
    const clienteId = queryInteiro(query.clienteId, 'clienteId');
    if (clienteId) { condicoes.push('o.id_cliente = ?'); params.push(clienteId); }
    const funcionarioId = queryInteiro(query.funcionarioId, 'funcionarioId');
    if (funcionarioId) { condicoes.push('o.id_funcionario = ?'); params.push(funcionarioId); }
    const de = dataQuery(query.abertaDe, 'abertaDe');
    if (de) { condicoes.push('o.data_abertura >= ?'); params.push(de); }
    const ate = dataQuery(query.abertaAte, 'abertaAte', true);
    if (ate) { condicoes.push('o.data_abertura <= ?'); params.push(ate); }
    let ordem = 'o.data_abertura DESC, o.id_os DESC';
    if (query.ordenar === 'antigas') ordem = 'o.data_abertura ASC, o.id_os ASC';
    else if (query.ordenar === 'prioridade') ordem = "FIELD(o.prioridade, 'Alta', 'Media', 'Baixa'), o.data_abertura DESC, o.id_os DESC";
    else if (query.ordenar !== undefined && query.ordenar !== '' && query.ordenar !== 'recentes') {
      throw errors.requisicaoInvalida('ordenar inválido.');
    }
    const where = condicoes.join(' AND ');
    const [totalRows] = await pool.query(
      `SELECT COUNT(*) AS total FROM ordem_servico o JOIN cliente c ON c.id_cliente = o.id_cliente WHERE ${where}`,
      params,
    );
    const [rows] = await pool.query(
      `SELECT o.*, c.nome AS cliente_nome, f.nome AS responsavel_nome
         FROM ordem_servico o
         JOIN cliente c ON c.id_cliente = o.id_cliente
         JOIN funcionario f ON f.id_funcionario = o.id_funcionario
        WHERE ${where}
        ORDER BY ${ordem}
        LIMIT ? OFFSET ?`,
      [...params, porPagina, offset],
    );
    const resumos = await carregarResumosFinanceiros(pool, rows.map((r) => r.id_os));
    const itens = rows.map((row) => ({
      ...dtoResumoOs(row),
      resumoFinanceiro: resumos.get(Number(row.id_os)),
    }));
    return pageResult(itens, Number(totalRows[0].total), pagina, porPagina);
  }

  async function detalhe(auth, id) {
    const estado = await carregarEstadoOs(pool, id);
    const ordem = await dtoDetalhe(pool, estado, auth);
    return { ordem, etag: etagEstado(estado) };
  }

  async function criar(auth, body) {
    const input = validateOsCreate(body);
    let ultimoErro = null;
    for (let tentativa = 0; tentativa < 6; tentativa += 1) {
      try {
        return await withTransaction(pool, async (conn) => {
          const [clientes] = await conn.query(
            'SELECT id_cliente, status FROM cliente WHERE id_cliente = ? FOR UPDATE',
            [input.clienteId],
          );
          if (!clientes[0] || clientes[0].status !== 'Ativo') {
            throw errors.validacao('Cliente inválido.', [{
              campo: 'clienteId', codigo: 'FORMATO_INVALIDO', mensagem: 'Selecione um cliente ativo.',
            }]);
          }
          const responsavelId = input.responsavelId || auth.usuario.funcionarioId;
          const funcionarios = await bloquearFuncionarios(conn, [auth.usuario.funcionarioId, responsavelId]);
          const ator = funcionarios.get(Number(auth.usuario.funcionarioId));
          if (!ator || ator.status !== 'Ativo') throw errors.contaInativa();
          const responsavel = funcionarios.get(Number(responsavelId));
          if (!responsavel || responsavel.status !== 'Ativo') {
            throw errors.validacao('Responsável inválido.', [{
              campo: 'responsavelId', codigo: 'FORMATO_INVALIDO', mensagem: 'Selecione um funcionário ativo.',
            }]);
          }
          const agora = now();
          const ano = agora.getUTCFullYear();
          const prefixo = `OS-${ano}-`;
          const [maxRows] = await conn.query(
            `SELECT COALESCE(MAX(CAST(SUBSTRING(codigo_os, ?) AS UNSIGNED)), 0) AS maior
               FROM ordem_servico WHERE codigo_os LIKE ?`,
            [prefixo.length + 1, `${prefixo}%`],
          );
          const proximo = Number(maxRows[0].maior) + 1;
          const codigo = `${prefixo}${String(proximo).padStart(4, '0')}`;
          const [resultado] = await conn.query(
            `INSERT INTO ordem_servico
               (id_cliente, id_funcionario, data_abertura, titulo, descricao_problema,
                observacoes, prioridade, etapa_atual, status, codigo_os, ultima_atualizacao)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'Diagnostico', 'Aberta', ?, ?)`,
            [input.clienteId, responsavelId, agora, input.titulo, input.problema,
              input.observacoes, input.prioridade, codigo, agora],
          );
          const id = resultado.insertId;
          const eq = input.equipamento;
          await conn.query(
            `INSERT INTO equipamento
               (id_os, tipo_equipamento, marca, modelo, numero_serie, estado_conservacao)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [id, eq.tipo, eq.marca, eq.modelo, eq.serie, eq.conservacao],
          );
          await registrarEventoOs(conn, auth, id, EVENTO.OS_ABERTA, 'OS aberta.', agora);
          const estado = await carregarEstadoOs(conn, id);
          return { ordem: await dtoDetalhe(conn, estado, auth), etag: etagEstado(estado) };
        });
      } catch (error) {
        const colisaoCodigo = error?.code === 'ER_DUP_ENTRY'
          && /codigo_os/.test(String(error.message || ''));
        if (colisaoCodigo) {
          ultimoErro = error;
          continue;
        }
        throw error;
      }
    }
    throw ultimoErro || errors.conflito('CONFLITO_DE_ESTADO', 'Não foi possível gerar código único da OS.');
  }

  async function dadosIniciais(auth, id, body, ifMatch) {
    const input = validateDadosIniciais(body);
    return withTransaction(pool, async (conn) => {
      await bloquearOs(conn, id);
      const estado = await carregarEstadoOs(conn, id);
      assertIfMatch(ifMatch, etagEstado(estado));
      await assertActorAtivo(conn, auth);
      assertPodeEditar(auth, estado.os);
      assertNaoEncerrada(estado.os);
      const agora = now();
      await conn.query(
        `UPDATE ordem_servico
            SET titulo = ?, descricao_problema = ?, observacoes = ?, prioridade = ?,
                ultima_atualizacao = ?
          WHERE id_os = ?`,
        [input.titulo, input.problema, input.observacoes, input.prioridade, agora, id],
      );
      const eq = input.equipamento;
      const [eqResult] = await conn.query(
        `UPDATE equipamento
            SET tipo_equipamento = ?, marca = ?, modelo = ?, numero_serie = ?, estado_conservacao = ?
          WHERE id_os = ?`,
        [eq.tipo, eq.marca, eq.modelo, eq.serie, eq.conservacao, id],
      );
      if (eqResult.affectedRows === 0) {
        await conn.query(
          `INSERT INTO equipamento
             (id_os, tipo_equipamento, marca, modelo, numero_serie, estado_conservacao)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [id, eq.tipo, eq.marca, eq.modelo, eq.serie, eq.conservacao],
        );
      }
      await registrarEventoOs(conn, auth, id, EVENTO.OS_DADOS_ATUALIZADOS, 'Dados iniciais atualizados.', agora);
      const novo = await carregarEstadoOs(conn, id);
      return { ordem: await dtoDetalhe(conn, novo, auth), etag: etagEstado(novo) };
    });
  }

  async function obterDiagnostico(auth, id) {
    const estado = await carregarEstadoOs(pool, id);
    if (!estado.diagnostico) {
      throw new AppError(404, 'DIAGNOSTICO_NAO_REGISTRADO', 'Diagnóstico ainda não registrado.');
    }
    const autor = await autorDoUltimoEventoOs(pool, id, [EVENTO.OS_DIAGNOSTICO]);
    const etag = etagEstado(estado);
    return { diagnostico: dtoDiagnostico(estado.diagnostico, autor), etag };
  }

  async function salvarDiagnostico(auth, id, body, ifMatch) {
    const input = validateDiagnostico(body);
    return withTransaction(pool, async (conn) => {
      await bloquearOs(conn, id);
      const estado = await carregarEstadoOs(conn, id);
      assertIfMatch(ifMatch, etagEstado(estado));
      await assertActorAtivo(conn, auth);
      assertPodeEditar(auth, estado.os);
      assertNaoEncerrada(estado.os);
      const agora = now();
      if (estado.diagnostico) {
        const orcamentoDecidido = estado.orcamento && estado.orcamento.status !== 'Pendente';
        if (orcamentoDecidido) throw errors.conflito('DIAGNOSTICO_BLOQUEADO', 'Diagnóstico bloqueado após decisão.');
        if (estado.os.etapa_atual !== 'Orcamento') {
          throw errors.conflito('TRANSICAO_INVALIDA', 'Etapa não permite editar diagnóstico.');
        }
        await conn.query(
          `UPDATE diagnostico
              SET descricao = ?, solucao_proposta = ?, id_usuario_atualizacao = ?, ultima_atualizacao = ?
            WHERE id_os = ?`,
          [input.descricao, input.solucaoProposta, auth.usuario.id, agora, id],
        );
      } else {
        if (estado.os.etapa_atual !== 'Diagnostico') {
          throw errors.conflito('TRANSICAO_INVALIDA', 'Etapa não permite criar diagnóstico.');
        }
        await conn.query(
          `INSERT INTO diagnostico
             (id_os, descricao, solucao_proposta, data_diagnostico, ultima_atualizacao, id_usuario_atualizacao)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [id, input.descricao, input.solucaoProposta, agora, agora, auth.usuario.id],
        );
        await conn.query(
          `UPDATE ordem_servico SET etapa_atual = 'Orcamento', ultima_atualizacao = ? WHERE id_os = ?`,
          [agora, id],
        );
      }
      await registrarEventoOs(conn, auth, id, EVENTO.OS_DIAGNOSTICO, 'Diagnóstico salvo.', agora);
      const novo = await carregarEstadoOs(conn, id);
      const detalhe = await dtoDetalhe(conn, novo, auth);
      return { diagnostico: detalhe.diagnostico, etag: etagEstado(novo) };
    });
  }

  async function obterOrcamento(auth, id) {
    const estado = await carregarEstadoOs(pool, id);
    if (!estado.orcamento) {
      throw new AppError(404, 'ORCAMENTO_NAO_REGISTRADO', 'Orçamento ainda não registrado.');
    }
    const autor = await autorDoUltimoEventoOs(pool, id, [EVENTO.OS_DECISAO]);
    return {
      orcamento: dtoOrcamento(estado.orcamento, estado.itensOrcamento, autor),
      etag: etagEstado(estado),
    };
  }

  async function salvarOrcamento(auth, id, body, ifMatch) {
    const input = validateOrcamentoWrite(body);
    return withTransaction(pool, async (conn) => {
      await bloquearOs(conn, id);
      const estado = await carregarEstadoOs(conn, id);
      assertIfMatch(ifMatch, etagEstado(estado));
      await assertActorAtivo(conn, auth);
      assertPodeEditar(auth, estado.os);
      assertNaoEncerrada(estado.os);
      if (!estado.diagnostico) {
        throw errors.conflito('TRANSICAO_INVALIDA', 'Registre o diagnóstico antes do orçamento.');
      }
      if (estado.os.etapa_atual !== 'Orcamento') {
        throw errors.conflito('TRANSICAO_INVALIDA', 'Etapa não permite salvar orçamento.');
      }
      if (estado.orcamento && estado.orcamento.status !== 'Pendente') {
        throw errors.conflito('ORCAMENTO_DECIDIDO', 'Orçamento decidido é imutável.');
      }
      const agora = now();
      let idOrcamento;
      if (!estado.orcamento) {
        const [r] = await conn.query(
          `INSERT INTO orcamento (id_os, status, observacoes, data_criacao, ultima_atualizacao)
           VALUES (?, 'Pendente', ?, ?, ?)`,
          [id, input.observacoes, agora, agora],
        );
        idOrcamento = r.insertId;
      } else {
        idOrcamento = estado.orcamento.id_orcamento;
        await conn.query(
          'UPDATE orcamento SET observacoes = ?, ultima_atualizacao = ? WHERE id_orcamento = ?',
          [input.observacoes, agora, idOrcamento],
        );
        await conn.query('DELETE FROM item_orcamento WHERE id_orcamento = ?', [idOrcamento]);
      }
      for (const item of input.itens) {
        await conn.query(
          `INSERT INTO item_orcamento
             (id_orcamento, tipo_item, descricao, quantidade, valor_unitario)
           VALUES (?, ?, ?, ?, ?)`,
          [idOrcamento, item.tipo_item, item.descricao, item.quantidade, item.valor_unitario],
        );
      }
      await registrarEventoOs(conn, auth, id, EVENTO.OS_ORCAMENTO, 'Orçamento salvo.', agora);
      const novo = await carregarEstadoOs(conn, id);
      const detalhe = await dtoDetalhe(conn, novo, auth);
      return { orcamento: detalhe.orcamento, etag: etagEstado(novo) };
    });
  }

  async function decidirOrcamento(auth, id, body, ifMatch) {
    const input = validateDecisao(body);
    return withTransaction(pool, async (conn) => {
      await bloquearOs(conn, id);
      const estado = await carregarEstadoOs(conn, id);
      assertIfMatch(ifMatch, etagEstado(estado));
      await assertActorAtivo(conn, auth);
      assertPodeEditar(auth, estado.os);
      assertNaoEncerrada(estado.os);
      if (estado.orcamento && estado.orcamento.status !== 'Pendente') {
        throw errors.conflito('ORCAMENTO_JA_DECIDIDO', 'Decisão já registrada.');
      }
      if (!estado.diagnostico || estado.os.etapa_atual !== 'Orcamento' || !estado.orcamento) {
        throw errors.conflito('TRANSICAO_INVALIDA', 'Orçamento não está disponível para decisão.');
      }
      if (somaValida(estado.itensOrcamento) === null) {
        throw errors.conflito('ITEM_INVALIDO', 'Orçamento sem itens válidos.');
      }
      const agora = now();
      await conn.query(
        `UPDATE orcamento
            SET status = ?, motivo_reprovacao = ?, data_decisao = ?, id_usuario_decisao = ?,
                ultima_atualizacao = ?
          WHERE id_orcamento = ?`,
        [input.decisao, input.motivoReprovacao, agora, auth.usuario.id, agora,
          estado.orcamento.id_orcamento],
      );
      const descricao = input.decisao === 'Aprovado' ? 'Orçamento aprovado.' : 'Orçamento reprovado.';
      await registrarEventoOs(conn, auth, id, EVENTO.OS_DECISAO, descricao, agora);
      const novo = await carregarEstadoOs(conn, id);
      return { ordem: await dtoDetalhe(conn, novo, auth), etag: etagEstado(novo) };
    });
  }

  async function obterFinalizacao(auth, id) {
    const estado = await carregarEstadoOs(pool, id);
    if (!estado.finalizacao) {
      throw new AppError(404, 'FINALIZACAO_NAO_REGISTRADA', 'Finalização ainda não registrada.');
    }
    const autores = await autoresOs(pool, id);
    return {
      finalizacao: dtoFinalizacao(estado.finalizacao, estado.itensFinalizacao, autores),
      etag: etagEstado(estado),
    };
  }

  async function salvarRascunho(auth, id, body, ifMatch) {
    const input = validateFinalizacaoWrite(body);
    return withTransaction(pool, async (conn) => {
      await bloquearOs(conn, id);
      const estado = await carregarEstadoOs(conn, id);
      assertIfMatch(ifMatch, etagEstado(estado));
      await assertActorAtivo(conn, auth);
      assertPodeEditar(auth, estado.os);
      assertNaoEncerrada(estado.os);
      if (!estado.orcamento || estado.orcamento.status === 'Pendente'
        || estado.os.etapa_atual !== 'Finalizacao') {
        throw errors.conflito('TRANSICAO_INVALIDA', 'Finalização exige orçamento decidido.');
      }
      if (estado.finalizacao?.estado === 'Concluida') {
        throw errors.conflito('OS_ENCERRADA', 'Finalização concluída é imutável.');
      }
      if (estado.orcamento.status === 'Reprovado' && input.itens.length > 0) {
        throw errors.validacao('Reprovação não aceita itens executados.', [{
          campo: 'itens', codigo: 'ITEM_INVALIDO', mensagem: 'A lista deve estar vazia.',
        }]);
      }
      const agora = now();
      const resultado = estado.orcamento.status === 'Aprovado' ? 'Reparo executado' : 'Sem reparo';
      if (!estado.finalizacao) {
        await conn.query(
          `INSERT INTO finalizacao
             (id_os, estado, resultado, solucao_aplicada, consideracoes, justificativa_acrescimo,
              id_usuario_atualizacao, ultima_atualizacao)
           VALUES (?, 'Rascunho', ?, ?, ?, ?, ?, ?)`,
          [id, resultado, input.solucaoAplicada, input.consideracoes,
            input.justificativaAcrescimo, auth.usuario.id, agora],
        );
      } else {
        const fin = estado.finalizacao;
        const itensMudaram = assinaturaItensDb(estado.itensFinalizacao) !== assinaturaItens(input.itens);
        const justificativaMudou = (fin.justificativa_acrescimo ?? null) !== input.justificativaAcrescimo;
        const invalidar = itensMudaram || justificativaMudou;
        const dataAutorizacao = invalidar ? null : fin.data_autorizacao;
        const idAutorizacao = invalidar ? null : fin.id_usuario_autorizacao;
        await conn.query(
          `UPDATE finalizacao
              SET solucao_aplicada = ?, consideracoes = ?, justificativa_acrescimo = ?,
                  data_autorizacao = ?, id_usuario_autorizacao = ?,
                  id_usuario_atualizacao = ?, ultima_atualizacao = ?
            WHERE id_finalizacao = ?`,
          [input.solucaoAplicada, input.consideracoes, input.justificativaAcrescimo,
            dataAutorizacao, idAutorizacao, auth.usuario.id, agora, fin.id_finalizacao],
        );
      }
      const idFin = estado.finalizacao
        ? estado.finalizacao.id_finalizacao
        : (await conn.query('SELECT id_finalizacao FROM finalizacao WHERE id_os = ?', [id]))[0][0].id_finalizacao;
      if (estado.orcamento.status === 'Aprovado') {
        await conn.query('DELETE FROM item_finalizacao WHERE id_finalizacao = ?', [idFin]);
        for (const item of input.itens) {
          await conn.query(
            `INSERT INTO item_finalizacao
               (id_finalizacao, tipo_item, descricao, quantidade, valor_unitario)
             VALUES (?, ?, ?, ?, ?)`,
            [idFin, item.tipo_item, item.descricao, item.quantidade, item.valor_unitario],
          );
        }
      }
      await registrarEventoOs(conn, auth, id, EVENTO.OS_FINALIZACAO_RASCUNHO, 'Rascunho de finalização salvo.', agora);
      const novo = await carregarEstadoOs(conn, id);
      const detalhe = await dtoDetalhe(conn, novo, auth);
      return { finalizacao: detalhe.finalizacao, etag: etagEstado(novo) };
    });
  }

  async function autorizarAcrescimo(auth, id, body, ifMatch) {
    validateAutorizacao(body);
    return withTransaction(pool, async (conn) => {
      await bloquearOs(conn, id);
      const estado = await carregarEstadoOs(conn, id);
      assertIfMatch(ifMatch, etagEstado(estado));
      await assertActorAtivo(conn, auth);
      assertPodeEditar(auth, estado.os);
      assertNaoEncerrada(estado.os);
      if (!estado.finalizacao || estado.finalizacao.estado !== 'Rascunho') {
        throw errors.conflito('RASCUNHO_AUSENTE', 'Salve o rascunho antes de autorizar.');
      }
      if (estado.orcamento?.status !== 'Aprovado') {
        throw errors.conflito('TRANSICAO_INVALIDA', 'Autorização exige orçamento aprovado.');
      }
      const somaAprovada = somaValida(estado.itensOrcamento);
      const somaExecutada = somaValida(estado.itensFinalizacao);
      if (!estado.finalizacao.justificativa_acrescimo?.trim()) {
        throw errors.validacao('Justificativa obrigatória.', [{
          campo: 'justificativaAcrescimo', codigo: 'ACRESCIMO_SEM_JUSTIFICATIVA',
          mensagem: 'Informe a justificativa do acréscimo no rascunho.',
        }]);
      }
      if (somaExecutada === null || somaAprovada === null || somaExecutada <= somaAprovada) {
        throw errors.validacao('Não há acréscimo para autorizar.', [{
          campo: 'itens', codigo: 'SEM_ACRESCIMO', mensagem: 'O total executado deve superar o aprovado.',
        }]);
      }
      const agora = now();
      await conn.query(
        `UPDATE finalizacao
            SET data_autorizacao = ?, id_usuario_autorizacao = ?, id_usuario_atualizacao = ?,
                ultima_atualizacao = ?
          WHERE id_finalizacao = ?`,
        [agora, auth.usuario.id, auth.usuario.id, agora, estado.finalizacao.id_finalizacao],
      );
      await registrarEventoOs(conn, auth, id, EVENTO.OS_AUTORIZACAO, 'Acréscimo autorizado.', agora);
      const novo = await carregarEstadoOs(conn, id);
      const detalhe = await dtoDetalhe(conn, novo, auth);
      return { finalizacao: detalhe.finalizacao, etag: etagEstado(novo) };
    });
  }

  async function concluir(auth, id, body, ifMatch) {
    validateCorpoVazio(body);
    return withTransaction(pool, async (conn) => {
      await bloquearOs(conn, id);
      const estado = await carregarEstadoOs(conn, id);
      assertIfMatch(ifMatch, etagEstado(estado));
      await assertActorAtivo(conn, auth);
      assertPodeEditar(auth, estado.os);
      assertNaoEncerrada(estado.os);
      if (!estado.finalizacao) throw errors.conflito('RASCUNHO_AUSENTE', 'Salve o rascunho antes de concluir.');
      if (estado.finalizacao.estado !== 'Rascunho') {
        throw errors.conflito('OS_ENCERRADA', 'Finalização já concluída.');
      }
      if (!estado.orcamento || estado.orcamento.status === 'Pendente') {
        throw errors.conflito('TRANSICAO_INVALIDA', 'Orçamento ainda pendente.');
      }
      if (estado.orcamento.status === 'Aprovado') {
        if (!estado.finalizacao.solucao_aplicada?.trim()) {
          throw errors.validacao('Solução obrigatória.', [{
            campo: 'solucaoAplicada', codigo: 'SOLUCAO_OBRIGATORIA', mensagem: 'Informe a solução aplicada.',
          }]);
        }
        const somaExec = somaValida(estado.itensFinalizacao);
        const somaOrc = somaValida(estado.itensOrcamento);
        if (somaExec === null || somaOrc === null) {
          throw errors.validacao('Itens executados inválidos.', [{
            campo: 'itens', codigo: 'ITEM_INVALIDO', mensagem: 'Informe itens executados válidos.',
          }]);
        }
        if (somaExec > somaOrc) {
          if (!estado.finalizacao.justificativa_acrescimo?.trim()) {
            throw errors.validacao('Justificativa obrigatória.', [{
              campo: 'justificativaAcrescimo', codigo: 'ACRESCIMO_SEM_JUSTIFICATIVA',
              mensagem: 'Informe a justificativa do acréscimo.',
            }]);
          }
          if (estado.finalizacao.data_autorizacao === null
            || estado.finalizacao.id_usuario_autorizacao === null) {
            throw errors.conflito('AUTORIZACAO_ADICIONAL_NECESSARIA', 'Acréscimo exige autorização vigente.');
          }
        }
      } else {
        if (estado.itensFinalizacao.length > 0) {
          throw errors.validacao('Reprovação não aceita execução.', [{
            campo: 'itens', codigo: 'ITEM_INVALIDO', mensagem: 'A lista deve estar vazia.',
          }]);
        }
        if (!estado.finalizacao.consideracoes?.trim()) {
          throw errors.validacao('Considerações obrigatórias.', [{
            campo: 'consideracoes', codigo: 'CONSIDERACOES_OBRIGATORIAS',
            mensagem: 'Informe as considerações.',
          }]);
        }
      }
      const agora = now();
      await conn.query(
        `UPDATE finalizacao
            SET estado = 'Concluida', data_finalizacao = ?, id_usuario_atualizacao = ?,
                ultima_atualizacao = ?
          WHERE id_finalizacao = ?`,
        [agora, auth.usuario.id, agora, estado.finalizacao.id_finalizacao],
      );
      await registrarEventoOs(conn, auth, id, EVENTO.OS_CONCLUIDA, 'OS concluída.', agora);
      const novo = await carregarEstadoOs(conn, id);
      return { ordem: await dtoDetalhe(conn, novo, auth), etag: etagEstado(novo) };
    });
  }

  async function arquivar(auth, id, body, ifMatch) {
    validateCorpoVazio(body);
    return withTransaction(pool, async (conn) => {
      await bloquearOs(conn, id);
      const estado = await carregarEstadoOs(conn, id);
      assertIfMatch(ifMatch, etagEstado(estado));
      await assertActorAtivo(conn, auth);
      if (!auth.isAdmin) throw errors.semPermissao();
      if (estado.os.etapa_atual !== 'Concluida' || estado.os.status !== 'Finalizada') {
        throw errors.conflito('OS_NAO_FINALIZADA', 'Somente OS finalizada pode ser arquivada.');
      }
      if (estado.os.arquivado_em !== null) {
        throw errors.conflito('JA_ARQUIVADA', 'OS já arquivada.');
      }
      const agora = now();
      await conn.query(
        'UPDATE ordem_servico SET arquivado_em = ?, ultima_atualizacao = ? WHERE id_os = ?',
        [agora, agora, id],
      );
      await registrarEventoOs(conn, auth, id, EVENTO.OS_ARQUIVADA, 'OS arquivada.', agora);
      const novo = await carregarEstadoOs(conn, id);
      return { ordem: await dtoDetalhe(conn, novo, auth), etag: etagEstado(novo) };
    });
  }

  async function reatribuir(auth, id, body, ifMatch) {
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
    const novoResponsavelId = body.responsavelId;
    return withTransaction(pool, async (conn) => {
      await bloquearOs(conn, id);
      const [osRows] = await conn.query(
        'SELECT id_os, id_funcionario, etapa_atual, status, arquivado_em FROM ordem_servico WHERE id_os = ?',
        [id],
      );
      if (!osRows[0]) throw errors.naoEncontrado();
      const os = osRows[0];
      const funcionarios = await bloquearFuncionarios(conn, [
        Number(os.id_funcionario), novoResponsavelId, Number(auth.usuario.funcionarioId),
      ]);
      const ator = funcionarios.get(Number(auth.usuario.funcionarioId));
      if (!ator || ator.status !== 'Ativo') throw errors.contaInativa();
      if (!auth.isAdmin) throw errors.semPermissao();
      const estado = await carregarEstadoOs(conn, id);
      assertIfMatch(ifMatch, etagEstado(estado));
      if (os.etapa_atual === 'Concluida' || os.status === 'Finalizada' || os.arquivado_em !== null) {
        throw errors.conflito('OS_ENCERRADA', 'OS encerrada não pode ser reatribuída.');
      }
      const atual = funcionarios.get(Number(os.id_funcionario));
      const destino = funcionarios.get(novoResponsavelId);
      if (!atual) throw errors.naoEncontrado();
      if (novoResponsavelId === Number(os.id_funcionario)) {
        throw errors.conflito(
          'CONFLITO_DE_ESTADO',
          'A OS já está sob responsabilidade deste funcionário.',
        );
      }
      if (!destino || destino.status !== 'Ativo') {
        throw errors.validacao('Destino inválido.', [{
          campo: 'responsavelId', codigo: 'FORMATO_INVALIDO', mensagem: 'Escolha outro funcionário ativo.',
        }]);
      }
      const agora = now();
      await conn.query(
        'UPDATE ordem_servico SET id_funcionario = ?, ultima_atualizacao = ? WHERE id_os = ?',
        [novoResponsavelId, agora, id],
      );
      const atorDados = eventoAtor(auth);
      await registrarEvento(conn, {
        idUsuario: atorDados.idUsuario, idOs: id, snapshot: atorDados.snapshot,
        tipo: EVENTO.OS_RESPONSAVEL,
        descricao: `Responsável alterado de ${atual.nome} (ID ${os.id_funcionario}) para ${destino.nome} (ID ${novoResponsavelId}).`,
        dataHora: agora,
      });
      const novoEstado = await carregarEstadoOs(conn, id);
      return { ordem: await dtoDetalhe(conn, novoEstado, auth), etag: etagEstado(novoEstado) };
    });
  }

  return {
    listar,
    detalhe,
    criar,
    dadosIniciais,
    obterDiagnostico,
    salvarDiagnostico,
    obterOrcamento,
    salvarOrcamento,
    decidirOrcamento,
    obterFinalizacao,
    salvarRascunho,
    autorizarAcrescimo,
    concluir,
    arquivar,
    reatribuir,
  };
}
