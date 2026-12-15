import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';
import { createPool } from '../src/db.js';
import { silentLogger } from '../src/logger.js';
import { createPasswordService } from '../src/security/password.js';
import { createApp } from '../src/app.js';
import { createTestDatabase, mysqlTestConfig } from './helpers/test-db.js';

const baseMysql = mysqlTestConfig();

function listen(app) {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1');
    server.once('listening', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
    server.once('error', reject);
  });
}

test('Bloco 5 — front-end estático e API na mesma origem', async () => {
  const database = await createTestDatabase();
  const pool = createPool({ ...database.dbConfig, connectionLimit: 4 });
  let server;
  try {
    const config = loadConfig({
      NODE_ENV: 'test', DB_HOST: baseMysql.host, DB_PORT: String(baseMysql.port),
      DB_USER: baseMysql.user, DB_PASSWORD: baseMysql.password, DB_NAME: database.schema,
      COOKIE_SECURE: 'false', LOGIN_RATE_MAX: '100',
      ARGON2_MEMORY_KIB: '8192', ARGON2_TIME_COST: '1',
    });
    const passwords = await createPasswordService(config.argon2);
    const { app } = await createApp({ config, pool, logger: silentLogger, passwords });
    const escutando = await listen(app);
    server = escutando.server;
    const base = escutando.url;

    const index = await fetch(`${base}/`);
    assert.equal(index.status, 200);
    assert.match(index.headers.get('content-type') || '', /text\/html/);
    const html = await index.text();
    assert.match(html, /System OS/);
    assert.match(html, /js\/api-integration\.js/);
    assert.ok(html.indexOf('js/api.js') < html.indexOf('js/core.js'));

    const apiJs = await fetch(`${base}/js/api.js`);
    assert.equal(apiJs.status, 200);
    assert.match(apiJs.headers.get('content-type') || '', /javascript/);
    assert.match(await apiJs.text(), /credentials: 'include'/);

    const css = await fetch(`${base}/css/base.css`);
    assert.equal(css.status, 200);

    const semSessao = await fetch(`${base}/api/v1/sessoes/atual`);
    assert.equal(semSessao.status, 401);
    assert.match(semSessao.headers.get('content-type') || '', /application\/json/);
    assert.equal((await semSessao.json()).erro.codigo, 'NAO_AUTENTICADO');

    const [cargos] = await pool.query(
      `SELECT c.id_cargo FROM cargo c JOIN nivel_acesso n ON n.id_nivel_acesso = c.id_nivel_acesso
        WHERE c.nome_cargo = 'Administrador' AND n.nome_nivel = 'Administrador'`,
    );
    const [end] = await pool.query(
      `INSERT INTO endereco (cep, logradouro, numero, complemento, bairro, cidade, uf)
       VALUES ('60000000', 'Rua Estática', '1', NULL, 'Centro', 'Fortaleza', 'CE')`,
    );
    const [func] = await pool.query(
      `INSERT INTO funcionario (nome, cpf, id_endereco, id_cargo, status)
       VALUES ('Administrador Navegador', '52998224725', ?, ?, 'Ativo')`,
      [end.insertId, cargos[0].id_cargo],
    );
    const hash = await passwords.hash('SenhaNavegador123');
    await pool.query(
      `INSERT INTO usuario (login, senha_hash, id_funcionario, deve_trocar_senha)
       VALUES ('admin@teste.local', ?, ?, 0)`,
      [hash, func.insertId],
    );

    const login = await fetch(`${base}/api/v1/sessoes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ login: 'admin@teste.local', senha: 'SenhaNavegador123' }),
    });
    assert.equal(login.status, 201);
    const cookie = login.headers.getSetCookie()[0].split(';')[0];
    assert.match(cookie, /^sysos_sid=/);
    const { csrfToken } = await login.json();
    const atual = await fetch(`${base}/api/v1/sessoes/atual`, { headers: { cookie } });
    assert.equal(atual.status, 200);
    assert.equal((await atual.json()).csrfToken, csrfToken);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool.end().catch(() => {});
    await database.drop().catch(() => {});
    await database.close().catch(() => {});
  }
});
