import test from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { loadConfig } from '../src/config.js';
import { createPool } from '../src/db.js';
import { createLogger } from '../src/logger.js';
import { createPasswordService } from '../src/security/password.js';
import { createApp } from '../src/app.js';
import { createTestDatabase, mysqlTestConfig } from './helpers/test-db.js';

const baseMysql = mysqlTestConfig();

function clientFor(baseUrl) {
  return {
    cookie: null,
    async request(method, caminho, { body, csrf, headers = {}, rawBody } = {}) {
      const h = { ...headers };
      if (this.cookie) h.cookie = `sysos_sid=${this.cookie}`;
      let payload;
      if (rawBody !== undefined) {
        payload = rawBody;
      } else if (body !== undefined) {
        h['content-type'] = h['content-type'] || 'application/json';
        payload = JSON.stringify(body);
      }
      if (csrf) h['x-csrf-token'] = csrf;
      const resposta = await fetch(`${baseUrl}${caminho}`, { method, headers: h, body: payload });
      const setCookies = resposta.headers.getSetCookie();
      for (const item of setCookies) {
        const inicio = item.indexOf('=');
        if (!item.startsWith('sysos_sid=') || inicio < 0) continue;
        const valor = item.slice(inicio + 1).split(';')[0];
        this.cookie = valor === '' ? null : valor;
      }
      const texto = await resposta.text();
      let json = null;
      if (texto) {
        try { json = JSON.parse(texto); } catch { json = null; }
      }
      return {
        status: resposta.status, headers: resposta.headers, setCookies, text: texto, json,
      };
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

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

test('Bloco 2 — sessão, CSRF, autorização e CLI', async (t) => {
  const database = await createTestDatabase();
  let pool;
  let server;
  let appPrincipal;
  let config;
  const logs = [];
  const stream = new Writable({ write(chunk, _enc, cb) { logs.push(chunk.toString()); cb(); } });
  const logger = createLogger({ stream });
  let agora = new Date('2026-12-15T12:00:00.000Z');
  const clock = () => new Date(agora);
  const avancar = (ms) => { agora = new Date(agora.getTime() + ms); };
  let sequencia = 1000;

  function configDoTeste(overrides = {}) {
    return loadConfig({
      NODE_ENV: 'test',
      DB_HOST: baseMysql.host,
      DB_PORT: String(baseMysql.port),
      DB_USER: baseMysql.user,
      DB_PASSWORD: baseMysql.password,
      DB_NAME: database.schema,
      COOKIE_SECURE: 'false',
      LOGIN_RATE_MAX: '50',
      ...overrides,
    });
  }

  async function criarFuncionario({
    cargo = 'Tecnico', status = 'Ativo', senha = 'SenhaSegura1234',
    exigirTroca = false, email,
  } = {}) {
    const n = ++sequencia;
    const endereco = (await pool.query(
      `INSERT INTO endereco (cep, logradouro, numero, complemento, bairro, cidade, uf)
       VALUES ('60000000', 'Rua de Teste', ?, NULL, 'Centro', 'Fortaleza', 'CE')`,
      [String(n)],
    ))[0].insertId;
    const id = (await pool.query(
      `INSERT INTO funcionario (nome, cpf, id_endereco, id_cargo, status)
       VALUES (?, ?, ?, ?, ?)`,
      [`Funcionário ${n}`, String(70000000000 + n), endereco, cargoIds[cargo], status],
    ))[0].insertId;
    const login = email || `func${n}@teste.local`;
    const hash = await passwordService.hash(senha);
    const idUsuario = (await pool.query(
      `INSERT INTO usuario (login, senha_hash, id_funcionario, deve_trocar_senha)
       VALUES (?, ?, ?, ?)`,
      [login, hash, id, exigirTroca ? 1 : 0],
    ))[0].insertId;
    return { id, idUsuario, email: login, senha, hash };
  }

  const sideEffects = { admin: 0, mutacao: 0 };
  function extraRoutes(api, middleware) {
    api.get('/teste/admin', middleware.exigirAutenticacao, middleware.exigirAdmin, (req, res) => {
      sideEffects.admin += 1;
      res.json({ ok: true });
    });
    api.get('/teste/normal', middleware.exigirAutenticacao, (req, res) => {
      res.json({ ok: true });
    });
    api.post('/teste/mutacao', middleware.exigirAutenticacao, (req, res) => {
      sideEffects.mutacao += 1;
      res.json({ ok: true });
    });
    api.get('/teste/erro-interno', () => {
      throw new Error('detalhe-interno-que-nao-pode-sair');
    });
  }

  let passwordService;
  let cargoIds;

  try {
    pool = createPool({ ...database.dbConfig, connectionLimit: 6 });
    const [cargos] = await pool.query('SELECT id_cargo, nome_cargo FROM cargo');
    cargoIds = Object.fromEntries(cargos.map((row) => [row.nome_cargo, row.id_cargo]));
    config = configDoTeste();
    passwordService = await createPasswordService(config.argon2);
    const criado = await createApp({
      config, pool, logger, clock, passwords: passwordService, extraRoutes,
    });
    appPrincipal = criado.app;
    const escutando = await listen(appPrincipal);
    server = escutando.server;
    const baseUrl = escutando.url;
    const servicos = criado.services;

    await t.test('login válido emite cookie e sessão consultável', async () => {
      avancar(16 * 60_000);
      const usuario = await criarFuncionario({ email: 'valido@teste.local' });
      const cliente = clientFor(baseUrl);
      const resposta = await cliente.request('POST', '/api/v1/sessoes', {
        body: { login: ' Valido@Teste.Local ', senha: usuario.senha },
      });
      assert.equal(resposta.status, 201);
      assert.ok(cliente.cookie);
      const cookie = resposta.setCookies.find((c) => c.startsWith('sysos_sid='));
      assert.match(cookie, /HttpOnly/i);
      assert.match(cookie, /SameSite=Strict/i);
      assert.match(cookie, /Path=\/api\/v1/i);
      assert.doesNotMatch(cookie, /Secure/i);
      assert.equal(resposta.json.usuario.login, usuario.email);
      assert.equal(resposta.json.usuario.exigirTrocaSenha, false);
      assert.equal(typeof resposta.json.csrfToken, 'string');
      assert.ok(!resposta.text.includes(usuario.hash));
      assert.ok(!resposta.text.includes(usuario.senha));
      assert.ok(!resposta.text.includes(cliente.cookie));

      const atual = await cliente.request('GET', '/api/v1/sessoes/atual');
      assert.equal(atual.status, 200);
      assert.equal(atual.headers.get('cache-control'), 'no-store');
      assert.equal(atual.json.usuario.email, undefined);
      assert.equal(atual.json.usuario.login, usuario.email);
      assert.equal(atual.json.csrfToken, resposta.json.csrfToken);
    });

    await t.test('credenciais inválidas, e-mail não e-mail e conta inativa são 401 genéricos', async () => {
      avancar(16 * 60_000);
      const ativo = await criarFuncionario({ email: 'ativo@teste.local' });
      const inativo = await criarFuncionario({ email: 'inativo@teste.local', status: 'Inativo' });
      const cliente = clientFor(baseUrl);
      const casos = [
        { login: 'inexistente@teste.local', senha: 'QualquerSenha123' },
        { login: ativo.email, senha: 'SenhaErrada1234' },
        { login: inativo.email, senha: inativo.senha },
        { login: '85999999999', senha: ativo.senha },
      ];
      const respostas = [];
      for (const body of casos) {
        const resposta = await cliente.request('POST', '/api/v1/sessoes', { body });
        assert.equal(resposta.status, 401);
        assert.equal(resposta.json.erro.codigo, 'CREDENCIAIS_INVALIDAS');
        respostas.push(resposta.json.erro.mensagem);
        assert.equal(cliente.cookie, null);
      }
      assert.equal(new Set(respostas).size, 1);
      const [sessoes] = await pool.query(
        'SELECT COUNT(*) AS n FROM sessao s JOIN usuario u ON u.id_usuario = s.id_usuario WHERE u.login IN (?, ?)',
        [ativo.email, inativo.email],
      );
      assert.equal(sessoes[0].n, 0);
    });

    await t.test('troca pendente bloqueia tudo exceto atual, senha e saída', async () => {
      avancar(16 * 60_000);
      const usuario = await criarFuncionario({
        email: 'pendente@teste.local', senha: 'Temporaria12345', exigirTroca: true,
      });
      const cliente = clientFor(baseUrl);
      const login = await cliente.request('POST', '/api/v1/sessoes', {
        body: { login: usuario.email, senha: usuario.senha },
      });
      assert.equal(login.status, 201);
      assert.equal(login.json.usuario.exigirTrocaSenha, true);
      const csrf = login.json.csrfToken;

      assert.equal((await cliente.request('GET', '/api/v1/sessoes/atual')).status, 200);
      assert.equal((await cliente.request('GET', '/api/v1/teste/normal')).status, 403);
      const bloqueadaAdmin = await cliente.request('GET', '/api/v1/teste/admin');
      assert.equal(bloqueadaAdmin.status, 403);
      assert.equal(bloqueadaAdmin.json.erro.codigo, 'TROCA_SENHA_OBRIGATORIA');
      const bloqueadaMutacao = await cliente.request('POST', '/api/v1/teste/mutacao', {
        csrf, body: {},
      });
      assert.equal(bloqueadaMutacao.json.erro.codigo, 'TROCA_SENHA_OBRIGATORIA');

      const semCsrf = await cliente.request('POST', '/api/v1/sessoes/senha', {
        body: { senhaAtual: usuario.senha, senhaNova: 'NovaSenhaSegura123' },
      });
      assert.equal(semCsrf.status, 403);
      assert.equal(semCsrf.json.erro.codigo, 'CSRF_INVALIDO');
      const fraca = await cliente.request('POST', '/api/v1/sessoes/senha', {
        csrf, body: { senhaAtual: usuario.senha, senhaNova: 'curta' },
      });
      assert.equal(fraca.status, 422);
      const errada = await cliente.request('POST', '/api/v1/sessoes/senha', {
        csrf, body: { senhaAtual: 'SenhaErrada1234', senhaNova: 'NovaSenhaSegura123' },
      });
      assert.equal(errada.status, 401);
      const repetida = await cliente.request('POST', '/api/v1/sessoes/senha', {
        csrf, body: { senhaAtual: usuario.senha, senhaNova: usuario.senha },
      });
      assert.equal(repetida.status, 422);
      assert.equal(repetida.json.erro.campos[0].codigo, 'SENHA_REPETIDA');

      const trocada = await cliente.request('POST', '/api/v1/sessoes/senha', {
        csrf, body: { senhaAtual: usuario.senha, senhaNova: 'NovaSenhaSegura123' },
      });
      assert.equal(trocada.status, 204);
      const depois = await cliente.request('GET', '/api/v1/sessoes/atual');
      assert.equal(depois.status, 200);
      assert.equal(depois.json.usuario.exigirTrocaSenha, false);
      assert.equal((await cliente.request('GET', '/api/v1/teste/normal')).status, 200);

      const outro = await criarFuncionario({
        email: 'pendente-saida@teste.local', senha: 'Temporaria12345', exigirTroca: true,
      });
      const clienteSaida = clientFor(baseUrl);
      const loginSaida = await clienteSaida.request('POST', '/api/v1/sessoes', {
        body: { login: outro.email, senha: outro.senha },
      });
      const saida = await clienteSaida.request('DELETE', '/api/v1/sessoes/atual', {
        csrf: loginSaida.json.csrfToken,
      });
      assert.equal(saida.status, 204);
      assert.equal(clienteSaida.cookie, null);
    });

    await t.test('CSRF protege mutações e logout revoga a sessão', async () => {
      avancar(16 * 60_000);
      const usuario = await criarFuncionario({ email: 'csrf@teste.local' });
      const cliente = clientFor(baseUrl);
      const login = await cliente.request('POST', '/api/v1/sessoes', {
        body: { login: usuario.email, senha: usuario.senha },
      });
      const csrf = login.json.csrfToken;
      const antes = sideEffects.mutacao;
      const sem = await cliente.request('POST', '/api/v1/teste/mutacao', { body: {} });
      assert.equal(sem.status, 403);
      assert.equal(sem.json.erro.codigo, 'CSRF_INVALIDO');
      const errado = await cliente.request('POST', '/api/v1/teste/mutacao', {
        csrf: 'x'.repeat(43), body: {},
      });
      assert.equal(errado.status, 403);
      assert.equal(sideEffects.mutacao, antes);
      const ok = await cliente.request('POST', '/api/v1/teste/mutacao', { csrf, body: {} });
      assert.equal(ok.status, 200);
      assert.equal(sideEffects.mutacao, antes + 1);
      const sairSem = await cliente.request('DELETE', '/api/v1/sessoes/atual');
      assert.equal(sairSem.status, 403);
      assert.equal((await cliente.request('GET', '/api/v1/sessoes/atual')).status, 200);
      const sair = await cliente.request('DELETE', '/api/v1/sessoes/atual', { csrf });
      assert.equal(sair.status, 204);
      assert.equal(cliente.cookie, null);
      assert.equal((await cliente.request('GET', '/api/v1/sessoes/atual')).status, 401);
    });

    await t.test('troca de senha revoga outras sessões e invalida senha anterior', async () => {
      avancar(16 * 60_000);
      const usuario = await criarFuncionario({ email: 'duas-sessoes@teste.local' });
      const a = clientFor(baseUrl);
      const b = clientFor(baseUrl);
      const loginA = await a.request('POST', '/api/v1/sessoes', {
        body: { login: usuario.email, senha: usuario.senha },
      });
      const loginB = await b.request('POST', '/api/v1/sessoes', {
        body: { login: usuario.email, senha: usuario.senha },
      });
      assert.equal(loginA.status, 201);
      assert.equal(loginB.status, 201);
      const nova = 'SenhaNovaMuitoSegura9';
      const troca = await a.request('POST', '/api/v1/sessoes/senha', {
        csrf: loginA.json.csrfToken,
        body: { senhaAtual: usuario.senha, senhaNova: nova },
      });
      assert.equal(troca.status, 204);
      assert.equal((await a.request('GET', '/api/v1/sessoes/atual')).status, 200);
      assert.equal((await b.request('GET', '/api/v1/sessoes/atual')).status, 401);
      const [sessoes] = await pool.query(
        'SELECT COUNT(*) AS n FROM sessao WHERE id_usuario = ?',
        [usuario.idUsuario],
      );
      assert.equal(sessoes[0].n, 1);
      const [eventos] = await pool.query(
        `SELECT id_usuario, id_funcionario FROM eventos_sistema
          WHERE tipo_evento = 'SENHA_ALTERADA' AND id_funcionario = ?`,
        [usuario.id],
      );
      assert.equal(eventos.length, 1);
      assert.equal(eventos[0].id_usuario, usuario.idUsuario);
      const antiga = await clientFor(baseUrl).request('POST', '/api/v1/sessoes', {
        body: { login: usuario.email, senha: usuario.senha },
      });
      assert.equal(antiga.status, 401);
      const comNova = await clientFor(baseUrl).request('POST', '/api/v1/sessoes', {
        body: { login: usuario.email, senha: nova },
      });
      assert.equal(comNova.status, 201);
    });

    await t.test('cargo e status são relidos no banco a cada requisição', async () => {
      avancar(16 * 60_000);
      const comum = await criarFuncionario({ email: 'comum@teste.local', cargo: 'Tecnico' });
      const admin = await criarFuncionario({ email: 'admin@teste.local', cargo: 'Administrador' });
      const cComum = clientFor(baseUrl);
      const lComum = await cComum.request('POST', '/api/v1/sessoes', {
        body: { login: comum.email, senha: comum.senha },
      });
      assert.equal(lComum.status, 201);
      const negado = await cComum.request('GET', '/api/v1/teste/admin');
      assert.equal(negado.status, 403);
      assert.equal(negado.json.erro.codigo, 'SEM_PERMISSAO');

      await pool.query('UPDATE funcionario SET id_cargo = ? WHERE id_funcionario = ?', [
        cargoIds.Administrador, comum.id,
      ]);
      const promovido = await cComum.request('GET', '/api/v1/teste/admin');
      assert.equal(promovido.status, 200);
      assert.equal((await cComum.request('GET', '/api/v1/sessoes/atual')).json.usuario.cargo, 'Administrador');
      await pool.query('UPDATE funcionario SET id_cargo = ? WHERE id_funcionario = ?', [
        cargoIds.Tecnico, comum.id,
      ]);
      assert.equal((await cComum.request('GET', '/api/v1/teste/admin')).status, 403);

      const cAdmin = clientFor(baseUrl);
      await cAdmin.request('POST', '/api/v1/sessoes', {
        body: { login: admin.email, senha: admin.senha },
      });
      assert.equal((await cAdmin.request('GET', '/api/v1/teste/admin')).status, 200);

      const lComum2 = await clientFor(baseUrl).request('POST', '/api/v1/sessoes', {
        body: { login: comum.email, senha: comum.senha },
      });
      assert.equal(lComum2.status, 201);
      await pool.query("UPDATE funcionario SET status = 'Inativo' WHERE id_funcionario = ?", [comum.id]);
      const bloqueado = await cComum.request('GET', '/api/v1/sessoes/atual');
      assert.equal(bloqueado.status, 403);
      assert.equal(bloqueado.json.erro.codigo, 'CONTA_INATIVA');
      const [restantes] = await pool.query(
        'SELECT COUNT(*) AS n FROM sessao WHERE id_usuario = ?',
        [comum.idUsuario],
      );
      assert.equal(restantes[0].n, 0);
    });

    await t.test('sessão expira por inatividade e por duração absoluta', async () => {
      avancar(31 * 60_000);
      const usuario = await criarFuncionario({ email: 'expira@teste.local' });
      const inativo = clientFor(baseUrl);
      const login = await inativo.request('POST', '/api/v1/sessoes', {
        body: { login: usuario.email, senha: usuario.senha },
      });
      assert.equal(login.status, 201);
      assert.equal((await inativo.request('GET', '/api/v1/sessoes/atual')).status, 200);
      avancar(30 * 60_000 + 1);
      assert.equal((await inativo.request('GET', '/api/v1/sessoes/atual')).status, 401);

      const absoluto = clientFor(baseUrl);
      const login2 = await absoluto.request('POST', '/api/v1/sessoes', {
        body: { login: usuario.email, senha: usuario.senha },
      });
      assert.equal(login2.status, 201);
      avancar(8 * 60 * 60_000 + 1);
      assert.equal((await absoluto.request('GET', '/api/v1/sessoes/atual')).status, 401);
    });

    await t.test('envelope de erro e logs não expõem detalhes nem credenciais', async () => {
      avancar(16 * 60_000);
      const cliente = clientFor(baseUrl);
      const malformado = await cliente.request('POST', '/api/v1/sessoes', {
        rawBody: '{"login":', headers: { 'content-type': 'application/json' },
      });
      assert.equal(malformado.status, 400);
      assert.equal(malformado.json.erro.codigo, 'REQUISICAO_INVALIDA');
      assert.equal(malformado.json.erro.requisicaoId, malformado.headers.get('x-request-id'));
      const formato = await cliente.request('POST', '/api/v1/sessoes', {
        rawBody: 'login=teste', headers: { 'content-type': 'text/plain' },
      });
      assert.equal(formato.status, 415);
      assert.equal(formato.json.erro.codigo, 'FORMATO_NAO_SUPORTADO');
      const desconhecido = await cliente.request('POST', '/api/v1/sessoes', {
        body: { login: 'x@y.com', senha: 'valor-qualquer-123', extra: true },
      });
      assert.equal(desconhecido.status, 422);
      assert.equal(desconhecido.json.erro.codigo, 'CAMPO_NAO_PERMITIDO');

      const erro = await cliente.request('GET', '/api/v1/teste/erro-interno');
      assert.equal(erro.status, 500);
      assert.equal(erro.json.erro.codigo, 'ERRO_INTERNO');
      assert.ok(!erro.text.includes('detalhe-interno-que-nao-pode-sair'));
      assert.ok(!erro.text.includes('stack'));
      const textoLogs = logs.join('');
      assert.ok(!textoLogs.includes('detalhe-interno-que-nao-pode-sair'));
      assert.ok(!textoLogs.includes('SenhaSegura1234'));
      assert.ok(!textoLogs.includes('Temporaria12345'));
      assert.ok(!textoLogs.includes('NovaSenhaSegura123'));
      assert.ok(!textoLogs.includes('valor-qualquer-123'));
      assert.ok(!textoLogs.includes('@teste.local'));
      assert.ok(!textoLogs.includes('sysos_sid='));
    });

    await t.test('redefinição local da CLI revoga sessões, exige troca e registra origem do sistema', async () => {
      avancar(16 * 60_000);
      const admin = await criarFuncionario({
        email: 'admin-cli@teste.local', cargo: 'Administrador', senha: 'AdminAtual12345',
      });
      const comum = await criarFuncionario({ email: 'comum-cli@teste.local', senha: 'ComumAtual12345' });
      const cliente = clientFor(baseUrl);
      const login = await cliente.request('POST', '/api/v1/sessoes', {
        body: { login: admin.email, senha: admin.senha },
      });
      assert.equal(login.status, 201);

      await assert.rejects(
        servicos.sessionService.resetAdminPasswordByEmail({
          email: comum.email, senhaNova: 'OutraSenhaSegura123',
        }),
        (error) => error.status === 404,
      );
      await assert.rejects(
        servicos.sessionService.resetAdminPasswordByEmail({
          email: admin.email, senhaNova: 'AdminAtual12345',
        }),
        (error) => error.status === 422,
      );

      const nova = 'AdminTemporaria987';
      await servicos.sessionService.resetAdminPasswordByEmail({
        email: admin.email, senhaNova: nova,
      });
      assert.equal((await cliente.request('GET', '/api/v1/sessoes/atual')).status, 401);
      const [sessoes] = await pool.query(
        'SELECT COUNT(*) AS n FROM sessao WHERE id_usuario = ?',
        [admin.idUsuario],
      );
      assert.equal(sessoes[0].n, 0);
      const [estado] = await pool.query(
        'SELECT deve_trocar_senha FROM usuario WHERE id_usuario = ?',
        [admin.idUsuario],
      );
      assert.equal(estado[0].deve_trocar_senha, 1);
      const [eventos] = await pool.query(
        `SELECT id_usuario, id_funcionario, autor_snapshot
           FROM eventos_sistema
          WHERE tipo_evento = 'SENHA_REDEFINIDA_RECUPERACAO_LOCAL' AND id_funcionario = ?`,
        [admin.id],
      );
      assert.equal(eventos.length, 1);
      assert.equal(eventos[0].id_usuario, null);
      assert.equal(eventos[0].autor_snapshot, 'Recuperação local (CLI)');

      const antiga = await clientFor(baseUrl).request('POST', '/api/v1/sessoes', {
        body: { login: admin.email, senha: admin.senha },
      });
      assert.equal(antiga.status, 401);
      const novaSessao = await clientFor(baseUrl).request('POST', '/api/v1/sessoes', {
        body: { login: admin.email, senha: nova },
      });
      assert.equal(novaSessao.status, 201);
      assert.equal(novaSessao.json.usuario.exigirTrocaSenha, true);
    });

    await t.test('limite de tentativas de login devolve 429 com Retry-After', async () => {
      avancar(16 * 60_000);
      const usuario = await criarFuncionario({ email: 'limite@teste.local', senha: 'SenhaLimite12345' });
      const configLimite = configDoTeste({ LOGIN_RATE_MAX: '2' });
      const criado = await createApp({
        config: configLimite, pool,
        logger: createLogger({ stream: new Writable({ write(_c, _e, cb) { cb(); } }) }),
        clock, passwords: passwordService,
      });
      const servidor = await listen(criado.app);
      try {
        const cliente = clientFor(servidor.url);
        const ok = await cliente.request('POST', '/api/v1/sessoes', {
          body: { login: usuario.email, senha: usuario.senha },
        });
        assert.equal(ok.status, 201);
        for (let i = 0; i < 2; i += 1) {
          const erro = await cliente.request('POST', '/api/v1/sessoes', {
            body: { login: usuario.email, senha: 'SenhaErrada1234' },
          });
          assert.equal(erro.status, 401);
        }
        const bloqueio = await cliente.request('POST', '/api/v1/sessoes', {
          body: { login: usuario.email, senha: usuario.senha },
        });
        assert.equal(bloqueio.status, 429);
        assert.equal(bloqueio.json.erro.codigo, 'LIMITE_REQUISICOES');
        assert.ok(Number(bloqueio.headers.get('retry-after')) >= 1);
      } finally {
        await close(servidor.server);
      }
    });
  } finally {
    if (server) await close(server);
    if (pool) await pool.end().catch(() => {});
    await database.drop().catch(() => {});
    await database.close().catch(() => {});
  }
});
