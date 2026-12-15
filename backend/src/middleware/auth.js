import { errors } from '../errors.js';
import { clearOptions, parseCookies } from '../security/cookies.js';
import { tokensEqual } from '../security/tokens.js';

const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const ROTAS_COM_TROCA_PERMITIDA = new Set([
  'GET /api/v1/sessoes/atual',
  'POST /api/v1/sessoes/senha',
  'DELETE /api/v1/sessoes/atual',
]);

function rota(req) {
  const caminho = req.originalUrl.split('?')[0].replace(/\/+$/, '') || '/';
  return `${req.method} ${caminho}`;
}

export function createAuthMiddleware({ sessionService, config }) {
  async function carregarSessao(req, res, next) {
    const token = parseCookies(req.headers.cookie)[config.cookie.name] || null;
    req.rawSessionToken = token;
    req.auth = null;
    if (!token) return next();
    try {
      const auth = await sessionService.authenticate(token);
      if (!auth) {
        res.clearCookie(config.cookie.name, clearOptions(config));
        return next();
      }
      req.auth = auth;
      return next();
    } catch (error) {
      if (error?.codigo === 'CONTA_INATIVA' || error?.codigo === 'SEM_PERMISSAO') {
        res.clearCookie(config.cookie.name, clearOptions(config));
      }
      return next(error);
    }
  }

  function bloquearTrocaPendente(req, res, next) {
    if (!req.auth?.usuario?.exigirTrocaSenha) return next();
    const atual = rota(req);
    if (ROTAS_COM_TROCA_PERMITIDA.has(atual)) return next();
    return next(errors.trocaObrigatoria());
  }

  function exigirCsrf(req, res, next) {
    if (!req.auth || !MUTATION_METHODS.has(req.method)) return next();
    if (rota(req) === 'POST /api/v1/sessoes') return next();
    const recebido = req.get('x-csrf-token');
    if (!tokensEqual(req.auth.csrfToken, recebido)) return next(errors.csrfInvalido());
    return next();
  }

  function exigirAutenticacao(req, res, next) {
    if (!req.auth) return next(errors.naoAutenticado());
    return next();
  }

  function exigirAdmin(req, res, next) {
    if (!req.auth) return next(errors.naoAutenticado());
    if (!req.auth.isAdmin) return next(errors.semPermissao());
    return next();
  }

  return {
    carregarSessao,
    bloquearTrocaPendente,
    exigirCsrf,
    exigirAutenticacao,
    exigirAdmin,
  };
}
