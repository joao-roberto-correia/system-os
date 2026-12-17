import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import helmet from 'helmet';
import { createPasswordService } from './security/password.js';
import { createSessionService } from './auth/session-service.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createLoginRateLimiter } from './middleware/login-rate-limit.js';
import { createIdempotencyMiddleware } from './middleware/idempotency.js';
import { requireJsonBody } from './middleware/json.js';
import { requestContext } from './middleware/request-context.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import { createSessionsRouter } from './routes/sessions.js';
import { createClientesRouter } from './rotas/clientes.js';
import { createFuncionariosRouter } from './rotas/funcionarios.js';
import { createOrdensRouter } from './rotas/ordens.js';
import { createClientesService } from './cadastros/clientes-service.js';
import { createFuncionariosService } from './cadastros/funcionarios-service.js';
import { createOrdensService } from './cadastros/ordens-service.js';
import { createConsultasService } from './cadastros/consultas-service.js';
import { createConsultasRouter } from './rotas/consultas.js';

export async function createApp({
  config, pool, logger, clock = () => new Date(), passwords, extraRoutes,
}) {
  const passwordService = passwords || await createPasswordService(config.argon2);
  const sessionService = createSessionService({
    pool, config, passwords: passwordService, clock,
  });
  const middleware = createAuthMiddleware({ sessionService, config });
  const loginRateLimit = createLoginRateLimiter({
    windowMs: config.loginRate.windowMs,
    max: config.loginRate.max,
    clock,
  });
  const idempotency = createIdempotencyMiddleware({ clock });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(requestContext({ logger }));
  app.use(requireJsonBody);
  app.use(express.json({ limit: '16kb', strict: true, type: 'application/json' }));

  app.get('/api/v1/saude', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ status: 'ok' });
  });

  const api = express.Router();
  api.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  api.use(middleware.carregarSessao);
  api.use(middleware.bloquearTrocaPendente);
  api.use(middleware.exigirCsrf);
  api.use('/sessoes', loginRateLimitAtLogin(loginRateLimit), createSessionsRouter({
    sessionService, config, middleware,
  }));
  api.use('/clientes', createClientesRouter({
    service: createClientesService({ pool }), middleware, idempotency,
  }));
  api.use('/funcionarios', createFuncionariosRouter({
    service: createFuncionariosService({ pool, passwords: passwordService }), middleware, idempotency,
  }));
  api.use('/ordens-servico', createOrdensRouter({
    service: createOrdensService({ pool, clock }), middleware, idempotency,
  }));
  api.use(createConsultasRouter({
    service: createConsultasService({ pool }), middleware,
  }));
  if (extraRoutes) extraRoutes(api, middleware);
  app.use('/api/v1', api);

  const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'frontend');
  app.use(express.static(frontendDir, { index: 'index.html', dotfiles: 'deny' }));

  app.use(notFoundHandler);
  app.use(errorHandler({ logger }));

  return { app, services: { sessionService, passwordService, sessionMiddleware: middleware } };
}

function loginRateLimitAtLogin(loginRateLimit) {
  return (req, res, next) => {
    if (req.method === 'POST' && (req.path === '/' || req.path === '')) {
      return loginRateLimit(req, res, next);
    }
    return next();
  };
}
