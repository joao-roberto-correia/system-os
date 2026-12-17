import { Router } from 'express';
import { parseId } from '../cadastros/common.js';
import { asyncHandler } from './helpers.js';

export function createOrdensRouter({ service, middleware, idempotency = (req, res, next) => next() }) {
  const router = Router();
  router.use(middleware.exigirAutenticacao);

  router.get('/', asyncHandler(async (req, res) => {
    res.status(200).json(await service.listar(req.auth, req.query));
  }));

  router.post('/', idempotency, asyncHandler(async (req, res) => {
    const resultado = await service.criar(req.auth, req.body);
    res.setHeader('ETag', resultado.etag);
    res.setHeader('Location', `/api/v1/ordens-servico/${resultado.ordem.id}`);
    res.status(201).json(resultado.ordem);
  }));

  router.get('/:id', asyncHandler(async (req, res) => {
    const resultado = await service.detalhe(req.auth, parseId(req.params.id));
    res.setHeader('ETag', resultado.etag);
    res.status(200).json(resultado.ordem);
  }));

  router.put('/:id/dados-iniciais', asyncHandler(async (req, res) => {
    const resultado = await service.dadosIniciais(
      req.auth, parseId(req.params.id), req.body, req.get('if-match'),
    );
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

  router.get('/:id/diagnostico', asyncHandler(async (req, res) => {
    const resultado = await service.obterDiagnostico(req.auth, parseId(req.params.id));
    res.setHeader('ETag', resultado.etag);
    res.status(200).json(resultado.diagnostico);
  }));

  router.put('/:id/diagnostico', asyncHandler(async (req, res) => {
    const resultado = await service.salvarDiagnostico(
      req.auth, parseId(req.params.id), req.body, req.get('if-match'),
    );
    res.setHeader('ETag', resultado.etag);
    res.status(200).json(resultado.diagnostico);
  }));

  router.get('/:id/orcamento', asyncHandler(async (req, res) => {
    const resultado = await service.obterOrcamento(req.auth, parseId(req.params.id));
    res.setHeader('ETag', resultado.etag);
    res.status(200).json(resultado.orcamento);
  }));

  router.put('/:id/orcamento', asyncHandler(async (req, res) => {
    const resultado = await service.salvarOrcamento(
      req.auth, parseId(req.params.id), req.body, req.get('if-match'),
    );
    res.setHeader('ETag', resultado.etag);
    res.status(200).json(resultado.orcamento);
  }));

  router.post('/:id/orcamento/decisao', asyncHandler(async (req, res) => {
    const resultado = await service.decidirOrcamento(
      req.auth, parseId(req.params.id), req.body, req.get('if-match'),
    );
    res.setHeader('ETag', resultado.etag);
    res.status(200).json(resultado.ordem);
  }));

  router.get('/:id/finalizacao', asyncHandler(async (req, res) => {
    const resultado = await service.obterFinalizacao(req.auth, parseId(req.params.id));
    res.setHeader('ETag', resultado.etag);
    res.status(200).json(resultado.finalizacao);
  }));

  router.put('/:id/finalizacao/rascunho', asyncHandler(async (req, res) => {
    const resultado = await service.salvarRascunho(
      req.auth, parseId(req.params.id), req.body, req.get('if-match'),
    );
    res.setHeader('ETag', resultado.etag);
    res.status(200).json(resultado.finalizacao);
  }));

  router.post('/:id/finalizacao/autorizacao', asyncHandler(async (req, res) => {
    const resultado = await service.autorizarAcrescimo(
      req.auth, parseId(req.params.id), req.body, req.get('if-match'),
    );
    res.setHeader('ETag', resultado.etag);
    res.status(200).json(resultado.finalizacao);
  }));

  router.post('/:id/finalizacao/concluir', asyncHandler(async (req, res) => {
    const resultado = await service.concluir(
      req.auth, parseId(req.params.id), req.body, req.get('if-match'),
    );
    res.setHeader('ETag', resultado.etag);
    res.status(200).json(resultado.ordem);
  }));

  router.post('/:id/arquivamento', middleware.exigirAdmin, asyncHandler(async (req, res) => {
    const resultado = await service.arquivar(
      req.auth, parseId(req.params.id), req.body, req.get('if-match'),
    );
    res.setHeader('ETag', resultado.etag);
    res.status(200).json(resultado.ordem);
  }));

  return router;
}
