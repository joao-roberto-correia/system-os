import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { loadConfig } from './config.js';
import { createLogger } from './logger.js';
import { createPool } from './db.js';
import { createPasswordService } from './security/password.js';
import { createApp } from './app.js';

const aqui = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(aqui, '..', '.env') });

async function iniciar() {
  const config = loadConfig(process.env);
  const logger = createLogger();
  const pool = createPool(config.db);
  const passwords = await createPasswordService(config.argon2);
  const { app } = await createApp({ config, pool, logger, passwords });
  const server = app.listen(config.port, config.host, () => {
    logger.info({ evento: 'servidor_iniciado', host: config.host, porta: config.port });
  });

  let encerrando = false;
  const encerrar = () => {
    if (encerrando) return;
    encerrando = true;
    server.close(async () => {
      await pool.end().catch(() => {});
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', encerrar);
  process.on('SIGINT', encerrar);
}

iniciar().catch((error) => {
  console.error(`Falha ao iniciar a API: ${error.message}`);
  process.exit(1);
});
