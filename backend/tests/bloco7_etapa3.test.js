import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';
import { createPool } from '../src/db.js';
import { silentLogger } from '../src/logger.js';
import { createPasswordService } from '../src/security/password.js';
import { createApp } from '../src/app.js';
import { createTestDatabase, mysqlTestConfig } from './helpers/test-db.js';

const baseMysql = mysqlTestConfig();

function clientFor(baseUrl) {
  return {
    cookie: null,
    async request(method, caminho, { body, csrf, headers = {} } = {}) {
      const h = { ...headers };
      if (this.cookie) h.cookie = `sysos_sid=${this.cookie}`;
      let payload;
      if (body !== undefined) {
        h['content-type'] = 'application/json';
        payload = JSON.stringify(body);
      }
      if (csrf) h['x-csrf-token'] = csrf;
      const resposta = await fetch(`${baseUrl}${caminho}`, { method, headers: h, body: payload });
      for (const item of resposta.headers.getSetCookie()) {
        if (!item.startsWith('sysos_sid=')) continue;
        const valor = item.slice('sysos_sid='.length).split(';')[0];
        this.cookie = valor === '' ? null : valor;
      }
      const texto = await resposta.text();
      let json = null;
      if (texto) { try { json = JSON.parse(texto); } catch { json = null; } }
      return { status: resposta.status, headers: resposta.headers, text: texto, json };
    },
  };
}

function listen(app) {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1');
    server.once('listening', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
    server.once('error', reject);
  });
}
const close = (server) => new Promise((resolve) => server.close(resolve));

function cpfDe(base) {
  const c = base.padStart(9, '0').slice(-9);
  const calc = (pos) => {
    let soma = 0;
    for (let i = 0; i < pos; i += 1) soma += Number(c[i]) * (pos + 1 - i);
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const d1 = calc(9);
  const c1 = `${c}${d1}`;
  let soma = 0;
  for (let i = 0; i < 10; i += 1) soma += Number(c1[i]) * (11 - i);
  const r = soma % 11;
  return `${c1}${r < 2 ? 0 : 11 - r}`;
}

test('Bloco 7 — Etapa 3: cargos e filtro combinado de funcionários (QA-07)', async (t) => {
  const database = await createTestDatabase();
  let pool;
  let server;
  let baseUrl;
  let passwordService;
  let seq = 0;
  const cargoIds = {};
  const SENHA = 'SenhaSegura1234';

  async function criarUsuarioDireto(nome, cargoBanco, status = 'Ativo') {
    const n = ++seq;
    const login = `etapa3.${n}@teste.local`;
    const idEndereco = (await pool.query(
      `INSERT INTO endereco (cep, logradouro, numero, complemento, bairro, cidade, uf)
       VALUES ('60000000', 'Rua Etapa 3', ?, NULL, 'Centro', 'Fortaleza', 'CE')`,
      [String(n)],
    ))[0].insertId;
    const idFuncionario = (await pool.query(
      `INSERT INTO funcionario (nome, cpf, id_endereco, id_cargo, status)
       VALUES (?, ?, ?, ?, ?)`,
      [nome, cpfDe(`4000000${String(n).padStart(2, '0')}`), idEndereco, cargoIds[cargoBanco], status],
    ))[0].insertId;
    const hash = await passwordService.hash(SENHA);
    await pool.query(
      `INSERT INTO usuario (login, senha_hash, id_funcionario, deve_trocar_senha)
       VALUES (?, ?, ?, 0)`,
      [login, hash, idFuncionario],
    );
    return { id: idFuncionario, nome, login, senha: SENHA };
  }

  async function entrar(emailLogin, senha = SENHA) {
    const cliente = clientFor(baseUrl);
    const resposta = await cliente.request('POST', '/api/v1/sessoes', {
      body: { login: emailLogin, senha },
    });
    assert.equal(resposta.status, 201, resposta.text);
    return { cliente, csrf: resposta.json.csrfToken, usuario: resposta.json.usuario };
  }

  try {
    pool = createPool({ ...database.dbConfig, connectionLimit: 4 });
    const [cargos] = await pool.query('SELECT id_cargo, nome_cargo FROM cargo');
    for (const row of cargos) cargoIds[row.nome_cargo] = row.id_cargo;
    const config = loadConfig({
      NODE_ENV: 'test', DB_HOST: baseMysql.host, DB_PORT: String(baseMysql.port),
      DB_USER: baseMysql.user, DB_PASSWORD: baseMysql.password, DB_NAME: database.schema,
      COOKIE_SECURE: 'false', LOGIN_RATE_MAX: '500',
      ARGON2_MEMORY_KIB: '8192', ARGON2_TIME_COST: '1',
    });
    passwordService = await createPasswordService(config.argon2);
    const { app } = await createApp({ config, pool, logger: silentLogger, passwords: passwordService });
    const escutando = await listen(app);
    server = escutando.server;
    baseUrl = escutando.url;

    const adminUser = await criarUsuarioDireto('Administrador Etapa3', 'Administrador');
    for (let i = 1; i <= 12; i += 1) {
      await criarUsuarioDireto(`Cargo Teste Técnico ${String(i).padStart(2, '0')}`, 'Tecnico');
    }
    for (let i = 1; i <= 3; i += 1) {
      await criarUsuarioDireto(`Cargo Teste Técnico Inativo ${String(i).padStart(2, '0')}`, 'Tecnico', 'Inativo');
    }
    for (let i = 1; i <= 2; i += 1) {
      await criarUsuarioDireto(`Cargo Teste Atendente ${String(i).padStart(2, '0')}`, 'Atendente');
    }
    let admin;
    let tecnico;

    await t.test('GET /funcionarios/cargos exige sessão e lê os cargos existentes do banco', async () => {
      const anonimo = clientFor(baseUrl);
      const semSessao = await anonimo.request('GET', '/api/v1/funcionarios/cargos');
      assert.equal(semSessao.status, 401);

      admin = await entrar(adminUser.login);
      const resposta = await admin.cliente.request('GET', '/api/v1/funcionarios/cargos');
      assert.equal(resposta.status, 200, resposta.text);
      const [rows] = await pool.query(
        `SELECT c.nome_cargo, n.nome_nivel
           FROM cargo c JOIN nivel_acesso n ON n.id_nivel_acesso = c.id_nivel_acesso
          ORDER BY c.id_cargo`,
      );
      const mapa = { Tecnico: 'Técnico', Atendente: 'Atendente', Administrador: 'Administrador' };
      const esperado = rows.map((r) => mapa[r.nome_cargo]).filter(Boolean);
      assert.deepEqual(resposta.json.cargos, esperado);
      assert.ok(resposta.json.cargos.includes('Técnico'));
      assert.ok(resposta.json.cargos.includes('Atendente'));
      assert.ok(resposta.json.cargos.includes('Administrador'));
      assert.ok(!resposta.text.includes('senha'));

      tecnico = await entrar(`etapa3.2@teste.local`);
      const respostaPadrao = await tecnico.cliente.request('GET', '/api/v1/funcionarios/cargos');
      assert.equal(respostaPadrao.status, 200);
      assert.deepEqual(respostaPadrao.json.cargos, esperado);
    });

    await t.test('GET /funcionarios combina cargo, busca e situação sobre todos os registros', async () => {
      const listar = (query) => admin.cliente.request('GET', `/api/v1/funcionarios${query}`);
      const tenc = encodeURIComponent('Técnico');
      const atend = encodeURIComponent('Atendente');

      const todosTecnicosP1 = await listar(`?cargo=${tenc}&porPagina=10`);
      assert.equal(todosTecnicosP1.status, 200, todosTecnicosP1.text);
      assert.equal(todosTecnicosP1.json.total, 15);
      assert.equal(todosTecnicosP1.json.pagina, 1);
      assert.equal(todosTecnicosP1.json.totalPaginas, 2);
      assert.equal(todosTecnicosP1.json.itens.length, 10);
      assert.ok(todosTecnicosP1.json.itens.every((f) => f.cargo === 'Técnico'));

      const todosTecnicosP2 = await listar(`?cargo=${tenc}&porPagina=10&pagina=2`);
      assert.equal(todosTecnicosP2.status, 200);
      assert.equal(todosTecnicosP2.json.total, 15);
      assert.equal(todosTecnicosP2.json.itens.length, 5);
      assert.ok(todosTecnicosP2.json.itens.every((f) => f.cargo === 'Técnico'));

      const tecnicosAtivos = await listar(`?cargo=${tenc}&status=Ativo&porPagina=10`);
      assert.equal(tecnicosAtivos.json.total, 12);
      assert.equal(tecnicosAtivos.json.itens.length, 10);
      assert.ok(tecnicosAtivos.json.itens.every((f) => f.cargo === 'Técnico' && f.status === 'Ativo'));

      const tecnicosInativos = await listar(`?cargo=${tenc}&status=Inativo&porPagina=10`);
      assert.equal(tecnicosInativos.json.total, 3);
      assert.ok(tecnicosInativos.json.itens.every((f) => f.cargo === 'Técnico' && f.status === 'Inativo'));

      const semInterseccao = await listar(`?cargo=${tenc}&status=Ativo&busca=Inativo&porPagina=10`);
      assert.equal(semInterseccao.status, 200);
      assert.equal(semInterseccao.json.total, 0, 'todos os filtros são combinados no servidor');
      assert.equal(semInterseccao.json.itens.length, 0);

      const atendentes = await listar(`?cargo=${atend}&status=Ativo&busca=Atendente&porPagina=10`);
      assert.equal(atendentes.json.total, 2);
      assert.ok(atendentes.json.itens.every((f) => f.cargo === 'Atendente'));

      const atendente01 = await listar(`?cargo=${atend}&status=Ativo&busca=${encodeURIComponent('Atendente 01')}&porPagina=10`);
      assert.equal(atendente01.json.total, 1);
      assert.equal(atendente01.json.itens[0].nome, 'Cargo Teste Atendente 01');

      const semCargo = await listar('?status=Ativo&busca=Cargo%20Teste&porPagina=5');
      assert.equal(semCargo.status, 200);
      assert.equal(semCargo.json.total, 14);
      assert.equal(semCargo.json.totalPaginas, 3);
      assert.equal(semCargo.json.itens.length, 5);

      const admins = await listar(`?cargo=${encodeURIComponent('Administrador')}&status=Ativo&busca=Administrador&porPagina=10`);
      assert.equal(admins.json.total, 1);
      assert.equal(admins.json.itens[0].id, adminUser.id);

      const invalido = await listar('?cargo=Inexistente');
      assert.equal(invalido.status, 400);
      assert.equal(invalido.json.erro.codigo, 'REQUISICAO_INVALIDA');
    });
  } finally {
    if (server) await close(server);
    if (pool) await pool.end().catch(() => {});
    await database.drop().catch(() => {});
    await database.close().catch(() => {});
  }
});
