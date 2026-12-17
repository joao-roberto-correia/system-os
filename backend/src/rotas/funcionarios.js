import { Router } from 'express';
import { parseId } from '../cadastros/common.js';
import { asyncHandler } from './helpers.js';

export function createFuncionariosRouter({ service, middleware, idempotency = (req, res, next) => next() }) {
  const router = Router();
  router.use(middleware.exigirAutenticacao);

  router.get('/', asyncHandler(async (req, res) => {
    res.status(200).json(await service.listar(req.auth, req.query));
  }));

  router.get('/cargos', asyncHandler(async (req, res) => {
    res.status(200).json(await service.listarCargos(req.auth));
  }));

  router.post('/', middleware.exigirAdmin, idempotency, asyncHandler(async (req, res) => {
    const resultado = await service.criar(req.auth, req.body);
    res.setHeader('ETag', resultado.etag);
    res.setHeader('Location', `/api/v1/funcionarios/${resultado.funcionario.id}`);
    res.status(201).json(resultado.funcionario);
  }));

  router.get('/:id', asyncHandler(async (req, res) => {
    const resultado = await service.detalhe(req.auth, parseId(req.params.id));
    res.setHeader('ETag', resultado.etag);
    res.status(200).json(resultado.funcionario);
  }));

  router.put('/:id', middleware.exigirAdmin, asyncHandler(async (req, res) => {
    const resultado = await service.atualizar(
      req.auth, parseId(req.params.id), req.body, req.get('if-match'),
    );
    res.setHeader('ETag', resultado.etag);
    res.status(200).json(resultado.funcionario);
  }));

  router.patch('/:id/situacao', middleware.exigirAdmin, asyncHandler(async (req, res) => {
    const resultado = await service.alterarSituacao(
      req.auth, parseId(req.params.id), req.body, req.get('if-match'),
    );
    res.setHeader('ETag', resultado.etag);
    const corpo = resultado.ordensNaoEncerradasPendentes
      ? { ...resultado.funcionario, ordensNaoEncerradasPendentes: resultado.ordensNaoEncerradasPendentes }
      : resultado.funcionario;
    res.status(200).json(corpo);
  }));

  router.post('/:id/senha', middleware.exigirAdmin, asyncHandler(async (req, res) => {
    const resultado = await service.redefinirSenha(
      req.auth, parseId(req.params.id), req.body, req.get('if-match'),
    );
    res.setHeader('ETag', resultado.etag);
    res.status(204).end();
  }));

  router.get('/:id/historico-os', asyncHandler(async (req, res) => {
    res.status(200).json(await service.historico(req.auth, parseId(req.params.id), req.query));
  }));

  return router;
}
