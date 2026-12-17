import test from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { loadConfig } from '../src/config.js';
import { createPool } from '../src/db.js';
import { createLogger } from '../src/logger.js';
import { createPasswordService } from '../src/security/password.js';
import { createApp } from '../src/app.js';
import { EVENTOS_OPERACIONAIS } from '../src/cadastros/eventos.js';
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

function cnpjDe(base) {
  const b = base.padStart(12, '0').slice(-12);
  const p1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const p2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const calc = (str, pesos) => {
    const soma = [...str].reduce((total, d, i) => total + Number(d) * pesos[i], 0);
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const d1 = calc(b, p1);
  return `${b}${d1}${calc(`${b}${d1}`, p2)}`;
}

const fmtCpf = (d) => String(d).replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
const fmtCnpj = (d) => String(d).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');

test('Bloco 6 — Etapa 2: eventos, autenticação, busca e idempotência', async (t) => {
  const database = await createTestDatabase();
  let pool;
  let server;
  let baseUrl;
  let passwordService;
  let seq = 0;
  const cargoIds = {};
  const logs = [];
  let agora = new Date('2026-12-17T12:00:00.000Z');
  const clock = () => new Date(agora);
  const avancar = (ms) => { agora = new Date(agora.getTime() + ms); };

  const endereco = {
    cep: '60000000', logradouro: 'Rua de Teste', numero: '10', complemento: null,
    bairro: 'Centro', cidade: 'Fortaleza', uf: 'CE',
  };
  const equipamento = {
    tipo: 'Notebook', marca: 'Marca Teste', modelo: 'Modelo Teste', serie: null,
    conservacao: 'Bom estado',
  };

  const docFisica = () => cpfDe(`800000${String(++seq).padStart(3, '0')}`);
  const docJuridica = () => cnpjDe(`7000000${String(++seq).padStart(5, '0')}`);
  const docFisicaComUm = () => {
    for (let i = 0; i < 100; i += 1) {
      const d = docFisica();
      if (d.includes('1')) return d;
    }
    throw new Error('Não foi possível gerar CPF com dígito 1.');
  };

  async function criarUsuarioDireto(cargo, nome, senha = 'SenhaSegura1234') {
    const n = ++seq;
    const idEndereco = (await pool.query(
      `INSERT INTO endereco (cep, logradouro, numero, complemento, bairro, cidade, uf)
       VALUES ('60000000', 'Rua Base', ?, NULL, 'Centro', 'Fortaleza', 'CE')`,
      [String(n)],
    ))[0].insertId;
    const idFuncionario = (await pool.query(
      `INSERT INTO funcionario (nome, cpf, id_endereco, id_cargo, status)
       VALUES (?, ?, ?, ?, 'Ativo')`,
      [nome, cpfDe(`300000${String(n).padStart(3, '0')}`), idEndereco, cargoIds[cargo]],
    ))[0].insertId;
    const login = `etapa2.${n}@teste.local`;
    const hash = await passwordService.hash(senha);
    const idUsuario = (await pool.query(
      `INSERT INTO usuario (login, senha_hash, id_funcionario, deve_trocar_senha)
       VALUES (?, ?, ?, 0)`,
      [login, hash, idFuncionario],
    ))[0].insertId;
    return { id: idFuncionario, idUsuario, nome, email: login, senha };
  }

  async function entrar(usuario, cliente = clientFor(baseUrl)) {
    const resposta = await cliente.request('POST', '/api/v1/sessoes', {
      body: { login: usuario.email, senha: usuario.senha },
    });
    assert.equal(resposta.status, 201, resposta.text);
    return { cliente, csrf: resposta.json.csrfToken, usuario: resposta.json.usuario };
  }

  function clientePfBody(nome, documento = docFisica(), over = {}) {
    return {
      tipoCliente: 'Pessoa Física', nome, documento: { tipo: 'CPF', numero: documento },
      telefone: '85912345678', endereco, ...over,
    };
  }

  function clientePjBody(nome, documento = docJuridica(), over = {}) {
    return {
      tipoCliente: 'Pessoa Jurídica', nome, documento: { tipo: 'CNPJ', numero: documento },
      nomeFantasia: 'Fantasia Teste', telefone: '85912345678', endereco, ...over,
    };
  }

  function funcionarioBody(nome, documento, login, over = {}) {
    return {
      nome, documento: { tipo: 'CPF', numero: documento }, cargo: 'Técnico',
      endereco, acesso: { login, senhaInicial: 'InicialSegura123' }, ...over,
    };
  }

  function osBody(clienteId, titulo, over = {}) {
    return {
      clienteId, titulo, prioridade: 'Média',
      problema: 'Equipamento não liga.', equipamento, ...over,
    };
  }

  try {
    pool = createPool({ ...database.dbConfig, connectionLimit: 8 });
    const [cargos] = await pool.query('SELECT id_cargo, nome_cargo FROM cargo');
    for (const row of cargos) cargoIds[row.nome_cargo] = row.id_cargo;
    const config = loadConfig({
      NODE_ENV: 'test', DB_HOST: baseMysql.host, DB_PORT: String(baseMysql.port),
      DB_USER: baseMysql.user, DB_PASSWORD: baseMysql.password, DB_NAME: database.schema,
      COOKIE_SECURE: 'false', LOGIN_RATE_MAX: '500',
      ARGON2_MEMORY_KIB: '8192', ARGON2_TIME_COST: '1',
    });
    passwordService = await createPasswordService(config.argon2);
    const logger = createLogger({
      stream: new Writable({ write(chunk, _e, cb) { logs.push(chunk.toString()); cb(); } }),
    });
    const { app } = await createApp({ config, pool, logger, clock, passwords: passwordService });
    const escutando = await listen(app);
    server = escutando.server;
    baseUrl = escutando.url;

    let adminUser;
    let padraoUser;
    let admin;
    let padrao;
    let clienteBaseId;
    let clienteLoja;
    let osBaseId;

    await t.test('QA-10 — classificação por tipo, visibilidade do Padrão e eventos de autenticação', async () => {
      adminUser = await criarUsuarioDireto('Administrador', 'Admin Auditoria');
      padraoUser = await criarUsuarioDireto('Tecnico', 'Técnico Auditoria');
      const auditUser = await criarUsuarioDireto('Tecnico', 'Usuário Auditoria');
      const senhaErrada = 'SenhaErradaQA10!999';

      admin = await entrar(adminUser);
      padrao = await entrar(padraoUser);

      // Login bem-sucedido e logout de usuário identificado, sem tokens no evento.
      const auditClient = clientFor(baseUrl);
      const loginAudit = await auditClient.request('POST', '/api/v1/sessoes', {
        body: { login: auditUser.email, senha: auditUser.senha },
      });
      assert.equal(loginAudit.status, 201);
      const tokenAuditoria = auditClient.cookie;
      const csrfAuditoria = loginAudit.json.csrfToken;
      assert.ok(tokenAuditoria && csrfAuditoria);
      const [loginEv] = await pool.query(
        `SELECT id_usuario, id_funcionario, autor_snapshot, tipo_evento, descricao
           FROM eventos_sistema WHERE tipo_evento = 'LOGIN_SUCESSO' AND id_usuario = ?
          ORDER BY id_evento DESC LIMIT 1`, [auditUser.idUsuario],
      );
      assert.equal(loginEv.length, 1);
      assert.equal(loginEv[0].id_funcionario, null);
      assert.equal(loginEv[0].autor_snapshot, 'Usuário Auditoria');
      assert.equal(loginEv[0].descricao, 'Login realizado com sucesso.');
      for (const segredo of [auditUser.senha, csrfAuditoria, tokenAuditoria]) {
        assert.ok(!loginEv[0].descricao.includes(segredo));
      }

      const logoutAudit = await auditClient.request('DELETE', '/api/v1/sessoes/atual', {
        csrf: csrfAuditoria,
      });
      assert.equal(logoutAudit.status, 204);
      const [logoutEv] = await pool.query(
        `SELECT id_usuario, id_funcionario, autor_snapshot, tipo_evento, descricao
           FROM eventos_sistema WHERE tipo_evento = 'LOGOUT' AND id_usuario = ?
          ORDER BY id_evento DESC LIMIT 1`, [auditUser.idUsuario],
      );
      assert.equal(logoutEv.length, 1);
      assert.equal(logoutEv[0].id_funcionario, null);
      assert.equal(logoutEv[0].autor_snapshot, 'Usuário Auditoria');
      assert.equal(logoutEv[0].descricao, 'Logout realizado.');
      assert.ok(!logoutEv[0].descricao.includes(tokenAuditoria));

      // Falha de login: autoria nula e descrição genérica, com controle de volume.
      const [[antesFalha]] = await pool.query('SELECT COALESCE(MAX(id_evento), 0) AS maior FROM eventos_sistema');
      for (let i = 0; i < 3; i += 1) {
        const falha = await clientFor(baseUrl).request('POST', '/api/v1/sessoes', {
          body: { login: auditUser.email, senha: senhaErrada },
        });
        assert.equal(falha.status, 401);
        assert.equal(falha.json.erro.codigo, 'CREDENCIAIS_INVALIDAS');
        assert.equal(falha.json.erro.mensagem, 'E-mail ou senha inválidos.');
      }
      const [falhas] = await pool.query(
        `SELECT id_usuario, id_funcionario, id_cliente, id_os, autor_snapshot, descricao
           FROM eventos_sistema
          WHERE tipo_evento = 'LOGIN_MALSUSCEDIDO' AND id_evento > ?`, [antesFalha.maior],
      );
      assert.equal(falhas.length, 1, 'tentativas repetidas devem ser agrupadas pelo controle de volume');
      assert.equal(falhas[0].id_usuario, null);
      assert.equal(falhas[0].id_funcionario, null);
      assert.equal(falhas[0].id_cliente, null);
      assert.equal(falhas[0].id_os, null);
      assert.equal(falhas[0].autor_snapshot, null);
      assert.equal(falhas[0].descricao, 'Tentativa de login malsucedida.');
      assert.ok(!falhas[0].descricao.includes(auditUser.email));
      assert.ok(!falhas[0].descricao.includes(senhaErrada));

      avancar(61_000);
      const falhaDepois = await clientFor(baseUrl).request('POST', '/api/v1/sessoes', {
        body: { login: auditUser.email, senha: senhaErrada },
      });
      assert.equal(falhaDepois.status, 401);
      const [[totalFalhas]] = await pool.query(
        `SELECT COUNT(*) AS total FROM eventos_sistema
          WHERE tipo_evento = 'LOGIN_MALSUSCEDIDO' AND id_evento > ?`, [antesFalha.maior],
      );
      assert.equal(Number(totalFalhas.total), 2);

      // Eventos operacionais e administrativos/segurança/desconhecido.
      const clienteCriado = await padrao.cliente.request('POST', '/api/v1/clientes', {
        csrf: padrao.csrf, body: clientePfBody('Cliente Operacional QA10'),
      });
      assert.equal(clienteCriado.status, 201, clienteCriado.text);
      clienteBaseId = clienteCriado.json.id;

      const osCriada = await padrao.cliente.request('POST', '/api/v1/ordens-servico', {
        csrf: padrao.csrf, body: osBody(clienteBaseId, 'OS Operacional QA10'),
      });
      assert.equal(osCriada.status, 201, osCriada.text);
      osBaseId = osCriada.json.id;

      const funcionarioLogin = `qa10.func.${++seq}@teste.local`;
      const funcionarioCriado = await admin.cliente.request('POST', '/api/v1/funcionarios', {
        csrf: admin.csrf,
        body: funcionarioBody('Funcionário Administrativo QA10', docFisica(), funcionarioLogin),
      });
      assert.equal(funcionarioCriado.status, 201, funcionarioCriado.text);
      assert.equal(funcionarioCriado.json.autoria?.criadoPor?.nome, 'Admin Auditoria');

      const trocaSenha = await padrao.cliente.request('POST', '/api/v1/sessoes/senha', {
        csrf: padrao.csrf,
        body: { senhaAtual: padraoUser.senha, senhaNova: 'SenhaNovaQA10!123' },
      });
      assert.equal(trocaSenha.status, 204, trocaSenha.text);

      await pool.query(
        `INSERT INTO eventos_sistema (id_os, tipo_evento, descricao, data_hora)
         VALUES (?, 'EVENTO_DESCONHECIDO_QA10', 'Evento sem classificação', ?)`,
        [osBaseId, new Date(agora)],
      );

      const adminEventos = await admin.cliente.request('GET', '/api/v1/eventos?porPagina=100');
      assert.equal(adminEventos.status, 200, adminEventos.text);
      const tiposAdmin = new Set(adminEventos.json.itens.map((e) => e.tipoEvento));
      for (const tipo of ['CLIENTE_CRIADO', 'OS_ABERTA', 'FUNCIONARIO_CRIADO', 'SENHA_ALTERADA',
        'LOGIN_SUCESSO', 'LOGOUT', 'LOGIN_MALSUSCEDIDO', 'EVENTO_DESCONHECIDO_QA10']) {
        assert.ok(tiposAdmin.has(tipo), `Administrador deve ver ${tipo}`);
      }

      const padraoEventos = await padrao.cliente.request('GET', '/api/v1/eventos?porPagina=100');
      assert.equal(padraoEventos.status, 200, padraoEventos.text);
      const tiposPadrao = new Set(padraoEventos.json.itens.map((e) => e.tipoEvento));
      assert.ok(tiposPadrao.has('CLIENTE_CRIADO'));
      assert.ok(tiposPadrao.has('OS_ABERTA'));
      for (const tipo of ['FUNCIONARIO_CRIADO', 'SENHA_ALTERADA', 'LOGIN_SUCESSO',
        'LOGOUT', 'LOGIN_MALSUSCEDIDO', 'EVENTO_DESCONHECIDO_QA10']) {
        assert.ok(!tiposPadrao.has(tipo), `Padrão não deve ver ${tipo}`);
      }
      assert.ok(padraoEventos.json.itens.every((e) => EVENTOS_OPERACIONAIS.includes(e.tipoEvento)));

      const marcas = EVENTOS_OPERACIONAIS.map(() => '?').join(',');
      const [[opDb]] = await pool.query(
        `SELECT COUNT(*) AS total FROM eventos_sistema WHERE tipo_evento IN (${marcas})`,
        EVENTOS_OPERACIONAIS,
      );
      assert.equal(padraoEventos.json.total, Number(opDb.total));
      assert.ok(adminEventos.json.total > padraoEventos.json.total);

      // Filtros e consulta direta como Padrão não expõem eventos restritos.
      for (const tipo of ['FUNCIONARIO_CRIADO', 'SENHA_ALTERADA', 'LOGIN_SUCESSO',
        'LOGOUT', 'LOGIN_MALSUSCEDIDO', 'EVENTO_DESCONHECIDO_QA10']) {
        const resposta = await padrao.cliente.request(
          'GET', `/api/v1/eventos?tipoEvento=${tipo}&porPagina=100`,
        );
        assert.equal(resposta.status, 200);
        assert.equal(resposta.json.total, 0, `Padrão não deve filtrar ${tipo}`);
        assert.equal(resposta.json.itens.length, 0);
      }
      const filterOperacional = await padrao.cliente.request(
        'GET', '/api/v1/eventos?tipoEvento=CLIENTE_CRIADO&porPagina=100',
      );
      assert.equal(filterOperacional.status, 200);
      assert.ok(filterOperacional.json.total >= 1);

      const eventosOsPadrao = await padrao.cliente.request(
        'GET', `/api/v1/eventos?ordemServicoId=${osBaseId}&porPagina=100`,
      );
      assert.equal(eventosOsPadrao.status, 200);
      assert.ok(eventosOsPadrao.json.itens.some((e) => e.tipoEvento === 'OS_ABERTA'));
      assert.ok(!eventosOsPadrao.json.itens.some((e) => e.tipoEvento === 'EVENTO_DESCONHECIDO_QA10'));

      const detalheOsPadrao = await padrao.cliente.request('GET', `/api/v1/ordens-servico/${osBaseId}`);
      assert.equal(detalheOsPadrao.status, 200, detalheOsPadrao.text);
      assert.ok(detalheOsPadrao.json.eventos.some((e) => e.tipoEvento === 'OS_ABERTA'));
      assert.ok(!detalheOsPadrao.json.eventos.some((e) => e.tipoEvento === 'EVENTO_DESCONHECIDO_QA10'));
      const detalheOsAdmin = await admin.cliente.request('GET', `/api/v1/ordens-servico/${osBaseId}`);
      assert.equal(detalheOsAdmin.status, 200);
      assert.ok(detalheOsAdmin.json.eventos.some((e) => e.tipoEvento === 'EVENTO_DESCONHECIDO_QA10'));

      // Autoria de funcionário é administrativa: somente Administrador recebe.
      const detalheFuncPadrao = await padrao.cliente.request(
        'GET', `/api/v1/funcionarios/${funcionarioCriado.json.id}`,
      );
      assert.equal(detalheFuncPadrao.status, 200);
      assert.equal(detalheFuncPadrao.json.autoria, null);
      const detalheFuncAdmin = await admin.cliente.request(
        'GET', `/api/v1/funcionarios/${funcionarioCriado.json.id}`,
      );
      assert.equal(detalheFuncAdmin.status, 200);
      assert.equal(detalheFuncAdmin.json.autoria?.criadoPor?.nome, 'Admin Auditoria');

      // Nenhum segredo/senha/token aparece em eventos ou logs.
      const [todosEventos] = await pool.query('SELECT descricao FROM eventos_sistema');
      const textoEventos = todosEventos.map((e) => e.descricao).join('\n');
      const textoLogs = logs.join('');
      for (const segredo of [auditUser.senha, senhaErrada, padraoUser.senha,
        'SenhaNovaQA10!123', 'InicialSegura123', csrfAuditoria, tokenAuditoria]) {
        assert.ok(!textoEventos.includes(segredo));
        assert.ok(!textoLogs.includes(segredo));
      }
    });

    await t.test('QA-11 — busca completa sem extrair dígitos de termos textuais', async () => {
      avancar(16 * 60_000);
      const docLoja = docFisica();
      const criadoLoja = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePfBody('Padaria São João 24', docLoja),
      });
      assert.equal(criadoLoja.status, 201, criadoLoja.text);
      clienteLoja = criadoLoja.json;

      const docPj = docJuridica();
      const criadoPj = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf,
        body: clientePjBody('Empresa Alfa Ltda', docPj, { nomeFantasia: 'Fantasia 2000' }),
      });
      assert.equal(criadoPj.status, 201, criadoPj.text);

      const docJose = docFisica();
      const criadoJose = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePfBody('José da Conceição', docJose),
      });
      assert.equal(criadoJose.status, 201, criadoJose.text);

      const docAlfa = docFisicaComUm();
      const criadoAlfa = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePfBody('Nome Inexistente Alfa', docAlfa),
      });
      assert.equal(criadoAlfa.status, 201, criadoAlfa.text);
      assert.ok(docAlfa.includes('1'));

      const buscarClientes = (termo) => admin.cliente.request(
        'GET', `/api/v1/clientes?busca=${encodeURIComponent(termo)}&porPagina=100`,
      );

      const regressao = await buscarClientes('Nome Inexistente Alfa 1');
      assert.equal(regressao.status, 200);
      assert.equal(regressao.json.total, 0, 'texto com dígito não deve consultar documentos isoladamente');

      for (const termo of ['padaria sao joao 24', 'PADARIA SÃO JOÃO 24']) {
        const r = await buscarClientes(termo);
        assert.equal(r.status, 200);
        assert.ok(r.json.itens.some((c) => c.id === criadoLoja.json.id), `nome com número: ${termo}`);
      }
      const fantasia = await buscarClientes('fantasia 2000');
      assert.ok(fantasia.json.itens.some((c) => c.id === criadoPj.json.id));
      const jose = await buscarClientes('jose');
      assert.ok(jose.json.itens.some((c) => c.id === criadoJose.json.id));

      for (const termo of [docLoja, fmtCpf(docLoja)]) {
        const r = await buscarClientes(termo);
        assert.ok(r.json.itens.some((c) => c.id === criadoLoja.json.id), `CPF ${termo}`);
      }
      for (const termo of [docPj, fmtCnpj(docPj)]) {
        const r = await buscarClientes(termo);
        assert.ok(r.json.itens.some((c) => c.id === criadoPj.json.id), `CNPJ ${termo}`);
      }

      // Funcionários: mesmo critério de texto e documento.
      const loginAlfaFunc = `qa11.alfa.${++seq}@teste.local`;
      const docFuncAlfa = docFisicaComUm();
      const funcAlfa = await admin.cliente.request('POST', '/api/v1/funcionarios', {
        csrf: admin.csrf,
        body: funcionarioBody('Nome Inexistente Alfa', docFuncAlfa, loginAlfaFunc),
      });
      assert.equal(funcAlfa.status, 201, funcAlfa.text);
      const loginJoaoFunc = `qa11.joao.${++seq}@teste.local`;
      const docFuncJoao = docFisica();
      const funcJoao = await admin.cliente.request('POST', '/api/v1/funcionarios', {
        csrf: admin.csrf,
        body: funcionarioBody('João Técnico 7', docFuncJoao, loginJoaoFunc),
      });
      assert.equal(funcJoao.status, 201, funcJoao.text);

      const buscarFunc = (termo) => admin.cliente.request(
        'GET', `/api/v1/funcionarios?busca=${encodeURIComponent(termo)}&porPagina=100`,
      );
      const funcRegressao = await buscarFunc('Nome Inexistente Alfa 1');
      assert.equal(funcRegressao.status, 200);
      assert.equal(funcRegressao.json.total, 0);
      for (const termo of ['joao tecnico 7', 'JOÃO TÉCNICO 7']) {
        const r = await buscarFunc(termo);
        assert.ok(r.json.itens.some((f) => f.id === funcJoao.json.id), `nome de funcionário: ${termo}`);
      }
      for (const termo of [docFuncJoao, fmtCpf(docFuncJoao)]) {
        const r = await buscarFunc(termo);
        assert.ok(r.json.itens.some((f) => f.id === funcJoao.json.id), `CPF funcionário ${termo}`);
      }

      // Ordens: termo completo, acentos e código OS preservados.
      const osPesquisa = await admin.cliente.request('POST', '/api/v1/ordens-servico', {
        csrf: admin.csrf, body: osBody(clienteLoja.id, 'Manutenção Rápida 24'),
      });
      assert.equal(osPesquisa.status, 201, osPesquisa.text);
      const buscarOs = (termo) => admin.cliente.request(
        'GET', `/api/v1/ordens-servico?busca=${encodeURIComponent(termo)}&porPagina=100`,
      );
      const osPorTitulo = await buscarOs('manutencao rapida 24');
      assert.ok(osPorTitulo.json.itens.some((o) => o.id === osPesquisa.json.id));
      const osPorCodigo = await buscarOs(osPesquisa.json.codigo);
      assert.ok(osPorCodigo.json.itens.some((o) => o.id === osPesquisa.json.id));
      const osRegressao = await buscarOs('Nome Inexistente Alfa 1');
      assert.equal(osRegressao.json.total, 0);
    });

    await t.test('PC-01 — idempotência de criações e proteção das ações por ETag', async () => {
      avancar(16 * 60_000);
      const chave = (escopo) => `${escopo}-${Date.now()}-${++seq}`;

      // Abertura de OS: mesma chave e mesmo corpo devolve a mesma OS e um único evento.
      const keyOs = chave('os-idem');
      const corpoOs = osBody(clienteBaseId, `OS Idempotente ${seq}`);
      const os1 = await admin.cliente.request('POST', '/api/v1/ordens-servico', {
        csrf: admin.csrf, headers: { 'idempotency-key': keyOs }, body: corpoOs,
      });
      assert.equal(os1.status, 201, os1.text);
      const os2 = await admin.cliente.request('POST', '/api/v1/ordens-servico', {
        csrf: admin.csrf, headers: { 'idempotency-key': keyOs }, body: corpoOs,
      });
      assert.equal(os2.status, 201, os2.text);
      assert.equal(os2.json.id, os1.json.id);
      assert.equal(os2.headers.get('etag'), os1.headers.get('etag'));
      assert.equal(os2.headers.get('location'), os1.headers.get('location'));
      assert.equal(os2.headers.get('idempotent-replayed'), 'true');
      const [[contaOs]] = await pool.query(
        'SELECT COUNT(*) AS total FROM ordem_servico WHERE titulo = ?', [corpoOs.titulo],
      );
      assert.equal(Number(contaOs.total), 1);
      const [[contaEventoAbertura]] = await pool.query(
        "SELECT COUNT(*) AS total FROM eventos_sistema WHERE id_os = ? AND tipo_evento = 'OS_ABERTA'",
        [os1.json.id],
      );
      assert.equal(Number(contaEventoAbertura.total), 1);

      const mesmaChaveOutroCorpo = await admin.cliente.request('POST', '/api/v1/ordens-servico', {
        csrf: admin.csrf, headers: { 'idempotency-key': keyOs },
        body: { ...corpoOs, titulo: `OS Idempotente Alterada ${seq}` },
      });
      assert.equal(mesmaChaveOutroCorpo.status, 409);
      assert.equal(mesmaChaveOutroCorpo.json.erro.motivo, 'IDEMPOTENCY_KEY_REUTILIZADA');

      // Duas OS legítimas parecidas com chaves diferentes continuam permitidas.
      const tituloParecido = `OS Parecida ${seq}`;
      const corpoParecido = osBody(clienteBaseId, tituloParecido);
      const parecida1 = await admin.cliente.request('POST', '/api/v1/ordens-servico', {
        csrf: admin.csrf, headers: { 'idempotency-key': chave('os-par-1') }, body: corpoParecido,
      });
      const parecida2 = await admin.cliente.request('POST', '/api/v1/ordens-servico', {
        csrf: admin.csrf, headers: { 'idempotency-key': chave('os-par-2') }, body: corpoParecido,
      });
      assert.equal(parecida1.status, 201);
      assert.equal(parecida2.status, 201);
      assert.notEqual(parecida1.json.id, parecida2.json.id);
      assert.notEqual(parecida1.json.codigo, parecida2.json.codigo);

      // Duas requisições simultâneas com a mesma chave serializam e criam uma OS.
      const keyConcorrente = chave('os-conc');
      const corpoConcorrente = osBody(clienteBaseId, `OS Concorrente Idem ${seq}`);
      const [conc1, conc2] = await Promise.all([
        admin.cliente.request('POST', '/api/v1/ordens-servico', {
          csrf: admin.csrf, headers: { 'idempotency-key': keyConcorrente }, body: corpoConcorrente,
        }),
        admin.cliente.request('POST', '/api/v1/ordens-servico', {
          csrf: admin.csrf, headers: { 'idempotency-key': keyConcorrente }, body: corpoConcorrente,
        }),
      ]);
      assert.equal(conc1.status, 201, conc1.text);
      assert.equal(conc2.status, 201, conc2.text);
      assert.equal(conc1.json.id, conc2.json.id);
      const [[contaConc]] = await pool.query(
        'SELECT COUNT(*) AS total FROM ordem_servico WHERE titulo = ?', [corpoConcorrente.titulo],
      );
      assert.equal(Number(contaConc.total), 1);

      const chaveInvalida = await admin.cliente.request('POST', '/api/v1/ordens-servico', {
        csrf: admin.csrf, headers: { 'idempotency-key': 'curta' }, body: osBody(clienteBaseId, 'OS Chave Inválida'),
      });
      assert.equal(chaveInvalida.status, 400);
      assert.equal(chaveInvalida.json.erro.codigo, 'REQUISICAO_INVALIDA');

      // Cadastro de cliente: idempotente com chave; sem chave continua protegido pelo documento único.
      const payloadCliente = clientePfBody('Cliente Idempotente QA', docFisica());
      const keyCliente = chave('cli-idem');
      const cli1 = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, headers: { 'idempotency-key': keyCliente }, body: payloadCliente,
      });
      const cli2 = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, headers: { 'idempotency-key': keyCliente }, body: payloadCliente,
      });
      assert.equal(cli1.status, 201, cli1.text);
      assert.equal(cli2.status, 201, cli2.text);
      assert.equal(cli2.json.id, cli1.json.id);
      const [[contaCliente]] = await pool.query(
        'SELECT COUNT(*) AS total FROM cliente WHERE cpf = ?', [payloadCliente.documento.numero],
      );
      assert.equal(Number(contaCliente.total), 1);

      const payloadClienteSemChave = clientePfBody('Cliente Retry Sem Chave', docFisica());
      const semChave1 = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: payloadClienteSemChave,
      });
      const semChave2 = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: payloadClienteSemChave,
      });
      assert.equal(semChave1.status, 201);
      assert.equal(semChave2.status, 409);
      assert.equal(semChave2.json.erro.motivo, 'DOCUMENTO_DUPLICADO');

      // Cadastro de funcionário: idempotente com chave.
      const loginFuncIdem = `qa.pc01.${++seq}@teste.local`;
      const payloadFunc = funcionarioBody('Funcionário Idempotente QA', docFisica(), loginFuncIdem);
      const keyFunc = chave('func-idem');
      const func1 = await admin.cliente.request('POST', '/api/v1/funcionarios', {
        csrf: admin.csrf, headers: { 'idempotency-key': keyFunc }, body: payloadFunc,
      });
      const func2 = await admin.cliente.request('POST', '/api/v1/funcionarios', {
        csrf: admin.csrf, headers: { 'idempotency-key': keyFunc }, body: payloadFunc,
      });
      assert.equal(func1.status, 201, func1.text);
      assert.equal(func2.status, 201, func2.text);
      assert.equal(func2.json.id, func1.json.id);
      const [[contaFunc]] = await pool.query(
        'SELECT COUNT(*) AS total FROM usuario WHERE login = ?', [loginFuncIdem],
      );
      assert.equal(Number(contaFunc.total), 1);

      // Ações em OS: reenvio com o mesmo If-Match recebe 412 e não duplica diagnóstico/orçamento/decisão.
      const osId = os1.json.id;
      const detalhe = await admin.cliente.request('GET', `/api/v1/ordens-servico/${osId}`);
      assert.equal(detalhe.status, 200);
      const etag0 = detalhe.headers.get('etag');
      const diagBody = { descricao: 'Diagnóstico idempotente', solucaoProposta: 'Troca de peça' };
      const diag1 = await admin.cliente.request('PUT', `/api/v1/ordens-servico/${osId}/diagnostico`, {
        csrf: admin.csrf, headers: { 'if-match': etag0 }, body: diagBody,
      });
      assert.equal(diag1.status, 200, diag1.text);
      const diag2 = await admin.cliente.request('PUT', `/api/v1/ordens-servico/${osId}/diagnostico`, {
        csrf: admin.csrf, headers: { 'if-match': etag0 }, body: diagBody,
      });
      assert.equal(diag2.status, 412);
      const [[contaDiag]] = await pool.query(
        'SELECT COUNT(*) AS total FROM diagnostico WHERE id_os = ?', [osId],
      );
      assert.equal(Number(contaDiag.total), 1);
      const [[contaEvDiag]] = await pool.query(
        "SELECT COUNT(*) AS total FROM eventos_sistema WHERE id_os = ? AND tipo_evento = 'OS_DIAGNOSTICO_SALVO'", [osId],
      );
      assert.equal(Number(contaEvDiag.total), 1);

      const etag1 = diag1.headers.get('etag');
      const orcBody = {
        observacoes: null,
        itens: [{ tipo: 'Serviço', descricao: 'Reparo idempotente', quantidade: 1, valorUnitarioCentavos: 1000 }],
      };
      const orc1 = await admin.cliente.request('PUT', `/api/v1/ordens-servico/${osId}/orcamento`, {
        csrf: admin.csrf, headers: { 'if-match': etag1 }, body: orcBody,
      });
      assert.equal(orc1.status, 200, orc1.text);
      const orc2 = await admin.cliente.request('PUT', `/api/v1/ordens-servico/${osId}/orcamento`, {
        csrf: admin.csrf, headers: { 'if-match': etag1 }, body: orcBody,
      });
      assert.equal(orc2.status, 412);
      const [[contaItens]] = await pool.query(
        `SELECT COUNT(*) AS total FROM item_orcamento i
           JOIN orcamento o ON o.id_orcamento = i.id_orcamento WHERE o.id_os = ?`, [osId],
      );
      assert.equal(Number(contaItens.total), 1);
      const [[contaEvOrc]] = await pool.query(
        "SELECT COUNT(*) AS total FROM eventos_sistema WHERE id_os = ? AND tipo_evento = 'OS_ORCAMENTO_SALVO'", [osId],
      );
      assert.equal(Number(contaEvOrc.total), 1);

      const etag2 = orc1.headers.get('etag');
      const decBody = { decisao: 'Aprovado' };
      const dec1 = await admin.cliente.request('POST', `/api/v1/ordens-servico/${osId}/orcamento/decisao`, {
        csrf: admin.csrf, headers: { 'if-match': etag2 }, body: decBody,
      });
      assert.equal(dec1.status, 200, dec1.text);
      const dec2 = await admin.cliente.request('POST', `/api/v1/ordens-servico/${osId}/orcamento/decisao`, {
        csrf: admin.csrf, headers: { 'if-match': etag2 }, body: decBody,
      });
      assert.equal(dec2.status, 412);
      const [[contaEvDec]] = await pool.query(
        "SELECT COUNT(*) AS total FROM eventos_sistema WHERE id_os = ? AND tipo_evento = 'OS_ORCAMENTO_DECIDIDO'", [osId],
      );
      assert.equal(Number(contaEvDec.total), 1);
      assert.equal(dec1.json.orcamento.status, 'Aprovado');

      const [eventosIdem] = await pool.query('SELECT descricao FROM eventos_sistema');
      assert.ok(!eventosIdem.some((e) => e.descricao.includes(keyOs)));
    });
  } finally {
    if (server) await close(server);
    if (pool) await pool.end().catch(() => {});
    await database.drop().catch(() => {});
    await database.close().catch(() => {});
  }
});
