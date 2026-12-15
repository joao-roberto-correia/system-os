import { errors } from '../errors.js';

export function createLoginRateLimiter({ windowMs, max, clock = () => new Date() }) {
  const buckets = new Map();

  return function loginRateLimit(req, res, next) {
    const chave = req.ip || req.socket?.remoteAddress || 'desconhecido';
    const agora = clock().getTime();
    let bucket = buckets.get(chave);
    if (bucket && bucket.resetAt <= agora) {
      buckets.delete(chave);
      bucket = null;
    }
    if (bucket && bucket.count >= max) {
      const retry = Math.max(1, Math.ceil((bucket.resetAt - agora) / 1000));
      return next(errors.limiteRequisicoes(retry));
    }
    if (!bucket) {
      bucket = { count: 0, resetAt: agora + windowMs };
      buckets.set(chave, bucket);
      if (buckets.size > 10_000) {
        for (const [k, v] of buckets) if (v.resetAt <= agora) buckets.delete(k);
      }
    }
    bucket.count += 1;
    res.once('finish', () => {
      if (res.statusCode !== 401) {
        const atual = buckets.get(chave);
        if (atual) atual.count = Math.max(0, atual.count - 1);
      }
    });
    return next();
  };
}
