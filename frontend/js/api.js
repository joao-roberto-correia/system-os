/* Cliente HTTP único para a API real. Estado sensível permanece somente em memória. */
(function (global) {
  if (typeof window !== 'undefined') {
    const modo = new URLSearchParams(window.location.search).get('modo');
    global.SYSTEM_OS_API_MODE = modo !== 'local';
  }
  const BASE = '/api/v1';
  const MUTATION = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
  const state = {
    usuario: null,
    csrfToken: null,
    exigirTrocaSenha: false,
    etags: new Map(),
    listeners: new Map(),
  };

  class ApiError extends Error {
    constructor(status, codigo, mensagem, extras = {}) {
      super(mensagem || 'Falha na requisição.');
      this.name = 'ApiError';
      this.status = status;
      this.codigo = codigo || 'ERRO';
      this.mensagem = mensagem || 'Não foi possível concluir a operação.';
      this.campos = extras.campos || [];
      this.motivo = extras.motivo || null;
      this.requisicaoId = extras.requisicaoId || null;
    }
  }

  function on(evento, callback) {
    if (!state.listeners.has(evento)) state.listeners.set(evento, new Set());
    state.listeners.get(evento).add(callback);
    return () => state.listeners.get(evento)?.delete(callback);
  }

  function emit(evento, detalhe) {
    for (const callback of state.listeners.get(evento) || []) {
      try { callback(detalhe); } catch { /* UI não pode derrubar o cliente */ }
    }
    if (typeof CustomEvent === 'function' && typeof global.dispatchEvent === 'function') {
      global.dispatchEvent(new CustomEvent(`sysos:${evento}`, { detail: detalhe }));
    }
  }

  function setSession(payload) {
    state.usuario = payload?.usuario || null;
    state.csrfToken = payload?.csrfToken || null;
    state.exigirTrocaSenha = Boolean(payload?.usuario?.exigirTrocaSenha);
  }

  function clearSession() {
    state.usuario = null;
    state.csrfToken = null;
    state.exigirTrocaSenha = false;
    state.etags.clear();
  }

  function etagKey(tipo, id) {
    return `${tipo}:${id}`;
  }

  function getEtag(tipo, id) {
    return state.etags.get(etagKey(tipo, id)) || null;
  }

  function setEtag(tipo, id, valor) {
    if (valor) state.etags.set(etagKey(tipo, id), valor);
    else state.etags.delete(etagKey(tipo, id));
  }

  function forgetEtag(tipoOrKey, maybeId) {
    if (maybeId === undefined) state.etags.delete(tipoOrKey);
    else state.etags.delete(etagKey(tipoOrKey, maybeId));
  }

  async function request(method, caminho, options = {}) {
    const upper = method.toUpperCase();
    const headers = { Accept: 'application/json', ...(options.headers || {}) };
    let body;
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.body);
    }
    if (MUTATION.has(upper) && state.csrfToken) headers['X-CSRF-Token'] = state.csrfToken;
    if (options.idempotencyKey) headers['Idempotency-Key'] = String(options.idempotencyKey);
    let chaveEtag = options.etagKey || null;
    if (!chaveEtag && options.etagTipoId) chaveEtag = etagKey(options.etagTipoId[0], options.etagTipoId[1]);
    let etag = options.etag || (chaveEtag ? state.etags.get(chaveEtag) : null);
    if (etag) headers['If-Match'] = etag;

    let resposta;
    try {
      resposta = await global.fetch(`${BASE}${caminho}`, {
        method: upper,
        credentials: 'include',
        headers,
        body,
        signal: options.signal,
      });
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      const rede = new ApiError(0, 'REDE', 'Não foi possível conectar ao servidor.');
      emit('network-error', rede);
      throw rede;
    }

    const etagResposta = resposta.headers?.get?.('etag') || null;
    if (chaveEtag && etagResposta) state.etags.set(chaveEtag, etagResposta);
    const texto = resposta.status === 204 ? '' : await resposta.text();
    let dados = null;
    if (texto) {
      try { dados = JSON.parse(texto); } catch { dados = null; }
    }

    if (!resposta.ok) {
      const envelope = dados?.erro || {};
      const erro = new ApiError(
        resposta.status,
        envelope.codigo || (resposta.status === 500 ? 'ERRO_INTERNO' : 'ERRO'),
        envelope.mensagem || `A operação retornou HTTP ${resposta.status}.`,
        envelope,
      );
      if (resposta.status === 401 && options.handle401 !== false) {
        clearSession();
        emit('unauthorized', erro);
      }
      if (resposta.status === 403 && erro.codigo === 'TROCA_SENHA_OBRIGATORIA') {
        state.exigirTrocaSenha = true;
        if (state.usuario) state.usuario.exigirTrocaSenha = true;
        emit('must-change-password', erro);
      }
      if (resposta.status === 412) {
        if (chaveEtag) state.etags.delete(chaveEtag);
        emit('precondition-failed', { erro, etagKey: chaveEtag });
      }
      throw erro;
    }
    return { data: dados, etag: etagResposta, status: resposta.status };
  }

  async function login(login, senha) {
    const resultado = await request('POST', '/sessoes', {
      body: { login, senha }, handle401: false,
    });
    setSession(resultado.data);
    return resultado.data;
  }

  async function atual() {
    try {
      const resultado = await request('GET', '/sessoes/atual', { handle401: false });
      setSession(resultado.data);
      return resultado.data;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        clearSession();
        return null;
      }
      throw error;
    }
  }

  async function logout() {
    try {
      if (state.usuario) await request('DELETE', '/sessoes/atual', { handle401: false });
    } finally {
      clearSession();
    }
  }

  async function trocarSenha(senhaAtual, senhaNova) {
    const resultado = await request('POST', '/sessoes/senha', {
      body: { senhaAtual, senhaNova }, handle401: false,
    });
    state.exigirTrocaSenha = false;
    if (state.usuario) state.usuario.exigirTrocaSenha = false;
    return resultado;
  }

  function query(params) {
    const busca = new URLSearchParams();
    for (const [chave, valor] of Object.entries(params || {})) {
      if (valor === undefined || valor === null || valor === '') continue;
      busca.set(chave, String(valor));
    }
    const texto = busca.toString();
    return texto ? `?${texto}` : '';
  }

  const SystemOSApi = {
    ApiError,
    request, login, atual, logout, trocarSenha, query,
    on, emit, getEtag, setEtag, forgetEtag, etagKey,
    get usuario() { return state.usuario; },
    get csrfToken() { return state.csrfToken; },
    get exigirTrocaSenha() { return state.exigirTrocaSenha; },
    get etags() { return state.etags; },
    _state: state,
  };
  global.SystemOSApi = SystemOSApi;
})(typeof window !== 'undefined' ? window : globalThis);
