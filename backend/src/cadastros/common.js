import crypto from 'node:crypto';
import { errors } from '../errors.js';

export function dbDateTimeToIso(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const texto = String(value).replace(' ', 'T');
  return `${texto.length === 16 ? `${texto}:00` : texto}${texto.endsWith('Z') ? '' : 'Z'}`;
}

export function makeEtag(parts) {
  const token = crypto.createHash('sha256').update(JSON.stringify(parts)).digest('base64url');
  return `"${token}"`;
}

export function assertIfMatch(header, atual) {
  if (header === undefined || header === null || String(header).trim() === '') {
    throw errors.precondicaoObrigatoria();
  }
  const valores = String(header).split(',').map((item) => item.trim()).filter(Boolean);
  if (valores.length === 0 || valores.some((item) => item === '*')) throw errors.versaoDesatualizada();
  if (!valores.includes(atual)) throw errors.versaoDesatualizada();
}

export function parseId(value) {
  if (!/^\d+$/.test(String(value))) throw errors.naoEncontrado();
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1 || id > 4294967295) throw errors.naoEncontrado();
  return id;
}

function integerQuery(valor, nome, padrao, maximo) {
  if (valor === undefined || valor === '') return padrao;
  if (!/^\d+$/.test(String(valor))) throw errors.requisicaoInvalida(`${nome} inválido.`);
  const n = Number(valor);
  if (!Number.isSafeInteger(n) || n < 1 || n > maximo) throw errors.requisicaoInvalida(`${nome} inválido.`);
  return n;
}

export function parsePagination(query) {
  const pagina = integerQuery(query.pagina, 'pagina', 1, 1_000_000);
  const porPagina = integerQuery(query.porPagina, 'porPagina', 10, 100);
  return { pagina, porPagina, offset: (pagina - 1) * porPagina };
}

export function pageResult(itens, total, pagina, porPagina) {
  return {
    itens,
    pagina,
    porPagina,
    total,
    totalPaginas: total === 0 ? 0 : Math.ceil(total / porPagina),
  };
}

export function likeContains(value) {
  return `%${String(value).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

// Só trata como documento quando o termo inteiro é composto por dígitos e
// separadores usuais de CPF/CNPJ. Termos textuais com números (ex.: "Loja 24",
// "Nome Inexistente Alfa 1") nunca disparam busca por documento.
export function buscaEhDocumento(value) {
  const termo = String(value ?? '').trim();
  return termo.length > 0 && /^[\d.\-/\s]+$/.test(termo) && /\d/.test(termo);
}

export function digitosDocumento(value) {
  return String(value ?? '').replace(/\D/g, '');
}

export function mapUniqueError(error) {
  if (!error || error.code !== 'ER_DUP_ENTRY') return error;
  const mensagem = String(error.message || '');
  if (/uq_(cliente|funcionario)_(cpf|cnpj)/.test(mensagem)) {
    return errors.conflito('DOCUMENTO_DUPLICADO', 'Já existe cadastro com este documento.');
  }
  if (/uq_usuario_login/.test(mensagem)) {
    return errors.conflito('LOGIN_DUPLICADO', 'Já existe conta com este login.');
  }
  if (/uq_usuario_funcionario/.test(mensagem)) {
    return errors.conflito('LOGIN_DUPLICADO', 'Este funcionário já possui conta.');
  }
  return error;
}

export async function assertActorAtivo(conn, auth) {
  const [rows] = await conn.query(
    `SELECT f.status
       FROM usuario u
       JOIN funcionario f ON f.id_funcionario = u.id_funcionario
      WHERE u.id_usuario = ? FOR UPDATE`,
    [auth.usuario.id],
  );
  if (!rows[0] || rows[0].status !== 'Ativo') throw errors.contaInativa();
}

export async function bloquearFuncionarios(conn, ids) {
  const unicos = [...new Set(ids.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))]
    .sort((a, b) => a - b);
  if (unicos.length === 0) return [];
  const marks = unicos.map(() => '?').join(',');
  const [rows] = await conn.query(
    `SELECT id_funcionario
       FROM funcionario
      WHERE id_funcionario IN (${marks})
      ORDER BY id_funcionario
        FOR UPDATE`,
    unicos,
  );
  return rows;
}

export async function contarOrdensNaoConcluidas(conn, coluna, id) {
  if (!['id_cliente', 'id_funcionario'].includes(coluna)) {
    throw new Error('Coluna de vínculo inválida.');
  }
  const [rows] = await conn.query(
    `SELECT COUNT(*) AS total
       FROM ordem_servico
      WHERE ${coluna} = ? AND status <> 'Finalizada'`,
    [id],
  );
  return Number(rows[0].total);
}

export function eventActor(auth) {
  return {
    idUsuario: auth.usuario.id,
    snapshot: auth.usuario.nome,
  };
}
