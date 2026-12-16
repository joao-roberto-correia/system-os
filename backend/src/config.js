function required(env, name) {
  const value = env[name];
  if (value === undefined || value === '') {
    throw new Error(`Variável de ambiente obrigatória ausente: ${name}`);
  }
  return value;
}

function integer(env, name, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  if (!/^\d+$/.test(raw)) throw new Error(`${name} deve ser um inteiro não negativo.`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} está fora do intervalo permitido.`);
  }
  return value;
}

function boolean(env, name, fallback) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new Error(`${name} deve ser true ou false.`);
}

export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  const port = integer(env, 'PORT', 3000, { min: 1, max: 65535 });
  const dbHost = env.DB_HOST || '127.0.0.1';
  const dbPort = integer(env, 'DB_PORT', 3306, { min: 1, max: 65535 });
  const cookieSecure = boolean(env, 'COOKIE_SECURE', nodeEnv === 'production');

  if (nodeEnv === 'production' && !cookieSecure) {
    throw new Error('COOKIE_SECURE deve ser true em produção.');
  }

  const sessionIdleMinutes = integer(env, 'SESSION_IDLE_MINUTES', 30, { min: 1, max: 1440 });
  const sessionAbsoluteHours = integer(env, 'SESSION_ABSOLUTE_HOURS', 8, { min: 1, max: 168 });
  const idleMs = sessionIdleMinutes * 60_000;
  const absoluteMs = sessionAbsoluteHours * 60 * 60_000;
  if (idleMs > absoluteMs) {
    throw new Error('A inatividade da sessão não pode superar sua duração absoluta.');
  }

  return {
    nodeEnv,
    host: env.HOST || '127.0.0.1',
    port,
    trustProxy: boolean(env, 'TRUST_PROXY', false),
    db: {
      host: dbHost,
      port: dbPort,
      user: required(env, 'DB_USER'),
      password: env.DB_PASSWORD === undefined ? required(env, 'DB_PASSWORD') : env.DB_PASSWORD,
      database: required(env, 'DB_NAME'),
    },
    cookie: {
      name: 'sysos_sid',
      secure: cookieSecure,
      path: '/api/v1',
      maxAgeMs: absoluteMs,
    },
    session: {
      idleMs,
      absoluteMs,
      touchIntervalMs: Math.min(5 * 60_000, Math.floor(idleMs / 2)),
    },
    loginRate: {
      windowMs: integer(env, 'LOGIN_RATE_WINDOW_MINUTES', 15, { min: 1, max: 1440 }) * 60_000,
      max: integer(env, 'LOGIN_RATE_MAX', 10, { min: 1, max: 1000 }),
    },
    argon2: {
      memoryCost: integer(env, 'ARGON2_MEMORY_KIB', 19456, { min: 8192, max: 524288 }),
      timeCost: integer(env, 'ARGON2_TIME_COST', 2, { min: 1, max: 20 }),
      parallelism: integer(env, 'ARGON2_PARALLELISM', 1, { min: 1, max: 16 }),
      hashLength: 32,
    },
  };
}
