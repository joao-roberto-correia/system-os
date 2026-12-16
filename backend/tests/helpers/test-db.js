import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import dbTest from '../../../database/test_schema_v3.js';

const { splitSqlScript, rewriteForSchema } = dbTest;
const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '..', '..', '..');

export function mysqlTestConfig() {
  const env = process.env;
  if (!env.SYSOS_TEST_MYSQL_USER) {
    throw new Error('Defina SYSOS_TEST_MYSQL_USER e SYSOS_TEST_MYSQL_PASSWORD para a suíte do Bloco 2.');
  }
  if (env.SYSOS_TEST_MYSQL_PASSWORD === undefined) {
    throw new Error('Defina SYSOS_TEST_MYSQL_PASSWORD (pode ser vazia).');
  }
  const host = env.SYSOS_TEST_MYSQL_HOST || '127.0.0.1';
  if (!['127.0.0.1', 'localhost', '::1'].includes(host)) {
    throw new Error('A suíte do Bloco 2 só executa contra MySQL local descartável.');
  }
  return {
    host,
    port: Number(env.SYSOS_TEST_MYSQL_PORT || 3306),
    user: env.SYSOS_TEST_MYSQL_USER,
    password: env.SYSOS_TEST_MYSQL_PASSWORD,
  };
}

export async function createTestDatabase() {
  const base = mysqlTestConfig();
  const schema = `sysos_b2_test_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const admin = await mysql.createConnection({
    ...base,
    charset: 'utf8mb4',
    timezone: 'Z',
    dateStrings: true,
    multipleStatements: false,
    ...(['127.0.0.1', 'localhost'].includes(base.host) ? { allowPublicKeyRetrieval: true } : {}),
  });
  try {
    const [[versao]] = await admin.query('SELECT VERSION() AS version');
    if (!/^8\.0\.46(?:[-+].*)?$/.test(versao.version)) {
      throw new Error(`MySQL 8.0.46 é obrigatório; recebido ${versao.version}.`);
    }
    const arquivos = [
      'database/001_System_OS_Banco_V3_0_Workbench.sql',
      'database/002_revisao_v3_0.sql',
      'database/003_sessoes_bloco2.sql',
    ];
    for (let i = 0; i < arquivos.length; i += 1) {
      const sql = await fs.readFile(path.join(raiz, arquivos[i]), 'utf8');
      const preparado = rewriteForSchema(sql, schema, arquivos[i], i === 0);
      for (const comando of splitSqlScript(preparado)) await admin.query(comando.text);
      if (i + 1 < arquivos.length) await admin.query(`USE \`${schema}\``);
    }
    return {
      schema,
      dbConfig: { ...base, database: schema },
      async drop() {
        await admin.query(`DROP DATABASE \`${schema}\``);
      },
      async close() {
        await admin.end();
      },
    };
  } catch (error) {
    await admin.query(`DROP DATABASE IF EXISTS \`${schema}\``).catch(() => {});
    await admin.end().catch(() => {});
    throw error;
  }
}
