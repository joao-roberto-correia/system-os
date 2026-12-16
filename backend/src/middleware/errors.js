import { AppError, errors } from '../errors.js';

function envelope(req, status, codigo, mensagem, extras = {}) {
  const erro = {
    codigo,
    mensagem,
    ...(extras.campos?.length ? { campos: extras.campos } : {}),
    ...(extras.motivo ? { motivo: extras.motivo } : {}),
    requisicaoId: req.requisicaoId,
  };
  return { erro };
}

export function notFoundHandler(req, res) {
  const error = errors.naoEncontrado();
  res.status(error.status).json(envelope(req, error.status, error.codigo, error.mensagem));
}

export function errorHandler({ logger }) {
  return (error, req, res, next) => {
    if (res.headersSent) return next(error);

    let appError = error;
    if (!(error instanceof AppError)) {
      if (error?.type === 'entity.parse.failed' || error?.type === 'entity.too.large'
        || error?.type === 'encoding.unsupported') {
        appError = errors.requisicaoInvalida();
      } else if (['ECONNREFUSED', 'ETIMEDOUT', 'PROTOCOL_CONNECTION_LOST', 'POOL_CLOSED'].includes(error?.code)) {
        appError = errors.indisponivel();
        logger.error({ evento: 'banco_indisponivel', requisicaoId: req.requisicaoId, codigo: error.code });
      } else {
        appError = errors.erroInterno();
        logger.error({
          evento: 'erro_interno',
          requisicaoId: req.requisicaoId,
          nome: error?.name || 'Error',
          codigo: error?.code || 'SEM_CODIGO',
        });
      }
    }

    if (appError.headers) {
      for (const [nome, valor] of Object.entries(appError.headers)) res.setHeader(nome, valor);
    }
    res.status(appError.status).json(envelope(
      req,
      appError.status,
      appError.codigo,
      appError.mensagem,
      { campos: appError.campos, motivo: appError.motivo },
    ));
  };
}
