import test from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { loadConfig } from '../src/config.js';
import { createPool } from '../src/db.js';
import { createLogger } from '../src/logger.js';
import { createPasswordService } from '../src/security/password.js';
import { createApp } from '../src/app.js';
import { createFuncionariosService } from '../src/cadastros/funcionarios-service.js';
import { createTestDatabase, mysqlTestConfig } from './helpers/test-db.js';

const baseMysql = mysqlTestConfig();

function clientFor(baseUrl) {
  return {
    cookie: null,
    async request(method, caminho, { body, csrf, headers = {}, skipCookie = false } = {}) {
      const h = { ...headers };
      if (this.cookie && !skipCookie) h.cookie = `sysos_sid=${this.cookie}`;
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
  const calc2 = () => {
    let soma = 0;
    for (let i = 0; i < 10; i += 1) soma += Number(c1[i]) * (11 - i);
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return `${c1}${calc2()}`;
}

function cnpjDe(base) {
  const b = base.padStart(12, '0').slice(-12);
  const pesos1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const pesos2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const calc = (baseStr, pesos) => {
    const soma = [...baseStr].reduce((t, d, i) => t + Number(d) * pesos[i], 0);
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const d1 = calc(b, pesos1);
  return `${b}${d1}${calc(`${b}${d1}`, pesos2)}`;
}

test('Bloco 3 — clientes, funcionários, endereços, autoria e históricos', async (t) => {
  const database = await createTestDatabase();
  let pool;
  let server;
  let config;
  let passwordService;
  let seq = 1;
  const cargoIds = {};

  const endereco = (over = {}) => ({
    cep: '60000000', logradouro: 'Rua de Exemplo', numero: '100', complemento: null,
    bairro: 'Centro', cidade: 'Fortaleza', uf: 'CE', ...over,
  });
  const docFisica = () => cpfDe(`1000000${String(++seq).padStart(2, '0')}`);
  const docJuridica = () => cnpjDe(`20000000${String(++seq).padStart(4, '0')}`);
  const email = (prefixo) => `${prefixo}${++seq}@teste.local`;

  function clientePf(over = {}) {
    return {
      tipoCliente: 'Pessoa Física', nome: `Cliente ${seq}`, documento: { tipo: 'CPF', numero: docFisica() },
      dataNascimento: '1990-05-20', telefone: '85912345678', email: email('cliente'),
      endereco: endereco(), ...over,
    };
  }
  function clientePj(over = {}) {
    return {
      tipoCliente: 'Pessoa Jurídica', nome: `Empresa ${seq}`, documento: { tipo: 'CNPJ', numero: docJuridica() },
      nomeFantasia: 'Fantasia Teste', inscricaoEstadual: '123456789', inscricaoMunicipal: '987654',
      telefone: '85912345678', endereco: endereco(), ...over,
    };
  }
  function funcionarioBody(over = {}) {
    return {
      nome: `Novo Funcionário ${seq}`, documento: { tipo: 'CPF', numero: docFisica() },
      cargo: 'Técnico', email: email('func'),
      endereco: endereco(), ...over,
    };
  }

  async function criarUsuarioDireto(cargo, nome, senha = 'SenhaSegura1234', deveTrocar = 0, status = 'Ativo') {
    const n = ++seq;
    const idEndereco = (await pool.query(
      `INSERT INTO endereco (cep, logradouro, numero, complemento, bairro, cidade, uf)
       VALUES ('60000000', 'Rua Base', ?, NULL, 'Centro', 'Fortaleza', 'CE')`,
      [String(n)],
    ))[0].insertId;
    const idFuncionario = (await pool.query(
      `INSERT INTO funcionario (nome, cpf, id_endereco, id_cargo, status)
       VALUES (?, ?, ?, ?, ?)`,
      [nome, cpfDe(`3000000${String(n).padStart(2, '0')}`), idEndereco, cargoIds[cargo], status],
    ))[0].insertId;
    const login = `fixture${n}@teste.local`;
    const hash = await passwordService.hash(senha);
    const idUsuario = (await pool.query(
      `INSERT INTO usuario (login, senha_hash, id_funcionario, deve_trocar_senha)
       VALUES (?, ?, ?, ?)`,
      [login, hash, idFuncionario, deveTrocar],
    ))[0].insertId;
    return { id: idFuncionario, idUsuario, email: login, senha, nome };
  }

  async function entrar(baseUrl, emailLogin, senha) {
    const cliente = clientFor(baseUrl);
    const resposta = await cliente.request('POST', '/api/v1/sessoes', { body: { login: emailLogin, senha } });
    assert.equal(resposta.status, 201, `login de ${emailLogin}: ${resposta.text}`);
    return { cliente, csrf: resposta.json.csrfToken, usuario: resposta.json.usuario };
  }

  let osSeq = 0;
  function osCreateBody(clienteId, responsavelId, titulo = `OS Teste ${seq += 1}`) {
    return {
      clienteId,
      ...(responsavelId ? { responsavelId } : {}),
      titulo,
      prioridade: 'Média',
      problema: 'Problema fictício para regra de inativação.',
      equipamento: {
        tipo: 'Notebook', marca: 'Dell', modelo: 'Inspiron',
        serie: `SN-TEST-${++seq}`, conservacao: 'Bom estado',
      },
    };
  }

  async function criarOsEstado({ clienteId, funcionarioId, estado = 'Aberta', titulo = 'OS Estado' }) {
    const codigo = `EST-${String(++osSeq).padStart(6, '0')}`;
    const [os] = await pool.query(
      `INSERT INTO ordem_servico
         (id_cliente, id_funcionario, titulo, descricao_problema, codigo_os)
       VALUES (?, ?, ?, 'Problema fictício para estado', ?)`,
      [clienteId, funcionarioId, titulo, codigo],
    );
    const idOs = os.insertId;
    if (estado === 'Aberta') return idOs;
    if (!['Em andamento', 'OrcamentoReprovado', 'FinalizacaoRascunho', 'Finalizada', 'Arquivada'].includes(estado)) {
      throw new Error(`Estado de OS não suportado no teste: ${estado}`);
    }
    await pool.query("UPDATE ordem_servico SET etapa_atual = 'Orcamento' WHERE id_os = ?", [idOs]);
    const [orc] = await pool.query('INSERT INTO orcamento (id_os) VALUES (?)', [idOs]);
    await pool.query(
      `INSERT INTO item_orcamento (id_orcamento, tipo_item, descricao, quantidade, valor_unitario)
       VALUES (?, 'Servico', 'Item de teste', 1, 100.00)`,
      [orc.insertId],
    );
    const statusOrcamento = estado === 'OrcamentoReprovado' ? 'Reprovado' : 'Aprovado';
    await pool.query(
      `UPDATE orcamento
          SET status = ?, motivo_reprovacao = ?, data_decisao = NOW(), id_usuario_decisao = ?
        WHERE id_orcamento = ?`,
      [statusOrcamento, statusOrcamento === 'Reprovado' ? 'Motivo de teste' : null,
        admin.usuario.id, orc.insertId],
    );
    if (estado === 'OrcamentoReprovado' || estado === 'Em andamento') return idOs;
    const [fin] = await pool.query(
      "INSERT INTO finalizacao (id_os, resultado) VALUES (?, 'Reparo executado')", [idOs],
    );
    if (estado === 'FinalizacaoRascunho') return idOs;
    await pool.query(
      `UPDATE finalizacao
          SET estado = 'Concluida', data_finalizacao = NOW(), id_usuario_atualizacao = ?,
              solucao_aplicada = 'Solução aplicada no teste'
        WHERE id_finalizacao = ?`,
      [admin.usuario.id, fin.insertId],
    );
    if (estado === 'Arquivada') {
      await pool.query('UPDATE ordem_servico SET arquivado_em = NOW() WHERE id_os = ?', [idOs]);
    }
    return idOs;
  }

  async function inativarCliente(clienteId) {
    const detalhe = await admin.cliente.request('GET', `/api/v1/clientes/${clienteId}`);
    assert.equal(detalhe.status, 200);
    return admin.cliente.request('PATCH', `/api/v1/clientes/${clienteId}/situacao`, {
      csrf: admin.csrf, body: { status: 'Inativo' },
      headers: { 'if-match': detalhe.headers.get('etag') },
    });
  }

  async function inativarFuncionario(funcionarioId) {
    const detalhe = await admin.cliente.request('GET', `/api/v1/funcionarios/${funcionarioId}`);
    assert.equal(detalhe.status, 200);
    return admin.cliente.request('PATCH', `/api/v1/funcionarios/${funcionarioId}/situacao`, {
      csrf: admin.csrf, body: { status: 'Inativo' },
      headers: { 'if-match': detalhe.headers.get('etag') },
    });
  }

  let baseUrl;
  let admin;
  let padrao;
  const logs = [];

  try {
    pool = createPool({ ...database.dbConfig, connectionLimit: 8 });
    const [cargos] = await pool.query('SELECT id_cargo, nome_cargo FROM cargo');
    for (const row of cargos) cargoIds[row.nome_cargo] = row.id_cargo;
    config = loadConfig({
      NODE_ENV: 'test', DB_HOST: baseMysql.host, DB_PORT: String(baseMysql.port),
      DB_USER: baseMysql.user, DB_PASSWORD: baseMysql.password, DB_NAME: database.schema,
      COOKIE_SECURE: 'false', LOGIN_RATE_MAX: '500',
      ARGON2_MEMORY_KIB: '8192', ARGON2_TIME_COST: '1',
    });
    passwordService = await createPasswordService(config.argon2);
    const stream = new Writable({ write(chunk, _e, cb) { logs.push(chunk.toString()); cb(); } });
    const { app } = await createApp({ config, pool, logger: createLogger({ stream }), passwords: passwordService });
    const escutando = await listen(app);
    server = escutando.server;
    baseUrl = escutando.url;

    const adminFixture = await criarUsuarioDireto('Administrador', 'Admin Original');
    const padraoFixture = await criarUsuarioDireto('Tecnico', 'Técnico Padrão');
    admin = await entrar(baseUrl, adminFixture.email, adminFixture.senha);
    padrao = await entrar(baseUrl, padraoFixture.email, padraoFixture.senha);

    await t.test('PF/PJ, documentos, campos exclusivos, telefone e listagem', async () => {
      const invalido = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePf({ documento: { tipo: 'CPF', numero: '12345678901' } }),
      });
      assert.equal(invalido.status, 422);
      assert.ok(invalido.json.erro.campos.some((c) => c.campo === 'documento.numero'));

      const cnpjInvalido = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePj({ documento: { tipo: 'CNPJ', numero: '12345678000100' } }),
      });
      assert.equal(cnpjInvalido.status, 422);

      const pfComPj = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePf({ nomeFantasia: 'Não pode' }),
      });
      assert.equal(pfComPj.status, 422);
      const pjComNasc = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePj({ dataNascimento: '1990-01-01' }),
      });
      assert.equal(pjComNasc.status, 422);
      const telefone = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePf({ telefone: '123456789' }),
      });
      assert.equal(telefone.status, 422);

      const pfBody = clientePf({ nome: 'Pessoa Física Válida' });
      const criadoPf = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: pfBody,
      });
      assert.equal(criadoPf.status, 201, criadoPf.text);
      assert.equal(criadoPf.json.status, 'Ativo');
      assert.equal(criadoPf.json.autoria.criadoPor.nome, 'Admin Original');
      assert.ok(criadoPf.headers.get('etag').startsWith('"'));
      assert.equal(criadoPf.headers.get('location'), `/api/v1/clientes/${criadoPf.json.id}`);
      assert.ok(!JSON.stringify(criadoPf.json).includes('senha'));

      const dup = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePf({ documento: pfBody.documento }),
      });
      assert.equal(dup.status, 409);
      assert.equal(dup.json.erro.motivo, 'DOCUMENTO_DUPLICADO');

      const criadoPj = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePj({ nome: 'Empresa Válida' }),
      });
      assert.equal(criadoPj.status, 201, criadoPj.text);
      assert.equal(criadoPj.json.documento.tipo, 'CNPJ');

      const lista = await admin.cliente.request(
        'GET', `/api/v1/clientes?busca=${encodeURIComponent(pfBody.documento.numero)}&status=Ativo&porPagina=1`,
      );
      assert.equal(lista.status, 200);
      assert.equal(lista.json.itens.length, 1);
      assert.equal(lista.json.total, 1);
      assert.equal(lista.json.porPagina, 1);
      const remover = await admin.cliente.request('DELETE', `/api/v1/clientes/${criadoPf.json.id}`, { csrf: admin.csrf });
      assert.equal(remover.status, 404);
    });

    await t.test('endereço imutável compartilhado, complemento nulo e troca apenas de FK', async () => {
      const a = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePf({ nome: 'Endereço A', endereco: endereco({ numero: '10', complemento: null }) }),
      });
      const b = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePf({ nome: 'Endereço B', endereco: endereco({ numero: '10', complemento: null }) }),
      });
      const c = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePf({ nome: 'Endereço C', endereco: endereco({ numero: '10', complemento: '' }) }),
      });
      assert.equal(a.status, 201); assert.equal(b.status, 201); assert.equal(c.status, 201);
      const [[qa], [qb], [qc]] = await Promise.all([
        pool.query('SELECT id_endereco FROM cliente WHERE id_cliente = ?', [a.json.id]),
        pool.query('SELECT id_endereco FROM cliente WHERE id_cliente = ?', [b.json.id]),
        pool.query('SELECT id_endereco FROM cliente WHERE id_cliente = ?', [c.json.id]),
      ]);
      assert.equal(qa[0].id_endereco, qb[0].id_endereco);
      assert.equal(qa[0].id_endereco, qc[0].id_endereco);
      const enderecoAntigo = qa[0].id_endereco;

      const editado = await admin.cliente.request('PUT', `/api/v1/clientes/${a.json.id}`, {
        csrf: admin.csrf,
        headers: { 'if-match': a.headers.get('etag') },
        body: clientePf({
          nome: 'Endereço A', documento: a.json.documento,
          endereco: endereco({ numero: '10', logradouro: 'Rua Nova', complemento: null }),
        }),
      });
      assert.equal(editado.status, 200, editado.text);
      const [novo] = await pool.query('SELECT id_endereco FROM cliente WHERE id_cliente = ?', [a.json.id]);
      const [velho] = await pool.query('SELECT id_endereco FROM cliente WHERE id_cliente = ?', [b.json.id]);
      assert.notEqual(novo[0].id_endereco, enderecoAntigo);
      assert.equal(velho[0].id_endereco, enderecoAntigo);
      const [[origem]] = await pool.query('SELECT logradouro, numero FROM endereco WHERE id_endereco = ?', [enderecoAntigo]);
      assert.deepEqual(origem, { logradouro: 'Rua de Exemplo', numero: '10' });
    });

    await t.test('ETag: 428, 412, atualização e concorrência com If-Match', async () => {
      const base = clientePf({ nome: 'Concorrência' });
      const criado = await admin.cliente.request('POST', '/api/v1/clientes', { csrf: admin.csrf, body: base });
      assert.equal(criado.status, 201);
      const url = `/api/v1/clientes/${criado.json.id}`;
      const etag = criado.headers.get('etag');
      const body = { ...base, nome: 'Atualizado' };
      assert.equal((await admin.cliente.request('PUT', url, { csrf: admin.csrf, body })).status, 428);
      const errado = await admin.cliente.request('PUT', url, {
        csrf: admin.csrf, body, headers: { 'if-match': '"inexistente"' },
      });
      assert.equal(errado.status, 412);
      assert.equal(errado.json.erro.codigo, 'VERSAO_DESATUALIZADA');
      const ok = await admin.cliente.request('PUT', url, {
        csrf: admin.csrf, body, headers: { 'if-match': etag },
      });
      assert.equal(ok.status, 200, ok.text);
      assert.notEqual(ok.headers.get('etag'), etag);
      const antigo = await admin.cliente.request('PUT', url, {
        csrf: admin.csrf, body, headers: { 'if-match': etag },
      });
      assert.equal(antigo.status, 412);

      const atual = await admin.cliente.request('GET', url);
      const etagAtual = atual.headers.get('etag');
      const req1 = admin.cliente.request('PUT', url, {
        csrf: admin.csrf, body: { ...base, nome: 'Corrida Um' }, headers: { 'if-match': etagAtual },
      });
      const req2 = admin.cliente.request('PUT', url, {
        csrf: admin.csrf, body: { ...base, nome: 'Corrida Dois' }, headers: { 'if-match': etagAtual },
      });
      const [r1, r2] = await Promise.all([req1, req2]);
      assert.deepEqual([r1.status, r2.status].sort(), [200, 412]);

      const situacaoSem = await admin.cliente.request('PATCH', `${url}/situacao`, {
        csrf: admin.csrf, body: { status: 'Inativo' },
      });
      assert.equal(situacaoSem.status, 428);
      const detalhe = await admin.cliente.request('GET', url);
      const inativo = await admin.cliente.request('PATCH', `${url}/situacao`, {
        csrf: admin.csrf, body: { status: 'Inativo' },
        headers: { 'if-match': detalhe.headers.get('etag') },
      });
      assert.equal(inativo.status, 200);
      assert.equal(inativo.json.status, 'Inativo');
    });

    await t.test('edição de funcionário: bloqueia autodesativação e rebaixamento do último Administrador ativo', async () => {
      const adminId = admin.usuario.funcionarioId;
      const url = `/api/v1/funcionarios/${adminId}`;
      const detalhe = await admin.cliente.request('GET', url);
      assert.equal(detalhe.status, 200);
      const f = detalhe.json;
      const bodyBase = {
        nome: f.nome, documento: f.documento, dataNascimento: f.dataNascimento,
        cargo: f.cargo, telefone: f.telefone, telefoneAdicional: f.telefoneAdicional,
        email: f.email, endereco: f.endereco,
      };

      for (const alteracao of [{ status: 'Inativo' }, { situacao: 'Inativo' }, { ativo: false }]) {
        const resposta = await admin.cliente.request('PUT', url, {
          csrf: admin.csrf, body: { ...bodyBase, ...alteracao },
          headers: { 'if-match': detalhe.headers.get('etag') },
        });
        assert.equal(resposta.status, 409, resposta.text);
        assert.equal(resposta.json.erro.motivo, 'AUTO_INATIVACAO');
        assert.equal(resposta.json.erro.mensagem, 'Você não pode desativar o seu próprio usuário.');
      }
      const [[adminAposAuto]] = await pool.query(
        'SELECT status FROM funcionario WHERE id_funcionario = ?', [adminId],
      );
      assert.equal(adminAposAuto.status, 'Ativo');

      const rebaixamento = await admin.cliente.request('PUT', url, {
        csrf: admin.csrf, body: { ...bodyBase, cargo: 'Técnico' },
        headers: { 'if-match': detalhe.headers.get('etag') },
      });
      assert.equal(rebaixamento.status, 409, rebaixamento.text);
      assert.equal(rebaixamento.json.erro.motivo, 'ULTIMO_ADMINISTRADOR_CARGO');
      assert.equal(
        rebaixamento.json.erro.mensagem,
        'Não é possível alterar o cargo do último Administrador ativo do sistema.',
      );
      const [[adminDepois]] = await pool.query(
        `SELECT f.status, c.nome_cargo, n.nome_nivel
           FROM funcionario f
           JOIN cargo c ON c.id_cargo = f.id_cargo
           JOIN nivel_acesso n ON n.id_nivel_acesso = c.id_nivel_acesso
          WHERE f.id_funcionario = ?`,
        [adminId],
      );
      assert.deepEqual(adminDepois, {
        status: 'Ativo', nome_cargo: 'Administrador', nome_nivel: 'Administrador',
      });
      const [[eventos]] = await pool.query(
        `SELECT COUNT(*) AS total FROM eventos_sistema
          WHERE id_funcionario = ? AND tipo_evento = 'FUNCIONARIO_ATUALIZADO'`,
        [adminId],
      );
      assert.equal(Number(eventos.total), 0);
    });

    await t.test('funcionários: Admin cria/edita; Padrão recebe 403; conta nasce com troca obrigatória', async () => {
      const login = email('novo-acesso');
      const body = funcionarioBody({ nome: 'Funcionário Criado', acesso: { login, senhaInicial: 'InicialSegura123' } });
      const criado = await admin.cliente.request('POST', '/api/v1/funcionarios', {
        csrf: admin.csrf, body,
      });
      assert.equal(criado.status, 201, criado.text);
      assert.equal(criado.json.nivel, 'Padrão');
      assert.equal(criado.json.cargo, 'Técnico');
      assert.equal(criado.json.exigirTrocaSenha, true);
      assert.equal(criado.json.login, login);
      assert.ok(!JSON.stringify(criado.json).includes('hash'));
      assert.ok(!JSON.stringify(criado.json).includes('InicialSegura123'));
      const [[conta]] = await pool.query(
        'SELECT deve_trocar_senha, senha_hash FROM usuario WHERE id_funcionario = ?', [criado.json.id],
      );
      assert.equal(conta.deve_trocar_senha, 1);
      assert.match(conta.senha_hash, /^\$argon2id\$/);
      const loginInicial = await clientFor(baseUrl).request('POST', '/api/v1/sessoes', {
        body: { login, senha: 'InicialSegura123' },
      });
      assert.equal(loginInicial.status, 201);
      assert.equal(loginInicial.json.usuario.exigirTrocaSenha, true);

      const bloqueioPost = await padrao.cliente.request('POST', '/api/v1/funcionarios', {
        csrf: padrao.csrf, body: funcionarioBody({ acesso: { login: email('negado'), senhaInicial: 'InicialSegura123' } }),
      });
      assert.equal(bloqueioPost.status, 403);
      assert.equal(bloqueioPost.json.erro.codigo, 'SEM_PERMISSAO');
      assert.equal((await padrao.cliente.request('GET', '/api/v1/funcionarios')).status, 200);
      const detalhePadrao = await padrao.cliente.request('GET', `/api/v1/funcionarios/${criado.json.id}`);
      assert.equal(detalhePadrao.status, 200);
      assert.ok(!detalhePadrao.text.includes('senha_hash'));
      assert.ok(!detalhePadrao.text.includes('$argon2'));

      const url = `/api/v1/funcionarios/${criado.json.id}`;
      const semIf = await admin.cliente.request('PUT', url, {
        csrf: admin.csrf, body: { ...body, nome: 'Sem versão', acesso: undefined },
      });
      assert.equal(semIf.status, 428);
      const bodyEdit = {
        nome: 'Funcionário Editado', documento: body.documento, cargo: 'Administrador',
        endereco: body.endereco,
      };
      assert.equal((await padrao.cliente.request('PUT', url, {
        csrf: padrao.csrf, body: bodyEdit, headers: { 'if-match': criado.headers.get('etag') },
      })).status, 403);
      assert.equal((await padrao.cliente.request('PATCH', `${url}/situacao`, {
        csrf: padrao.csrf, body: { status: 'Inativo' },
        headers: { 'if-match': criado.headers.get('etag') },
      })).status, 403);
      assert.equal((await admin.cliente.request('PUT', url, {
        csrf: admin.csrf, body: bodyEdit,
      })).status, 428);
      const editado = await admin.cliente.request('PUT', url, {
        csrf: admin.csrf, body: bodyEdit, headers: { 'if-match': criado.headers.get('etag') },
      });
      assert.equal(editado.status, 200, editado.text);
      assert.equal(editado.json.nivel, 'Administrador');
      assert.equal(editado.json.cargo, 'Administrador');

      const dupLogin = await admin.cliente.request('POST', '/api/v1/funcionarios', {
        csrf: admin.csrf, body: funcionarioBody({ acesso: { login, senhaInicial: 'InicialSegura123' } }),
      });
      assert.equal(dupLogin.status, 409);
      assert.equal(dupLogin.json.erro.motivo, 'LOGIN_DUPLICADO');
      const dupDoc = await admin.cliente.request('POST', '/api/v1/funcionarios', {
        csrf: admin.csrf,
        body: funcionarioBody({
          documento: body.documento,
          acesso: { login: email('outro-login'), senhaInicial: 'InicialSegura123' },
        }),
      });
      assert.equal(dupDoc.status, 409);
      assert.equal(dupDoc.json.erro.motivo, 'DOCUMENTO_DUPLICADO');
    });

    await t.test('inativação: bloqueios de regra de negócio e revogação de sessão', async () => {
      const adminId = admin.usuario.funcionarioId;

      const detalheAdmin = await admin.cliente.request('GET', `/api/v1/funcionarios/${adminId}`);
      assert.equal(detalheAdmin.status, 200);
      const autoInativacao = await admin.cliente.request('PATCH', `/api/v1/funcionarios/${adminId}/situacao`, {
        csrf: admin.csrf, body: { status: 'Inativo' },
        headers: { 'if-match': detalheAdmin.headers.get('etag') },
      });
      assert.equal(autoInativacao.status, 409);
      assert.equal(autoInativacao.json.erro.motivo, 'AUTO_INATIVACAO');
      assert.equal(autoInativacao.json.erro.mensagem, 'Você não pode desativar o seu próprio usuário.');
      const [[adminDepois]] = await pool.query(
        'SELECT status FROM funcionario WHERE id_funcionario = ?', [adminId],
      );
      assert.equal(adminDepois.status, 'Ativo');

      const [outrosAdmins] = await pool.query(
        `SELECT f.id_funcionario
           FROM funcionario f
           JOIN cargo c ON c.id_cargo = f.id_cargo
           JOIN nivel_acesso n ON n.id_nivel_acesso = c.id_nivel_acesso
          WHERE f.status = 'Ativo' AND n.nome_nivel = 'Administrador' AND f.id_funcionario <> ?`,
        [adminId],
      );
      const outrosIds = outrosAdmins.map((row) => row.id_funcionario);
      try {
        if (outrosIds.length > 0) {
          await pool.query(
            `UPDATE funcionario SET status = 'Inativo'
              WHERE id_funcionario IN (${outrosIds.map(() => '?').join(',')})`,
            outrosIds,
          );
        }
        const servico = createFuncionariosService({ pool, passwords: passwordService });
        const atorAdmin = {
          isAdmin: true,
          usuario: {
            id: padraoFixture.idUsuario,
            funcionarioId: padraoFixture.id,
            nome: padraoFixture.nome,
          },
        };
        const detalhe = await servico.detalhe(atorAdmin, adminId);
        await assert.rejects(
          () => servico.alterarSituacao(atorAdmin, adminId, { status: 'Inativo' }, detalhe.etag),
          (error) => error.status === 409
            && error.motivo === 'ULTIMO_ADMINISTRADOR'
            && error.mensagem === 'Não é possível desativar o último Administrador ativo do sistema.',
        );
      } finally {
        if (outrosIds.length > 0) {
          await pool.query(
            `UPDATE funcionario SET status = 'Ativo'
              WHERE id_funcionario IN (${outrosIds.map(() => '?').join(',')})`,
            outrosIds,
          );
        }
      }

      const alvoFixture = await criarUsuarioDireto('Tecnico', 'Alvo Inativação');
      const alvoLogin = await entrar(baseUrl, alvoFixture.email, alvoFixture.senha);
      const cliente = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePf({ nome: 'Cliente Inativação Vinculada' }),
      });
      assert.equal(cliente.status, 201);
      const osId = (await pool.query(
        `INSERT INTO ordem_servico
           (id_cliente, id_funcionario, titulo, descricao_problema, codigo_os)
         VALUES (?, ?, 'OS vinculada ao funcionário', 'Problema fictício', ?)`,
        [cliente.json.id, alvoFixture.id, `VINC-${seq += 1}`],
      ))[0].insertId;

      const detalheAlvo = await admin.cliente.request('GET', `/api/v1/funcionarios/${alvoFixture.id}`);
      assert.equal(detalheAlvo.status, 200);
      const bloqueada = await admin.cliente.request('PATCH', `/api/v1/funcionarios/${alvoFixture.id}/situacao`, {
        csrf: admin.csrf, body: { status: 'Inativo' },
        headers: { 'if-match': detalheAlvo.headers.get('etag') },
      });
      assert.equal(bloqueada.status, 409);
      assert.equal(bloqueada.json.erro.motivo, 'FUNCIONARIO_COM_ORDENS_NAO_CONCLUIDAS');
      assert.equal(
        bloqueada.json.erro.mensagem,
        'Não é possível desativar este funcionário, pois existem ordens de serviço não concluídas sob sua responsabilidade. Finalize ou transfira os atendimentos pendentes para outro funcionário ativo antes de prosseguir.',
      );
      const [[alvoDepois]] = await pool.query(
        'SELECT status FROM funcionario WHERE id_funcionario = ?', [alvoFixture.id],
      );
      assert.equal(alvoDepois.status, 'Ativo');
      assert.equal((await alvoLogin.cliente.request('GET', '/api/v1/sessoes/atual')).status, 200);
      const [[vinculo]] = await pool.query(
        'SELECT id_funcionario FROM ordem_servico WHERE id_os = ?', [osId],
      );
      assert.equal(vinculo.id_funcionario, alvoFixture.id);

      const valido = await criarUsuarioDireto('Tecnico', 'Sem OS Vinculada');
      const validoLogin = await entrar(baseUrl, valido.email, valido.senha);
      const detalheValido = await admin.cliente.request('GET', `/api/v1/funcionarios/${valido.id}`);
      assert.equal(detalheValido.status, 200);
      const inativado = await admin.cliente.request('PATCH', `/api/v1/funcionarios/${valido.id}/situacao`, {
        csrf: admin.csrf, body: { status: 'Inativo' },
        headers: { 'if-match': detalheValido.headers.get('etag') },
      });
      assert.equal(inativado.status, 200, inativado.text);
      assert.equal(inativado.json.status, 'Inativo');
      assert.equal(inativado.json.ordensNaoEncerradasPendentes.total, 0);
      assert.equal((await validoLogin.cliente.request('GET', '/api/v1/sessoes/atual')).status, 401);

      const legado = await criarUsuarioDireto('Tecnico', 'Legado Inativo', 'SenhaSegura1234', 0, 'Inativo');
      const destino = await criarUsuarioDireto('Tecnico', 'Destino Ativo');
      const osLegadoId = (await pool.query(
        `INSERT INTO ordem_servico
           (id_cliente, id_funcionario, titulo, descricao_problema, codigo_os)
         VALUES (?, ?, 'OS de legado para reatribuir', 'Problema fictício', ?)`,
        [cliente.json.id, legado.id, `REATR-${seq += 1}`],
      ))[0].insertId;

      const osUrl = `/api/v1/ordens-servico/${osLegadoId}`;
      const semPermissao = await padrao.cliente.request('POST', `${osUrl}/responsavel`, {
        csrf: padrao.csrf, body: { responsavelId: destino.id },
      });
      assert.equal(semPermissao.status, 403);
      const osDetalhe = await admin.cliente.request('GET', osUrl);
      assert.equal(osDetalhe.status, 200);
      const osEtag = osDetalhe.headers.get('etag');
      assert.equal((await admin.cliente.request('POST', `${osUrl}/responsavel`, {
        csrf: admin.csrf, body: { responsavelId: destino.id },
      })).status, 428);
      assert.equal((await admin.cliente.request('POST', `${osUrl}/responsavel`, {
        csrf: admin.csrf, body: { responsavelId: destino.id }, headers: { 'if-match': '"antigo"' },
      })).status, 412);
      const reassign = await admin.cliente.request('POST', `${osUrl}/responsavel`, {
        csrf: admin.csrf, body: { responsavelId: destino.id }, headers: { 'if-match': osEtag },
      });
      assert.equal(reassign.status, 200, reassign.text);
      assert.equal(reassign.json.responsavel.id, destino.id);
      const [[osRow]] = await pool.query('SELECT id_funcionario FROM ordem_servico WHERE id_os = ?', [osLegadoId]);
      assert.equal(osRow.id_funcionario, destino.id);
      const [eventos] = await pool.query(
        "SELECT tipo_evento FROM eventos_sistema WHERE id_os = ? AND tipo_evento = 'OS_RESPONSAVEL_REATRIBUIDO'",
        [osLegadoId],
      );
      assert.equal(eventos.length, 1);
      const repetir = await admin.cliente.request('POST', `${osUrl}/responsavel`, {
        csrf: admin.csrf, body: { responsavelId: destino.id },
        headers: { 'if-match': reassign.headers.get('etag') },
      });
      assert.equal(repetir.status, 409);
    });

    await t.test('clientes: inativação condicionada à situação das OS, reativação e nova OS', async () => {
      const msgCliente = 'Não é possível desativar este cliente, pois existem ordens de serviço não concluídas vinculadas ao seu cadastro. Finalize os atendimentos pendentes antes de prosseguir.';

      const semOs = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePf({ nome: 'Cliente Sem OS' }),
      });
      assert.equal(semOs.status, 201, semOs.text);
      const idSemOs = semOs.json.id;
      const inativadoSemOs = await inativarCliente(idSemOs);
      assert.equal(inativadoSemOs.status, 200, inativadoSemOs.text);
      assert.equal(inativadoSemOs.json.status, 'Inativo');
      const [evInativacaoCliente] = await pool.query(
        `SELECT id_usuario, autor_snapshot, descricao FROM eventos_sistema
          WHERE id_cliente = ? AND tipo_evento = 'CLIENTE_SITUACAO_ALTERADA'
          ORDER BY id_evento DESC LIMIT 1`, [idSemOs],
      );
      assert.equal(Number(evInativacaoCliente[0]?.id_usuario), admin.usuario.id);
      assert.equal(evInativacaoCliente[0]?.autor_snapshot, 'Admin Original');
      assert.match(evInativacaoCliente[0]?.descricao || '', /Inativo/);
      const detalheInativo = await admin.cliente.request('GET', `/api/v1/clientes/${idSemOs}`);
      assert.equal(detalheInativo.status, 200);
      assert.equal(detalheInativo.json.status, 'Inativo');
      assert.equal((await admin.cliente.request('GET', `/api/v1/clientes/${idSemOs}/historico-os`)).status, 200);
      const reativado = await admin.cliente.request('PATCH', `/api/v1/clientes/${idSemOs}/situacao`, {
        csrf: admin.csrf, body: { status: 'Ativo' },
        headers: { 'if-match': inativadoSemOs.headers.get('etag') },
      });
      assert.equal(reativado.status, 200, reativado.text);
      assert.equal(reativado.json.status, 'Ativo');
      const [evReativacaoCliente] = await pool.query(
        `SELECT descricao FROM eventos_sistema
          WHERE id_cliente = ? AND tipo_evento = 'CLIENTE_SITUACAO_ALTERADA'
          ORDER BY id_evento DESC LIMIT 1`, [idSemOs],
      );
      assert.match(evReativacaoCliente[0]?.descricao || '', /Ativo/);
      const novaOs = await admin.cliente.request('POST', '/api/v1/ordens-servico', {
        csrf: admin.csrf, body: osCreateBody(idSemOs, undefined, 'OS após reativação do cliente'),
      });
      assert.equal(novaOs.status, 201, novaOs.text);

      const comFinalizada = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePf({ nome: 'Cliente Com OS Finalizada' }),
      });
      assert.equal(comFinalizada.status, 201);
      const osFinalizada = await criarOsEstado({
        clienteId: comFinalizada.json.id, funcionarioId: admin.usuario.funcionarioId,
        estado: 'Finalizada', titulo: 'OS finalizada do cliente',
      });
      const inativadoFinalizada = await inativarCliente(comFinalizada.json.id);
      assert.equal(inativadoFinalizada.status, 200, inativadoFinalizada.text);
      assert.equal(inativadoFinalizada.json.status, 'Inativo');
      const histFinalizada = await admin.cliente.request('GET', `/api/v1/clientes/${comFinalizada.json.id}/historico-os`);
      assert.equal(histFinalizada.status, 200);
      assert.equal(histFinalizada.json.total, 1);
      assert.equal(histFinalizada.json.itens[0].ordem.id, osFinalizada);

      const comArquivada = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePf({ nome: 'Cliente Com OS Arquivada' }),
      });
      assert.equal(comArquivada.status, 201);
      const osArquivada = await criarOsEstado({
        clienteId: comArquivada.json.id, funcionarioId: admin.usuario.funcionarioId,
        estado: 'Arquivada', titulo: 'OS arquivada do cliente',
      });
      const inativadoArquivada = await inativarCliente(comArquivada.json.id);
      assert.equal(inativadoArquivada.status, 200, inativadoArquivada.text);
      const histArquivada = await admin.cliente.request('GET', `/api/v1/clientes/${comArquivada.json.id}/historico-os`);
      assert.equal(histArquivada.json.itens[0].ordem.id, osArquivada);
      assert.equal(histArquivada.json.itens[0].ordem.arquivada, true);

      for (const estado of ['Aberta', 'Em andamento', 'OrcamentoReprovado', 'FinalizacaoRascunho']) {
        const cliente = await admin.cliente.request('POST', '/api/v1/clientes', {
          csrf: admin.csrf, body: clientePf({ nome: `Cliente Bloqueio ${estado}` }),
        });
        assert.equal(cliente.status, 201, cliente.text);
        const osId = await criarOsEstado({
          clienteId: cliente.json.id, funcionarioId: admin.usuario.funcionarioId,
          estado, titulo: `OS ${estado}`,
        });
        const bloqueio = await inativarCliente(cliente.json.id);
        assert.equal(bloqueio.status, 409, `${estado}: ${bloqueio.text}`);
        assert.equal(bloqueio.json.erro.motivo, 'CLIENTE_COM_ORDENS_NAO_CONCLUIDAS');
        assert.equal(bloqueio.json.erro.mensagem, msgCliente);
        const [[clienteDepois]] = await pool.query(
          'SELECT status FROM cliente WHERE id_cliente = ?', [cliente.json.id],
        );
        assert.equal(clienteDepois.status, 'Ativo');
        const [[osDepois]] = await pool.query(
          'SELECT id_cliente, status FROM ordem_servico WHERE id_os = ?', [osId],
        );
        assert.equal(osDepois.id_cliente, cliente.json.id);
        assert.notEqual(osDepois.status, 'Finalizada');
        const [[eventos]] = await pool.query(
          `SELECT COUNT(*) AS total FROM eventos_sistema
            WHERE id_cliente = ? AND tipo_evento = 'CLIENTE_SITUACAO_ALTERADA'`,
          [cliente.json.id],
        );
        assert.equal(Number(eventos.total), 0);
      }

      const clienteInativo = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePf({ nome: 'Cliente Inativo Bloqueio OS' }),
      });
      assert.equal(clienteInativo.status, 201);
      const historicoOsId = await criarOsEstado({
        clienteId: clienteInativo.json.id, funcionarioId: admin.usuario.funcionarioId,
        estado: 'Finalizada', titulo: 'Histórico preservado',
      });
      const inativacao = await inativarCliente(clienteInativo.json.id);
      assert.equal(inativacao.status, 200, inativacao.text);
      const tentativaOs = await admin.cliente.request('POST', '/api/v1/ordens-servico', {
        csrf: admin.csrf, body: osCreateBody(clienteInativo.json.id, undefined, 'OS cliente inativo'),
      });
      assert.equal(tentativaOs.status, 422, tentativaOs.text);
      assert.ok(tentativaOs.json.erro.campos.some((c) => c.campo === 'clienteId'));
      const [[totalOsInativo]] = await pool.query(
        'SELECT COUNT(*) AS total FROM ordem_servico WHERE id_cliente = ?', [clienteInativo.json.id],
      );
      assert.equal(Number(totalOsInativo.total), 1);
      const histInativo = await admin.cliente.request('GET', `/api/v1/clientes/${clienteInativo.json.id}/historico-os`);
      assert.equal(histInativo.status, 200);
      assert.equal(histInativo.json.total, 1);
      assert.equal(histInativo.json.itens[0].ordem.id, historicoOsId);
      const reativacao = await admin.cliente.request('PATCH', `/api/v1/clientes/${clienteInativo.json.id}/situacao`, {
        csrf: admin.csrf, body: { status: 'Ativo' },
        headers: { 'if-match': inativacao.headers.get('etag') },
      });
      assert.equal(reativacao.status, 200, reativacao.text);
      const osAposReativacao = await admin.cliente.request('POST', '/api/v1/ordens-servico', {
        csrf: admin.csrf, body: osCreateBody(clienteInativo.json.id, undefined, 'OS após reativação'),
      });
      assert.equal(osAposReativacao.status, 201, osAposReativacao.text);
      const histFinal = await admin.cliente.request('GET', `/api/v1/clientes/${clienteInativo.json.id}/historico-os`);
      assert.equal(histFinal.json.total, 2);
    });

    await t.test('funcionários: inativação por situação das OS, transferência, reativação e sessões', async () => {
      const msgFuncionario = 'Não é possível desativar este funcionário, pois existem ordens de serviço não concluídas sob sua responsabilidade. Finalize ou transfira os atendimentos pendentes para outro funcionário ativo antes de prosseguir.';
      const clienteBase = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePf({ nome: 'Cliente Base Funcionários' }),
      });
      assert.equal(clienteBase.status, 201);
      const clienteId = clienteBase.json.id;

      const empFinalizada = await criarUsuarioDireto('Tecnico', 'Funcionário Com Finalizada');
      await criarOsEstado({
        clienteId, funcionarioId: empFinalizada.id, estado: 'Finalizada', titulo: 'Finalizada do funcionário',
      });
      const inatFinalizada = await inativarFuncionario(empFinalizada.id);
      assert.equal(inatFinalizada.status, 200, inatFinalizada.text);
      assert.equal(inatFinalizada.json.status, 'Inativo');
      const histFinalizada = await admin.cliente.request(
        'GET', `/api/v1/funcionarios/${empFinalizada.id}/historico-os?porPagina=100`,
      );
      assert.equal(histFinalizada.status, 200);
      assert.equal(histFinalizada.json.total, 1);

      const empArquivada = await criarUsuarioDireto('Tecnico', 'Funcionário Com Arquivada');
      await criarOsEstado({
        clienteId, funcionarioId: empArquivada.id, estado: 'Arquivada', titulo: 'Arquivada do funcionário',
      });
      const inatArquivada = await inativarFuncionario(empArquivada.id);
      assert.equal(inatArquivada.status, 200, inatArquivada.text);
      assert.equal(inatArquivada.json.status, 'Inativo');

      for (const estado of ['Aberta', 'Em andamento', 'OrcamentoReprovado', 'FinalizacaoRascunho']) {
        const emp = await criarUsuarioDireto('Tecnico', `Funcionário Bloqueio ${estado}`);
        const osId = await criarOsEstado({
          clienteId, funcionarioId: emp.id, estado, titulo: `OS Funcionário ${estado}`,
        });
        const bloqueio = await inativarFuncionario(emp.id);
        assert.equal(bloqueio.status, 409, `${estado}: ${bloqueio.text}`);
        assert.equal(bloqueio.json.erro.motivo, 'FUNCIONARIO_COM_ORDENS_NAO_CONCLUIDAS');
        assert.equal(bloqueio.json.erro.mensagem, msgFuncionario);
        const [[empDepois]] = await pool.query(
          'SELECT status FROM funcionario WHERE id_funcionario = ?', [emp.id],
        );
        assert.equal(empDepois.status, 'Ativo');
        const [[osDepois]] = await pool.query(
          'SELECT id_funcionario, status FROM ordem_servico WHERE id_os = ?', [osId],
        );
        assert.equal(osDepois.id_funcionario, emp.id);
        assert.notEqual(osDepois.status, 'Finalizada');
        const [[eventos]] = await pool.query(
          `SELECT COUNT(*) AS total FROM eventos_sistema
            WHERE id_funcionario = ? AND tipo_evento = 'FUNCIONARIO_SITUACAO_ALTERADA'`,
          [emp.id],
        );
        assert.equal(Number(eventos.total), 0);
      }

      const workerA = await criarUsuarioDireto('Tecnico', 'Trabalhador Transferência A');
      const workerB = await criarUsuarioDireto('Tecnico', 'Trabalhador Transferência B');
      const loginA = await entrar(baseUrl, workerA.email, workerA.senha);
      const osFinalA = await criarOsEstado({
        clienteId, funcionarioId: workerA.id, estado: 'Finalizada', titulo: 'OS Finalizada A',
      });
      const criada = await loginA.cliente.request('POST', '/api/v1/ordens-servico', {
        csrf: loginA.csrf, body: osCreateBody(clienteId, undefined, 'OS Pendente Transferência'),
      });
      assert.equal(criada.status, 201, criada.text);
      const osId = criada.json.id;
      const diag = await loginA.cliente.request('PUT', `/api/v1/ordens-servico/${osId}/diagnostico`, {
        csrf: loginA.csrf, headers: { 'if-match': criada.headers.get('etag') },
        body: { descricao: 'Diagnóstico original de A', solucaoProposta: 'Solução original de A' },
      });
      assert.equal(diag.status, 200, diag.text);
      const orc = await loginA.cliente.request('PUT', `/api/v1/ordens-servico/${osId}/orcamento`, {
        csrf: loginA.csrf, headers: { 'if-match': diag.headers.get('etag') },
        body: {
          observacoes: 'Orçamento original',
          itens: [{ tipo: 'Serviço', descricao: 'Serviço original', quantidade: 1, valorUnitarioCentavos: 12345 }],
        },
      });
      assert.equal(orc.status, 200, orc.text);

      const [[osAntes]] = await pool.query(
        `SELECT id_cliente, id_funcionario, titulo, descricao_problema, data_abertura,
                etapa_atual, status, codigo_os
           FROM ordem_servico WHERE id_os = ?`, [osId],
      );
      const [[diagAntes]] = await pool.query('SELECT * FROM diagnostico WHERE id_os = ?', [osId]);
      const [[orcAntes]] = await pool.query('SELECT * FROM orcamento WHERE id_os = ?', [osId]);
      const [itensAntes] = await pool.query(
        'SELECT * FROM item_orcamento WHERE id_orcamento = ? ORDER BY id_item', [orcAntes.id_orcamento],
      );
      const [evDiagAntes] = await pool.query(
        `SELECT * FROM eventos_sistema WHERE id_os = ? AND tipo_evento = 'OS_DIAGNOSTICO_SALVO' ORDER BY id_evento`,
        [osId],
      );
      const bloqueioAntesTransferir = await inativarFuncionario(workerA.id);
      assert.equal(bloqueioAntesTransferir.status, 409);
      assert.equal(bloqueioAntesTransferir.json.erro.motivo, 'FUNCIONARIO_COM_ORDENS_NAO_CONCLUIDAS');

      const osDetalhe = await admin.cliente.request('GET', `/api/v1/ordens-servico/${osId}`);
      assert.equal(osDetalhe.status, 200);
      const transferencia = await admin.cliente.request('POST', `/api/v1/ordens-servico/${osId}/responsavel`, {
        csrf: admin.csrf, headers: { 'if-match': osDetalhe.headers.get('etag') },
        body: { responsavelId: workerB.id },
      });
      assert.equal(transferencia.status, 200, transferencia.text);
      assert.equal(transferencia.json.responsavel.id, workerB.id);

      const [[osDepois]] = await pool.query(
        `SELECT id_cliente, id_funcionario, titulo, descricao_problema, data_abertura,
                etapa_atual, status, codigo_os
           FROM ordem_servico WHERE id_os = ?`, [osId],
      );
      assert.equal(osDepois.id_funcionario, workerB.id);
      assert.equal(osDepois.id_cliente, osAntes.id_cliente);
      assert.equal(osDepois.titulo, osAntes.titulo);
      assert.equal(osDepois.descricao_problema, osAntes.descricao_problema);
      assert.equal(String(osDepois.data_abertura), String(osAntes.data_abertura));
      assert.equal(osDepois.etapa_atual, osAntes.etapa_atual);
      assert.equal(osDepois.status, osAntes.status);
      assert.equal(osDepois.codigo_os, osAntes.codigo_os);
      const [[diagDepois]] = await pool.query('SELECT * FROM diagnostico WHERE id_os = ?', [osId]);
      assert.deepEqual(diagDepois, diagAntes);
      const [[orcDepois]] = await pool.query('SELECT * FROM orcamento WHERE id_os = ?', [osId]);
      assert.deepEqual(orcDepois, orcAntes);
      const [itensDepois] = await pool.query(
        'SELECT * FROM item_orcamento WHERE id_orcamento = ? ORDER BY id_item', [orcDepois.id_orcamento],
      );
      assert.deepEqual(itensDepois, itensAntes);
      const [evDiagDepois] = await pool.query(
        `SELECT * FROM eventos_sistema WHERE id_os = ? AND tipo_evento = 'OS_DIAGNOSTICO_SALVO' ORDER BY id_evento`,
        [osId],
      );
      assert.deepEqual(evDiagDepois, evDiagAntes);
      const [evTransferencia] = await pool.query(
        `SELECT * FROM eventos_sistema WHERE id_os = ? AND tipo_evento = 'OS_RESPONSAVEL_REATRIBUIDO' ORDER BY id_evento`,
        [osId],
      );
      assert.equal(evTransferencia.length, 1);
      assert.equal(Number(evTransferencia[0].id_usuario), admin.usuario.id);
      assert.equal(evTransferencia[0].autor_snapshot, 'Admin Original');
      assert.match(evTransferencia[0].descricao, new RegExp(workerA.nome));
      assert.match(evTransferencia[0].descricao, new RegExp(workerB.nome));
      assert.ok(evTransferencia[0].data_hora);

      const [[contaAntes]] = await pool.query(
        'SELECT senha_hash, deve_trocar_senha FROM usuario WHERE id_usuario = ?', [workerA.idUsuario],
      );
      const inativadoA = await inativarFuncionario(workerA.id);
      assert.equal(inativadoA.status, 200, inativadoA.text);
      assert.equal(inativadoA.json.status, 'Inativo');
      assert.equal((await loginA.cliente.request('GET', '/api/v1/sessoes/atual')).status, 401);
      const loginBloqueado = await clientFor(baseUrl).request('POST', '/api/v1/sessoes', {
        body: { login: workerA.email, senha: workerA.senha },
      });
      assert.equal(loginBloqueado.status, 401);
      const detalheInativo = await admin.cliente.request('GET', `/api/v1/funcionarios/${workerA.id}`);
      assert.equal(detalheInativo.status, 200);
      assert.equal(detalheInativo.json.status, 'Inativo');
      const histInativo = await admin.cliente.request(
        'GET', `/api/v1/funcionarios/${workerA.id}/historico-os?porPagina=100`,
      );
      assert.equal(histInativo.status, 200);
      assert.equal(histInativo.json.total, 1);
      assert.equal(histInativo.json.itens[0].ordem.id, osFinalA);

      const atribuirInativo = await admin.cliente.request('POST', '/api/v1/ordens-servico', {
        csrf: admin.csrf, body: osCreateBody(clienteId, workerA.id, 'OS para funcionário inativo'),
      });
      assert.equal(atribuirInativo.status, 422, atribuirInativo.text);
      assert.ok(atribuirInativo.json.erro.campos.some((c) => c.campo === 'responsavelId'));
      const osB = await admin.cliente.request('POST', '/api/v1/ordens-servico', {
        csrf: admin.csrf, body: osCreateBody(clienteId, workerB.id, 'OS destino inativo'),
      });
      assert.equal(osB.status, 201, osB.text);
      const osBEtag = await admin.cliente.request('GET', `/api/v1/ordens-servico/${osB.json.id}`);
      const transferirParaInativo = await admin.cliente.request(
        'POST', `/api/v1/ordens-servico/${osB.json.id}/responsavel`, {
          csrf: admin.csrf, headers: { 'if-match': osBEtag.headers.get('etag') },
          body: { responsavelId: workerA.id },
        },
      );
      assert.equal(transferirParaInativo.status, 422, transferirParaInativo.text);
      assert.ok(transferirParaInativo.json.erro.campos.some((c) => c.campo === 'responsavelId'));

      const reativadoA = await admin.cliente.request('PATCH', `/api/v1/funcionarios/${workerA.id}/situacao`, {
        csrf: admin.csrf, body: { status: 'Ativo' },
        headers: { 'if-match': inativadoA.headers.get('etag') },
      });
      assert.equal(reativadoA.status, 200, reativadoA.text);
      assert.equal(reativadoA.json.status, 'Ativo');
      const [[contaDepois]] = await pool.query(
        'SELECT senha_hash, deve_trocar_senha FROM usuario WHERE id_usuario = ?', [workerA.idUsuario],
      );
      assert.deepEqual(contaDepois, contaAntes);
      const [evReativacao] = await pool.query(
        `SELECT descricao FROM eventos_sistema
          WHERE id_funcionario = ? AND tipo_evento = 'FUNCIONARIO_SITUACAO_ALTERADA'
          ORDER BY id_evento DESC LIMIT 1`, [workerA.id],
      );
      assert.match(evReativacao[0]?.descricao || '', /Ativo/);
      const loginReativado = await entrar(baseUrl, workerA.email, workerA.senha);
      assert.equal(loginReativado.usuario.cargo, 'Técnico');
      assert.equal(loginReativado.usuario.nivel, 'Padrão');
      assert.equal(loginReativado.usuario.funcionarioId, workerA.id);
      const histReativado = await admin.cliente.request(
        'GET', `/api/v1/funcionarios/${workerA.id}/historico-os?porPagina=100`,
      );
      assert.equal(histReativado.json.total, 1);
      assert.equal(histReativado.json.itens[0].ordem.id, osFinalA);
      const novaAtribuicao = await admin.cliente.request('POST', '/api/v1/ordens-servico', {
        csrf: admin.csrf, body: osCreateBody(clienteId, workerA.id, 'OS após reativação do funcionário'),
      });
      assert.equal(novaAtribuicao.status, 201, novaAtribuicao.text);
      assert.equal(novaAtribuicao.json.responsavel.id, workerA.id);
    });

    await t.test('concorrência: inativação e abertura de OS não deixam estado inconsistente', async () => {
      const clienteRace = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePf({ nome: 'Cliente Concorrência Inativação' }),
      });
      assert.equal(clienteRace.status, 201);
      const empClienteRace = await criarUsuarioDireto('Tecnico', 'Trabalhador Corrida Cliente');
      const [inativacaoCliente, aberturaCliente] = await Promise.all([
        admin.cliente.request('PATCH', `/api/v1/clientes/${clienteRace.json.id}/situacao`, {
          csrf: admin.csrf, body: { status: 'Inativo' },
          headers: { 'if-match': clienteRace.headers.get('etag') },
        }),
        admin.cliente.request('POST', '/api/v1/ordens-servico', {
          csrf: admin.csrf,
          body: osCreateBody(clienteRace.json.id, empClienteRace.id, 'Corrida cliente x abertura'),
        }),
      ]);
      const [[clienteRaceDepois]] = await pool.query(
        'SELECT status FROM cliente WHERE id_cliente = ?', [clienteRace.json.id],
      );
      const [[totalOsCliente]] = await pool.query(
        'SELECT COUNT(*) AS total FROM ordem_servico WHERE id_cliente = ?', [clienteRace.json.id],
      );
      if (inativacaoCliente.status === 200) {
        assert.equal(aberturaCliente.status, 422, aberturaCliente.text);
        assert.equal(clienteRaceDepois.status, 'Inativo');
        assert.equal(Number(totalOsCliente.total), 0);
      } else {
        assert.equal(inativacaoCliente.status, 409, inativacaoCliente.text);
        assert.equal(inativacaoCliente.json.erro.motivo, 'CLIENTE_COM_ORDENS_NAO_CONCLUIDAS');
        assert.equal(aberturaCliente.status, 201, aberturaCliente.text);
        assert.equal(clienteRaceDepois.status, 'Ativo');
        assert.equal(Number(totalOsCliente.total), 1);
      }

      const clienteRaceEmp = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePf({ nome: 'Cliente Concorrência Funcionário' }),
      });
      assert.equal(clienteRaceEmp.status, 201);
      const empRace = await criarUsuarioDireto('Tecnico', 'Trabalhador Corrida Funcionário');
      const detalheEmpRace = await admin.cliente.request('GET', `/api/v1/funcionarios/${empRace.id}`);
      const [inativacaoEmp, aberturaEmp] = await Promise.all([
        admin.cliente.request('PATCH', `/api/v1/funcionarios/${empRace.id}/situacao`, {
          csrf: admin.csrf, body: { status: 'Inativo' },
          headers: { 'if-match': detalheEmpRace.headers.get('etag') },
        }),
        admin.cliente.request('POST', '/api/v1/ordens-servico', {
          csrf: admin.csrf,
          body: osCreateBody(clienteRaceEmp.json.id, empRace.id, 'Corrida funcionário x abertura'),
        }),
      ]);
      const [[empRaceDepois]] = await pool.query(
        'SELECT status FROM funcionario WHERE id_funcionario = ?', [empRace.id],
      );
      const [[totalOsEmp]] = await pool.query(
        'SELECT COUNT(*) AS total FROM ordem_servico WHERE id_funcionario = ?', [empRace.id],
      );
      if (inativacaoEmp.status === 200) {
        assert.equal(aberturaEmp.status, 422, aberturaEmp.text);
        assert.equal(empRaceDepois.status, 'Inativo');
        assert.equal(Number(totalOsEmp.total), 0);
      } else {
        assert.equal(inativacaoEmp.status, 409, inativacaoEmp.text);
        assert.equal(inativacaoEmp.json.erro.motivo, 'FUNCIONARIO_COM_ORDENS_NAO_CONCLUIDAS');
        assert.equal(aberturaEmp.status, 201, aberturaEmp.text);
        assert.equal(empRaceDepois.status, 'Ativo');
        assert.equal(Number(totalOsEmp.total), 1);
      }
    });

    await t.test('redefinição administrativa de senha revoga sessões e exige troca', async () => {
      const alvo = await criarUsuarioDireto('Tecnico', 'Alvo Redefinição');
      const sessaoAlvo = await entrar(baseUrl, alvo.email, alvo.senha);
      const detalhe = await admin.cliente.request('GET', `/api/v1/funcionarios/${alvo.id}`);
      const url = `/api/v1/funcionarios/${alvo.id}/senha`;
      assert.equal((await admin.cliente.request('POST', url, {
        csrf: admin.csrf, body: { senhaNova: 'NovaTemporaria123' },
      })).status, 428);
      const negado = await padrao.cliente.request('POST', url, {
        csrf: padrao.csrf, body: { senhaNova: 'NovaTemporaria123' },
        headers: { 'if-match': detalhe.headers.get('etag') },
      });
      assert.equal(negado.status, 403);
      const extra = await admin.cliente.request('POST', url, {
        csrf: admin.csrf, body: { senhaNova: 'NovaTemporaria123', senhaAtual: 'x' },
        headers: { 'if-match': detalhe.headers.get('etag') },
      });
      assert.equal(extra.status, 422);
      const redefinida = await admin.cliente.request('POST', url, {
        csrf: admin.csrf, body: { senhaNova: 'NovaTemporaria123' },
        headers: { 'if-match': detalhe.headers.get('etag') },
      });
      assert.equal(redefinida.status, 204);
      assert.notEqual(redefinida.headers.get('etag'), detalhe.headers.get('etag'));
      assert.equal((await sessaoAlvo.cliente.request('GET', '/api/v1/sessoes/atual')).status, 401);
      const [[conta]] = await pool.query(
        'SELECT deve_trocar_senha FROM usuario WHERE id_usuario = ?', [alvo.idUsuario],
      );
      assert.equal(conta.deve_trocar_senha, 1);
      const antiga = await clientFor(baseUrl).request('POST', '/api/v1/sessoes', {
        body: { login: alvo.email, senha: alvo.senha },
      });
      assert.equal(antiga.status, 401);
      const nova = await clientFor(baseUrl).request('POST', '/api/v1/sessoes', {
        body: { login: alvo.email, senha: 'NovaTemporaria123' },
      });
      assert.equal(nova.status, 201);
      assert.equal(nova.json.usuario.exigirTrocaSenha, true);
      const [eventos] = await pool.query(
        `SELECT id_usuario, descricao FROM eventos_sistema
          WHERE id_funcionario = ? AND tipo_evento = 'FUNCIONARIO_SENHA_REDEFINIDA'`,
        [alvo.id],
      );
      assert.equal(eventos.length, 1);
      assert.equal(eventos[0].id_usuario, admin.usuario.id);
      assert.ok(!eventos[0].descricao.includes('NovaTemporaria123'));
      assert.ok(!logs.join('').includes('NovaTemporaria123'));
    });

    await t.test('C20: snapshot preservado após renomear e legado sem evento retorna null', async () => {
      const corpo = clientePf({ nome: 'Cliente Autoria' });
      const criado = await admin.cliente.request('POST', '/api/v1/clientes', { csrf: admin.csrf, body: corpo });
      assert.equal(criado.status, 201);
      assert.equal(criado.json.autoria.criadoPor.nome, 'Admin Original');

      const adminDetalhe = await admin.cliente.request('GET', `/api/v1/funcionarios/${admin.usuario.funcionarioId}`);
      assert.equal(adminDetalhe.status, 200);
      const adminBody = {
        nome: 'Admin Renomeado', documento: adminDetalhe.json.documento,
        dataNascimento: adminDetalhe.json.dataNascimento, cargo: adminDetalhe.json.cargo,
        telefone: adminDetalhe.json.telefone, telefoneAdicional: adminDetalhe.json.telefoneAdicional,
        email: adminDetalhe.json.email, endereco: adminDetalhe.json.endereco,
      };
      const renomeado = await admin.cliente.request('PUT', `/api/v1/funcionarios/${admin.usuario.funcionarioId}`, {
        csrf: admin.csrf, body: adminBody, headers: { 'if-match': adminDetalhe.headers.get('etag') },
      });
      assert.equal(renomeado.status, 200, renomeado.text);

      const editado = await admin.cliente.request('PUT', `/api/v1/clientes/${criado.json.id}`, {
        csrf: admin.csrf, headers: { 'if-match': criado.headers.get('etag') },
        body: { ...corpo, nome: 'Cliente Editado' },
      });
      assert.equal(editado.status, 200, editado.text);
      assert.equal(editado.json.autoria.criadoPor.nome, 'Admin Original');
      assert.equal(editado.json.autoria.atualizadoPor.nome, 'Admin Renomeado');
      const [eventos] = await pool.query(
        'SELECT autor_snapshot, tipo_evento FROM eventos_sistema WHERE id_cliente = ? ORDER BY id_evento',
        [criado.json.id],
      );
      assert.deepEqual(eventos.map((e) => e.autor_snapshot), ['Admin Original', 'Admin Renomeado']);

      const end = await pool.query(
        `INSERT INTO endereco (cep, logradouro, numero, complemento, bairro, cidade, uf)
         VALUES ('60000000', 'Rua Legado', '1', NULL, 'Centro', 'Fortaleza', 'CE')`,
      );
      const legadoId = (await pool.query(
        `INSERT INTO cliente (tipo_cliente, nome, cpf, telefone_principal, id_endereco)
         VALUES ('PF', 'Legado', ?, '85912345678', ?)`,
        [cpfDe(`400000${String(++seq).padStart(3, '0')}`), end[0].insertId],
      ))[0].insertId;
      const legado = await admin.cliente.request('GET', `/api/v1/clientes/${legadoId}`);
      assert.equal(legado.status, 200);
      assert.deepEqual(legado.json.autoria, { criadoPor: null, atualizadoPor: null });
    });

    await t.test('C18/C19: históricos, zero real, rascunho, reprovação e arquivamento', async () => {
      const cliente = await admin.cliente.request('POST', '/api/v1/clientes', {
        csrf: admin.csrf, body: clientePf({ nome: 'Cliente Financeiro' }),
      });
      assert.equal(cliente.status, 201);
      const worker = await criarUsuarioDireto('Tecnico', 'Técnico Financeiro');
      const clienteId = cliente.json.id;
      const casos = [];
      const novaOs = async (titulo) => {
        const id = (await pool.query(
          `INSERT INTO ordem_servico
             (id_cliente, id_funcionario, titulo, descricao_problema, codigo_os)
           VALUES (?, ?, ?, 'Problema financeiro fictício', ?)`,
          [clienteId, worker.id, titulo, `FIN-${++seq}`],
        ))[0].insertId;
        casos.push({ id, titulo });
        return id;
      };
      const novoOrcamento = async (osId, itens, status = 'Pendente', motivo = null) => {
        const id = (await pool.query('INSERT INTO orcamento (id_os) VALUES (?)', [osId]))[0].insertId;
        for (const item of itens) {
          await pool.query(
            `INSERT INTO item_orcamento
               (id_orcamento, tipo_item, descricao, quantidade, valor_unitario)
             VALUES (?, 'Servico', 'Item financeiro', ?, ?)`,
            [id, item.q || 1, item.valor],
          );
        }
        if (status !== 'Pendente') {
          await pool.query(
            `UPDATE orcamento SET status = ?, motivo_reprovacao = ?, data_decisao = NOW(),
                    id_usuario_decisao = ? WHERE id_orcamento = ?`,
            [status, motivo, admin.usuario.id, id],
          );
        }
        return id;
      };
      const finalizar = async (osId, resultado, itens = [], consideracoes = null) => {
        const id = (await pool.query(
          `INSERT INTO finalizacao (id_os, resultado, consideracoes)
           VALUES (?, ?, ?)`,
          [osId, resultado, consideracoes],
        ))[0].insertId;
        for (const item of itens) {
          await pool.query(
            `INSERT INTO item_finalizacao
               (id_finalizacao, tipo_item, descricao, quantidade, valor_unitario)
             VALUES (?, 'Servico', 'Execução financeira', ?, ?)`,
            [id, item.q || 1, item.valor],
          );
        }
        await pool.query(
          `UPDATE finalizacao
              SET estado = 'Concluida', data_finalizacao = NOW(), id_usuario_atualizacao = ?,
                  solucao_aplicada = 'Solução financeira fictícia'
            WHERE id_finalizacao = ?`,
          [admin.usuario.id, id],
        );
        return id;
      };

      const finalReprov = await novaOs('final reprovada');
      await novoOrcamento(finalReprov, [{ valor: '100.00' }], 'Reprovado', 'Cliente recusou');
      await finalizar(finalReprov, 'Sem reparo', [], 'Equipamento devolvido sem reparo');

      const finalExec = await novaOs('final executado');
      await novoOrcamento(finalExec, [{ valor: '100.00' }], 'Aprovado');
      await finalizar(finalExec, 'Reparo executado', [{ valor: '50.00' }]);

      const finalCortesia = await novaOs('final cortesia');
      await novoOrcamento(finalCortesia, [{ valor: '0.00' }], 'Aprovado');
      await finalizar(finalCortesia, 'Reparo executado', [{ valor: '0.00' }]);

      const finalIndisp = await novaOs('final execução inválida');
      await novoOrcamento(finalIndisp, [{ valor: '100.00' }], 'Aprovado');
      await finalizar(finalIndisp, 'Reparo executado', []);

      await pool.query('UPDATE ordem_servico SET arquivado_em = NOW() WHERE id_os = ?', [finalExec]);

      const abertaSem = await novaOs('aberta sem orçamento');
      const abertaInvalida = await novaOs('aberta orçamento inválido');
      await novoOrcamento(abertaInvalida, []);
      const abertaReprov = await novaOs('aberta reprovada');
      await novoOrcamento(abertaReprov, [{ valor: '50.00' }], 'Reprovado', 'Não aprovado');
      const abertaReprovZero = await novaOs('aberta reprovada zero');
      await novoOrcamento(abertaReprovZero, [{ valor: '0.00' }], 'Reprovado', 'Sem custo');
      const abertaPend = await novaOs('aberta pendente');
      await novoOrcamento(abertaPend, [{ valor: '70.00' }]);
      const abertaAprov = await novaOs('aberta aprovada');
      await novoOrcamento(abertaAprov, [{ valor: '80.00' }], 'Aprovado');
      const abertaCortesia = await novaOs('aberta cortesia');
      await novoOrcamento(abertaCortesia, [{ valor: '0.00' }]);
      const abertaComRascunho = await novaOs('aberta com rascunho');
      await novoOrcamento(abertaComRascunho, [{ valor: '80.00' }], 'Aprovado');
      await pool.query(
        `INSERT INTO finalizacao (id_os, resultado) VALUES (?, 'Reparo executado')`,
        [abertaComRascunho],
      );
      const finRascunho = (await pool.query(
        'SELECT id_finalizacao FROM finalizacao WHERE id_os = ?', [abertaComRascunho],
      ))[0][0].id_finalizacao;
      await pool.query(
        `INSERT INTO item_finalizacao
           (id_finalizacao, tipo_item, descricao, quantidade, valor_unitario)
         VALUES (?, 'Servico', 'Rascunho', 1, '999.00')`,
        [finRascunho],
      );

      const esperado = new Map([
        [finalReprov, ['encerrada_sem_reparo', 0]],
        [finalExec, ['executado', 5000]],
        [finalCortesia, ['cortesia', 0]],
        [finalIndisp, ['valor_executado_indisponivel', null]],
        [abertaSem, ['sem_orcamento', null]],
        [abertaInvalida, ['valor_indisponivel', null]],
        [abertaReprov, ['orcamento_reprovado', 5000]],
        [abertaReprovZero, ['orcamento_reprovado', 0]],
        [abertaPend, ['orcado', 7000]],
        [abertaAprov, ['aprovado', 8000]],
        [abertaCortesia, ['cortesia', 0]],
        [abertaComRascunho, ['aprovado', 8000]],
      ]);

      const historicoCliente = await admin.cliente.request(
        'GET', `/api/v1/clientes/${clienteId}/historico-os?porPagina=100`,
      );
      assert.equal(historicoCliente.status, 200, historicoCliente.text);
      assert.equal(historicoCliente.json.total, esperado.size);
      for (const item of historicoCliente.json.itens) {
        const [situacao, valor] = esperado.get(item.ordem.id);
        assert.equal(item.resumoFinanceiro.situacao, situacao, `situação de ${item.ordem.titulo}`);
        assert.equal(item.resumoFinanceiro.valorCentavos, valor, `valor de ${item.ordem.titulo}`);
      }

      const todos = await admin.cliente.request(
        'GET', `/api/v1/funcionarios/${worker.id}/historico-os?finalizadas=false&porPagina=100`,
      );
      assert.equal(todos.status, 200, todos.text);
      assert.equal(todos.json.total, esperado.size);

      const ultimos = await admin.cliente.request(
        'GET', `/api/v1/funcionarios/${worker.id}/historico-os?finalizadas=true&porPagina=100`,
      );
      assert.equal(ultimos.status, 200, ultimos.text);
      assert.equal(ultimos.json.total, 4);
      for (const item of ultimos.json.itens) {
        assert.equal(item.ordem.status, 'Finalizada');
        assert.ok(item.ordem.etapa === 4);
      }
      assert.ok(ultimos.json.itens.some((i) => i.ordem.id === finalExec && i.ordem.arquivada));
      const invalido = await admin.cliente.request(
        'GET', `/api/v1/funcionarios/${worker.id}/historico-os?finalizadas=talvez`,
      );
      assert.equal(invalido.status, 400);
    });
  } finally {
    if (server) await close(server);
    if (pool) await pool.end().catch(() => {});
    await database.drop().catch(() => {});
    await database.close().catch(() => {});
  }
});
