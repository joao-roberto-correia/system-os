import { errors } from '../errors.js';

export function requireJsonBody(req, res, next) {
  if (!['POST', 'PUT', 'PATCH'].includes(req.method)) return next();
  const temCorpo = Number(req.headers['content-length'] || 0) > 0
    || req.headers['transfer-encoding'] !== undefined;
  if (!temCorpo) return next();
  if (!req.is('application/json')) return next(errors.formatoNaoSuportado());
  next();
}
