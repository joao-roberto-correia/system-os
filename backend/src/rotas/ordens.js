import { Router } from 'express';
import { parseId } from '../cadastros/common.js';
import { asyncHandler } from './helpers.js';

export function createOrdensRouter({ service, middleware }) {
  const router = Router();
  router.use(middleware.exigirAutenticacao);

  router.get('/:id', asyncHandler(async (req, res) => {
    const resultado = await service.detalhe(req.auth, parseId(req.params.id));
    res.setHeader('ETag', resultado.etag);
    res.status(200).json(resultado.ordem);
  }));

  router.post('/:id/responsavel', middleware.exigirAdmin, asyncHandler(async (req, res) => {
    const resultado = await service.reatribuir(
      req.auth, parseId(req.params.id), req.body, req.get('if-match'),
    );
    res.setHeader('ETag', resultado.etag);
    res.status(200).json(resultado.ordem);
  }));

  return router;
}
