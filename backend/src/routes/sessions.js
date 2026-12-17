import { Router } from 'express';
import { clearOptions, cookieOptions } from '../security/cookies.js';
import { requireJsonObject, requireStringField } from '../validation.js';

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

export function createSessionsRouter({ sessionService, config, middleware }) {
  const router = Router();

  router.post('/', asyncHandler(async (req, res) => {
    const body = requireJsonObject(req.body, ['login', 'senha']);
    requireStringField(body, 'login');
    requireStringField(body, 'senha');

    const sessao = await sessionService.login({
      login: body.login,
      senha: body.senha,
      tokenAnterior: req.rawSessionToken,
      origem: req.ip || req.socket?.remoteAddress || 'desconhecido',
    });
    res.cookie(config.cookie.name, sessao.token, cookieOptions(config));
    res.status(201).json({ usuario: sessao.usuario, csrfToken: sessao.csrfToken });
  }));

  router.get('/atual', middleware.exigirAutenticacao, (req, res) => {
    res.status(200).json({
      usuario: req.auth.usuario,
      csrfToken: req.auth.csrfToken,
    });
  });

  router.delete('/atual', middleware.exigirAutenticacao, asyncHandler(async (req, res) => {
    await sessionService.logout(req.auth);
    res.clearCookie(config.cookie.name, clearOptions(config));
    res.status(204).end();
  }));

  router.post('/senha', middleware.exigirAutenticacao, asyncHandler(async (req, res) => {
    const body = requireJsonObject(req.body, ['senhaAtual', 'senhaNova']);
    requireStringField(body, 'senhaAtual');
    requireStringField(body, 'senhaNova');

    await sessionService.changePassword({
      auth: req.auth,
      senhaAtual: body.senhaAtual,
      senhaNova: body.senhaNova,
    });
    res.status(204).end();
  }));

  return router;
}
