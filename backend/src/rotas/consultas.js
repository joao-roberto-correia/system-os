import { Router } from 'express';
import { asyncHandler } from './helpers.js';

export function createConsultasRouter({ service, middleware }) {
  const router = Router();

  router.get('/eventos', middleware.exigirAutenticacao, asyncHandler(async (req, res) => {
    res.status(200).json(await service.listarEventos(req.auth, req.query));
  }));

  router.get('/painel/resumo', middleware.exigirAutenticacao, asyncHandler(async (req, res) => {
    res.status(200).json(await service.resumoPainel(req.auth));
  }));

  return router;
}
