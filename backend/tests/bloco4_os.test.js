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
  const calc = (str, pesos) => {
    const soma = [...str].reduce((t, d, i) => t + Number(d) * pesos[i], 0);
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const c1 = `${c}${calc(c, [10, 9, 8, 7, 6, 5, 4, 3, 2])}`;
  return `${c1}${calc(c1, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2])}`;
}

test('Bloco 4 — ciclo completo de OS, eventos e painel', async (t) => {
  const database = await createTestDatabase();
  let pool;
  let server;
  let baseUrl;
  let passwordService;
  let seq = 100;
  const cargoIds = {};
  const logs = [];

  const endereco = {
    cep: '60000000', logradouro: 'Rua de Teste', numero: '10', complemento: null,
    bairro: 'Centro', cidade: 'Fortaleza', uf: 'CE',
  };
  const equipamento = {
    tipo: 'Notebook', marca: 'Marca Teste', modelo: 'Modelo Teste', serie: null,
    conservacao: 'Bom estado',
  };

  async function criarUsuario(cargo, nome, senha = 'SenhaSegura1234') {
    const n = ++seq;
    const idEndereco = (await pool.query(
      `INSERT INTO endereco (cep, logradouro, numero, complemento, bairro, cidade, uf)
       VALUES ('60000000', 'Rua Base', ?, NULL, 'Centro', 'Fortaleza', 'CE')`,
      [String(n)],
    ))[0].insertId;
    const idFuncionario = (await pool.query(
      `INSERT INTO funcionario (nome, cpf, id_endereco, id_cargo, status)
       VALUES (?, ?, ?, ?, 'Ativo')`,
      [nome, cpfDe(`500000${String(n).padStart(3, '0')}`), idEndereco, cargoIds[cargo]],
    ))[0].insertId;
    const login = `os${n}@teste.local`;
    const hash = await passwordService.hash(senha);
    const idUsuario = (await pool.query(
      `INSERT INTO usuario (login, senha_hash, id_funcionario, deve_trocar_senha)
       VALUES (?, ?, ?, 0)`,
      [login, hash, idFuncionario],
    ))[0].insertId;
    return { id: idFuncionario, idUsuario, nome, email: login, senha };
  }

  async function entrar(usuario) {
    const cliente = clientFor(baseUrl);
    const resposta = await cliente.request('POST', '/api/v1/sessoes', {
      body: { login: usuario.email, senha: usuario.senha },
    });
    assert.equal(resposta.status, 201, resposta.text);
    return { cliente, csrf: resposta.json.csrfToken, usuario: resposta.json.usuario };
  }

  let admin;
  let tecnico;
  let clienteA;

  async function novoCliente(nome) {
    const n = ++seq;
    const body = {
      tipoCliente: 'Pessoa Física', nome, documento: { tipo: 'CPF', numero: cpfDe(`600000${String(n).padStart(3, '0')}`) },
      telefone: '85912345678', email: `cliente${n}@teste.local`, endereco,
    };
    const r = await admin.cliente.request('POST', '/api/v1/clientes', { csrf: admin.csrf, body });
    assert.equal(r.status, 201, r.text);
    return r.json;
  }

  async function abrirOs(sessao, clienteId, overrides = {}) {
    const r = await sessao.cliente.request('POST', '/api/v1/ordens-servico', {
      csrf: sessao.csrf,
      body: {
        clienteId, titulo: 'Manutenção de teste', prioridade: 'Média',
        problema: 'Equipamento não liga', equipamento, ...overrides,
      },
    });
    assert.equal(r.status, 201, r.text);
    return { ordem: r.json, etag: r.headers.get('etag') };
  }

  async function salvarDiagnostico(sessao, id, etag) {
    const r = await sessao.cliente.request('PUT', `/api/v1/ordens-servico/${id}/diagnostico`, {
      csrf: sessao.csrf, headers: { 'if-match': etag },
      body: { descricao: 'Diagnóstico técnico fictício', solucaoProposta: 'Troca de peça' },
    });
    assert.equal(r.status, 200, r.text);
    return { diagnostico: r.json, etag: r.headers.get('etag') };
  }

  async function salvarOrcamento(sessao, id, etag, itens, observacoes = null) {
    const r = await sessao.cliente.request('PUT', `/api/v1/ordens-servico/${id}/orcamento`, {
      csrf: sessao.csrf, headers: { 'if-match': etag },
      body: { observacoes, itens },
    });
    assert.equal(r.status, 200, r.text);
    return { orcamento: r.json, etag: r.headers.get('etag') };
  }

  async function decidir(sessao, id, etag, body) {
    return sessao.cliente.request('POST', `/api/v1/ordens-servico/${id}/orcamento/decisao`, {
      csrf: sessao.csrf, headers: { 'if-match': etag }, body,
    });
  }

  async function salvarRascunho(sessao, id, etag, body) {
    return sessao.cliente.request('PUT', `/api/v1/ordens-servico/${id}/finalizacao/rascunho`, {
      csrf: sessao.csrf, headers: { 'if-match': etag }, body,
    });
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
    const logger = createLogger({ stream: new Writable({ write(chunk, _e, cb) { logs.push(chunk.toString()); cb(); } }) });
    const { app } = await createApp({ config, pool, logger, passwords: passwordService });
    const escutando = await listen(app);
    server = escutando.server;
    baseUrl = escutando.url;

    admin = await entrar(await criarUsuario('Administrador', 'Administrador OS'));
    tecnico = await entrar(await criarUsuario('Tecnico', 'Técnico OS'));
    clienteA = await novoCliente('Cliente Fluxo');

    let osFelizId;

    await t.test('fluxo feliz: abertura, diagnóstico, orçamento, aprovação, execução, conclusão e arquivamento', async () => {
      const aberto = await abrirOs(tecnico, clienteA.id);
      osFelizId = aberto.ordem.id;
      assert.match(aberto.ordem.codigo, /^OS-\d{4}-\d{4,}$/);
      assert.equal(aberto.ordem.etapa, 1);
      assert.equal(aberto.ordem.status, 'Aberta');
      assert.equal(aberto.ordem.responsavel.id, tecnico.usuario.funcionarioId);
      assert.equal(aberto.ordem.equipamento.tipo, 'Notebook');
      assert.equal(aberto.ordem.resumoFinanceiro.situacao, 'sem_orcamento');
      assert.equal(aberto.ordem.permissoes.editarDados, true);
      assert.ok(aberto.ordem.eventos.some((e) => e.tipoEvento === 'OS_ABERTA'));
      let etag = aberto.etag;
      const url = `/api/v1/ordens-servico/${osFelizId}`;

      const semDiag = await tecnico.cliente.request('GET', `${url}/diagnostico`);
      assert.equal(semDiag.status, 404);
      assert.equal(semDiag.json.erro.codigo, 'DIAGNOSTICO_NAO_REGISTRADO');
      assert.equal((await tecnico.cliente.request('PUT', `${url}/diagnostico`, {
        csrf: tecnico.csrf, body: { descricao: 'Sem If-Match' },
      })).status, 428);
      const diag = await salvarDiagnostico(tecnico, osFelizId, etag);
      etag = diag.etag;
      assert.equal(diag.diagnostico.descricao, 'Diagnóstico técnico fictício');
      assert.equal(diag.diagnostico.atualizadoPor.nome, 'Técnico OS');

      const detalheDiag = await tecnico.cliente.request('GET', url);
      assert.equal(detalheDiag.json.etapa, 2);
      assert.equal(detalheDiag.json.status, 'Aberta');

      const semOrc = await tecnico.cliente.request('GET', `${url}/orcamento`);
      assert.equal(semOrc.status, 404);
      assert.equal(semOrc.json.erro.codigo, 'ORCAMENTO_NAO_REGISTRADO');

      const orc = await salvarOrcamento(tecnico, osFelizId, etag, [
        { tipo: 'Serviço', descricao: 'Mão de obra', quantidade: 1, valorUnitarioCentavos: 12000 },
        { tipo: 'Peça', descricao: 'Peça nova', quantidade: 2, valorUnitarioCentavos: 5000 },
      ], 'Observação do orçamento');
      etag = orc.etag;
      assert.equal(orc.orcamento.status, 'Pendente');
      assert.equal(orc.orcamento.itens[0].subtotalCentavos, 12000);
      assert.equal(orc.orcamento.itens[1].subtotalCentavos, 10000);
      assert.equal(orc.orcamento.registradaPor, null);

      const decisao = await decidir(tecnico, osFelizId, etag, { decisao: 'Aprovado' });
      assert.equal(decisao.status, 200, decisao.text);
      etag = decisao.headers.get('etag');
      assert.equal(decisao.json.status, 'Em andamento');
      assert.equal(decisao.json.etapa, 3);
      assert.equal(decisao.json.orcamento.status, 'Aprovado');
      assert.equal(decisao.json.orcamento.registradaPor.nome, 'Técnico OS');
      assert.equal(decisao.json.resumoFinanceiro.situacao, 'aprovado');
      assert.equal(decisao.json.resumoFinanceiro.valorCentavos, 22000);

      const rascunho = await salvarRascunho(tecnico, osFelizId, etag, {
        itens: [{ tipo: 'Serviço', descricao: 'Execução', quantidade: 1, valorUnitarioCentavos: 10000 }],
        solucaoAplicada: 'Peça substituída e testes realizados',
      });
      assert.equal(rascunho.status, 200, rascunho.text);
      etag = rascunho.headers.get('etag');
      assert.equal(rascunho.json.estado, 'Rascunho');
      assert.equal(rascunho.json.itens[0].subtotalCentavos, 10000);

      const aposRascunho = await tecnico.cliente.request('GET', url);
      assert.equal(aposRascunho.json.etapa, 3);
      assert.equal(aposRascunho.json.status, 'Em andamento');
      const [viewRascunho] = await pool.query(
        'SELECT * FROM vw_execucao_totais WHERE id_os = ?', [osFelizId],
      );
      assert.equal(viewRascunho.length, 0);

      const arquivarAntes = await admin.cliente.request('POST', `${url}/arquivamento`, {
        csrf: admin.csrf, headers: { 'if-match': etag }, body: {},
      });
      assert.equal(arquivarAntes.status, 409);
      assert.equal(arquivarAntes.json.erro.motivo, 'OS_NAO_FINALIZADA');
      assert.equal((await tecnico.cliente.request('POST', `${url}/arquivamento`, {
        csrf: tecnico.csrf, headers: { 'if-match': etag }, body: {},
      })).status, 403);

      const concluida = await tecnico.cliente.request('POST', `${url}/finalizacao/concluir`, {
        csrf: tecnico.csrf, headers: { 'if-match': etag }, body: {},
      });
      assert.equal(concluida.status, 200, concluida.text);
      etag = concluida.headers.get('etag');
      assert.equal(concluida.json.etapa, 4);
      assert.equal(concluida.json.status, 'Finalizada');
      assert.equal(concluida.json.finalizacao.estado, 'Concluída');
      assert.ok(concluida.json.finalizacao.dataFinalizacao);
      assert.equal(concluida.json.resumoFinanceiro.situacao, 'executado');
      assert.equal(concluida.json.resumoFinanceiro.valorCentavos, 10000);
      assert.equal(concluida.json.permissoes.arquivar, false);

      const [[view]] = await pool.query(
        `SELECT estado, total_executado FROM vw_execucao_totais WHERE id_os = ?`, [osFelizId],
      );
      assert.equal(view.estado, 'Concluida');
      assert.equal(String(view.total_executado), '100.00');

      const arquivada = await admin.cliente.request('POST', `${url}/arquivamento`, {
        csrf: admin.csrf, headers: { 'if-match': etag }, body: {},
      });
      assert.equal(arquivada.status, 200, arquivada.text);
      etag = arquivada.headers.get('etag');
      assert.equal(arquivada.json.arquivada, true);
      assert.equal(arquivada.json.resumoFinanceiro.situacao, 'executado');
      assert.equal(arquivada.json.resumoFinanceiro.valorCentavos, 10000);
      const repetida = await admin.cliente.request('POST', `${url}/arquivamento`, {
        csrf: admin.csrf, headers: { 'if-match': etag }, body: {},
      });
      assert.equal(repetida.status, 409);
      assert.equal(repetida.json.erro.motivo, 'JA_ARQUIVADA');
      const editarEncerrada = await tecnico.cliente.request('PUT', `${url}/diagnostico`, {
        csrf: tecnico.csrf, headers: { 'if-match': etag }, body: { descricao: 'Tentativa' },
      });
      assert.equal(editarEncerrada.status, 409);
    });

    await t.test('reprovação permanece Aberta até considerações e conclui sem reparo', async () => {
      const aberto = await abrirOs(tecnico, clienteA.id, { titulo: 'Fluxo reprovado' });
      const id = aberto.ordem.id;
      let etag = aberto.etag;
      etag = (await salvarDiagnostico(tecnico, id, etag)).etag;
      etag = (await salvarOrcamento(tecnico, id, etag, [
        { tipo: 'Serviço', descricao: 'Serviço caro', quantidade: 1, valorUnitarioCentavos: 10000 },
      ])).etag;

      const semMotivo = await decidir(tecnico, id, etag, { decisao: 'Reprovado' });
      assert.equal(semMotivo.status, 422);
      const comMotivoInvalido = await decidir(tecnico, id, etag, { decisao: 'Aprovado', motivoReprovacao: 'x' });
      assert.equal(comMotivoInvalido.status, 422);
      const reprovada = await decidir(tecnico, id, etag, {
        decisao: 'Reprovado', motivoReprovacao: 'Cliente não autorizou o reparo',
      });
      assert.equal(reprovada.status, 200, reprovada.text);
      etag = reprovada.headers.get('etag');
      assert.equal(reprovada.json.etapa, 3);
      assert.equal(reprovada.json.status, 'Aberta');
      assert.equal(reprovada.json.orcamento.status, 'Reprovado');

      const itemProibido = await salvarRascunho(tecnico, id, etag, {
        itens: [{ tipo: 'Serviço', descricao: 'Não pode', quantidade: 1, valorUnitarioCentavos: 100 }],
      });
      assert.equal(itemProibido.status, 422);
      const semConsideracoes = await salvarRascunho(tecnico, id, etag, { itens: [] });
      assert.equal(semConsideracoes.status, 200, semConsideracoes.text);
      etag = semConsideracoes.headers.get('etag');
      assert.equal(semConsideracoes.json.resultado, 'Sem reparo');
      const concluirSem = await tecnico.cliente.request('POST', `/api/v1/ordens-servico/${id}/finalizacao/concluir`, {
        csrf: tecnico.csrf, headers: { 'if-match': etag }, body: {},
      });
      assert.equal(concluirSem.status, 422);
      const comConsideracoes = await salvarRascunho(tecnico, id, etag, {
        itens: [], consideracoes: 'Clipe solto; sem reparo autorizado',
      });
      etag = comConsideracoes.headers.get('etag');
      const concluida = await tecnico.cliente.request('POST', `/api/v1/ordens-servico/${id}/finalizacao/concluir`, {
        csrf: tecnico.csrf, headers: { 'if-match': etag }, body: {},
      });
      assert.equal(concluida.status, 200, concluida.text);
      assert.equal(concluida.json.status, 'Finalizada');
      assert.equal(concluida.json.resumoFinanceiro.situacao, 'encerrada_sem_reparo');
      assert.equal(concluida.json.resumoFinanceiro.valorCentavos, 0);
    });

    await t.test('cortesia com item zero e bloqueios após decisão', async () => {
      const aberto = await abrirOs(tecnico, clienteA.id, { titulo: 'Fluxo cortesia' });
      const id = aberto.ordem.id;
      let etag = aberto.etag;
      etag = (await salvarDiagnostico(tecnico, id, etag)).etag;
      etag = (await salvarOrcamento(tecnico, id, etag, [
        { tipo: 'Serviço', descricao: 'Cortesia', quantidade: 1, valorUnitarioCentavos: 0 },
      ])).etag;
      const aprov = await decidir(tecnico, id, etag, { decisao: 'Aprovado' });
      assert.equal(aprov.status, 200, aprov.text);
      etag = aprov.headers.get('etag');
      assert.equal(aprov.json.resumoFinanceiro.situacao, 'cortesia');
      assert.equal(aprov.json.resumoFinanceiro.valorCentavos, 0);

      const diagnosticoBloqueado = await tecnico.cliente.request('PUT', `/api/v1/ordens-servico/${id}/diagnostico`, {
        csrf: tecnico.csrf, headers: { 'if-match': etag }, body: { descricao: 'Alterar' },
      });
      assert.equal(diagnosticoBloqueado.status, 409);
      const orcamento409 = await tecnico.cliente.request('PUT', `/api/v1/ordens-servico/${id}/orcamento`, {
        csrf: tecnico.csrf, headers: { 'if-match': etag },
        body: { itens: [{ tipo: 'Serviço', descricao: 'Alterar', quantidade: 1, valorUnitarioCentavos: 1 }] },
      });
      assert.equal(orcamento409.status, 409);
      const segunda = await decidir(tecnico, id, etag, { decisao: 'Reprovado', motivoReprovacao: 'Tentativa' });
      assert.equal(segunda.status, 409);
      assert.equal(segunda.json.erro.motivo, 'ORCAMENTO_JA_DECIDIDO');

      const rascunho = await salvarRascunho(tecnico, id, etag, {
        itens: [{ tipo: 'Serviço', descricao: 'Cortesia executada', quantidade: 1, valorUnitarioCentavos: 0 }],
        solucaoAplicada: 'Ajuste de cortesia',
      });
      assert.equal(rascunho.status, 200, rascunho.text);
      etag = rascunho.headers.get('etag');
      const concluida = await tecnico.cliente.request('POST', `/api/v1/ordens-servico/${id}/finalizacao/concluir`, {
        csrf: tecnico.csrf, headers: { 'if-match': etag }, body: {},
      });
      assert.equal(concluida.status, 200, concluida.text);
      assert.equal(concluida.json.resumoFinanceiro.situacao, 'cortesia');
      assert.equal(concluida.json.resumoFinanceiro.valorCentavos, 0);
    });

    await t.test('acréscimo exige autorização e edição de item/justificativa invalida', async () => {
      const aberto = await abrirOs(tecnico, clienteA.id, { titulo: 'Fluxo acréscimo' });
      const id = aberto.ordem.id;
      let etag = aberto.etag;
      etag = (await salvarDiagnostico(tecnico, id, etag)).etag;
      etag = (await salvarOrcamento(tecnico, id, etag, [
        { tipo: 'Serviço', descricao: 'Orçado', quantidade: 1, valorUnitarioCentavos: 10000 },
      ])).etag;
      etag = (await decidir(tecnico, id, etag, { decisao: 'Aprovado' })).headers.get('etag');

      const itensBase = [
        { tipo: 'Peça', descricao: 'Peça extra A', quantidade: 1, valorUnitarioCentavos: 10000 },
        { tipo: 'Peça', descricao: 'Peça extra B', quantidade: 1, valorUnitarioCentavos: 15000 },
      ];
      const r1 = await salvarRascunho(tecnico, id, etag, {
        itens: itensBase, solucaoAplicada: 'Solução final',
        justificativaAcrescimo: 'Peças extras autorizadas pelo cliente',
      });
      assert.equal(r1.status, 200, r1.text);
      etag = r1.headers.get('etag');
      assert.equal(r1.json.autorizacaoAdicional, null);

      const semAuth = await tecnico.cliente.request('POST', `/api/v1/ordens-servico/${id}/finalizacao/concluir`, {
        csrf: tecnico.csrf, headers: { 'if-match': etag }, body: {},
      });
      assert.equal(semAuth.status, 409);
      assert.equal(semAuth.json.erro.motivo, 'AUTORIZACAO_ADICIONAL_NECESSARIA');

      const semJust = await salvarRascunho(tecnico, id, etag, {
        itens: itensBase, solucaoAplicada: 'Solução final', justificativaAcrescimo: null,
      });
      etag = semJust.headers.get('etag');
      const autorizarSemJust = await tecnico.cliente.request('POST', `/api/v1/ordens-servico/${id}/finalizacao/autorizacao`, {
        csrf: tecnico.csrf, headers: { 'if-match': etag }, body: { confirmada: true },
      });
      assert.equal(autorizarSemJust.status, 422);
      const r2 = await salvarRascunho(tecnico, id, etag, {
        itens: itensBase, solucaoAplicada: 'Solução final',
        justificativaAcrescimo: 'Peças extras autorizadas pelo cliente',
      });
      etag = r2.headers.get('etag');

      const auth = await tecnico.cliente.request('POST', `/api/v1/ordens-servico/${id}/finalizacao/autorizacao`, {
        csrf: tecnico.csrf, headers: { 'if-match': etag }, body: { confirmada: true },
      });
      assert.equal(auth.status, 200, auth.text);
      etag = auth.headers.get('etag');
      assert.equal(auth.json.autorizacaoAdicional.confirmada, true);
      assert.equal(auth.json.autorizacaoAdicional.registradaPor.nome, 'Técnico OS');

      const reordenado = await salvarRascunho(tecnico, id, etag, {
        itens: [itensBase[1], itensBase[0]], solucaoAplicada: 'Solução final',
        justificativaAcrescimo: 'Peças extras autorizadas pelo cliente',
      });
      assert.equal(reordenado.status, 200, reordenado.text);
      etag = reordenado.headers.get('etag');
      assert.ok(reordenado.json.autorizacaoAdicional, 'reordenação não deve invalidar');

      const itemMudado = await salvarRascunho(tecnico, id, etag, {
        itens: [itensBase[0], { ...itensBase[1], valorUnitarioCentavos: 16000 }],
        solucaoAplicada: 'Solução final', justificativaAcrescimo: 'Peças extras autorizadas pelo cliente',
      });
      assert.equal(itemMudado.status, 200, itemMudado.text);
      etag = itemMudado.headers.get('etag');
      assert.equal(itemMudado.json.autorizacaoAdicional, null);
      const bloqueado = await tecnico.cliente.request('POST', `/api/v1/ordens-servico/${id}/finalizacao/concluir`, {
        csrf: tecnico.csrf, headers: { 'if-match': etag }, body: {},
      });
      assert.equal(bloqueado.status, 409);

      const semPermissao = await tecnico.cliente.request('POST', `/api/v1/ordens-servico/${id}/finalizacao/autorizacao`, {
        csrf: tecnico.csrf, headers: { 'if-match': etag }, body: { confirmada: false },
      });
      assert.equal(semPermissao.status, 422);
      const auth2 = await tecnico.cliente.request('POST', `/api/v1/ordens-servico/${id}/finalizacao/autorizacao`, {
        csrf: tecnico.csrf, headers: { 'if-match': etag }, body: { confirmada: true },
      });
      assert.equal(auth2.status, 200, auth2.text);
      etag = auth2.headers.get('etag');
      const justMudou = await salvarRascunho(tecnico, id, etag, {
        itens: [itensBase[0], { ...itensBase[1], valorUnitarioCentavos: 16000 }],
        solucaoAplicada: 'Solução final', justificativaAcrescimo: 'Outra justificativa',
      });
      assert.equal(justMudou.json.autorizacaoAdicional, null);
      etag = justMudou.headers.get('etag');
      const auth3 = await tecnico.cliente.request('POST', `/api/v1/ordens-servico/${id}/finalizacao/autorizacao`, {
        csrf: tecnico.csrf, headers: { 'if-match': etag }, body: { confirmada: true },
      });
      assert.equal(auth3.status, 200, auth3.text);
      etag = auth3.headers.get('etag');
      const final = await tecnico.cliente.request('POST', `/api/v1/ordens-servico/${id}/finalizacao/concluir`, {
        csrf: tecnico.csrf, headers: { 'if-match': etag }, body: {},
      });
      assert.equal(final.status, 200, final.text);
      assert.equal(final.json.status, 'Finalizada');
      assert.equal(final.json.resumoFinanceiro.valorCentavos, 26000);

      const outro = await abrirOs(tecnico, clienteA.id, { titulo: 'Sem acréscimo novo' });
      const oid = outro.ordem.id;
      let oetag = outro.etag;
      oetag = (await salvarDiagnostico(tecnico, oid, oetag)).etag;
      oetag = (await salvarOrcamento(tecnico, oid, oetag, [
        { tipo: 'Serviço', descricao: 'Orçado caro', quantidade: 1, valorUnitarioCentavos: 10000 },
      ])).etag;
      oetag = (await decidir(tecnico, oid, oetag, { decisao: 'Aprovado' })).headers.get('etag');
      const r = await salvarRascunho(tecnico, oid, oetag, {
        itens: [{ tipo: 'Serviço', descricao: 'Menor', quantidade: 1, valorUnitarioCentavos: 5000 }],
        solucaoAplicada: 'Solução sem acréscimo',
      });
      oetag = r.headers.get('etag');
      const ok = await tecnico.cliente.request('POST', `/api/v1/ordens-servico/${oid}/finalizacao/concluir`, {
        csrf: tecnico.csrf, headers: { 'if-match': oetag }, body: {},
      });
      assert.equal(ok.status, 200, ok.text);
      assert.equal(ok.json.resumoFinanceiro.valorCentavos, 5000);
    });

    await t.test('concorrência com If-Match e códigos simultâneos', async () => {
      const aberto = await abrirOs(tecnico, clienteA.id, { titulo: 'Concorrência decisão' });
      const id = aberto.ordem.id;
      let etag = aberto.etag;
      etag = (await salvarDiagnostico(tecnico, id, etag)).etag;
      etag = (await salvarOrcamento(tecnico, id, etag, [
        { tipo: 'Serviço', descricao: 'Decisão concorrente', quantidade: 1, valorUnitarioCentavos: 1000 },
      ])).etag;
      const req1 = decidir(tecnico, id, etag, { decisao: 'Aprovado' });
      const req2 = decidir(tecnico, id, etag, { decisao: 'Reprovado', motivoReprovacao: 'Corrida' });
      const [d1, d2] = await Promise.all([req1, req2]);
      assert.deepEqual([d1.status, d2.status].sort(), [200, 412]);

      const c1 = await novoCliente('Concorrência A');
      const c2 = await novoCliente('Concorrência B');
      const t2 = await criarUsuario('Tecnico', 'Técnico Concorrência');
      const sessao2 = await entrar(t2);
      const [a, b] = await Promise.all([
        tecnico.cliente.request('POST', '/api/v1/ordens-servico', {
          csrf: tecnico.csrf,
          body: { clienteId: c1.id, titulo: 'Código A', prioridade: 'Baixa', problema: 'Teste', equipamento },
        }),
        sessao2.cliente.request('POST', '/api/v1/ordens-servico', {
          csrf: sessao2.csrf,
          body: { clienteId: c2.id, titulo: 'Código B', prioridade: 'Baixa', problema: 'Teste', equipamento },
        }),
      ]);
      assert.equal(a.status, 201, a.text);
      assert.equal(b.status, 201, b.text);
      assert.notEqual(a.json.codigo, b.json.codigo);
      assert.match(a.json.codigo, /^OS-\d{4}-\d{4,}$/);
      assert.match(b.json.codigo, /^OS-\d{4}-\d{4,}$/);
    });

    await t.test('C20: snapshots de diagnóstico e decisão preservados após renomear', async () => {
      const autor = await criarUsuario('Tecnico', 'Técnico Original');
      const sessao = await entrar(autor);
      const aberto = await abrirOs(sessao, clienteA.id, { titulo: 'C20 OS' });
      const id = aberto.ordem.id;
      let etag = aberto.etag;
      etag = (await salvarDiagnostico(sessao, id, etag)).etag;
      await pool.query('UPDATE funcionario SET nome = ? WHERE id_funcionario = ?', ['Técnico Renomeado', autor.id]);
      const orc = await salvarOrcamento(sessao, id, etag, [
        { tipo: 'Serviço', descricao: 'Item C20', quantidade: 1, valorUnitarioCentavos: 1000 },
      ]);
      etag = orc.etag;
      const dec = await decidir(sessao, id, etag, { decisao: 'Aprovado' });
      assert.equal(dec.status, 200, dec.text);
      const detalhe = await sessao.cliente.request('GET', `/api/v1/ordens-servico/${id}`);
      assert.equal(detalhe.status, 200);
      assert.equal(detalhe.json.diagnostico.atualizadoPor.nome, 'Técnico Original');
      assert.equal(detalhe.json.orcamento.registradaPor.nome, 'Técnico Renomeado');
      const eventos = detalhe.json.eventos;
      assert.ok(eventos.some((e) => e.tipoEvento === 'OS_DIAGNOSTICO_SALVO' && e.autor.nome === 'Técnico Original'));
      assert.ok(eventos.some((e) => e.tipoEvento === 'OS_ORCAMENTO_DECIDIDO' && e.autor.nome === 'Técnico Renomeado'));
    });

    await t.test('listagem, filtros, eventos e painel resumo', async () => {
      const lista = await tecnico.cliente.request(
        'GET', `/api/v1/ordens-servico?clienteId=${clienteA.id}&porPagina=100&ordenar=recentes`,
      );
      assert.equal(lista.status, 200, lista.text);
      assert.ok(lista.json.total >= 5);
      for (const item of lista.json.itens) {
        assert.equal(typeof item.resumoFinanceiro.situacao, 'string');
        assert.equal(item.cliente.id, clienteA.id);
      }
      const arquivadas = await tecnico.cliente.request('GET', '/api/v1/ordens-servico?arquivada=true&porPagina=100');
      assert.equal(arquivadas.status, 200);
      assert.ok(arquivadas.json.itens.every((i) => i.arquivada === true));
      assert.ok(arquivadas.json.itens.some((i) => i.id === osFelizId));
      const busca = await tecnico.cliente.request('GET', '/api/v1/ordens-servico?busca=Fluxo&porPagina=100');
      assert.equal(busca.status, 200);
      assert.ok(busca.json.total >= 1);
      const bad = await tecnico.cliente.request('GET', '/api/v1/ordens-servico?status=Invalido');
      assert.equal(bad.status, 400);

      const eventos = await tecnico.cliente.request(
        'GET', `/api/v1/eventos?ordemServicoId=${osFelizId}&porPagina=100`,
      );
      assert.equal(eventos.status, 200, eventos.text);
      const tipos = new Set(eventos.json.itens.map((e) => e.tipoEvento));
      for (const esperado of ['OS_ABERTA', 'OS_DIAGNOSTICO_SALVO', 'OS_ORCAMENTO_SALVO',
        'OS_ORCAMENTO_DECIDIDO', 'OS_FINALIZACAO_RASCUNHO_SALVO', 'OS_CONCLUIDA', 'OS_ARQUIVADA']) {
        assert.ok(tipos.has(esperado), `evento ausente: ${esperado}`);
      }
      assert.equal((await tecnico.cliente.request('GET', '/api/v1/eventos?de=invalido')).status, 400);

      const painel = await tecnico.cliente.request('GET', '/api/v1/painel/resumo');
      assert.equal(painel.status, 200, painel.text);
      const [[dbCounts]] = await pool.query(
        `SELECT
           SUM(status = 'Aberta') AS abertas,
           SUM(status = 'Em andamento') AS emAndamento,
           SUM(status = 'Finalizada') AS finalizadas
         FROM ordem_servico`,
      );
      assert.equal(painel.json.contagens.abertas, Number(dbCounts.abertas));
      assert.equal(painel.json.contagens.emAndamento, Number(dbCounts.emAndamento));
      assert.equal(painel.json.contagens.finalizadas, Number(dbCounts.finalizadas));
      assert.ok(painel.json.ultimasAbertas.length <= 4);
      assert.ok(painel.json.ultimasAbertas.every((o) => o.status !== 'Finalizada'));
      assert.ok(painel.json.ultimasAbertas.every((o) => o.resumoFinanceiro));
    });
  } finally {
    if (server) await close(server);
    if (pool) await pool.end().catch(() => {});
    await database.drop().catch(() => {});
    await database.close().catch(() => {});
  }
});
