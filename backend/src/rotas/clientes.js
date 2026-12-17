import { Router } from 'express';
import { parseId } from '../cadastros/common.js';
import { asyncHandler } from './helpers.js';

export function createClientesRouter({ service, middleware, idempotency = (req, res, next) => next() }) {
  const router = Router();
  router.use(middleware.exigirAutenticacao);

  router.get('/', asyncHandler(async (req, res) => {
    res.status(200).json(await service.listar(req.auth, req.query));
  }));

  router.post('/', idempotency, asyncHandler(async (req, res) => {
    const resultado = await service.criar(req.auth, req.body);
    res.setHeader('ETag', resultado.etag);
    res.setHeader('Location', `/api/v1/clientes/${resultado.cliente.id}`);
    res.status(201).json(resultado.cliente);
  }));

  router.get('/:id', asyncHandler(async (req, res) => {
    const resultado = await service.detalhe(req.auth, parseId(req.params.id));
    res.setHeader('ETag', resultado.etag);
    res.status(200).json(resultado.cliente);
  }));

  router.put('/:id', asyncHandler(async (req, res) => {
    const resultado = await service.atualizar(
      req.auth, parseId(req.params.id), req.body, req.get('if-match'),
    );
    res.setHeader('ETag', resultado.etag);
    res.status(200).json(resultado.cliente);
  }));

  router.patch('/:id/situacao', asyncHandler(async (req, res) => {
    const resultado = await service.alterarSituacao(
      req.auth, parseId(req.params.id), req.body, req.get('if-match'),
    );
    res.setHeader('ETag', resultado.etag);
    res.status(200).json(resultado.cliente);
  }));

  router.get('/:id/historico-os', asyncHandler(async (req, res) => {
    res.status(200).json(await service.historico(req.auth, parseId(req.params.id), req.query));
  }));

  return router;
}
