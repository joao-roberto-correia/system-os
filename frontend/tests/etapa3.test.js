const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

// ---------- DOM mínimo para exercitar modal.js em Node ----------
const VOID_TAGS = new Set(['input', 'br', 'img', 'hr', 'meta', 'link']);

function parsearAtributos(texto) {
  const attrs = {};
  const re = /([^\s=/>]+)(?:\s*=\s*"([^"]*)")?/g;
  let m;
  while ((m = re.exec(texto || ''))) attrs[m[1]] = m[2] !== undefined ? m[2] : '';
  return attrs;
}

function dividirSeletores(sel) {
  const partes = [];
  let atual = '';
  let nivel = 0;
  for (const ch of sel) {
    if (ch === '[' || ch === '(') nivel += 1;
    if (ch === ']' || ch === ')') nivel -= 1;
    if (ch === ',' && nivel === 0) { partes.push(atual.trim()); atual = ''; } else atual += ch;
  }
  if (atual.trim()) partes.push(atual.trim());
  return partes;
}

function parsearComposto(sel) {
  const partes = [];
  let i = 0;
  while (i < sel.length) {
    if (sel[i] === ':') {
      const abre = sel.indexOf('(', i);
      let nivel = 0;
      let j = abre;
      for (; j < sel.length; j += 1) {
        if (sel[j] === '(') nivel += 1;
        if (sel[j] === ')') { nivel -= 1; if (nivel === 0) break; }
      }
      partes.push({ tipo: 'not', valor: sel.slice(abre + 1, j) });
      i = j + 1;
    } else if (sel[i] === '[') {
      const fim = sel.indexOf(']', i);
      const conteudo = sel.slice(i + 1, fim);
      const m = /^([^=]+)(?:="([^"]*)"|=(.*))?$/.exec(conteudo);
      partes.push({ tipo: 'attr', nome: m[1].trim(), valor: m[2] !== undefined ? m[2] : m[3] });
      i = fim + 1;
    } else if (sel[i] === '#' || sel[i] === '.') {
      const tipo = sel[i] === '#' ? 'id' : 'classe';
      i += 1;
      let j = i;
      while (j < sel.length && /[\w-]/.test(sel[j])) j += 1;
      partes.push({ tipo, valor: sel.slice(i, j) });
      i = j;
    } else {
      let j = i;
      while (j < sel.length && /[\w-]/.test(sel[j])) j += 1;
      const tag = sel.slice(i, j).toLowerCase();
      if (tag) partes.push({ tipo: 'tag', valor: tag });
      i = j > i ? j : i + 1;
    }
  }
  return partes;
}

function combinaComposto(el, sel) {
  const partes = parsearComposto(sel.trim());
  return partes.every((p) => {
    if (p.tipo === 'tag') return el.tagName.toLowerCase() === p.valor;
    if (p.tipo === 'id') return el.id === p.valor;
    if (p.tipo === 'classe') return el.className.split(/\s+/).includes(p.valor);
    if (p.tipo === 'attr') {
      if (!el.hasAttribute(p.nome)) return false;
      return p.valor === undefined || el.getAttribute(p.nome) === p.valor;
    }
    if (p.tipo === 'not') return !combinaComposto(el, p.valor);
    return false;
  });
}

function combinaSeletor(el, sel) {
  return dividirSeletores(sel).some((parte) => {
    if (!parte.includes(' ')) return combinaComposto(el, parte);
    // Suporta apenas combinador descendente simples nos seletores usados pelos testes.
    const tokens = parte.split(/\s+(?![^[]*\])/).filter(Boolean);
    if (tokens.length === 1) return combinaComposto(el, tokens[0]);
    if (!combinaComposto(el, tokens[tokens.length - 1])) return false;
    let pai = el.parentNode;
    let restante = tokens.slice(0, -1).join(' ');
    while (pai) {
      if (pai.tagName && combinaSeletor(pai, restante)) return true;
      pai = pai.parentNode;
    }
    return false;
  });
}

class FakeElement {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.doc = doc;
    this.attrs = {};
    this.children = [];
    this.parentNode = null;
    this.listeners = {};
    this.disabled = false;
    this.hidden = false;
    this.inert = false;
    this.value = '';
    this._innerHTML = '';
    this._textContent = undefined;
  }
  get id() { return this.attrs.id || ''; }
  set id(v) { this.attrs.id = String(v); }
  get className() { return this.attrs.class || ''; }
  set className(v) { this.attrs.class = String(v); }
  get classList() {
    const el = this;
    const lista = () => el.className.split(/\s+/).filter(Boolean);
    return {
      contains: (c) => lista().includes(c),
      add: (c) => { if (!lista().includes(c)) el.className = [...lista(), c].join(' '); },
      remove: (c) => { el.className = lista().filter((x) => x !== c).join(' '); },
      toggle: (c, v) => { const tem = lista().includes(c); const deve = v === undefined ? !tem : Boolean(v); if (deve) el.classList.add(c); else el.classList.remove(c); },
    };
  }
  set innerHTML(html) {
    this.children = [];
    this._textContent = undefined;
    this._innerHTML = String(html);
    const re = /<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s=/>]+(?:\s*=\s*"[^"]*")?)*)\s*(\/?)>|([^<]+)/g;
    const pilha = [this];
    let m;
    while ((m = re.exec(this._innerHTML))) {
      if (m[5] !== undefined) {
        const pai = pilha[pilha.length - 1];
        pai._textContent = (pai._textContent || '') + m[5];
        continue;
      }
      const fechando = m[1] === '/';
      const tag = m[2].toLowerCase();
      const atrs = parsearAtributos(m[3] || '');
      const autoFecha = m[4] === '/' || VOID_TAGS.has(tag);
      if (fechando) {
        for (let i = pilha.length - 1; i > 0; i -= 1) {
          if (pilha[i].tagName.toLowerCase() === tag) { pilha.length = i; break; }
        }
        continue;
      }
      const el = new FakeElement(tag, this.doc);
      el.attrs = atrs;
      if (Object.prototype.hasOwnProperty.call(atrs, 'disabled')) el.disabled = true;
      if (Object.prototype.hasOwnProperty.call(atrs, 'hidden')) el.hidden = true;
      pilha[pilha.length - 1].append(el);
      if (!autoFecha) pilha.push(el);
    }
  }
  get innerHTML() { return this._innerHTML; }
  set textContent(v) { this._textContent = String(v); this._innerHTML = String(v); }
  get textContent() { return this._textContent !== undefined ? this._textContent : this._innerHTML; }
  getAttribute(n) { return Object.prototype.hasOwnProperty.call(this.attrs, n) ? this.attrs[n] : null; }
  setAttribute(n, v) { this.attrs[n] = String(v); }
  removeAttribute(n) { delete this.attrs[n]; }
  hasAttribute(n) { return Object.prototype.hasOwnProperty.call(this.attrs, n); }
  append(...itens) {
    let ultimo = null;
    for (const child of itens) {
      if (child.parentNode) child.remove();
      child.parentNode = this;
      this.children.push(child);
      ultimo = child;
    }
    return ultimo;
  }
  appendChild(child) { return this.append(child); }
  remove() {
    if (!this.parentNode) return;
    const i = this.parentNode.children.indexOf(this);
    if (i >= 0) this.parentNode.children.splice(i, 1);
    this.parentNode = null;
  }
  get isConnected() {
    let n = this;
    while (n) { if (n === this.doc.body) return true; n = n.parentNode; }
    return false;
  }
  contains(el) {
    let n = el;
    while (n) { if (n === this) return true; n = n.parentNode; }
    return false;
  }
  closest(sel) {
    let n = this;
    while (n && n.tagName) { if (combinaSeletor(n, sel)) return n; n = n.parentNode; }
    return null;
  }
  querySelectorAll(sel) {
    const out = [];
    const visitar = (no) => {
      for (const filho of no.children) {
        if (filho.tagName && combinaSeletor(filho, sel)) out.push(filho);
        visitar(filho);
      }
    };
    visitar(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  addEventListener(tipo, fn) { (this.listeners[tipo] || (this.listeners[tipo] = [])).push(fn); }
  dispatchEvent(ev) {
    ev.target = ev.target || this;
    for (const fn of this.listeners[ev.type] || []) fn(ev);
    return true;
  }
  click() { this.dispatchEvent({ type: 'click', target: this, preventDefault() {}, stopPropagation() {} }); }
  focus() {
    if (this.disabled) return;
    this.doc.activeElement = this;
  }
}

class FakeDocument {
  constructor() {
    this.body = new FakeElement('body', this);
    this.activeElement = this.body;
    this.listeners = {};
  }
  createElement(tag) { return new FakeElement(tag, this); }
  addEventListener(tipo, fn) { (this.listeners[tipo] || (this.listeners[tipo] = [])).push(fn); }
  dispatchKey(key, { shiftKey = false } = {}) {
    const ev = {
      key, shiftKey, target: this.activeElement, defaultPrevented: false, stopped: false,
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; },
    };
    for (const fn of this.listeners.keydown || []) fn(ev);
    return ev;
  }
  getElementById(id) { return this.body.querySelector(`#${id}`); }
  querySelector(sel) { return this.body.querySelector(sel); }
  querySelectorAll(sel) { return this.body.querySelectorAll(sel); }
}

function criarDocumentoBase() {
  const doc = new FakeDocument();
  const app = doc.createElement('div');
  app.id = 'app';
  const opener = doc.createElement('button');
  opener.id = 'abrir-modal';
  opener.textContent = 'Abrir';
  const fallback = doc.createElement('button');
  fallback.id = 'fallback';
  app.append(opener);
  app.append(fallback);
  doc.body.append(app);
  opener.focus();
  return { doc, app, opener, fallback };
}

function sandboxComModal(doc) {
  const sandbox = { document: doc, console, setTimeout, clearTimeout };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync('js/modal.js', 'utf8'), sandbox);
  return sandbox;
}

function escaparHtml(v) {
  return String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- QA-06 — modal compartilhado, foco, aria e listeners ----------
async function testarQA06() {
  const { doc, app, opener, fallback } = criarDocumentoBase();
  const sandbox = sandboxComModal(doc);
  const Modal = sandbox.SystemOSModal;
  assert.ok(Modal, 'SystemOSModal deve estar exposto');

  // Foco inicial, semântica ARIA e bloqueio do fundo.
  let fechamentos = [];
  let ctrl = Modal.open({
    id: 'modal-teste',
    title: 'Título do diálogo',
    content: '<p>Conteúdo</p><button id="primeiro">Primeiro</button><button id="segundo">Segundo</button>',
    initialFocus: '#segundo',
    escapeValue: 'cancelado',
    onClose: (v) => fechamentos.push(v),
  });
  assert.ok(ctrl && ctrl.isOpen());
  const overlay = doc.getElementById('modal-teste');
  const dialogo = overlay.querySelector('.modal-dialog');
  assert.equal(dialogo.getAttribute('role'), 'dialog');
  assert.equal(dialogo.getAttribute('aria-modal'), 'true');
  assert.ok(dialogo.getAttribute('aria-labelledby'));
  const titulo = doc.getElementById(dialogo.getAttribute('aria-labelledby'));
  assert.equal(titulo.tagName, 'H2');
  assert.equal(overlay.innerHTML.includes('>Título do diálogo</h2>'), true);
  assert.equal(doc.activeElement.id, 'segundo', 'foco inicial no elemento indicado');
  assert.equal(app.inert, true, 'fundo inerte enquanto modal aberta');
  assert.equal(app.getAttribute('aria-hidden'), 'true');

  // Tab e Shift+Tab presos dentro da modal.
  const primeiro = doc.getElementById('primeiro');
  const segundo = doc.getElementById('segundo');
  doc.activeElement = segundo;
  let ev = doc.dispatchKey('Tab');
  assert.equal(ev.defaultPrevented, true);
  assert.equal(doc.activeElement, primeiro, 'Tab no último controle volta ao primeiro');
  doc.dispatchKey('Tab');
  assert.equal(doc.activeElement, segundo, 'Tab no primeiro vai ao seguinte');
  doc.activeElement = primeiro;
  ev = doc.dispatchKey('Tab', { shiftKey: true });
  assert.equal(ev.defaultPrevented, true);
  assert.equal(doc.activeElement, segundo, 'Shift+Tab no primeiro volta ao último');

  // Esc fecha quando permitido, devolve foco à origem e restaura o fundo.
  doc.activeElement = segundo;
  doc.dispatchKey('Escape');
  assert.equal(ctrl.isOpen(), false);
  assert.equal(doc.getElementById('modal-teste'), null);
  assert.deepEqual(fechamentos, ['cancelado']);
  assert.equal(doc.activeElement, opener, 'foco restaurado ao acionador');
  assert.equal(app.inert, false);
  assert.equal(app.getAttribute('aria-hidden'), null);

  // Esc bloqueado quando a operação não é compatível (ex.: dados preenchidos).
  let guarda = false;
  ctrl = Modal.open({
    id: 'modal-guarda',
    title: 'Formulário',
    content: '<input id="campo"><button id="btn">Salvar</button>',
    closeOnEscape: () => guarda,
  });
  assert.equal(doc.activeElement.id, 'campo');
  doc.dispatchKey('Escape');
  assert.equal(ctrl.isOpen(), true, 'Esc não fecha quando o guarda retorna false');
  assert.equal(doc.getElementById('modal-guarda') !== null, true);
  guarda = true;
  doc.dispatchKey('Escape');
  assert.equal(ctrl.isOpen(), false);
  assert.equal(doc.activeElement, opener);

  // Fallback de foco quando o acionador deixou de existir.
  ctrl = Modal.open({ id: 'modal-fallback', title: 'Fallback', content: '<button id="ok">OK</button>', fallbackFocus: fallback, opener });
  opener.remove();
  ctrl.close();
  assert.equal(doc.activeElement, fallback, 'fallback apropriado quando origem sumiu');

  // Confirmação com foco inicial seguro no cancelar e resultado booleano.
  const promessaCancelar = Modal.confirm({ title: 'Confirmar', message: 'Deseja continuar?' });
  const overlayConfirmar = doc.body.querySelector('.modal-overlay');
  const dialogoCancelar = overlayConfirmar.querySelector('.modal-dialog');
  assert.ok(dialogoCancelar);
  assert.equal(doc.activeElement, dialogoCancelar.querySelector('[data-modal-action="cancel"]'), 'foco inicial seguro no cancelar');
  assert.equal(dialogoCancelar.querySelector('[data-modal-action="cancel"]').textContent, 'Cancelar');
  dialogoCancelar.querySelector('[data-modal-action="cancel"]').click();
  assert.equal(await promessaCancelar, false);

  const promessaConfirmar = Modal.confirm({ title: 'Confirmar', message: 'Deseja continuar?', confirmLabel: 'Confirmar' });
  doc.body.querySelector('.modal-overlay').querySelector('[data-modal-action="confirm"]').click();
  assert.equal(await promessaConfirmar, true);

  const promessaEsc = Modal.confirm({ title: 'Confirmar', message: 'Deseja continuar?' });
  doc.dispatchKey('Escape');
  assert.equal(await promessaEsc, false);

  // Aberturas sucessivas não acumulam listeners no documento.
  for (let i = 0; i < 5; i += 1) {
    ctrl = Modal.open({ id: 'modal-ciclo', title: 'Ciclo', content: '<button>OK</button>' });
    ctrl.close();
  }
  assert.equal((doc.listeners.keydown || []).length, 1, 'um único listener de keydown');
  assert.equal((doc.listeners.focusin || []).length, 1, 'um único listener de focusin');

  // Abrir outra modal encerra a anterior e restaura o fundo ao final.
  const primeira = Modal.open({ id: 'modal-um', title: 'Um', content: '<button id="u">U</button>' });
  const segunda = Modal.open({ id: 'modal-dois', title: 'Dois', content: '<button id="d">D</button>' });
  assert.equal(primeira.isOpen(), false);
  assert.equal(segunda.isOpen(), true);
  assert.equal(doc.getElementById('modal-um'), null);
  segunda.close();
  assert.equal(app.inert, false);
}

// ---------- QA-09 — textos de recuperação de senha ----------
function testarQA09() {
  const views = fs.readFileSync('js/views.js', 'utf8');
  const integracao = fs.readFileSync('js/api-integration.js', 'utf8');
  const actions = fs.readFileSync('js/actions.js', 'utf8');
  const finalizacao = fs.readFileSync('js/finalizacao.js', 'utf8');
  const sandbox = {
    document: { querySelector: () => null, addEventListener: () => {} },
    localStorage: { getItem: () => null, setItem: () => {} },
    sessionStorage: { getItem: () => 'admin' },
    console,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const arquivo of ['storage', 'core', 'views']) {
    vm.runInContext(fs.readFileSync(`js/${arquivo}.js`, 'utf8'), sandbox);
  }
  const html = vm.runInContext('authView(true)', sandbox);
  assert.ok(html.includes('Administrador'), 'orienta procurar o Administrador');
  assert.ok(html.includes('senha temporária'), 'menciona senha temporária');
  assert.match(html, /troca será obrigatória/i, 'menciona troca obrigatória');
  for (const proibido of ['instruções', 'Você receberá um link', 'Enviar link de redefinição', 'receber as instruções']) {
    assert.ok(!html.includes(proibido), `texto contraditório removido da tela: ${proibido}`);
  }
  const trechoViews = views.slice(views.indexOf('function authView'));
  for (const proibido of ['instruções', 'Enviar link', 'Você receberá']) {
    assert.ok(!trechoViews.includes(proibido), `views.js sem menção contraditória: ${proibido}`);
  }
  assert.ok(integracao.includes('Procure o Administrador para receber uma senha temporária'));
  assert.ok(integracao.includes('A troca será obrigatória no próximo acesso'));
  assert.ok(actions.includes('Procure o Administrador para receber uma senha temporária'));
  assert.ok(!/window\.confirm\s*\(/.test(integracao), 'sem confirm nativo na integração');
  assert.ok(!/global\.confirm\s*\(/.test(integracao), 'sem confirm nativo na integração');
  assert.ok(!/(^|[^.\w])confirm\s*\(/.test(actions), 'sem confirm nativo nas ações locais');
  assert.ok(!/(^|[^.\w])confirm\s*\(/.test(finalizacao), 'sem confirm nativo na finalização local');
  assert.ok(!/(^|[^.\w])alert\s*\(/.test(integracao + actions + finalizacao), 'sem alert nativo');
}

// ---------- Harness da integração para QA-05 e QA-07 ----------
function carregarIntegracao({ admin = true, db, id = 5, abrirModalMock = null } = {}) {
  const doc = new FakeDocument();
  const appEl = doc.createElement('div');
  appEl.id = 'app';
  const opener = doc.createElement('button');
  opener.id = 'archive-opener';
  appEl.append(opener);
  doc.body.append(appEl);
  opener.focus();

  const chamadas = [];
  let responder = async () => ({ data: {} });
  const toasts = [];
  const sandbox = {
    console, document: doc, location: { hash: '#login' },
    SystemOSApi: {
      usuario: null,
      exigirTrocaSenha: false,
      on() {},
      etagKey: (tipo, valor) => `${tipo}:${valor}`,
      query(params) {
        const p = new URLSearchParams();
        for (const [k, v] of Object.entries(params)) {
          if (v !== '' && v !== undefined && v !== null) p.set(k, String(v));
        }
        const q = p.toString();
        return q ? `?${q}` : '';
      },
      async request(method, url, opcoes) {
        chamadas.push({ method, url, opcoes });
        return responder(method, url, opcoes);
      },
    },
    SystemOSAdapter: { funcionarioFromApi: (f) => f },
    SYSTEM_OS_API_MODE: true,
    esc: escaparHtml,
    icon: () => '[icon]',
    toast: (m) => toasts.push(m),
    isAdmin: () => admin,
    isAuthenticated: () => true,
    authView: () => '',
    field: (name, label, value = '', required = false, type = 'text', opts = []) => `<div class="field"><label for="${name}">${label}</label><select id="${name}" name="${name}"><option value="">Selecione</option>${opts.map((o) => `<option>${o}</option>`).join('')}</select></div>`,
    panel: (s) => `<section class="panel">${s}</section>`,
    clientTitle: () => '',
    btn: () => '',
    employeeTag: () => '',
    table: () => '',
    shell: () => '',
    app: { innerHTML: '' },
    db,
    id,
    page: 'detalhes',
    employeePage: 1,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.$ = (sel) => doc.querySelector(sel);
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync('js/modal.js', 'utf8'), sandbox);
  if (abrirModalMock) sandbox.SystemOSModal.open = abrirModalMock;
  vm.runInContext(fs.readFileSync('js/api-integration.js', 'utf8'), sandbox);
  return {
    sandbox, doc, opener, chamadas, toasts,
    definirResponder(fn) { responder = fn; },
  };
}

// ---------- QA-05 — confirmação de arquivamento ----------
async function testarQA05() {
  const dbArquivo = { os: [{ id: 5, codigo: 'OS-2026-0005', status: 'Finalizada', arquivada: false }] };
  const { sandbox, doc, opener, chamadas, toasts, definirResponder } = carregarIntegracao({ db: dbArquivo, id: 5 });

  // Cancelar não envia requisição nem altera dados/evento.
  sandbox.apiArquivarOs();
  assert.equal(chamadas.length, 0, 'abrir confirmação não chama a API');
  const overlay = doc.getElementById('api-modal');
  assert.ok(overlay, 'modal personalizada aberta');
  const dialogo = overlay.querySelector('.modal-dialog');
  assert.equal(dialogo.getAttribute('role'), 'dialog');
  assert.equal(dialogo.getAttribute('aria-modal'), 'true');
  assert.ok(dialogo.getAttribute('aria-labelledby'));
  const texto = overlay.innerHTML;
  for (const esperado of ['Arquivar Ordem de Serviço', 'OS-2026-0005', 'Histórico', 'não poderá ser desarquivada pela interface', 'Cancelar', 'Arquivar OS']) {
    assert.ok(texto.includes(esperado), `conteúdo da confirmação inclui: ${esperado}`);
  }
  assert.equal(doc.activeElement.id, 'archive-cancel-button', 'foco inicial seguro em Cancelar');
  sandbox.apiFecharModal();
  assert.equal(doc.getElementById('api-modal'), null);
  assert.equal(chamadas.length, 0, 'cancelamento sem chamada');
  assert.equal(dbArquivo.os[0].status, 'Finalizada');
  assert.equal(dbArquivo.os[0].arquivada, false);
  assert.equal(doc.activeElement, opener, 'foco devolvido ao botão de origem');

  // Confirmar envia uma única vez, bloqueia duplicidade enquanto processa e preserva status no envio.
  let resolver;
  definirResponder((method, url) => {
    if (url.endsWith('/arquivamento')) return new Promise((r) => { resolver = r; });
    return Promise.resolve({ data: {} });
  });
  sandbox.apiArquivarOs();
  const p1 = sandbox.apiConfirmarArquivamento();
  const p2 = sandbox.apiConfirmarArquivamento();
  const chamadasArquivo = chamadas.filter((c) => c.url.endsWith('/arquivamento'));
  assert.equal(chamadasArquivo.length, 1, 'envios duplicados bloqueados durante o processamento');
  assert.equal(chamadasArquivo[0].method, 'POST');
  assert.deepEqual(chamadasArquivo[0].opcoes.body, {});
  assert.equal(chamadasArquivo[0].opcoes.etagKey, 'os:5');
  const confirmarBtn = doc.getElementById('archive-confirm-button');
  const cancelarBtn = doc.getElementById('archive-cancel-button');
  assert.equal(confirmarBtn.disabled, true);
  assert.equal(cancelarBtn.disabled, true);
  doc.dispatchKey('Escape');
  assert.ok(doc.getElementById('api-modal'), 'Esc bloqueado durante o processamento');
  resolver({ data: {} });
  await Promise.all([p1, p2]);
  assert.ok(toasts.includes('OS arquivada.'));
  assert.equal(doc.getElementById('api-modal'), null, 'modal fechada após sucesso');
  assert.equal(dbArquivo.os[0].status, 'Finalizada', 'status Finalizada preservado no front-end');
  assert.ok(!chamadas.some((c) => c.method === 'DELETE' || /desarquiv/.test(c.url)), 'sem desarquivamento');

  // Erro de conflito aparece na modal e reabilita os controles.
  sandbox.id = 5; // a navegação simulada de atualização alterou a rota global
  definirResponder(async (method, url) => {
    if (url.endsWith('/arquivamento')) {
      const e = new Error('já arquivada');
      e.status = 409;
      e.motivo = 'JA_ARQUIVADA';
      throw e;
    }
    return { data: {} };
  });
  sandbox.apiArquivarOs();
  await sandbox.apiConfirmarArquivamento();
  assert.equal(doc.getElementById('archive-error').textContent.includes('Esta OS já está arquivada.'), true);
  assert.equal(doc.getElementById('archive-confirm-button').disabled, false);
  sandbox.apiFecharModal();

  // Somente Administrador e somente OS Finalizada.
  const chamadasAntes = chamadas.length;
  const naoAdmin = carregarIntegracao({ admin: false, db: dbArquivo, id: 5 });
  naoAdmin.sandbox.apiArquivarOs();
  assert.equal(naoAdmin.doc.getElementById('api-modal'), null);
  assert.equal(naoAdmin.chamadas.length, 0);
  assert.ok(naoAdmin.toasts.some((m) => m.toLowerCase().includes('administrador')));

  const dbAberta = { os: [{ id: 5, codigo: 'OS-2026-0005', status: 'Aberta', arquivada: false }] };
  const aberta = carregarIntegracao({ db: dbAberta, id: 5 });
  aberta.sandbox.apiArquivarOs();
  assert.equal(aberta.doc.getElementById('api-modal'), null);
  assert.equal(aberta.chamadas.length, 0);
  assert.ok(aberta.toasts.some((m) => m.includes('Somente OS finalizada')));

  const dbJaArquivada = { os: [{ id: 5, codigo: 'OS-2026-0005', status: 'Finalizada', arquivada: true }] };
  const ja = carregarIntegracao({ db: dbJaArquivada, id: 5 });
  ja.sandbox.apiArquivarOs();
  assert.equal(ja.doc.getElementById('api-modal'), null);
  assert.equal(ja.chamadas.length, 0);
  assert.ok(ja.toasts.some((m) => m.includes('já está arquivada')));
  assert.equal(chamadas.length, chamadasAntes);
}

// ---------- QA-07 — filtro por cargo na listagem de funcionários ----------
async function testarQA07() {
  const { sandbox, doc, definirResponder } = carregarIntegracao({ db: { os: [], funcionarios: [] }, id: '' });
  const markup = sandbox.employeeList();
  assert.ok(markup.includes('for="employee-cargo">Cargo</label>'), 'campo Cargo presente no filtro');
  assert.ok(markup.includes('id="employee-cargo"'), 'seletor de cargo com id');
  assert.ok(markup.includes('<option value="">Todos os cargos</option>'), 'opção Todos os cargos');
  assert.ok(markup.includes('employeePage=1;employeeRows()'), 'filtrar reinicia paginação');
  assert.ok(markup.includes('this.form.reset();employeePage=1;employeeRows()'), 'limpar reinicia paginação e recarrega');
  assert.ok(!/Técnico|Atendente|Administrador/.test(markup), 'opções de cargo não são fixadas no HTML');

  const select = doc.createElement('select');
  select.id = 'employee-cargo';
  select.innerHTML = '<option value="">Todos os cargos</option>';
  doc.body.append(select);
  let urlCargos = null;
  definirResponder(async (method, url) => {
    if (url === '/funcionarios/cargos') {
      urlCargos = url;
      return { data: { cargos: ['Administrador', 'Atendente', 'Técnico'] } };
    }
    return { data: {} };
  });
  await sandbox.apiCarregarCargosFuncionario();
  assert.equal(urlCargos, '/funcionarios/cargos', 'cargos carregados do servidor/banco');
  const htmlSelect = select.innerHTML;
  assert.ok(htmlSelect.indexOf('Todos os cargos') === 0 || htmlSelect.includes('Todos os cargos'));
  for (const cargo of ['Administrador', 'Atendente', 'Técnico']) {
    assert.ok(htmlSelect.includes(`<option value="${cargo}">${cargo}</option>`), `opção vinda do banco: ${cargo}`);
  }

  // Combinação busca + cargo + situação sobre o total devolvido pelo servidor.
  const buscar = doc.createElement('input'); buscar.id = 'employee-query'; buscar.value = 'silva';
  const status = doc.createElement('select'); status.id = 'employee-status'; status.value = 'Ativo';
  select.value = 'Técnico';
  const resultados = doc.createElement('div'); resultados.id = 'employee-results';
  doc.body.append(buscar, status, resultados);
  let ultimaUrl = null;
  sandbox.employeePage = 1;
  definirResponder(async (method, url) => {
    ultimaUrl = url;
    return { data: { itens: [], total: 27, pagina: 1, porPagina: 10, totalPaginas: 3 } };
  });
  await sandbox.employeeRows();
  assert.ok(ultimaUrl.startsWith('/funcionarios?'), 'consulta à listagem');
  const params = new URLSearchParams(ultimaUrl.split('?')[1]);
  assert.equal(params.get('busca'), 'silva');
  assert.equal(params.get('cargo'), 'Técnico');
  assert.equal(params.get('status'), 'Ativo');
  assert.equal(params.get('pagina'), '1');
  assert.equal(params.get('porPagina'), '10');
  assert.ok(resultados.innerHTML.includes('Mostrando 1–10 de 27 registros'), 'contagem considera o conjunto filtrado completo');
  assert.ok(resultados.innerHTML.includes('1 / 3'), 'paginação reflete total do servidor');
  assert.ok(!sandbox.employeeList().includes('value="Técnico"'), 'sem cargos fixos no front-end');
}

(async () => {
  await testarQA06();
  testarQA09();
  await testarQA05();
  await testarQA07();
  console.log('Etapa 3: QA-06 modal/foco, QA-05 arquivamento, QA-07 filtro por cargo e QA-09 textos OK');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
