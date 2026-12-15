import crypto from 'node:crypto';

export function requestContext({ logger }) {
  return (req, res, next) => {
    const requisicaoId = crypto.randomUUID();
    req.requisicaoId = requisicaoId;
    res.setHeader('X-Request-Id', requisicaoId);
    const inicio = process.hrtime.bigint();

    res.on('finish', () => {
      const duracaoMs = Number(process.hrtime.bigint() - inicio) / 1_000_000;
      const rota = req.route
        ? `${req.baseUrl}${req.route.path}`
        : 'nao_encontrada';
      logger.info({
        evento: 'requisicao',
        requisicaoId,
        metodo: req.method,
        rota,
        situacao: res.statusCode,
        duracaoMs: Math.round(duracaoMs * 100) / 100,
      });
    });
    next();
  };
}
