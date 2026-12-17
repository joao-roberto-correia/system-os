/* Integração operacional do front-end V2 com a API real (modo API). */
(function (global) {
  const Api = global.SystemOSApi;
  const A = global.SystemOSAdapter;
  if (!Api || !A || global.SYSTEM_OS_API_MODE !== true) return;

  const I = {
    seq: 0,
    listSeq: { clientes: 0, funcionarios: 0, os: 0, eventos: 0 },
    pagination: {
      clientes: { total: 0, pagina: 1, totalPaginas: 1 },
      funcionarios: { total: 0, pagina: 1, totalPaginas: 1 },
      os: { total: 0, pagina: 1, totalPaginas: 1 },
      eventos: { total: 0, pagina: 1, totalPaginas: 1 },
    },
    currentOs: null,
    optionsLoaded: false,
    bootError: null,
    eventsPage: 1,
    arquivandoOs: false,
  };

  const MENSAGEM_MOTIVO = {
    OS_ENCERRADA: 'Esta OS está encerrada e só aceita leitura.',
    ORCAMENTO_DECIDIDO: 'O orçamento já foi decidido e não pode ser alterado.',
    ORCAMENTO_JA_DECIDIDO: 'A decisão do orçamento já foi registrada.',
    RASCUNHO_AUSENTE: 'Salve o rascunho antes de continuar.',
    AUTORIZACAO_ADICIONAL_NECESSARIA: 'O acréscimo exige autorização adicional do cliente.',
    DIAGNOSTICO_BLOQUEADO: 'O diagnóstico está bloqueado após a decisão do orçamento.',
    TRANSICAO_INVALIDA: 'Esta etapa não permite a operação.',
    OS_NAO_FINALIZADA: 'Somente OS finalizada pode ser arquivada.',
    JA_ARQUIVADA: 'Esta OS já está arquivada.',
  };

  const ALIAS_CAMPO = {
    'documento.numero': 'doc', 'documento.tipo': 'doc',
    nomeFantasia: 'fantasia', inscricaoEstadual: 'inscricao',
    inscricaoMunicipal: 'municipal', dataNascimento: 'nascimento',
    telefoneAdicional: 'telefone2', clienteId: 'cliente',
    responsavelId: 'funcionario', 'acesso.login': 'login',
    'acesso.senhaInicial': 'senha', solucaoAplicada: 'final-solution',
    consideracoes: 'final-notes', justificativaAcrescimo: 'final-reason',
    motivoReprovacao: 'budget-reason', descricao: 'diagnostico',
  };

  function fim(form) {
    return form ? form.closest('form') || form : null;
  }

  function limparErros(form) {
    if (!form) return;
    form.querySelectorAll('.invalid').forEach((el) => el.classList.remove('invalid'));
    form.querySelectorAll('.error').forEach((el) => { el.textContent = ''; });
    ['#budget-error', '#budget-decision-error', '#final-error'].forEach((sel) => {
      const el = document.querySelector(sel);
      if (el) el.textContent = '';
    });
  }

  function acharCampo(form, campo) {
    if (!form) return null;
    const item = /^itens\[(\d+)\]\.(.+)$/.exec(campo);
    if (item) {
      const linha = document.querySelectorAll('#budget-items tbody tr')[Number(item[1])];
      if (!linha) return null;
      const mapa = { descricao: '.b-desc', quantidade: '.b-q', valorUnitarioCentavos: '.b-v', tipo: '.b-type' };
      return linha.querySelector(mapa[item[2]] || '');
    }
    let alias = ALIAS_CAMPO[campo] || campo;
    if (alias.includes('.')) alias = alias.split('.').pop();
    if (alias === 'observacoes' && form.id === 'budget-form') alias = 'budget-obs';
    if (alias === 'observacoes' && form.closest('.client-form')) alias = 'obs';
    if (alias === 'obs' && document.querySelector('#budget-obs') && form.id === 'budget-form') alias = 'budget-obs';
    if (alias === 'solucaoAplicada' && document.querySelector('#final-solution')) alias = 'final-solution';
    return form.querySelector(`[name="${alias}"]`) || form.querySelector(`#${alias}`)
      || document.querySelector(`#${alias}`);
  }

  function resumoErro(form, mensagem) {
    const alvo = document.querySelector('#budget-error, #budget-decision-error, #final-error, .auth-error');
    if (alvo) alvo.textContent = mensagem;
  }

  function mostrarErroApi(error, form = null) {
    if (!error) return;
    if (error.name === 'AbortError') return;
    if (error.status === 401) {
      if (page !== 'login') go('login');
      return;
    }
    if (error.status === 403 && error.codigo === 'TROCA_SENHA_OBRIGATORIA') {
      if (page !== 'troca-senha') go('troca-senha');
      return;
    }
    if (error.status === 412) return;
    if (error.status === 422 && error.campos?.length) {
      let algum = false;
      for (const item of error.campos) {
        const el = acharCampo(form, item.campo);
        if (el) { fieldError(el, item.mensagem); algum = true; }
      }
      const mensagem = error.mensagem || 'Revise os campos destacados.';
      resumoErro(form, mensagem);
      if (!algum) toast(mensagem);
      return;
    }
    if (error.status === 409) {
      toast(MENSAGEM_MOTIVO[error.motivo] || error.mensagem || 'Conflito de estado.');
      return;
    }
    if (error.status === 403) {
      toast(error.mensagem || 'Acesso não autorizado.');
      return;
    }
    if (error.status === 0) {
      toast('Sem conexão com o servidor.');
      return;
    }
    toast(error.mensagem || 'Não foi possível concluir a operação.');
  }

  async function executar(form, tarefa) {
    limparErros(form);
    const botoes = form ? [...form.querySelectorAll('button')] : [];
    botoes.forEach((b) => { if (b.classList.contains('primary') || b.textContent.includes('Salvar')) b.disabled = true; });
    try {
      return await tarefa();
    } catch (error) {
      mostrarErroApi(error, form);
      return null;
    } finally {
      botoes.forEach((b) => { b.disabled = false; });
    }
  }

  const chavesIdempotencia = new WeakMap();

  function novaChaveIdempotencia() {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    return `idem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
  }

  // Mantém a mesma chave quando não houve resposta do servidor (rede) ou em
  // falha 5xx, para que o reenvio possa recuperar a criação já gravada.
  // Erros 4xx liberam uma chave nova após correção dos dados.
  function executarCriacaoIdempotente(form, escopo, tarefa) {
    if (!form) return tarefa(novaChaveIdempotencia());
    let mapa = chavesIdempotencia.get(form);
    if (!mapa) { mapa = new Map(); chavesIdempotencia.set(form, mapa); }
    if (!mapa.has(escopo)) mapa.set(escopo, novaChaveIdempotencia());
    const chave = mapa.get(escopo);
    return Promise.resolve(tarefa(chave)).then(
      (resultado) => { mapa.delete(escopo); return resultado; },
      (error) => {
        if (error?.status && error.status < 500) mapa.delete(escopo);
        throw error;
      },
    );
  }

  function irDetalhes(osId) {
    if (location.hash === `#detalhes/${osId}`) apiRefresh(); else go('detalhes', osId);
  }

  function upsert(lista, item) {
    const i = db[lista].findIndex((x) => x.id === item.id);
    if (i >= 0) db[lista][i] = item; else db[lista].push(item);
  }

  function optionRows(rows, selected) {
    return rows.map((r) => `<option value="${r.id}" ${Number(r.id) === Number(selected) ? 'selected' : ''}>${esc(r.nome)}</option>`).join('');
  }

  function paginacao(kind, total, pagina, porPagina, totalPaginas, fnName) {
    const paginas = Math.max(1, Number(totalPaginas) || 1);
    if (!total || paginas <= 1) return '';
    const inicio = (pagina - 1) * porPagina + 1;
    const final = Math.min(pagina * porPagina, total);
    return `<div class="client-pagination"><small>Mostrando ${inicio}–${final} de ${total} registros</small><div><button ${pagina === 1 ? 'disabled' : ''} onclick="${fnName}(-1)">‹</button> <span class="page-number">${pagina} / ${paginas}</span> <button ${pagina >= paginas ? 'disabled' : ''} onclick="${fnName}(1)">›</button></div></div>`;
  }

  // ---------- Listagens ----------
  global.clientList = function clientList() {
    clientPage = 1;
    return `<div class="client-module">${panel(`<div class="row">${clientTitle('users', 'Buscar Cliente', 'Consulte clientes cadastrados e acesse seu histórico de atendimentos')}${btn('+ Novo Cliente', 'clientes-novo', '', 'primary')}</div>`)}${panel(`<form class="client-filter" onsubmit="event.preventDefault();clientPage=1;clientRows()"><div class="filter-fields">${field('client-query', 'Buscar Cliente')}${field('client-status', 'Status', '', false, 'select', ['Ativo', 'Inativo'])}</div><button class="primary">${icon('filter','sm')} Filtrar</button> <button type="button" onclick="this.form.reset();clientPage=1;clientRows()">↻ Limpar</button></form>`)}<section class="panel client-list"><div id="client-results"></div></section></div>`;
  };

  global.clientRows = async function clientRows() {
    const seq = ++I.listSeq.clientes;
    const busca = $('#client-query')?.value.trim() || '';
    const status = $('#client-status')?.value || '';
    try {
      const { data } = await Api.request('GET', `/clientes${Api.query({ busca, status, pagina: clientPage, porPagina: 10 })}`);
      if (seq !== I.listSeq.clientes) return;
      const itens = data.itens.map((c) => ({ ...A.clienteFromApi(c), totalOrdens: c.totalOrdens }));
      db.clientes = itens;
      I.pagination.clientes = data;
      const rows = itens.map((c) => [
        String(c.id).padStart(4, '0'), esc(c.nome), esc(c.doc || '—'),
        c.telefone ? `<span class="client-phone">${icon('phone','sm')} ${esc(c.telefone)}</span>` : '—', c.totalOrdens,
        employeeTag(c.status || 'Ativo', c.status === 'Inativo' ? 'high' : 'done'),
        `<div class="table-actions">${btn('Ver Perfil →', 'clientes-perfil', c.id, 'primary')}<button class="edit-client" title="Editar cliente" aria-label="Editar cliente" onclick="go('clientes-editar',${c.id})">${icon('edit','sm')}</button></div>`,
      ]);
      $('#client-results').innerHTML = table(['ID', 'Cliente', 'CPF/CNPJ', 'Telefone', 'Total de OS', 'Status', 'Ações'], rows)
        + paginacao('clientes', data.total, data.pagina, data.porPagina, data.totalPaginas, 'apiClientPage');
    } catch (error) { mostrarErroApi(error); }
  };
  global.apiClientPage = (delta) => { clientPage = Math.max(1, Number(clientPage) + delta); clientRows(); };

  global.employeeList = function employeeList() {
    employeePage = 1;
    return `<div class="client-module employee-module">${panel(`<div class="row">${clientTitle('users', 'Buscar Funcionário', 'Consulte a equipe e faça a gestão de acessos do sistema')}${isAdmin() ? btn('+ Novo Funcionário', 'funcionarios-novo', '', 'primary') : ''}</div>`)}${panel(`<form class="client-filter" onsubmit="event.preventDefault();employeePage=1;employeeRows()"><div class="filter-fields">${field('employee-query', 'Buscar Funcionário')}<div class="field"><label for="employee-cargo">Cargo</label><select id="employee-cargo" name="employee-cargo"><option value="">Todos os cargos</option></select></div>${field('employee-status', 'Status', '', false, 'select', ['Ativo', 'Inativo'])}</div><button class="primary">${icon('filter','sm')} Filtrar</button> <button type="button" onclick="this.form.reset();employeePage=1;employeeRows()">↻ Limpar</button></form>`)}<section class="panel client-list"><div id="employee-results"></div></section></div>`;
  };

  global.apiCarregarCargosFuncionario = async function apiCarregarCargosFuncionario() {
    const select = $('#employee-cargo');
    if (!select) return [];
    try {
      const { data } = await Api.request('GET', '/funcionarios/cargos');
      const cargos = (Array.isArray(data?.cargos) ? data.cargos : []).filter((c) => typeof c === 'string');
      const atual = select.value || '';
      select.innerHTML = '<option value="">Todos os cargos</option>'
        + cargos.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
      select.value = cargos.includes(atual) ? atual : '';
      return cargos;
    } catch (error) {
      mostrarErroApi(error);
      return [];
    }
  };

  global.employeeRows = async function employeeRows() {
    const seq = ++I.listSeq.funcionarios;
    const busca = $('#employee-query')?.value.trim() || '';
    const cargo = $('#employee-cargo')?.value || '';
    const status = $('#employee-status')?.value || '';
    try {
      const { data } = await Api.request('GET', `/funcionarios${Api.query({ busca, cargo, status, pagina: employeePage, porPagina: 10 })}`);
      if (seq !== I.listSeq.funcionarios) return;
      db.funcionarios = data.itens.map(A.funcionarioFromApi);
      const rows = data.itens.map((r) => [
        String(r.id).padStart(4, '0'), esc(r.nome), esc(r.cargo),
        r.telefone ? `<span class="client-phone">${icon('phone','sm')} ${esc(r.telefone)}</span>` : '—',
        employeeTag(r.nivel, r.nivel === 'Administrador' ? 'admin' : ''),
        employeeTag(r.status, r.status === 'Inativo' ? 'high' : 'done'),
        `<div class="table-actions">${btn('Ver Perfil →', 'funcionarios-perfil', r.id, 'primary')}${isAdmin() ? `<button class="edit-client" title="Editar funcionário" aria-label="Editar funcionário" onclick="go('funcionarios-editar',${r.id})">${icon('edit','sm')}</button>` : ''}</div>`,
      ]);
      $('#employee-results').innerHTML = table(['ID', 'Nome do Funcionário', 'Cargo', 'Telefone', 'Nível de Acesso', 'Status', 'Ações'], rows)
        + paginacao('funcionarios', data.total, data.pagina, data.porPagina, data.totalPaginas, 'apiEmployeePage');
    } catch (error) { mostrarErroApi(error); }
  };
  global.apiEmployeePage = (delta) => { employeePage = Math.max(1, Number(employeePage) + delta); employeeRows(); };

  async function carregarOpcoesFiltro() {
    if (I.optionsLoaded) return;
    try {
      const [clientes, funcionarios] = await Promise.all([
        Api.request('GET', '/clientes?status=Ativo&porPagina=100'),
        Api.request('GET', '/funcionarios?status=Ativo&porPagina=100'),
      ]);
      db.clientes = clientes.data.itens.map(A.clienteFromApi);
      db.funcionarios = funcionarios.data.itens.map(A.funcionarioFromApi);
      I.optionsLoaded = true;
    } catch { /* filtros opcionais */ }
  }

  function injetarFiltrosOs() {
    const box = document.querySelector('.os-filters');
    if (!box || document.querySelector('#os-client-filter')) return;
    box.insertAdjacentHTML('beforeend',
      `<div class="field"><label for="os-client-filter">Cliente</label><select id="os-client-filter"><option value="">Todos</option>${optionRows(db.clientes)}</select></div>`
      + `<div class="field"><label for="os-responsible-filter">Responsável</label><select id="os-responsible-filter"><option value="">Todos</option>${optionRows(db.funcionarios)}</select></div>`);
  }

  global.osRows = async function osRows() {
    const seq = ++I.listSeq.os;
    const val = (k) => document.getElementById(k)?.value || '';
    const from = parseBRDate(val('os-from'));
    const to = parseBRDate(val('os-to'));
    if ((val('os-from') && !from) || (val('os-to') && !to) || (from && to && from > to)) {
      fieldError($('#os-from'), 'Informe um período válido (DD/MM/AAAA).'); return;
    }
    fieldError($('#os-from'), '');
    const statusSelecionado = val('os-status');
    const params = {
      busca: val('search').trim(), abertaDe: from, abertaAte: to,
      prioridade: val('os-priority'),
      status: statusSelecionado === 'Arquivada' ? 'Finalizada' : statusSelecionado,
      arquivada: statusSelecionado === 'Arquivada' ? 'true' : '',
      etapa: ({ 'Diagnóstico': 1, 'Orçamento': 2, 'Finalização': 3, 'Concluída': 4 })[val('os-stage')] || '',
      clienteId: val('os-client-filter'), funcionarioId: val('os-responsible-filter'),
      ordenar: ({ 'Mais antigas': 'antigas', 'Prioridade': 'prioridade' })[val('os-sort') || 'Mais recentes'] || 'recentes',
      pagina: osPage, porPagina: 10,
    };
    try {
      const { data } = await Api.request('GET', `/ordens-servico${Api.query(params)}`);
      if (seq !== I.listSeq.os) return;
      db.os = data.itens.map((o) => ({ ...A.osResumoFromApi(o), resumoFinanceiro: o.resumoFinanceiro }));
      const rows = data.itens.map((o) => {
        const r = db.os.find((x) => x.id === o.id);
        return [
          esc(o.codigo), esc(osDisplayDate(r)), esc(o.cliente?.nome), esc(o.titulo),
          tag(o.prioridade, ({ Alta: 'high', Média: 'medium', Baixa: 'low' })[o.prioridade]),
          pill(o.status), tag(osStage(r), 'stage'), historyOSValue(r),
          !['Finalizada'].includes(o.status) ? btn('Ver / continuar →', 'detalhes', o.id, 'primary') : btn('Ver detalhes', 'detalhes', o.id, 'primary'),
        ];
      });
      $('#os-results').innerHTML = table(['OS', 'Data de Abertura', 'Cliente', 'Serviço', 'Prioridade', 'Status', 'Etapa Atual', 'Valor da OS', 'Ações'], rows)
        + paginacao('os', data.total, data.pagina, data.porPagina, data.totalPaginas, 'apiOsPage');
    } catch (error) { mostrarErroApi(error); }
  };
  global.apiOsPage = (delta) => { osPage = Math.max(1, Number(osPage) + delta); osRows(); };

  // ---------- Dashboard / eventos ----------
  global.dashboard = function dashboard() {
    const p = db.painel || { contagens: { abertas: 0, emAndamento: 0, finalizadas: 0 }, ultimasAbertas: [] };
    const stats = [
      ['Aberta', 'OS ABERTAS', 'yellow', p.contagens.abertas],
      ['Em andamento', 'EM ANDAMENTO', 'blue', p.contagens.emAndamento],
      ['Finalizada', 'FINALIZADAS', 'green', p.contagens.finalizadas],
    ];
    const ultimas = (p.ultimasAbertas || []).map((o) => {
      const mapped = { ...A.osResumoFromApi(o), resumoFinanceiro: o.resumoFinanceiro };
      return [esc(mapped.codigo), esc(osDisplayDate(mapped)), esc(mapped.clienteNome), esc(mapped.titulo), pill(mapped.status), btn('→', 'detalhes', mapped.id, 'round-action')];
    });
    return `<div class="dashboard"><h1>Olá, ${esc(currentName())}</h1><p class="muted">Acompanhe as ordens de serviço e os atendimentos da equipe.</p><div class="dash-stats">${stats.map(([s, t, c, n]) => `<section class="panel stat-card ${c}"><div class="row"><h3>${t}</h3>${pill(s)}</div><div class="stat">${String(n || 0).padStart(2, '0')}</div><button class="text-button" onclick="sessionStorage.setItem('os-status-filter','${s}');go('os')">Ver Ordens →</button></section>`).join('')}</div><h2>Ações Rápidas</h2><div class="grid two quick">${[['funcionarios', 'Funcionário'], ['clientes', 'Cliente']].filter(([p]) => p !== 'funcionarios' || isAdmin()).map(([p, t]) => `<button class="panel quick-card" onclick="go('${p}-novo')"><span class="round-icon">${icon('users','lg')}</span><span><b>Cadastrar ${t}</b><small>Adicionar um novo ${t.toLowerCase()} ao sistema</small></span><span class="arrow">›</span></button>`).join('')}</div><div class="row"><h2>Ordens de Serviço Abertas e em Andamento</h2><button class="text-button" onclick="go('os')">Ver Todas →</button></div><section class="panel dash-table">${table(['OS', 'DATA/HORA', 'CLIENTE', 'SERVIÇO', 'STATUS', 'AÇÃO'], ultimas)}</section></div>`;
  };

  function eventosView() {
    return `${panel(`<h2>Histórico de eventos do sistema</h2><form class="client-filter" onsubmit="event.preventDefault();apiEventsPage(0)"><div class="filter-fields">${field('event-type', 'Tipo de evento')}${field('event-from', 'De (DD/MM/AAAA)', '', false, 'date')}${field('event-to', 'Até (DD/MM/AAAA)', '', false, 'date')}</div><button class="primary">Filtrar</button></form>`)}${panel(`<div id="event-results"></div>`)}`;
  }

  global.apiEventsPage = async function apiEventsPage(delta) {
    const seq = ++I.listSeq.eventos;
    if (delta === 0) I.eventsPage = 1; else I.eventsPage = Math.max(1, I.eventsPage + delta);
    const params = {
      tipoEvento: $('#event-type')?.value.trim() || '',
      de: $('#event-from')?.value.trim() || '',
      ate: $('#event-to')?.value.trim() || '',
      pagina: I.eventsPage, porPagina: 10,
    };
    try {
      const { data } = await Api.request('GET', `/eventos${Api.query(params)}`);
      if (seq !== I.listSeq.eventos) return;
      db.eventos = data.itens.map(A.eventoFromApi);
      const rows = data.itens.map((e) => [esc(formatDateTime(e.dataHora)), esc(e.autor?.nome || 'Não identificado'), esc(e.tipoEvento), esc(e.descricao)]);
      const alvo = $('#event-results');
      if (alvo) alvo.innerHTML = table(['Data/Hora', 'Usuário', 'Tipo', 'Descrição'], rows)
        + paginacao('eventos', data.total, data.pagina, data.porPagina, data.totalPaginas, 'apiEventsPage');
    } catch (error) { mostrarErroApi(error); }
  };

  // ---------- Adaptações de formulários ----------
  global.employeeForm = function employeeForm(r = {}) {
    const criando = !id;
    const f = (k, l, req = false, t = 'text', opts = []) => field(k, l, r[k] || '', req, t, opts);
    return `<div class="client-module client-form employee-form"><form novalidate onsubmit="saveEmployee(event)">${panel(clientTitle('users', 'Dados do Funcionário', criando ? 'Preencha as informações para cadastrar o funcionário e a conta de acesso.' : 'Atualize as informações do funcionário cadastrado.'))}${panel(clientTitle('user', 'Dados Pessoais / Acesso', 'Informe os dados principais do funcionário.') + grid(f('cargo', 'Cargo', true, 'select', Object.keys(employeeRoles)) + f('nome', 'Nome Completo / Razão Social', true) + f('doc', 'CPF / CNPJ', true) + `<div class="field"><label for="employee-level">Nível de Acesso</label><input id="employee-level" readonly value="${esc(r.cargo ? employeeLevel(r) : '')}"></div>` + (criando ? f('login', 'E-mail de acesso', true, 'email') + f('senha', 'Senha inicial', true, 'password') : `<div class="field"><label for="login">Login</label><input id="login" readonly value="${esc(r.login || '')}"></div>`) + f('nascimento', 'Data de Nascimento', false, 'date')) + `<p class="employee-note">${criando ? 'A conta nascerá com troca de senha obrigatória no primeiro acesso.' : 'Login e senha não são alterados por este formulário.'}</p>`)}${panel(clientTitle('phone', 'Contato', 'Informe os dados de contato.') + grid(f('telefone', 'Telefone principal', false, 'tel') + f('telefone2', 'Telefone adicional', false, 'tel') + f('email', 'E-mail', false, 'email')))}${panel(clientTitle('pin', 'Endereço', 'Informe o endereço completo.') + `<div class="grid four">${f('cep', 'CEP', true)}${f('logradouro', 'Logradouro', true)}${f('numero', 'Número', true)}${f('complemento', 'Complemento')}</div>` + grid(f('bairro', 'Bairro', true) + f('cidade', 'Cidade', true) + f('uf', 'Estado', true, 'select', ufList)))}<div class="actions"><button type="button" onclick="go('funcionarios')">Cancelar/Voltar</button><button class="primary">${criando ? 'Salvar Cadastro' : 'Salvar Alterações'}</button></div></form></div>`;
  };

  // ---------- Handlers de cadastros ----------
  global.saveClient = async function saveClient(e) {
    e.preventDefault();
    const form = e.target;
    if (!validate(form)) return;
    const v = Object.fromEntries(new FormData(form));
    if (!validDoc(A.digits(v.doc), v.tipo === 'Pessoa Jurídica')) {
      fieldError(form.elements.doc, 'CPF/CNPJ inválido.'); return;
    }
    await executar(form, async () => {
      const payload = A.clientePayload(v);
      let resultado;
      if (page === 'clientes-editar' && id) {
        resultado = await Api.request('PUT', `/clientes/${id}`, { body: payload, etagKey: Api.etagKey('clientes', id) });
      } else {
        resultado = await executarCriacaoIdempotente(form, 'cliente-criar', (idempotencyKey) => (
          Api.request('POST', '/clientes', { body: payload, idempotencyKey })
        ));
        Api.setEtag('clientes', resultado.data.id, resultado.etag);
      }
      toast('Cadastro de cliente salvo com sucesso!');
      go('clientes-perfil', resultado.data.id);
    });
  };

  global.saveEmployee = async function saveEmployee(e) {
    e.preventDefault();
    if (!isAdmin()) { toast('Acesso restrito ao administrador.'); return; }
    const form = e.target;
    if (!validate(form)) return;
    const v = Object.fromEntries(new FormData(form));
    const doc = A.digits(v.doc);
    if (!validDoc(doc, doc.length === 14)) { fieldError(form.elements.doc, 'CPF/CNPJ inválido.'); return; }
    await executar(form, async () => {
      if (page === 'funcionarios-editar' && id) {
        const payload = A.funcionarioPayload(v, { criacao: false });
        await Api.request('PUT', `/funcionarios/${id}`, { body: payload, etagKey: Api.etagKey('funcionarios', id) });
        toast('Cadastro de funcionário salvo com sucesso!');
        go('funcionarios-perfil', id);
      } else {
        const payload = A.funcionarioPayload(v, { criacao: true });
        const resultado = await executarCriacaoIdempotente(form, 'funcionario-criar', (idempotencyKey) => (
          Api.request('POST', '/funcionarios', { body: payload, idempotencyKey })
        ));
        Api.setEtag('funcionarios', resultado.data.id, resultado.etag);
        toast('Funcionário e conta criados. Troca de senha obrigatória no primeiro acesso.');
        go('funcionarios-perfil', resultado.data.id);
      }
    });
  };

  global.submitForm = async function submitForm(e, action) {
    e.preventDefault();
    const form = e.target;
    if (action === 'recuperacao') {
      const erro = document.querySelector('.auth-error');
      if (erro) erro.textContent = 'A recuperação autônoma está desativada. Procure o Administrador para receber uma senha temporária. A troca será obrigatória no próximo acesso.';
      return;
    }
    if (action !== 'login') return;
    if (!validate(form)) return;
    const v = Object.fromEntries(new FormData(form));
    const erro = document.querySelector('.auth-error');
    if (erro) erro.textContent = '';
    const botao = form.querySelector('button.primary');
    if (botao) botao.disabled = true;
    try {
      const sessao = await Api.login(v.email, v.senha);
      if (sessao.usuario.exigirTrocaSenha) go('troca-senha');
      else go('home');
    } catch (error) {
      if (erro) erro.textContent = error.status === 401 ? 'O e-mail ou a senha informados estão incorretos.' : error.mensagem;
    } finally { if (botao) botao.disabled = false; }
  };

  // ---------- Cliente/OS handlers ----------
  global.saveOS = async function saveOS(e) {
    e.preventDefault();
    const form = e.target;
    if (!validate(form)) return;
    const v = Object.fromEntries(new FormData(form));
    await executar(form, async () => {
      const criando = page === 'abrir';
      const payload = A.osPayload(v, { criacao: criando });
      const resultado = criando
        ? await executarCriacaoIdempotente(form, 'os-criar', (idempotencyKey) => (
          Api.request('POST', '/ordens-servico', { body: payload, idempotencyKey })
        ))
        : await Api.request('PUT', `/ordens-servico/${id}/dados-iniciais`, {
          body: payload, etagKey: Api.etagKey('os', id),
        });
      Api.setEtag('os', resultado.data.id, resultado.etag);
      toast('Ordem de serviço salva.');
      irDetalhes(resultado.data.id);
    });
  };

  global.saveDiagnosis = async function saveDiagnosis(e) {
    e.preventDefault();
    const form = e.target;
    if (!validate(form)) return;
    const v = Object.fromEntries(new FormData(form));
    await executar(form, async () => {
      await Api.request('PUT', `/ordens-servico/${id}/diagnostico`, {
        body: A.diagnosticoPayload(v), etagKey: Api.etagKey('os', id),
      });
      toast('Diagnóstico salvo.');
      irDetalhes(id);
    });
  };

  global.saveBudget = async function saveBudget(e) {
    e.preventDefault();
    const r = db.os.find((o) => o.id == id);
    if (!r) return;
    const itens = budgetRead();
    if (!itens.length || !itens.every(budgetItemValid) || !Number.isSafeInteger(budgetSum(itens))) {
      markBudgetItems();
      const erro = $('#budget-error'); if (erro) erro.textContent = 'Inclua pelo menos um item válido.';
      return;
    }
    const form = $('#budget-form');
    await executar(form, async () => {
      const payload = A.orcamentoPayload({ observacoes: $('#budget-obs')?.value || '' }, itens);
      await Api.request('PUT', `/ordens-servico/${id}/orcamento`, {
        body: payload, etagKey: Api.etagKey('os', id),
      });
      toast('Orçamento salvo.');
      irDetalhes(id);
    });
  };

  global.saveBudgetDecision = async function saveBudgetDecision(e) {
    e.preventDefault();
    const form = $('#budget-decision');
    const choice = $('#budget-choice')?.value;
    const reason = ($('#budget-reason')?.value || '').trim();
    if (!['Aprovado', 'Reprovado'].includes(choice)) return;
    if (choice === 'Reprovado' && (!reason || reason.length > 1000)) {
      fieldError($('#budget-reason'), 'Informe o motivo da reprovação (até 1.000 caracteres).'); return;
    }
    await executar(form, async () => {
      const body = { decisao: choice, ...(choice === 'Reprovado' ? { motivoReprovacao: reason } : {}) };
      await Api.request('POST', `/ordens-servico/${id}/orcamento/decisao`, {
        body, etagKey: Api.etagKey('os', id),
      });
      toast('Decisão do orçamento registrada.');
      irDetalhes(id);
    });
  };

  function dadosFinalizacaoRascunho(r, draft) {
    const a = finalApproved(r);
    const items = a ? budgetRead() : [];
    const d = {
      estado: draft ? 'Rascunho' : 'Concluída',
      resultado: a ? 'Reparo executado' : 'Sem reparo',
      itens: items,
      solucao: a ? ($('#final-solution')?.value || '').trim() : '',
      consideracoes: ($('#final-notes')?.value || '').trim(),
      justificativa: ($('#final-reason')?.value || '').trim(),
      autorizado: Boolean($('#final-authorized')?.checked),
    };
    const original = budgetSum(r.orcamento.itens);
    const erro = finalValidate(d, a, original, draft);
    return { d, a, erro, original };
  }

  async function persistirRascunho(r, d) {
    const payload = A.finalizacaoPayload({
      solucao: d.solucao, consideracoes: d.consideracoes, justificativa: d.justificativa,
    }, d.itens);
    const resultado = await Api.request('PUT', `/ordens-servico/${r.id}/finalizacao/rascunho`, {
      body: payload, etagKey: Api.etagKey('os', r.id),
    });
    return resultado.data;
  }

  global.saveFinal = async function saveFinal(e, draft) {
    e.preventDefault();
    const r = db.os.find((o) => o.id == id);
    if (!r) return;
    const form = $('#final-form');
    const { d, a, erro, original } = dadosFinalizacaoRascunho(r, draft);
    if (erro) {
      markBudgetItems();
      if (a && !draft && !d.solucao) fieldError($('#final-solution'), 'Informe a solução efetivamente aplicada.');
      if (!a && !draft && !d.consideracoes) fieldError($('#final-notes'), 'Informe as considerações finais.');
      if (a && d.itens && budgetSum(d.itens) > original && (!d.justificativa || !d.autorizado)) {
        fieldError($('#final-reason'), 'Justifique o acréscimo e confirme a autorização do cliente.');
      }
      const alvo = $('#final-error'); if (alvo) alvo.textContent = erro;
      return;
    }
    if (!draft) {
      const confirmado = await global.SystemOSModal.confirm({
        id: 'finalizar-os-confirm-modal',
        title: 'Finalizar Ordem de Serviço',
        message: 'Finalizar definitivamente esta OS? Não será possível editar após o encerramento.',
        confirmLabel: 'Finalizar OS',
        cancelLabel: 'Cancelar',
      });
      if (!confirmado) return;
    }
    await executar(form, async () => {
      let finalizacao = await persistirRascunho(r, d);
      if (draft) {
        toast('Rascunho salvo.');
        irDetalhes(r.id);
        return;
      }
      const extra = a && budgetSum(d.itens) > original;
      if (extra && !finalizacao.autorizacaoAdicional) {
        const auth = await Api.request('POST', `/ordens-servico/${r.id}/finalizacao/autorizacao`, {
          body: { confirmada: true }, etagKey: Api.etagKey('os', r.id),
        });
        finalizacao = auth.data;
      }
      await Api.request('POST', `/ordens-servico/${r.id}/finalizacao/concluir`, {
        body: {}, etagKey: Api.etagKey('os', r.id),
      });
      toast('Ordem de serviço finalizada.');
      irDetalhes(r.id);
    });
  };

  global.apiAutorizarAcrescimo = async function apiAutorizarAcrescimo() {
    const r = db.os.find((o) => o.id == id);
    if (!r) return;
    const form = $('#final-form');
    const { d, erro } = dadosFinalizacaoRascunho(r, true);
    if (erro) { const alvo = $('#final-error'); if (alvo) alvo.textContent = erro; return; }
    await executar(form, async () => {
      await persistirRascunho(r, d);
      await Api.request('POST', `/ordens-servico/${r.id}/finalizacao/autorizacao`, {
        body: { confirmada: true }, etagKey: Api.etagKey('os', r.id),
      });
      toast('Acréscimo autorizado.');
      irDetalhes(r.id);
    });
  };

  // ---------- Ações administrativas ----------
  let modalAtual = null;

  function abrirModal(opcoes) {
    const Modal = global.SystemOSModal;
    if (!Modal) return null;
    const config = typeof opcoes === 'string' ? { content: opcoes } : (opcoes || {});
    let ctrl = null;
    ctrl = Modal.open({
      id: 'api-modal',
      ...config,
      onClose: (valor) => {
        if (modalAtual === ctrl) modalAtual = null;
        if (typeof config.onClose === 'function') config.onClose(valor);
      },
    });
    modalAtual = ctrl;
    return ctrl;
  }
  window.apiFecharModal = () => {
    if (modalAtual) { modalAtual.close(); return; }
    document.getElementById('api-modal')?.remove?.();
  };

  global.apiToggleCliente = async function apiToggleCliente(clienteId) {
    const r = db.clientes.find((c) => c.id == clienteId);
    if (!r) return;
    const novo = r.status === 'Ativo' ? 'Inativo' : 'Ativo';
    try {
      await Api.request('PATCH', `/clientes/${clienteId}/situacao`, {
        body: { status: novo }, etagKey: Api.etagKey('clientes', clienteId),
      });
      toast(`Cliente ${novo.toLowerCase()}.`);
      apiRefresh();
    } catch (error) {
      if (error?.status === 409) {
        document.querySelectorAll(`button[onclick="apiToggleCliente(${clienteId})"]`).forEach((botao) => {
          botao.disabled = true;
          botao.title = error.mensagem || 'Não é possível alterar a situação deste cliente.';
          botao.setAttribute('aria-disabled', 'true');
        });
      }
      mostrarErroApi(error);
    }
  };

  global.apiToggleFuncionario = async function apiToggleFuncionario(funcionarioId) {
    if (!isAdmin()) { toast('Acesso restrito ao administrador.'); return; }
    const r = db.funcionarios.find((f) => f.id == funcionarioId);
    if (!r) return;
    const novo = r.status === 'Ativo' ? 'Inativo' : 'Ativo';
    try {
      await Api.request('PATCH', `/funcionarios/${funcionarioId}/situacao`, {
        body: { status: novo }, etagKey: Api.etagKey('funcionarios', funcionarioId),
      });
      toast(`Funcionário ${novo.toLowerCase()}.`);
      apiRefresh();
    } catch (error) {
      if (error?.status === 409) {
        document.querySelectorAll(`button[onclick="apiToggleFuncionario(${funcionarioId})"]`).forEach((botao) => {
          botao.disabled = true;
          botao.title = error.mensagem || 'Não é possível alterar a situação deste funcionário.';
          botao.setAttribute('aria-disabled', 'true');
        });
      }
      mostrarErroApi(error);
      if (error?.status === 409 && error.motivo === 'FUNCIONARIO_COM_ORDENS_NAO_CONCLUIDAS' && novo === 'Inativo') {
        try {
          const hist = await Api.request('GET', `/funcionarios/${funcionarioId}/historico-os?porPagina=100`);
          const itens = (hist.data.itens || [])
            .map((item) => item.ordem)
            .filter((o) => o.status !== 'Finalizada' && !o.arquivada)
            .map((o) => ({ id: o.id, codigo: o.codigo, titulo: o.titulo, status: o.status }));
          if (itens.length) await abrirPendentes({ total: itens.length, itens }, funcionarioId);
        } catch { /* o toast do erro já informa o bloqueio */ }
      }
    }
  };

  async function abrirPendentes(pendentes, excluirId = null) {
    let ativos = [];
    try {
      const resposta = await Api.request('GET', '/funcionarios?status=Ativo&porPagina=100');
      ativos = resposta.data.itens.filter((f) => Number(f.id) !== Number(excluirId));
    } catch { /* lista vazia */ }
    const conteudo = pendentes.itens?.length
      ? `<p>Existem ${pendentes.total} OS não concluídas sob responsabilidade deste funcionário. Escolha outro funcionário ativo para transferir antes de inativar.</p>`
        + pendentes.itens.map((o) => `<div class="field" style="border-top:1px solid #e5e7eb;padding-top:10px"><strong>${esc(o.codigo)} — ${esc(o.titulo)}</strong><label for="reassign-${o.id}">Novo responsável</label><select id="reassign-${o.id}"><option value="">Selecione</option>${ativos.map((f) => `<option value="${f.id}">${esc(f.nome)}</option>`).join('')}</select><div class="actions"><button type="button" class="primary" onclick="apiReatribuirOs(${o.id})">Transferir OS</button></div></div>`).join('')
        + '<div class="actions"><button type="button" onclick="apiFecharModal()">Fechar</button></div>'
      : '<p>Não há OS não concluídas pendentes de transferência.</p><div class="actions"><button type="button" onclick="apiFecharModal()">Fechar</button></div>';
    abrirModal({
      title: 'OS pendentes de transferência',
      content: conteudo,
      initialFocus: pendentes.itens?.length ? 'select' : 'button',
      closeOnEscape: () => ![...document.querySelectorAll('#api-modal select')].some((s) => s.value),
    });
  }

  global.apiReatribuirOs = async function apiReatribuirOs(osId) {
    const select = document.getElementById(`reassign-${osId}`);
    const responsavelId = Number(select?.value);
    if (!responsavelId) { toast('Selecione um funcionário ativo.'); return; }
    try {
      await Api.request('GET', `/ordens-servico/${osId}`, { etagKey: Api.etagKey('os', osId) });
      await Api.request('POST', `/ordens-servico/${osId}/responsavel`, {
        body: { responsavelId }, etagKey: Api.etagKey('os', osId),
      });
      toast('OS transferida.');
      select.closest('div.field')?.remove();
      apiRefresh();
    } catch (error) { mostrarErroApi(error); }
  };

  global.apiAbrirResetSenha = function apiAbrirResetSenha(funcionarioId) {
    if (!isAdmin()) { toast('Acesso restrito ao administrador.'); return; }
    abrirModal({
      title: 'Redefinir senha',
      content: `<p class="muted">Uma senha temporária será definida. Todas as sessões do funcionário serão revogadas e a troca será obrigatória no próximo acesso.</p><form id="reset-password-form" novalidate onsubmit="apiSubmitResetSenha(event,${funcionarioId})">${field('reset-new', 'Nova senha temporária', '', true, 'password')}${field('reset-confirm', 'Confirme a senha', '', true, 'password')}<p class="budget-error" id="reset-error" role="alert"></p><div class="actions"><button type="button" onclick="apiFecharModal()">Cancelar</button><button class="primary">Redefinir senha</button></div></form>`,
      initialFocus: '#reset-new',
      closeOnEscape: () => !($('#reset-new')?.value || $('#reset-confirm')?.value),
    });
  };

  global.apiSubmitResetSenha = async function apiSubmitResetSenha(e, funcionarioId) {
    e.preventDefault();
    const form = e.target;
    const nova = $('#reset-new').value;
    const confirmacao = $('#reset-confirm').value;
    const erro = $('#reset-error');
    erro.textContent = '';
    if ([...nova].length < 12 || [...nova].length > 128) {
      fieldError($('#reset-new'), 'A senha deve ter entre 12 e 128 caracteres.'); return;
    }
    if (nova !== confirmacao) { fieldError($('#reset-confirm'), 'As senhas não coincidem.'); return; }
    await executar(form, async () => {
      await Api.request('POST', `/funcionarios/${funcionarioId}/senha`, {
        body: { senhaNova: nova }, etagKey: Api.etagKey('funcionarios', funcionarioId),
      });
      window.apiFecharModal();
      toast('Senha redefinida. O funcionário deverá trocá-la no próximo acesso.');
    });
  };

  global.apiArquivarOs = function apiArquivarOs() {
    if (!isAdmin()) { toast('Acesso restrito ao administrador.'); return; }
    const r = db.os.find((o) => o.id == id);
    if (!r) { toast('Ordem de serviço não encontrada.'); return; }
    if (r.arquivada) { toast(MENSAGEM_MOTIVO.JA_ARQUIVADA); return; }
    if (r.status !== 'Finalizada') { toast(MENSAGEM_MOTIVO.OS_NAO_FINALIZADA); return; }
    const codigo = r.codigo || I.currentOs?.codigo || `#${r.id}`;
    I.arquivandoOs = false;
    abrirModal({
      title: 'Arquivar Ordem de Serviço',
      content: `<p>Confirma o arquivamento da OS <strong>${esc(codigo)}</strong>?</p>`
        + '<p class="muted">A OS permanecerá disponível no Histórico e não poderá ser desarquivada pela interface.</p>'
        + '<p class="budget-error" id="archive-error" role="alert"></p>'
        + '<div class="actions"><button type="button" id="archive-cancel-button" onclick="apiFecharModal()">Cancelar</button>'
        + `<button type="button" class="primary" id="archive-confirm-button" onclick="apiConfirmarArquivamento()">${icon('archive','md')} Arquivar OS</button></div>`,
      initialFocus: '#archive-cancel-button',
      closeOnEscape: () => !I.arquivandoOs,
      onClose: () => { I.arquivandoOs = false; },
    });
  };

  global.apiConfirmarArquivamento = async function apiConfirmarArquivamento() {
    if (!isAdmin()) { toast('Acesso restrito ao administrador.'); return; }
    if (I.arquivandoOs) return;
    const r = db.os.find((o) => o.id == id);
    const erro = document.getElementById('archive-error');
    if (!r) { if (erro) erro.textContent = 'Ordem de serviço não encontrada.'; return; }
    if (r.arquivada) { if (erro) erro.textContent = MENSAGEM_MOTIVO.JA_ARQUIVADA; return; }
    if (r.status !== 'Finalizada') { if (erro) erro.textContent = MENSAGEM_MOTIVO.OS_NAO_FINALIZADA; return; }
    I.arquivandoOs = true;
    const confirmar = document.getElementById('archive-confirm-button');
    const cancelar = document.getElementById('archive-cancel-button');
    if (erro) erro.textContent = '';
    if (confirmar) {
      confirmar.disabled = true;
      confirmar.setAttribute('aria-busy', 'true');
    }
    if (cancelar) cancelar.disabled = true;
    try {
      await Api.request('POST', `/ordens-servico/${id}/arquivamento`, {
        body: {}, etagKey: Api.etagKey('os', id),
      });
      await apiRefresh();
      window.apiFecharModal();
      toast('OS arquivada.');
    } catch (error) {
      if (error?.status === 401) {
        window.apiFecharModal();
        mostrarErroApi(error);
        return;
      }
      const mensagem = error?.status === 409
        ? (MENSAGEM_MOTIVO[error.motivo] || error.mensagem || 'Não foi possível arquivar a OS.')
        : (error?.mensagem || 'Não foi possível arquivar a OS.');
      if (erro) erro.textContent = mensagem;
      else toast(mensagem);
    } finally {
      I.arquivandoOs = false;
      if (confirmar) {
        confirmar.disabled = false;
        confirmar.removeAttribute?.('aria-busy');
      }
      if (cancelar) cancelar.disabled = false;
    }
  };

  // ---------- Troca obrigatória de senha ----------
  function telaTrocaSenha() {
    page = 'troca-senha';
    app.innerHTML = `<div class="auth"><div class="auth-right"><div class="auth-card"><h1>Alteração obrigatória de senha</h1><p class="muted auth-subtitle">Defina uma nova senha de 12 a 128 caracteres antes de continuar.</p><form novalidate onsubmit="apiSubmitTrocaSenha(event)">${field('troca-atual', 'Senha atual', '', true, 'password')}${field('troca-nova', 'Nova senha', '', true, 'password')}${field('troca-confirmar', 'Confirme a nova senha', '', true, 'password')}<p class="auth-error" id="troca-error" role="alert"></p><div class="actions"><button type="button" onclick="apiLogout()">Sair</button><button class="primary">Alterar senha</button></div></form></div></div></div>`;
  }

  global.apiSubmitTrocaSenha = async function apiSubmitTrocaSenha(e) {
    e.preventDefault();
    const atual = $('#troca-atual').value;
    const nova = $('#troca-nova').value;
    const confirmar = $('#troca-confirmar').value;
    const erro = $('#troca-error'); erro.textContent = '';
    if ([...nova].length < 12 || [...nova].length > 128) { erro.textContent = 'A nova senha deve ter entre 12 e 128 caracteres.'; return; }
    if (nova === atual) { erro.textContent = 'A nova senha deve ser diferente da atual.'; return; }
    if (nova !== confirmar) { erro.textContent = 'A confirmação não coincide com a nova senha.'; return; }
    const form = e.target;
    const botao = form.querySelector('button.primary');
    if (botao) botao.disabled = true;
    try {
      await Api.trocarSenha(atual, nova);
      toast('Senha alterada.');
      go('home');
    } catch (error) {
      if (error.status === 422) erro.textContent = error.campos?.[0]?.mensagem || error.mensagem;
      else if (error.status === 401) erro.textContent = 'A senha atual está incorreta.';
      else erro.textContent = error.mensagem;
    } finally { if (botao) botao.disabled = false; }
  };

  global.apiLogout = async function apiLogout() {
    try { await Api.logout(); } catch { /* sessão já inválida */ }
    location.hash = 'login';
    apiRefresh();
  };

  // ---------- Autores / financeiro do servidor ----------
  global.historyOSAmount = function historyOSAmount(o) {
    if (o?.resumoFinanceiro) return { amount: o.resumoFinanceiro.valorCentavos, label: o.resumoFinanceiro.rotulo };
    return { amount: null, label: 'Valor indisponível' };
  };
  const budgetDetailsLegacy = global.budgetDetails;
  if (typeof budgetDetailsLegacy === 'function') {
    global.budgetDetails = function budgetDetails(r) {
      let html = budgetDetailsLegacy(r);
      if (r?.resumoFinanceiro) {
        const resumo = `<div class="os-info"><small>Resumo financeiro</small><p>${esc(r.resumoFinanceiro.rotulo)}${r.resumoFinanceiro.valorCentavos === null ? '' : ' — ' + budgetMoney(r.resumoFinanceiro.valorCentavos)}</p></div>`;
        if (html.includes('<div class="actions">')) html = html.replace('<div class="actions">', `${resumo}<div class="actions">`);
        else html += resumo;
      }
      return html;
    };
  }

  // ---------- Pós-render ----------
  function ajustarPerfis() {
    const atualizarRotulo = (botaoAlvo, texto, icone) => {
      botaoAlvo.innerHTML = `${icon(icone, 'md')} ${texto}`;
    };
    document.querySelectorAll('button.danger').forEach((botao) => {
      const onclick = botao.getAttribute('onclick') || '';
      const mClient = /removeRecord\('clientes',\s*(\d+)\)/.exec(onclick);
      const mEmp = /removeRecord\('funcionarios',\s*(\d+)\)/.exec(onclick);
      if (mClient) {
        const r = db.clientes.find((c) => c.id == mClient[1]);
        atualizarRotulo(botao, r?.status === 'Ativo' ? 'Inativar Cliente' : 'Reativar Cliente', r?.status === 'Ativo' ? 'user-x' : 'user-check');
        botao.setAttribute('onclick', `apiToggleCliente(${mClient[1]})`);
      }
      if (mEmp) {
        const r = db.funcionarios.find((f) => f.id == mEmp[1]);
        const proprio = Number(mEmp[1]) === Number(currentEmployeeId());
        atualizarRotulo(botao, r?.status === 'Ativo' ? 'Inativar Funcionário' : 'Reativar Funcionário', r?.status === 'Ativo' ? 'user-x' : 'user-check');
        botao.setAttribute('onclick', `apiToggleFuncionario(${mEmp[1]})`);
        if (proprio && r?.status === 'Ativo') {
          botao.disabled = true;
          botao.title = 'Você não pode desativar o seu próprio usuário.';
          botao.setAttribute('aria-disabled', 'true');
        }
      }
    });
    if (page === 'funcionarios-perfil' && isAdmin()) {
      const r = db.funcionarios.find((f) => f.id == id);
      const box = document.querySelector('.employee-module .client-profile-actions > div');
      if (r && box && !box.querySelector('.reset-password-button')) {
        box.insertAdjacentHTML('afterbegin', `<button type="button" class="reset-password-button" onclick="apiAbrirResetSenha(${r.id})">${icon('lock','md')} Redefinir Senha</button> `);
      }
    }
  }

  function ajustarDetalhes(r) {
    if (!r) return;
    document.getElementById('secao')?.closest('.field')?.remove();
    if (r.eventos?.length) {
      const root = document.querySelector('.ux-details');
      if (root) {
        root.insertAdjacentHTML('beforeend', uxSection('Eventos recentes',
          table(['Data/Hora', 'Usuário', 'Descrição'], r.eventos.map((e) => [esc(formatDateTime(e.dataHora)), esc(e.autor?.nome || 'Não identificado'), esc(e.descricao)])),
          false, false));
      }
    }
    if (r.permissoes?.arquivar) {
      const toolbar = document.querySelector('.ux-toolbar .os-list-actions');
      if (toolbar && !toolbar.querySelector('.archive-os-button')) {
        toolbar.insertAdjacentHTML('beforeend', `<button type="button" class="archive-os-button" onclick="apiArquivarOs()">${icon('archive','md')} Arquivar OS</button>`);
      }
    }
  }

  function ajustarFinalizacao(r) {
    if (!r || page !== 'finalizacao' || r.orcamento?.status !== 'Aprovado') return;
    const actions = document.querySelector('#final-form .actions');
    if (actions && !actions.querySelector('.authorize-extra-button')) {
      const botao = document.createElement('button');
      botao.type = 'button';
      botao.className = 'authorize-extra-button';
      botao.textContent = 'Autorizar acréscimo';
      botao.addEventListener('click', () => global.apiAutorizarAcrescimo());
      actions.insertBefore(botao, actions.querySelector('.primary'));
    }
  }

  function renderCarga() {
    app.innerHTML = shell('Carregando', `${panel('<p class="muted">Carregando dados do servidor...</p>')}`);
  }

  async function carregarCliente(pathPage, clienteId) {
    const { data } = await Api.request('GET', `/clientes/${clienteId}`, {
      etagKey: Api.etagKey('clientes', clienteId),
    });
    const mapped = A.clienteFromApi(data);
    upsert('clientes', mapped);
    if (pathPage === 'clientes-perfil') {
      const hist = await Api.request('GET', `/clientes/${clienteId}/historico-os?porPagina=100`);
      db.os = hist.data.itens.map((item) => ({
        ...A.osResumoFromApi(item.ordem), resumoFinanceiro: item.resumoFinanceiro,
      }));
    }
    return mapped;
  }

  async function carregarFuncionario(pathPage, funcionarioId) {
    const { data } = await Api.request('GET', `/funcionarios/${funcionarioId}`, {
      etagKey: Api.etagKey('funcionarios', funcionarioId),
    });
    const mapped = A.funcionarioFromApi(data);
    upsert('funcionarios', mapped);
    if (pathPage === 'funcionarios-perfil') {
      const hist = await Api.request('GET', `/funcionarios/${funcionarioId}/historico-os?porPagina=100`);
      db.os = hist.data.itens.map((item) => ({
        ...A.osResumoFromApi(item.ordem), resumoFinanceiro: item.resumoFinanceiro,
      }));
    }
    return mapped;
  }

  async function carregarOs(osId) {
    const { data } = await Api.request('GET', `/ordens-servico/${osId}`, {
      etagKey: Api.etagKey('os', osId),
    });
    I.currentOs = data;
    const mapped = A.osDetalheFromApi(data);
    db.os = [mapped];
    try {
      const [cliente, funcionario] = await Promise.all([
        Api.request('GET', `/clientes/${data.cliente.id}`),
        Api.request('GET', `/funcionarios/${data.responsavel.id}`),
      ]);
      db.clientes = [A.clienteFromApi(cliente.data)];
      db.funcionarios = [A.funcionarioFromApi(funcionario.data)];
    } catch { /* dados resumidos já estão no agregado */ }
    return mapped;
  }

  async function carregarOpcoesOs() {
    const [clientes, funcionarios] = await Promise.all([
      Api.request('GET', '/clientes?status=Ativo&porPagina=100'),
      Api.request('GET', '/funcionarios?status=Ativo&porPagina=100'),
    ]);
    db.clientes = clientes.data.itens.map(A.clienteFromApi);
    db.funcionarios = funcionarios.data.itens.map(A.funcionarioFromApi);
  }

  async function render(seq) {
    if (seq === undefined) seq = ++I.seq;
    else if (seq < I.seq) return;
    else I.seq = seq;
    let [rota, idRota] = location.hash.slice(1).split('/');
    rota = rota || 'login';
    page = rota;
    id = idRota || '';

    if (Api.exigirTrocaSenha) {
      if (!Api.usuario) { location.hash = 'login'; return; }
      telaTrocaSenha();
      return;
    }
    if (page === 'troca-senha') {
      if (!Api.usuario) { location.hash = 'login'; return; }
      telaTrocaSenha();
      return;
    }
    if (page === 'login' || page === 'recuperacao') {
      if (page === 'login' && Api.usuario) {
        try { await Api.logout(); } catch { /* já encerrada */ }
      }
      app.innerHTML = authView(page === 'recuperacao');
      if (page === 'recuperacao') {
        const sub = document.querySelector('.auth-subtitle');
        if (sub) sub.textContent = 'A recuperação autônoma está desativada. Procure o Administrador para receber uma senha temporária. A troca será obrigatória no próximo acesso.';
        const botao = document.querySelector('.auth-card form button.primary');
        if (botao) { botao.disabled = true; botao.textContent = 'Envio desativado — procure o Administrador'; }
      }
      return;
    }
    if (!isAuthenticated()) { location.hash = 'login'; return; }
    if (page.startsWith('funcionarios-') && page !== 'funcionarios-perfil' && !isAdmin()) {
      toast('Acesso restrito ao administrador.'); go('funcionarios'); return;
    }

    try {
      renderCarga();
      let titulo = 'Eventos do Sistema';
      let corpo = '';
      let osAtual = null;

      if (page === 'home') {
        titulo = 'Visão Geral';
        const { data } = await Api.request('GET', '/painel/resumo');
        if (seq !== I.seq) return;
        db.painel = data;
        corpo = global.dashboard();
      } else if (page === 'clientes') {
        titulo = 'Clientes'; corpo = global.clientList();
      } else if (page === 'funcionarios') {
        titulo = 'Funcionários'; corpo = global.employeeList();
      } else if (page === 'os') {
        titulo = 'Ordens de Serviço'; corpo = osList();
      } else if (page === 'clientes-novo') {
        titulo = 'Cadastrar Cliente'; corpo = clientForm();
      } else if (page === 'clientes-editar' || page === 'clientes-perfil') {
        const cliente = await carregarCliente(page, id);
        if (seq !== I.seq) return;
        titulo = page === 'clientes-perfil' ? 'Perfil do Cliente' : 'Editar Dados do Cliente';
        corpo = page === 'clientes-perfil' ? clientProfile(cliente) : clientForm(cliente);
      } else if (page === 'funcionarios-novo') {
        titulo = 'Cadastrar Funcionário'; corpo = global.employeeForm();
      } else if (page === 'funcionarios-editar' || page === 'funcionarios-perfil') {
        const func = await carregarFuncionario(page, id);
        if (seq !== I.seq) return;
        titulo = page === 'funcionarios-perfil' ? 'Perfil do Funcionário' : 'Editar Dados do Funcionário';
        corpo = page === 'funcionarios-perfil' ? employeeProfile(func) : global.employeeForm(func);
      } else if (page === 'abrir') {
        await carregarOpcoesOs();
        if (seq !== I.seq) return;
        titulo = 'Abrir Ordem de Serviço'; corpo = osForm();
      } else if (['detalhes', 'editar', 'diagnostico', 'orcamento', 'finalizacao'].includes(page)) {
        osAtual = await carregarOs(id);
        if (seq !== I.seq) return;
        const perm = osAtual.permissoes || {};
        const bloqueado = (page === 'editar' && !perm.editarDados)
          || (page === 'diagnostico' && !perm.salvarDiagnostico)
          || (page === 'orcamento' && !perm.salvarOrcamento)
          || (page === 'finalizacao' && !perm.salvarFinalizacao);
        if (bloqueado) {
          toast('Operação indisponível na etapa ou permissão atual.');
          go('detalhes', id);
          return;
        }
        titulo = page === 'detalhes' ? 'Detalhamento da Ordem de Serviço'
          : page === 'editar' ? 'Editar Ordem de Serviço'
            : page === 'diagnostico' ? 'Diagnóstico da Ordem de Serviço'
              : page === 'orcamento' ? 'Orçamento da Ordem de Serviço' : 'Finalização da Ordem de Serviço';
        corpo = page === 'detalhes' ? osDetails(osAtual)
          : page === 'editar' ? osForm(osAtual)
            : page === 'diagnostico' ? diagnosisForm(osAtual)
              : page === 'orcamento' ? budgetForm(osAtual) : finalForm(osAtual);
      } else if (page === 'eventos') {
        titulo = 'Eventos do Sistema'; corpo = eventosView();
      } else {
        titulo = 'Eventos do Sistema';
        corpo = eventosView();
      }

      if (seq !== I.seq) return;
      app.innerHTML = shell(titulo, corpo);
      document.getElementById('secao')?.closest('.field')?.remove();

      if (page === 'clientes') await clientRows();
      else if (page === 'funcionarios') {
        await apiCarregarCargosFuncionario();
        await employeeRows();
      } else if (page === 'os') {
        await carregarOpcoesFiltro(); injetarFiltrosOs(); await osRows();
      } else if (page === 'eventos') {
        await apiEventsPage(0);
      } else if (['abrir', 'detalhes', 'editar', 'diagnostico', 'orcamento', 'finalizacao'].includes(page)) {
        if (page === 'abrir') initOSValidation();
        if (page === 'editar') initOSValidation();
        const r = db.os.find((o) => o.id == id);
        if (page === 'orcamento' && r) initBudget(r);
        if (page === 'finalizacao' && r) initFinal(r);
        if (page === 'detalhes' && r) ajustarDetalhes(r);
        if (page === 'finalizacao' && r) ajustarFinalizacao(r);
      }
      if (page === 'clientes-novo' || page === 'clientes-editar') initClientForm();
      if (page === 'funcionarios-novo' || page === 'funcionarios-editar') initEmployeeForm();
      if (page.includes('perfil')) ajustarPerfis();
    } catch (error) {
      if (seq !== I.seq) return;
      if (error.status === 401) { location.hash = 'login'; return; }
      if (error.status === 403 && error.codigo === 'TROCA_SENHA_OBRIGATORIA') { location.hash = 'troca-senha'; return; }
      app.innerHTML = shell('Não foi possível carregar', `${panel(`<p>${esc(error.mensagem || 'Falha ao carregar a tela.')}</p><div class="actions"><button onclick="location.reload()">Tentar novamente</button><button type="button" onclick="go('home')">Ir para o início</button></div>`)}`);
    }
  }

  function apiRefresh() {
    return render(++I.seq);
  }

  async function boot() {
    try {
      await Api.atual();
    } catch (error) {
      I.bootError = error;
    }
  }

  Api.on('unauthorized', () => {
    if (page !== 'login') { location.hash = 'login'; apiRefresh(); }
  });
  Api.on('must-change-password', () => {
    if (Api.usuario && page !== 'troca-senha') { location.hash = 'troca-senha'; apiRefresh(); }
  });
  Api.on('precondition-failed', () => {
    toast('Os dados foram alterados por outra sessão. Recarregue para ver a versão atual.');
    const Modal = global.SystemOSModal;
    if (!Modal) return;
    Modal.confirm({
      id: 'precondition-conflict-modal',
      title: 'Dados desatualizados',
      message: 'Os dados foram alterados por outra pessoa. Deseja recarregar a versão atualizada?',
      confirmLabel: 'Recarregar',
      cancelLabel: 'Continuar nesta tela',
    }).then((confirmado) => { if (confirmado) apiRefresh(); });
  });

  global.SystemOSIntegration = { boot, render, refresh: apiRefresh, state: I };
})(typeof window !== 'undefined' ? window : globalThis);
