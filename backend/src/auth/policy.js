import { errors } from '../errors.js';

const CARGOS = new Map([
  ['Tecnico', { apiCargo: 'Técnico', apiNivel: 'Padrão', nivelBanco: 'Padrao', admin: false }],
  ['Atendente', { apiCargo: 'Atendente', apiNivel: 'Padrão', nivelBanco: 'Padrao', admin: false }],
  ['Administrador', { apiCargo: 'Administrador', apiNivel: 'Administrador', nivelBanco: 'Administrador', admin: true }],
]);

export const PASSWORD_MIN_CHARS = 12;
export const PASSWORD_MAX_CHARS = 128;

export function normalizeEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (email.length === 0 || email.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

export function passwordProblems(password, campo = 'senhaNova') {
  if (typeof password !== 'string') {
    return [{ campo, codigo: 'TIPO_INVALIDO', mensagem: 'A senha deve ser texto.' }];
  }
  const length = [...password].length;
  if (length < PASSWORD_MIN_CHARS || length > PASSWORD_MAX_CHARS) {
    return [{
      campo,
      codigo: 'FORA_DO_LIMITE',
      mensagem: `A senha deve ter entre ${PASSWORD_MIN_CHARS} e ${PASSWORD_MAX_CHARS} caracteres.`,
    }];
  }
  return [];
}

export function assertPasswordPolicy(password, campo = 'senhaNova') {
  const campos = passwordProblems(password, campo);
  if (campos.length > 0) {
    throw errors.validacao('A senha informada não atende à política.', campos);
  }
}

const CARGO_API_PARA_BANCO = new Map([
  ['Técnico', 'Tecnico'],
  ['Atendente', 'Atendente'],
  ['Administrador', 'Administrador'],
]);

export function cargoBancoPorApi(cargo) {
  return CARGO_API_PARA_BANCO.get(cargo) || null;
}

export function resolveCargo(nomeCargoBanco, nomeNivelBanco) {
  const regra = CARGOS.get(nomeCargoBanco);
  if (!regra || regra.nivelBanco !== nomeNivelBanco) return null;
  return {
    apiCargo: regra.apiCargo,
    apiNivel: regra.apiNivel,
    admin: regra.admin,
  };
}

export function sessionUser(row) {
  const perfil = resolveCargo(row.nome_cargo, row.nome_nivel);
  if (!perfil) return null;
  return {
    id: Number(row.id_usuario),
    funcionarioId: Number(row.id_funcionario),
    nome: row.nome,
    login: row.login,
    cargo: perfil.apiCargo,
    nivel: perfil.apiNivel,
    exigirTrocaSenha: Boolean(row.deve_trocar_senha),
  };
}
