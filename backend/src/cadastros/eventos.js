export const EVENTO = {
  CLIENTE_CRIADO: 'CLIENTE_CRIADO',
  CLIENTE_ATUALIZADO: 'CLIENTE_ATUALIZADO',
  CLIENTE_SITUACAO: 'CLIENTE_SITUACAO_ALTERADA',
  FUNCIONARIO_CRIADO: 'FUNCIONARIO_CRIADO',
  FUNCIONARIO_ATUALIZADO: 'FUNCIONARIO_ATUALIZADO',
  FUNCIONARIO_SITUACAO: 'FUNCIONARIO_SITUACAO_ALTERADA',
  FUNCIONARIO_SENHA: 'FUNCIONARIO_SENHA_REDEFINIDA',
  OS_ABERTA: 'OS_ABERTA',
  OS_DADOS_ATUALIZADOS: 'OS_DADOS_INICIAIS_ATUALIZADOS',
  OS_DIAGNOSTICO: 'OS_DIAGNOSTICO_SALVO',
  OS_ORCAMENTO: 'OS_ORCAMENTO_SALVO',
  OS_DECISAO: 'OS_ORCAMENTO_DECIDIDO',
  OS_FINALIZACAO_RASCUNHO: 'OS_FINALIZACAO_RASCUNHO_SALVO',
  OS_AUTORIZACAO: 'OS_AUTORIZACAO_ACRESCIMO',
  OS_CONCLUIDA: 'OS_CONCLUIDA',
  OS_ARQUIVADA: 'OS_ARQUIVADA',
  OS_RESPONSAVEL: 'OS_RESPONSAVEL_REATRIBUIDO',
  SENHA_ALTERADA: 'SENHA_ALTERADA',
  SENHA_RECUPERACAO_LOCAL: 'SENHA_REDEFINIDA_RECUPERACAO_LOCAL',
  LOGIN_SUCESSO: 'LOGIN_SUCESSO',
  LOGIN_MALSUSCEDIDO: 'LOGIN_MALSUSCEDIDO',
  LOGOUT: 'LOGOUT',
};

export const EVENTOS_CADASTRAIS_CLIENTE = [
  EVENTO.CLIENTE_CRIADO, EVENTO.CLIENTE_ATUALIZADO, EVENTO.CLIENTE_SITUACAO,
];
export const EVENTOS_CADASTRAIS_FUNCIONARIO = [
  EVENTO.FUNCIONARIO_CRIADO, EVENTO.FUNCIONARIO_ATUALIZADO, EVENTO.FUNCIONARIO_SITUACAO,
];

// Allowlist explícita: tudo o que não estiver aqui (administrativo, segurança,
// autenticação ou desconhecido) é visível somente para Administrador.
export const EVENTOS_OPERACIONAIS = Object.freeze([
  EVENTO.CLIENTE_CRIADO,
  EVENTO.CLIENTE_ATUALIZADO,
  EVENTO.CLIENTE_SITUACAO,
  EVENTO.OS_ABERTA,
  EVENTO.OS_DADOS_ATUALIZADOS,
  EVENTO.OS_DIAGNOSTICO,
  EVENTO.OS_ORCAMENTO,
  EVENTO.OS_DECISAO,
  EVENTO.OS_FINALIZACAO_RASCUNHO,
  EVENTO.OS_AUTORIZACAO,
  EVENTO.OS_CONCLUIDA,
  EVENTO.OS_ARQUIVADA,
  EVENTO.OS_RESPONSAVEL,
]);

export function eventoVisivelPara(auth, tipo) {
  if (auth?.isAdmin) return true;
  return EVENTOS_OPERACIONAIS.includes(tipo);
}

export function filtroEventosVisiveis(auth) {
  if (auth?.isAdmin) return { sql: '1=1', params: [] };
  const marcas = EVENTOS_OPERACIONAIS.map(() => '?').join(',');
  return { sql: `tipo_evento IN (${marcas})`, params: [...EVENTOS_OPERACIONAIS] };
}

export async function registrarEvento(conn, {
  idUsuario = null, idFuncionario = null, idCliente = null, idOs = null,
  snapshot, tipo, descricao, dataHora = new Date(),
}) {
  const [resultado] = await conn.query(
    `INSERT INTO eventos_sistema
       (id_usuario, id_os, id_cliente, id_funcionario, autor_snapshot, tipo_evento, descricao, data_hora)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [idUsuario, idOs, idCliente, idFuncionario, snapshot, tipo, descricao, dataHora],
  );
  return resultado.insertId;
}

export async function ultimoEventoId(conn, coluna, id) {
  if (!['id_cliente', 'id_funcionario', 'id_os'].includes(coluna)) throw new Error('Coluna de evento inválida');
  const [rows] = await conn.query(
    `SELECT COALESCE(MAX(id_evento), 0) AS ultimo FROM eventos_sistema WHERE ${coluna} = ?`,
    [id],
  );
  return Number(rows[0].ultimo);
}

function autor(row) {
  return row ? { usuarioId: Number(row.id_usuario), nome: row.autor_snapshot ?? null } : null;
}

export async function autoriaDaPessoa(conn, coluna, id, tipos, tipoCriacao) {
  if (!['id_cliente', 'id_funcionario'].includes(coluna)) throw new Error('Coluna de autoria inválida');
  const placeholders = tipos.map(() => '?').join(',');
  const [rows] = await conn.query(
    `SELECT id_evento, id_usuario, autor_snapshot, tipo_evento
       FROM eventos_sistema
      WHERE ${coluna} = ? AND id_usuario IS NOT NULL AND tipo_evento IN (${placeholders})
      ORDER BY id_evento`,
    [id, ...tipos],
  );
  const criacao = rows.find((row) => row.tipo_evento === tipoCriacao) || null;
  const ultimo = rows[rows.length - 1] || null;
  return { criadoPor: autor(criacao), atualizadoPor: autor(ultimo || criacao) };
}

export async function autorDoUltimoEventoOs(conn, idOs, tipos) {
  if (!Array.isArray(tipos) || tipos.length === 0) return null;
  const placeholders = tipos.map(() => '?').join(',');
  const [rows] = await conn.query(
    `SELECT id_usuario, autor_snapshot
       FROM eventos_sistema
      WHERE id_os = ? AND id_usuario IS NOT NULL AND tipo_evento IN (${placeholders})
      ORDER BY id_evento DESC
      LIMIT 1`,
    [idOs, ...tipos],
  );
  return rows[0] ? autor(rows[0]) : null;
}
