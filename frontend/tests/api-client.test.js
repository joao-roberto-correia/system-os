const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const chamadas = [];
let responder = null;
const windowObj = {
  location: { search: '' },
  dispatchEvent() {},
  async fetch(url, options) {
    chamadas.push({ url, options, headers: options.headers || {} });
    return responder(url, options);
  },
};
const context = vm.createContext({ window: windowObj, URLSearchParams, console, setTimeout, clearTimeout });
vm.runInContext(fs.readFileSync('js/api.js', 'utf8'), context);
const api = windowObj.SystemOSApi;

function resposta(status, corpo, etag = null) {
  const headers = new Map();
  if (etag) headers.set('etag', etag);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (nome) => headers.get(String(nome).toLowerCase()) || null },
    async text() { return corpo === null ? '' : JSON.stringify(corpo); },
  };
}

(async () => {
  assert.equal(windowObj.SYSTEM_OS_API_MODE, true);
  responder = () => resposta(201, {
    usuario: { id: 1, funcionarioId: 2, nome: 'Admin', login: 'a@b.com', cargo: 'Administrador', nivel: 'Administrador', exigirTrocaSenha: false },
    csrfToken: 'csrf-1',
  });
  const sessao = await api.login('a@b.com', 'senha-segura');
  assert.equal(sessao.usuario.nome, 'Admin');
  assert.equal(api.csrfToken, 'csrf-1');
  assert.equal(chamadas[0].url, '/api/v1/sessoes');
  assert.equal(chamadas[0].options.credentials, 'include');
  assert.equal(chamadas[0].headers['X-CSRF-Token'], undefined);

  responder = () => resposta(200, { id: 1, nome: 'Cliente' }, '"etag-1"');
  await api.request('GET', '/clientes/1', { etagKey: api.etagKey('clientes', 1) });
  assert.equal(api.getEtag('clientes', 1), '"etag-1"');
  assert.equal(chamadas[1].headers['If-Match'], undefined);

  responder = () => resposta(200, { id: 1, nome: 'Cliente 2' }, '"etag-2"');
  await api.request('PUT', '/clientes/1', {
    body: { nome: 'Cliente 2' }, etagKey: api.etagKey('clientes', 1),
  });
  assert.equal(chamadas[2].options.credentials, 'include');
  assert.equal(chamadas[2].headers['X-CSRF-Token'], 'csrf-1');
  assert.equal(chamadas[2].headers['If-Match'], '"etag-1"');
  assert.equal(api.getEtag('clientes', 1), '"etag-2"');

  let evento412 = null;
  api.on('precondition-failed', (detalhe) => { evento412 = detalhe; });
  responder = () => resposta(412, { erro: { codigo: 'VERSAO_DESATUALIZADA', mensagem: 'Mudou', requisicaoId: 'r1' } });
  let erro412;
  try {
    await api.request('PUT', '/clientes/1', {
      body: { nome: 'Tentativa' }, etagKey: api.etagKey('clientes', 1),
    });
  } catch (error) { erro412 = error; }
  assert.equal(erro412.status, 412);
  assert.equal(erro412.codigo, 'VERSAO_DESATUALIZADA');
  assert.equal(api.getEtag('clientes', 1), null);
  assert.equal(evento412.erro.status, 412);

  responder = () => resposta(422, {
    erro: {
      codigo: 'VALIDACAO', mensagem: 'Revise', requisicaoId: 'r2',
      campos: [{ campo: 'documento.numero', codigo: 'FORMATO_INVALIDO', mensagem: 'CPF inválido.' }],
    },
  });
  let erro422;
  try {
    await api.request('POST', '/clientes', { body: {} });
  } catch (error) { erro422 = error; }
  assert.equal(erro422.campos[0].campo, 'documento.numero');

  let travou = false;
  api.on('must-change-password', () => { travou = true; });
  responder = () => resposta(403, { erro: { codigo: 'TROCA_SENHA_OBRIGATORIA', mensagem: 'Troque' } });
  try { await api.request('GET', '/clientes'); } catch { /* esperado */ }
  assert.equal(travou, true);
  assert.equal(api.exigirTrocaSenha, true);

  let logout401 = false;
  api.on('unauthorized', () => { logout401 = true; });
  responder = () => resposta(401, { erro: { codigo: 'NAO_AUTENTICADO', mensagem: 'Sem sessão' } });
  try { await api.request('GET', '/clientes/1', { etagKey: 'clientes:1' }); } catch { /* esperado */ }
  assert.equal(logout401, true);
  assert.equal(api.usuario, null);
  assert.equal(api.csrfToken, null);
  assert.equal(api.query({ a: 1, b: '', c: 'x y' }), '?a=1&c=x+y');

  responder = () => resposta(201, { id: 1 });
  await api.request('POST', '/clientes', { body: { nome: 'Idem' }, idempotencyKey: 'chave-idem-123' });
  assert.equal(chamadas[chamadas.length - 1].headers['Idempotency-Key'], 'chave-idem-123');

  console.log('Cliente HTTP: credenciais, CSRF, ETag/If-Match, erros 401/403/412/422 e query OK');
})().catch((error) => { console.error(error); process.exit(1); });
