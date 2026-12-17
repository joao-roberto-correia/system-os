/* Homologação E2E do Bloco 5 — navegador real (Chrome via puppeteer-core) contra o servidor local.
 * Uso: npm run e2e:bloco5
 * Opcional: SYSOS_HOMOLOG_EMAIL / SYSOS_HOMOLOG_SENHA (senão cria um Administrador temporário descartável).
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  BASE_URL, ROOT_DIR, abrirNavegador, criarBanco, criarExecutor, config,
  provisionarAdminTemporario, anexarLogsPagina, gerarCpf, gerarCnpj,
  esperar, esperarHash, esperarSelector, preencher, clicarBotao, clicar, texto, textoCorpo,
  aguardarToast, screenshot, fazerLogin, sessaoApi, criarDiretorioArtefatos, salvarJson,
} from './support.js';

const runId = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
const unico = String(Date.now()).slice(-8);
const exec = criarExecutor();
const artefatos = criarDiretorioArtefatos(runId);
const pool = await criarBanco();

const ctx = {
  adminInfo: {},
  clientePF: null,
  clientePJ: null,
  tecnico: null,
  senhas: {},
  os: {},
  endereco: {},
  dados: {},
};

function logArquivo(nome) {
  return path.join(artefatos, nome);
}

async function aguardarCondicao(fn, { timeout = 12000, intervalo = 100, descricao = 'condição' } = {}) {
  const prazo = Date.now() + timeout;
  let ultimo;
  while (Date.now() < prazo) {
    try {
      const resultado = await fn();
      if (resultado) return resultado;
      ultimo = resultado;
    } catch (erro) { ultimo = erro.message; }
    await new Promise((r) => setTimeout(r, intervalo));
  }
  throw new Error(`Timeout aguardando ${descricao}. Último: ${JSON.stringify(ultimo)}`);
}

async function novaPagina(context, nome) {
  const page = await context.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  anexarLogsPagina(page, exec, nome);
  return page;
}

async function nav(page, textoNav) {
  await clicarBotao(page, textoNav, { escopo: '#main-nav', exato: true });
}

async function clicarNaLinha(page, container, textoLinha, seletorAlvo) {
  await esperarSelector(page, `${container} tbody tr`);
  const handle = await page.evaluateHandle(({ container, textoLinha, seletorAlvo }) => {
    const linhas = [...document.querySelectorAll(`${container} tbody tr`)];
    const linha = linhas.find((tr) => (tr.textContent || '').includes(textoLinha));
    if (!linha) return null;
    return linha.querySelector(seletorAlvo);
  }, { container, textoLinha, seletorAlvo });
  const el = handle.asElement();
  if (!el) {
    await handle.dispose();
    throw new Error(`Linha "${textoLinha}" ou elemento "${seletorAlvo}" não encontrado em ${container}.`);
  }
  await el.click();
  await handle.dispose();
}

async function aguardarSemCarregando(page, condicaoTexto, args = []) {
  await esperar(page, (texto) => {
    const corpo = document.body?.textContent || '';
    if (corpo.includes('Carregando dados do servidor')) return false;
    if (!texto) return true;
    if (Array.isArray(texto)) return texto.every((t) => corpo.includes(t));
    return corpo.includes(texto);
  }, { args: [condicaoTexto], descricao: `tela sem carregamento contendo ${JSON.stringify(condicaoTexto)}` });
}

async function expandirSecoesDetalhe(page) {
  await page.evaluate(() => {
    document.querySelectorAll('.ux-details .ux-section').forEach((d) => { d.open = true; });
  });
}

async function respostaAcao(page, promessa, acao) {
  const [resposta] = await Promise.all([promessa, acao()]);
  const corpo = await resposta.json().catch(() => null);
  return { status: resposta.status(), corpo, headers: resposta.headers() };
}

async function criarDocUnico(tipo) {
  for (let i = 0; i < 50; i += 1) {
    const semente = String((Date.now() + i * 7919) % 1_000_000_000);
    if (tipo === 'CPF') {
      const cpf = gerarCpf(String(200000000 + Number(semente.slice(-8)) % 700000000));
      const [a] = await pool.query('SELECT 1 FROM cliente WHERE cpf = ?', [cpf]);
      const [b] = await pool.query('SELECT 1 FROM funcionario WHERE cpf = ?', [cpf]);
      if (!a.length && !b.length) return cpf;
    } else {
      const base = `9${String(Date.now() + i * 104729).slice(-11).padStart(11, '0')}`.slice(0, 12);
      const cnpj = gerarCnpj(base);
      const [a] = await pool.query('SELECT 1 FROM cliente WHERE cnpj = ?', [cnpj]);
      if (!a.length) return cnpj;
    }
  }
  throw new Error(`Não foi possível gerar ${tipo} único.`);
}

async function preencherEndereco(page, end) {
  await preencher(page, '#cep', end.cep);
  await preencher(page, '#logradouro', end.logradouro);
  await preencher(page, '#numero', end.numero);
  await preencher(page, '#complemento', end.complemento || '');
  await preencher(page, '#bairro', end.bairro);
  await preencher(page, '#cidade', end.cidade);
  await preencher(page, '#uf', end.uf);
}

async function preencherCliente(page, dados) {
  const pj = dados.tipo === 'Pessoa Jurídica';
  await preencher(page, '#tipo', dados.tipo);
  if (pj) {
    await preencher(page, '#fantasia', dados.fantasia);
    await preencher(page, '#inscricao', dados.inscricao || '');
    await preencher(page, '#municipal', dados.municipal || '');
  } else {
    await preencher(page, '#nascimento', dados.nascimento || '');
  }
  await preencher(page, '#nome', dados.nome);
  await preencher(page, '#doc', dados.doc);
  await preencher(page, '#telefone', dados.telefone);
  if (dados.email) await preencher(page, '#email', dados.email);
  if (dados.obs) await preencher(page, '#obs', dados.obs);
  await preencherEndereco(page, dados.endereco);
}

async function abrirPerfilCliente(page, nome) {
  await nav(page, 'Clientes');
  await esperarSelector(page, '#client-results tbody tr');
  await clicarNaLinha(page, '#client-results', nome, 'button.primary');
  await esperarHash(page, '#clientes-perfil/');
  await esperar(page, (nome) => {
    const h1 = document.querySelector('.profile-summary h1');
    return h1 && h1.textContent.includes(nome) && !document.body.innerText.includes('Carregando dados do servidor');
  }, { args: [nome], descricao: `perfil do cliente ${nome}` });
}

async function abrirPerfilFuncionario(page, nome) {
  await nav(page, 'Funcionários');
  await esperarSelector(page, '#employee-results tbody tr');
  await clicarNaLinha(page, '#employee-results', nome, 'button.primary');
  await esperarHash(page, '#funcionarios-perfil/');
  await esperar(page, (nome) => {
    const h1 = document.querySelector('.profile-summary h1');
    return h1 && h1.textContent.includes(nome) && !document.body.innerText.includes('Carregando dados do servidor');
  }, { args: [nome], descricao: `perfil do funcionário ${nome}` });
}

async function abrirNovaOs(page, dados) {
  await clicarBotao(page, 'Abrir OS', { escopo: '#main-nav' });
  await esperarHash(page, '#abrir');
  await esperarSelector(page, '#cliente');
  await preencher(page, '#cliente', String(dados.clienteId));
  await preencher(page, '#funcionario', String(dados.funcionarioId));
  await preencher(page, '#titulo', dados.titulo);
  await preencher(page, '#prioridade', dados.prioridade || 'Média');
  await preencher(page, '#tipo', dados.tipo || 'Notebook');
  await preencher(page, '#marca', dados.marca || 'Dell');
  await preencher(page, '#modelo', dados.modelo || 'Inspiron');
  await preencher(page, '#serie', dados.serie || `SN-${unico}`);
  await preencher(page, '#conservacao', dados.conservacao || 'Bom estado de conservação');
  await preencher(page, '#problema', dados.problema);
  await preencher(page, '#obs', dados.obs || 'OS criada na homologação E2E.');
  const espera = page.waitForResponse((r) => r.url().endsWith('/api/v1/ordens-servico') && r.request().method() === 'POST', { timeout: 15000 });
  await clicarBotao(page, 'Salvar OS', { escopo: '.os-module form', exato: true });
  const resposta = await espera;
  const corpo = await resposta.json().catch(() => null);
  if (resposta.status() !== 201) throw new Error(`Falha ao abrir OS: HTTP ${resposta.status()} ${JSON.stringify(corpo)}`);
  const osId = corpo.id;
  await esperarHash(page, `#detalhes/${osId}`);
  await esperarSelector(page, '.ux-details');
  await aguardarSemCarregando(page, [dados.titulo]);
  await expandirSecoesDetalhe(page);
  return corpo;
}

async function abrirContinuarOs(page, osId, rotaEsperada) {
  await esperarHash(page, `#detalhes/${osId}`);
  await esperarSelector(page, '.ux-details');
  await clicarBotao(page, 'Continuar OS →', { escopo: '.ux-toolbar' });
  await esperarHash(page, `#${rotaEsperada}/${osId}`);
}

async function salvarDiagnosticoUi(page, osId, descricao, solucao) {
  await abrirContinuarOs(page, osId, 'diagnostico');
  await esperarSelector(page, '#diagnostico');
  await preencher(page, '#diagnostico', descricao);
  await preencher(page, '#solucao_proposta', solucao || '');
  const espera = page.waitForResponse((r) => r.url().includes(`/api/v1/ordens-servico/${osId}/diagnostico`) && r.request().method() === 'PUT', { timeout: 15000 });
  await clicarBotao(page, 'Salvar diagnóstico', { escopo: '.diagnosis-module form', exato: true });
  const resposta = await espera;
  if (resposta.status() !== 200) throw new Error(`Falha ao salvar diagnóstico: HTTP ${resposta.status()}`);
  await esperarHash(page, `#detalhes/${osId}`);
  await esperarSelector(page, '.ux-details');
  await aguardarSemCarregando(page, descricao.slice(0, 35));
  await expandirSecoesDetalhe(page);
}

async function preencherItensOrcamento(page, itens) {
  await esperarSelector(page, '#budget-items tr');
  const quantidadeAtual = await page.$$eval('#budget-items tr', (trs) => trs.length);
  for (let i = quantidadeAtual; i < itens.length; i += 1) {
    await clicarBotao(page, '+ Adicionar item', { escopo: '#budget-form' });
  }
  for (let i = 0; i < itens.length; i += 1) {
    const row = `#budget-items tr:nth-child(${i + 1})`;
    await preencher(page, `${row} .b-type`, itens[i].tipo);
    await preencher(page, `${row} .b-desc`, itens[i].desc);
    await preencher(page, `${row} .b-q`, String(itens[i].q));
    await preencher(page, `${row} .b-v`, itens[i].valor);
  }
}

async function salvarOrcamentoUi(page, osId, itens, totaisEsperados) {
  await abrirContinuarOs(page, osId, 'orcamento');
  await esperarSelector(page, '#budget-form');
  await preencherItensOrcamento(page, itens);
  if (totaisEsperados) {
    if (totaisEsperados.total) {
      const total = await texto(page, '#budget-total');
      exec.check(`Total do orçamento calculado na tela (${totaisEsperados.total})`, total === totaisEsperados.total, { total });
    }
    if (totaisEsperados.servicos) {
      const servicos = await texto(page, '#budget-services');
      exec.check(`Subtotal de serviços na tela (${totaisEsperados.servicos})`, servicos === totaisEsperados.servicos, { servicos });
    }
    if (totaisEsperados.pecas) {
      const pecas = await texto(page, '#budget-parts');
      exec.check(`Subtotal de peças na tela (${totaisEsperados.pecas})`, pecas === totaisEsperados.pecas, { pecas });
    }
  }
  const espera = page.waitForResponse((r) => r.url().includes(`/api/v1/ordens-servico/${osId}/orcamento`) && r.request().method() === 'PUT', { timeout: 15000 });
  await clicarBotao(page, 'Salvar orçamento', { escopo: '#budget-form', exato: true });
  const resposta = await espera;
  if (resposta.status() !== 200) throw new Error(`Falha ao salvar orçamento: HTTP ${resposta.status()}`);
  await esperarHash(page, `#detalhes/${osId}`);
  await esperarSelector(page, '.ux-details');
  await aguardarSemCarregando(page, itens[0].desc.slice(0, 25));
  await expandirSecoesDetalhe(page);
}

async function decidirOrcamentoUi(page, osId, decisao, motivo = '') {
  await esperarHash(page, `#detalhes/${osId}`);
  await esperarSelector(page, '.ux-details');
  await clicarBotao(page, decisao === 'Aprovado' ? 'Aprovar orçamento' : 'Reprovar orçamento', { escopo: '.ux-details' });
  await esperarSelector(page, '#budget-decision', { visible: true });
  if (decisao === 'Reprovado') {
    if (motivo) await preencher(page, '#budget-reason', motivo);
  }
  const espera = page.waitForResponse((r) => r.url().includes(`/api/v1/ordens-servico/${osId}/orcamento/decisao`) && r.request().method() === 'POST', { timeout: 15000 });
  await clicarBotao(page, 'Confirmar decisão', { escopo: '#budget-decision' });
  const resposta = await espera;
  const corpo = await resposta.json().catch(() => null);
  if (resposta.status() !== 200) throw new Error(`Falha na decisão: HTTP ${resposta.status()} ${JSON.stringify(corpo)}`);
  const textoEsperado = decisao === 'Aprovado' ? 'Em andamento' : 'Reprovado';
  await esperar(page, (textoEsperado) => {
    const corpoPagina = document.body.innerText;
    return !corpoPagina.includes('Carregando dados do servidor') && corpoPagina.includes(textoEsperado);
  }, { args: [textoEsperado], descricao: `estado pós-decisão ${textoEsperado}` });
  await expandirSecoesDetalhe(page);
  return corpo;
}

async function abrirFinalizacao(page, osId) {
  await abrirContinuarOs(page, osId, 'finalizacao');
  await esperarSelector(page, '#final-form');
}

async function concluirFinalizacaoUi(page, osId, { aprovada = true } = {}) {
  const rotulo = aprovada ? 'Finalizar OS' : 'Finalizar OS (Reprovada)';
  const espera = page.waitForResponse((r) => r.url().includes(`/api/v1/ordens-servico/${osId}/finalizacao/concluir`) && r.request().method() === 'POST', { timeout: 15000 });
  await clicarBotao(page, rotulo, { escopo: '#final-form .actions', exato: true });
  await esperarSelector(page, '#finalizar-os-confirm-modal', { visible: true });
  await clicarBotao(page, 'Finalizar OS', { escopo: '#finalizar-os-confirm-modal', exato: true });
  const resposta = await espera;
  const corpo = await resposta.json().catch(() => null);
  if (resposta.status() !== 200) throw new Error(`Falha ao concluir OS: HTTP ${resposta.status()} ${JSON.stringify(corpo)}`);
  await esperarHash(page, `#detalhes/${osId}`);
  await esperarSelector(page, '.ux-details');
  await aguardarSemCarregando(page, 'Finalizada');
  await expandirSecoesDetalhe(page);
  return corpo;
}

async function dbResumoFinanceiro(osId) {
  const resposta = await pool.query(
    `SELECT o.status, o.etapa_atual, b.status AS orcamento_status, f.estado AS finalizacao_estado
       FROM ordem_servico o
       LEFT JOIN orcamento b ON b.id_os = o.id_os
       LEFT JOIN finalizacao f ON f.id_os = o.id_os
      WHERE o.id_os = ?`, [osId],
  );
  return resposta[0][0];
}

async function itensOrcamentoDb(osId) {
  const [rows] = await pool.query(
    `SELECT i.tipo_item, i.descricao, i.quantidade, i.valor_unitario, i.subtotal
       FROM item_orcamento i JOIN orcamento o ON o.id_orcamento = i.id_orcamento
      WHERE o.id_os = ? ORDER BY i.id_item`, [osId],
  );
  return rows;
}

async function itensFinalizacaoDb(osId) {
  const [rows] = await pool.query(
    `SELECT i.tipo_item, i.descricao, i.quantidade, i.valor_unitario, i.subtotal
       FROM item_finalizacao i JOIN finalizacao f ON f.id_finalizacao = i.id_finalizacao
      WHERE f.id_os = ? ORDER BY i.id_item`, [osId],
  );
  return rows;
}

async function eventoOs(osId, tipo) {
  const [rows] = await pool.query(
    `SELECT * FROM eventos_sistema WHERE id_os = ? AND tipo_evento = ? ORDER BY id_evento`, [osId, tipo],
  );
  return rows;
}

function valorCelulaTabela(celulas, indice) {
  return String(celulas[indice] || '').replace(/\s+/g, ' ').trim();
}

let navegador;
let contextoAdmin;
let paginaAdmin;
let contextoTeck;
let paginaTec;
let tab2Concorrencia;

try {
  console.log(`BASE_URL=${BASE_URL}`);
  console.log(`Artefatos: ${artefatos}`);
  console.log(`Banco de homologação: ${config.db.database}@${config.db.host}:${config.db.port}`);

  const adminProv = await provisionarAdminTemporario(pool, Date.now());
  ctx.adminProv = adminProv;
  if (adminProv.provisionado) {
    ctx.dados.adminTemporario = {
      id: adminProv.id, usuarioId: adminProv.usuarioId, email: adminProv.email, nome: adminProv.nome,
    };
    console.log(`Administrador temporário provisionado: funcionario=${adminProv.id}, login=${adminProv.email}`);
  } else {
    console.log(`Usando credenciais de Administrador das variáveis SYSOS_HOMOLOG_*: ${adminProv.email}`);
  }

  navegador = await abrirNavegador();
  contextoAdmin = await navegador.createBrowserContext();
  paginaAdmin = await novaPagina(contextoAdmin, 'admin');

  // ---------------------------------------------------------------------------
  // ETAPA 1 — Login Administrador + Página Inicial
  // ---------------------------------------------------------------------------
  exec.registrarPasso('1', 'Login como Administrador e carregamento da Página Inicial');
  {
    const login = await fazerLogin(paginaAdmin, adminProv.email, adminProv.senha);
    exec.check('POST /api/v1/sessoes retornou 201', login.status === 201, { status: login.status });
    exec.check('Sessão exige troca de senha? não', login.corpo?.usuario?.exigirTrocaSenha === false, login.corpo?.usuario);
    await esperarHash(paginaAdmin, '#home');
    await esperarSelector(paginaAdmin, '.dashboard .stat-card');
    await aguardarSemCarregando(paginaAdmin, 'Ações Rápidas');
    const sessao = await paginaAdmin.evaluate(() => ({
      usuario: SystemOSApi.usuario,
      temCsrf: Boolean(SystemOSApi.csrfToken),
    }));
    exec.check('Sessão autenticada em memória com CSRF', Boolean(sessao.usuario) && sessao.temCsrf, { usuario: sessao.usuario, temCsrf: sessao.temCsrf });
    exec.check('Perfil da sessão é Administrador', sessao.usuario.nivel === 'Administrador' && sessao.usuario.cargo === 'Administrador', sessao.usuario);
    ctx.adminInfo = {
      funcionarioId: sessao.usuario.funcionarioId,
      usuarioId: sessao.usuario.id,
      nome: sessao.usuario.nome,
      login: sessao.usuario.login,
    };
    exec.evidencia('adminSessao', sessao.usuario);

    const navs = await paginaAdmin.$$eval('#main-nav .nav', (botoes) => botoes.map((b) => b.textContent.replace(/\s+/g, ' ').trim()));
    for (const item of ['Página Inicial', 'Clientes', 'Funcionários', 'Ordens de Serviço', 'Eventos do Sistema']) {
      exec.check(`Menu lateral contém "${item}" para Administrador`, navs.includes(item), navs);
    }
    const txtNav = await texto(paginaAdmin, '#main-nav');
    exec.check('Menu contém "Abrir OS" e "Sair do sistema"', txtNav.includes('Abrir OS') && txtNav.includes('Sair do sistema'), txtNav.slice(0, 300));
    const corpoHome = await textoCorpo(paginaAdmin);
    exec.check('Página Inicial cumprimenta o Administrador autenticado', corpoHome.includes(`Olá, ${ctx.adminInfo.nome}`), ctx.adminInfo.nome);
    exec.check('Página Inicial exibe os três cartões de contagem', await paginaAdmin.$$eval('.dash-stats .stat-card', (e) => e.length) === 3);
    exec.evidencia('urlInicial', await paginaAdmin.evaluate(() => location.href));
    await screenshot(paginaAdmin, exec, '1-pagina-inicial-admin', logArquivo('01-pagina-inicial-admin.png'));
    exec.finalizarPasso();
  }

  // ---------------------------------------------------------------------------
  // ETAPA 2 — Clientes PF/PJ, endereço compartilhado/imutável, inativar/reativar
  // ---------------------------------------------------------------------------
  exec.registrarPasso('2', 'Clientes: PF e PJ com endereço compartilhado, edição imutável, inativar/reativar');
  {
    const enderecoBase = {
      cep: '62910000',
      logradouro: `Rua Compartilhada E2E ${unico}`,
      numero: `${Number(unico.slice(-3)) + 100}`,
      complemento: `Sala ${unico.slice(-3)}`,
      bairro: 'Centro',
      cidade: 'Aracati',
      uf: 'CE',
    };
    ctx.endereco.original = enderecoBase;
    const cpf = await criarDocUnico('CPF');
    const cnpj = await criarDocUnico('CNPJ');
    const nomePF = `Cliente PF E2E ${unico}`;
    const nomePJ = `Empresa PJ E2E ${unico} LTDA`;

    // PF
    await nav(paginaAdmin, 'Clientes');
    await esperarSelector(paginaAdmin, '#client-results tbody tr');
    await clicarBotao(paginaAdmin, '+ Novo Cliente', { escopo: '.client-module', exato: true });
    await esperarHash(paginaAdmin, '#clientes-novo');
    await esperarSelector(paginaAdmin, '#tipo');
    await preencherCliente(paginaAdmin, {
      tipo: 'Pessoa Física', nome: nomePF, doc: cpf, nascimento: '1990-05-20',
      telefone: '85999990011', email: `pf.${unico}@example.com`, obs: 'Cliente PF da homologação E2E.',
      endereco: enderecoBase,
    });
    const respPF = paginaAdmin.waitForResponse((r) => r.url().endsWith('/api/v1/clientes') && r.request().method() === 'POST', { timeout: 15000 });
    await clicarBotao(paginaAdmin, 'Salvar Cadastro', { escopo: '.client-form .actions', exato: true });
    const resPF = await respPF;
    const corpoPF = await resPF.json().catch(() => null);
    exec.check('Cadastro PF retornou 201', resPF.status() === 201, { status: resPF.status(), corpo: corpoPF });
    await esperarHash(paginaAdmin, '#clientes-perfil/');
    await esperar(paginaAdmin, (nome) => document.querySelector('.profile-summary h1')?.textContent.includes(nome) && !document.body.innerText.includes('Carregando dados do servidor'), { args: [nomePF], descricao: 'perfil PF' });
    const pfId = corpoPF.id;
    const [pfRows] = await pool.query(
      `SELECT c.*, e.cep, e.logradouro, e.numero, e.complemento, e.bairro, e.cidade, e.uf
         FROM cliente c JOIN endereco e ON e.id_endereco = c.id_endereco WHERE c.id_cliente = ?`, [pfId],
    );
    exec.check('Cliente PF persistido com CPF, tipo PF e status Ativo', pfRows[0].tipo_cliente === 'PF' && pfRows[0].cpf === cpf && pfRows[0].status === 'Ativo', pfRows[0]);
    exec.check('Endereço inicial do PF persistido', pfRows[0].logradouro === enderecoBase.logradouro && pfRows[0].complemento === enderecoBase.complemento, {
      id_endereco: pfRows[0].id_endereco, logradouro: pfRows[0].logradouro, complemento: pfRows[0].complemento,
    });
    const [evClientePF] = await pool.query(
      `SELECT * FROM eventos_sistema WHERE id_cliente = ? AND tipo_evento = 'CLIENTE_CRIADO' ORDER BY id_evento DESC LIMIT 1`, [pfId],
    );
    exec.check('Evento CLIENTE_CRIADO registra autoria do Administrador (C20)',
      evClientePF[0]?.id_usuario === ctx.adminInfo.usuarioId && evClientePF[0]?.autor_snapshot === ctx.adminInfo.nome,
      { id_usuario: evClientePF[0]?.id_usuario, autor_snapshot: evClientePF[0]?.autor_snapshot });
    const corpoPerfilPF = await textoCorpo(paginaAdmin);
    exec.check('Perfil do PF exibe autoria do Administrador', corpoPerfilPF.includes(ctx.adminInfo.nome), ctx.adminInfo.nome);
    ctx.clientePF = {
      id: pfId, nome: nomePF, cpf, idEndereco: Number(pfRows[0].id_endereco), endereco: enderecoBase,
    };

    // PJ com exatamente o mesmo endereço
    await nav(paginaAdmin, 'Clientes');
    await esperarSelector(paginaAdmin, '#client-results tbody tr');
    await clicarBotao(paginaAdmin, '+ Novo Cliente', { escopo: '.client-module', exato: true });
    await esperarHash(paginaAdmin, '#clientes-novo');
    await esperarSelector(paginaAdmin, '#tipo');
    await preencherCliente(paginaAdmin, {
      tipo: 'Pessoa Jurídica', nome: nomePJ, doc: cnpj, fantasia: `PJ E2E ${unico}`,
      inscricao: 'ISENTO E2E', municipal: '12345', telefone: '85999990022',
      email: `pj.${unico}@example.com`, obs: 'Cliente PJ da homologação E2E.', endereco: enderecoBase,
    });
    const respPJ = paginaAdmin.waitForResponse((r) => r.url().endsWith('/api/v1/clientes') && r.request().method() === 'POST', { timeout: 15000 });
    await clicarBotao(paginaAdmin, 'Salvar Cadastro', { escopo: '.client-form .actions', exato: true });
    const resPJ = await respPJ;
    const corpoPJ = await resPJ.json().catch(() => null);
    exec.check('Cadastro PJ retornou 201', resPJ.status() === 201, { status: resPJ.status(), corpo: corpoPJ });
    await esperarHash(paginaAdmin, '#clientes-perfil/');
    await esperar(paginaAdmin, (nome) => document.querySelector('.profile-summary h1')?.textContent.includes(nome) && !document.body.innerText.includes('Carregando dados do servidor'), { args: [nomePJ], descricao: 'perfil PJ' });
    const pjId = corpoPJ.id;
    const [pjRows] = await pool.query('SELECT * FROM cliente WHERE id_cliente = ?', [pjId]);
    const [pfDepoisPJ] = await pool.query('SELECT id_endereco FROM cliente WHERE id_cliente = ?', [pfId]);
    exec.check('Cliente PJ persistido com CNPJ e tipo PJ', pjRows[0].tipo_cliente === 'PJ' && pjRows[0].cnpj === cnpj && pjRows[0].nome_fantasia === `PJ E2E ${unico}`, pjRows[0]);
    exec.check('PF e PJ compartilham a mesma FK de endereço', Number(pfDepoisPJ[0].id_endereco) === Number(pjRows[0].id_endereco), {
      pf: Number(pfDepoisPJ[0].id_endereco), pj: Number(pjRows[0].id_endereco),
    });
    const [endCount] = await pool.query(
      `SELECT COUNT(*) AS total FROM endereco
        WHERE cep = ? AND logradouro = ? AND numero = ? AND complemento = ? AND bairro = ? AND cidade = ? AND uf = ?`,
      [enderecoBase.cep, enderecoBase.logradouro, enderecoBase.numero, enderecoBase.complemento, enderecoBase.bairro, enderecoBase.cidade, enderecoBase.uf],
    );
    exec.check('Endereço equivalente cadastrado uma única vez', Number(endCount[0].total) === 1, endCount[0]);
    exec.evidencia('idsCompartilhados', { pfId, pjId, idEndereco: Number(pjRows[0].id_endereco) });
    ctx.clientePJ = {
      id: pjId, nome: nomePJ, cnpj, idEndereco: Number(pjRows[0].id_endereco), endereco: enderecoBase,
    };

    // Editar endereço do PF
    const [endAntesRows] = await pool.query('SELECT * FROM endereco WHERE id_endereco = ?', [ctx.clientePF.idEndereco]);
    const enderecoAntesJson = JSON.stringify(endAntesRows[0]);
    const [pjAntesRows] = await pool.query(
      `SELECT c.*, e.* FROM cliente c JOIN endereco e ON e.id_endereco = c.id_endereco WHERE c.id_cliente = ?`, [pjId],
    );
    const pjAntesJson = JSON.stringify(pjAntesRows[0]);

    await nav(paginaAdmin, 'Clientes');
    await esperarSelector(paginaAdmin, '#client-results tbody tr');
    await clicarNaLinha(paginaAdmin, '#client-results', nomePF, '.edit-client');
    await esperarHash(paginaAdmin, `#clientes-editar/${pfId}`);
    await esperarSelector(paginaAdmin, '#logradouro');
    exec.check('Formulário de edição carrega o endereço atual do PF',
      await paginaAdmin.$eval('#logradouro', (el) => el.value) === enderecoBase.logradouro);
    const enderecoEditado = {
      ...enderecoBase,
      logradouro: `Rua Compartilhada E2E Editada ${unico}`,
      numero: `${Number(enderecoBase.numero) + 1}`,
    };
    await preencher(paginaAdmin, '#logradouro', enderecoEditado.logradouro);
    await preencher(paginaAdmin, '#numero', enderecoEditado.numero);
    const respEdit = paginaAdmin.waitForResponse((r) => r.url().endsWith(`/api/v1/clientes/${pfId}`) && r.request().method() === 'PUT', { timeout: 15000 });
    await clicarBotao(paginaAdmin, 'Salvar Alterações', { escopo: '.client-form .actions', exato: true });
    const resEdit = await respEdit;
    exec.check('PUT do cliente PF retornou 200', resEdit.status() === 200, { status: resEdit.status() });
    await esperarHash(paginaAdmin, `#clientes-perfil/${pfId}`);
    await esperar(paginaAdmin, (nome) => document.querySelector('.profile-summary h1')?.textContent.includes(nome) && !document.body.innerText.includes('Carregando dados do servidor'), { args: [nomePF], descricao: 'perfil PF após edição' });
    const corpoPFEditado = await textoCorpo(paginaAdmin);
    exec.check('Perfil do PF exibe o novo logradouro', corpoPFEditado.includes(enderecoEditado.logradouro), enderecoEditado.logradouro);

    const [endDepoisRows] = await pool.query('SELECT * FROM endereco WHERE id_endereco = ?', [ctx.clientePF.idEndereco]);
    exec.check('Endereço antigo permanece imutável (nenhum UPDATE)', JSON.stringify(endDepoisRows[0]) === enderecoAntesJson, {
      antes: endAntesRows[0], depois: endDepoisRows[0],
    });
    const [pfDepoisRows] = await pool.query('SELECT id_endereco FROM cliente WHERE id_cliente = ?', [pfId]);
    const [pjDepoisRows] = await pool.query(
      `SELECT c.*, e.* FROM cliente c JOIN endereco e ON e.id_endereco = c.id_endereco WHERE c.id_cliente = ?`, [pjId],
    );
    exec.check('FK do PF aponta para um novo endereço', Number(pfDepoisRows[0].id_endereco) !== ctx.clientePF.idEndereco, {
      antigo: ctx.clientePF.idEndereco, novo: Number(pfDepoisRows[0].id_endereco),
    });
    exec.check('FK e dados do PJ permanecem intactos', JSON.stringify(pjDepoisRows[0]) === pjAntesJson && Number(pjDepoisRows[0].id_endereco) === ctx.clientePJ.idEndereco, {
      id_endereco: Number(pjDepoisRows[0].id_endereco), logradouro: pjDepoisRows[0].logradouro,
    });
    const [novoEndRows] = await pool.query('SELECT * FROM endereco WHERE id_endereco = ?', [Number(pfDepoisRows[0].id_endereco)]);
    exec.check('Novo endereço do PF gravado com os campos editados',
      novoEndRows[0].logradouro === enderecoEditado.logradouro && novoEndRows[0].numero === enderecoEditado.numero
      && novoEndRows[0].complemento === enderecoBase.complemento,
      novoEndRows[0]);
    ctx.clientePF.idEndereco = Number(pfDepoisRows[0].id_endereco);
    ctx.clientePF.endereco = enderecoEditado;

    // Conferir que o perfil do PJ continua exibindo o endereço original
    await abrirPerfilCliente(paginaAdmin, nomePJ);
    const corpoPJDepois = await textoCorpo(paginaAdmin);
    exec.check('Perfil do PJ continua exibindo o endereço original', corpoPJDepois.includes(enderecoBase.logradouro) && !corpoPJDepois.includes(enderecoEditado.logradouro), enderecoBase.logradouro);

    // Inativar e reativar PF
    await abrirPerfilCliente(paginaAdmin, nomePF);
    await esperarSelector(paginaAdmin, '.client-profile-actions button.danger');
    exec.check('Botão de situação do PF inicia como "Inativar Cliente"',
      (await texto(paginaAdmin, '.client-profile-actions button.danger')) === 'Inativar Cliente');
    const respInativar = paginaAdmin.waitForResponse((r) => r.url().endsWith(`/api/v1/clientes/${pfId}/situacao`) && r.request().method() === 'PATCH', { timeout: 15000 });
    await clicarBotao(paginaAdmin, 'Inativar Cliente', { escopo: '.client-profile-actions', exato: true });
    const resInativar = await respInativar;
    exec.check('PATCH de inativação retornou 200', resInativar.status() === 200, { status: resInativar.status() });
    await aguardarToast(paginaAdmin, 'Cliente inativo.');
    await esperar(paginaAdmin, () => document.querySelector('.client-profile-actions button.danger')?.textContent.includes('Reativar Cliente'), { descricao: 'botão Reativar Cliente' });
    const [pfInativo] = await pool.query('SELECT status FROM cliente WHERE id_cliente = ?', [pfId]);
    exec.check('Cliente PF inativado sem exclusão física', pfInativo[0]?.status === 'Inativo', pfInativo[0]);
    const [evSituacao1] = await pool.query(
      `SELECT * FROM eventos_sistema WHERE id_cliente = ? AND tipo_evento = 'CLIENTE_SITUACAO_ALTERADA' ORDER BY id_evento DESC LIMIT 1`, [pfId],
    );
    exec.check('Evento de inativação registra autor Administrador (C20)',
      evSituacao1[0]?.id_usuario === ctx.adminInfo.usuarioId && evSituacao1[0]?.autor_snapshot === ctx.adminInfo.nome && evSituacao1[0]?.descricao.includes('Inativo'),
      { tipo: evSituacao1[0]?.tipo_evento, descricao: evSituacao1[0]?.descricao, autor: evSituacao1[0]?.autor_snapshot });

    const respReativar = paginaAdmin.waitForResponse((r) => r.url().endsWith(`/api/v1/clientes/${pfId}/situacao`) && r.request().method() === 'PATCH', { timeout: 15000 });
    await clicarBotao(paginaAdmin, 'Reativar Cliente', { escopo: '.client-profile-actions', exato: true });
    const resReativar = await respReativar;
    exec.check('PATCH de reativação retornou 200', resReativar.status() === 200, { status: resReativar.status() });
    await aguardarToast(paginaAdmin, 'Cliente ativo.');
    await esperar(paginaAdmin, () => document.querySelector('.client-profile-actions button.danger')?.textContent.includes('Inativar Cliente'), { descricao: 'botão Inativar Cliente após reativação' });
    const [pfAtivo] = await pool.query('SELECT status FROM cliente WHERE id_cliente = ?', [pfId]);
    exec.check('Cliente PF reativado mantendo o registro', pfAtivo[0]?.status === 'Ativo', pfAtivo[0]);
    const [evSituacao2] = await pool.query(
      `SELECT * FROM eventos_sistema WHERE id_cliente = ? AND tipo_evento = 'CLIENTE_SITUACAO_ALTERADA' ORDER BY id_evento DESC LIMIT 1`, [pfId],
    );
    exec.check('Evento de reativação registra autor Administrador (C20)',
      evSituacao2[0]?.id_usuario === ctx.adminInfo.usuarioId && evSituacao2[0]?.autor_snapshot === ctx.adminInfo.nome && evSituacao2[0]?.descricao.includes('Ativo'),
      { descricao: evSituacao2[0]?.descricao, autor: evSituacao2[0]?.autor_snapshot });
    exec.evidencia('endereco', {
      original: ctx.clientePF.endereco, pjIntacto: ctx.clientePJ.endereco,
      idEnderecoOriginalPJ: ctx.clientePJ.idEndereco, idEnderecoNovoPF: ctx.clientePF.idEndereco,
    });
    await screenshot(paginaAdmin, exec, '2-perfil-cliente-pf', logArquivo('02-perfil-cliente-pf.png'));
    exec.finalizarPasso();
  }

  // ---------------------------------------------------------------------------
  // ETAPA 3 — Funcionários: criar técnico, redefinir senha, primeiro acesso
  // ---------------------------------------------------------------------------
  exec.registrarPasso('3', 'Funcionários: técnico Padrão, redefinição de senha, troca obrigatória e menu oculto');
  {
    const cpfTec = await criarDocUnico('CPF');
    const nomeTec = `Tecnico E2E ${unico}`;
    const loginTec = `tecnico.e2e.${unico}@systemos.local`;
    const senhaInicial = `InicialTech!${unico}`;
    const senhaTemporaria = `TempTech!${unico}x`;
    const senhaFinal = `FinalTech!${unico}abc`;
    ctx.senhas = { senhaInicial, senhaTemporaria, senhaFinal };

    await nav(paginaAdmin, 'Funcionários');
    await esperarSelector(paginaAdmin, '#employee-results tbody tr');
    await clicarBotao(paginaAdmin, '+ Novo Funcionário', { escopo: '.employee-module', exato: true });
    await esperarHash(paginaAdmin, '#funcionarios-novo');
    await esperarSelector(paginaAdmin, '#cargo');
    await preencher(paginaAdmin, '#cargo', 'Técnico');
    exec.check('Nível derivado automaticamente como Padrão', await paginaAdmin.$eval('#employee-level', (el) => el.value) === 'Padrão');
    await preencher(paginaAdmin, '#nome', nomeTec);
    await preencher(paginaAdmin, '#doc', cpfTec);
    await preencher(paginaAdmin, '#login', loginTec);
    await preencher(paginaAdmin, '#senha', senhaInicial);
    await preencher(paginaAdmin, '#nascimento', '1992-03-15');
    await preencher(paginaAdmin, '#email', loginTec);
    await preencherEndereco(paginaAdmin, {
      cep: '62920000', logradouro: `Rua do Técnico E2E ${unico}`, numero: `${Number(unico.slice(-3)) + 200}`,
      complemento: '', bairro: 'Centro', cidade: 'Aracati', uf: 'CE',
    });
    const respTec = paginaAdmin.waitForResponse((r) => r.url().endsWith('/api/v1/funcionarios') && r.request().method() === 'POST', { timeout: 20000 });
    await clicarBotao(paginaAdmin, 'Salvar Cadastro', { escopo: '.employee-form .actions', exato: true });
    const resTec = await respTec;
    const corpoTec = await resTec.json().catch(() => null);
    exec.check('Cadastro de funcionário retornou 201', resTec.status() === 201, { status: resTec.status(), corpo: corpoTec });
    await esperarHash(paginaAdmin, '#funcionarios-perfil/');
    const tecnicoId = corpoTec.id;
    await esperar(paginaAdmin, (nome) => document.querySelector('.profile-summary h1')?.textContent.includes(nome) && !document.body.innerText.includes('Carregando dados do servidor'), { args: [nomeTec], descricao: 'perfil do técnico' });
    const [tecRows] = await pool.query(
      `SELECT f.*, u.id_usuario, u.login, u.senha_hash, u.deve_trocar_senha, c.nome_cargo, n.nome_nivel
         FROM funcionario f JOIN usuario u ON u.id_funcionario = f.id_funcionario
         JOIN cargo c ON c.id_cargo = f.id_cargo JOIN nivel_acesso n ON n.id_nivel_acesso = c.id_nivel_acesso
        WHERE f.id_funcionario = ?`, [tecnicoId],
    );
    const tec = tecRows[0];
    exec.check('Técnico criado ativo, cargo Técnico, nível Padrão', tec.status === 'Ativo' && tec.nome_cargo === 'Tecnico' && tec.nome_nivel === 'Padrao', {
      status: tec.status, cargo: tec.nome_cargo, nivel: tec.nome_nivel,
    });
    exec.check('Conta criada com login por e-mail e troca de senha obrigatória', tec.login === loginTec && Boolean(tec.deve_trocar_senha) === true, { login: tec.login, deve_trocar_senha: tec.deve_trocar_senha });
    exec.check('Senha inicial armazenada como hash (não texto puro)', tec.senha_hash && tec.senha_hash !== senhaInicial && tec.senha_hash.startsWith('$argon2'), { prefixoHash: String(tec.senha_hash).slice(0, 20) });
    const hashInicial = tec.senha_hash;
    const [evTecCriado] = await pool.query(
      `SELECT * FROM eventos_sistema WHERE id_funcionario = ? AND tipo_evento = 'FUNCIONARIO_CRIADO' ORDER BY id_evento DESC LIMIT 1`, [tecnicoId],
    );
    exec.check('Evento FUNCIONARIO_CRIADO com autoria do Administrador (C20)',
      evTecCriado[0]?.id_usuario === ctx.adminInfo.usuarioId && evTecCriado[0]?.autor_snapshot === ctx.adminInfo.nome,
      { id_usuario: evTecCriado[0]?.id_usuario, autor_snapshot: evTecCriado[0]?.autor_snapshot });
    const corpoPerfilTec = await textoCorpo(paginaAdmin);
    exec.check('Perfil do técnico exibe cargo Técnico, nível Padrão e login', corpoPerfilTec.includes('Técnico') && corpoPerfilTec.includes('Padrão') && corpoPerfilTec.includes(loginTec));
    ctx.tecnico = {
      id: tecnicoId, usuarioId: Number(tec.id_usuario), nome: nomeTec, login: loginTec, cpf: cpfTec,
    };

    // Redefinir senha pelo Administrador
    await esperarSelector(paginaAdmin, '.reset-password-button');
    await clicarBotao(paginaAdmin, 'Redefinir Senha', { escopo: '.employee-module' });
    await esperarSelector(paginaAdmin, '#reset-password-form', { visible: true });
    await preencher(paginaAdmin, '#reset-new', senhaTemporaria);
    await preencher(paginaAdmin, '#reset-confirm', `${senhaTemporaria}x`);
    await clicarBotao(paginaAdmin, 'Redefinir senha', { escopo: '#reset-password-form', exato: true });
    await esperar(paginaAdmin, () => document.querySelector('#reset-password-form')?.innerText.includes('As senhas não coincidem.'), { descricao: 'validação de confirmação divergente' });
    exec.check('Modal valida confirmação divergente antes de enviar', true);
    await preencher(paginaAdmin, '#reset-confirm', senhaTemporaria);
    const respReset = paginaAdmin.waitForResponse((r) => r.url().endsWith(`/api/v1/funcionarios/${tecnicoId}/senha`) && r.request().method() === 'POST', { timeout: 20000 });
    await clicarBotao(paginaAdmin, 'Redefinir senha', { escopo: '#reset-password-form', exato: true });
    const resReset = await respReset;
    exec.check('Redefinição administrativa de senha retornou 204', resReset.status() === 204, { status: resReset.status() });
    await aguardarToast(paginaAdmin, 'Senha redefinida.');
    await esperar(paginaAdmin, () => !document.getElementById('api-modal'), { descricao: 'fechamento do modal de senha' });
    const [tecReset] = await pool.query(
      `SELECT u.senha_hash, u.deve_trocar_senha FROM usuario u WHERE u.id_usuario = ?`, [ctx.tecnico.usuarioId],
    );
    exec.check('Nova senha temporária armazenada como hash diferente', tecReset[0].senha_hash !== hashInicial && tecReset[0].senha_hash !== senhaTemporaria && Boolean(tecReset[0].deve_trocar_senha) === true);
    const [evSenha] = await pool.query(
      `SELECT * FROM eventos_sistema WHERE id_funcionario = ? AND tipo_evento = 'FUNCIONARIO_SENHA_REDEFINIDA' ORDER BY id_evento DESC LIMIT 1`, [tecnicoId],
    );
    exec.check('Evento de redefinição auditado sem registrar senha',
      evSenha[0]?.id_usuario === ctx.adminInfo.usuarioId && evSenha[0]?.autor_snapshot === ctx.adminInfo.nome
      && !evSenha[0]?.descricao.includes(senhaTemporaria) && !JSON.stringify(evSenha[0]).includes(senhaTemporaria),
      { descricao: evSenha[0]?.descricao, autor: evSenha[0]?.autor_snapshot });
    const [sessoesTecAntes] = await pool.query('SELECT COUNT(*) AS total FROM sessao WHERE id_usuario = ?', [ctx.tecnico.usuarioId]);
    exec.check('Nenhuma sessão ativa do técnico após redefinição (antes do primeiro acesso)', Number(sessoesTecAntes[0].total) === 0);

    // Segunda janela/contexto anônimo com o técnico
    contextoTeck = await navegador.createBrowserContext();
    paginaTec = await novaPagina(contextoTeck, 'tecnico');

    const loginInicial = await fazerLogin(paginaTec, loginTec, senhaInicial);
    exec.check('Senha inicial deixa de funcionar após redefinição (401)', loginInicial.status === 401, { status: loginInicial.status });
    await esperar(paginaTec, () => document.querySelector('.auth-error')?.textContent.includes('incorretos'), { descricao: 'mensagem genérica de credencial inválida' });
    const corpoLoginInicial = await textoCorpo(paginaTec);
    exec.check('Mensagem de erro genérica sem revelar existência da conta', corpoLoginInicial.includes('O e-mail ou a senha informados estão incorretos.'), corpoLoginInicial.slice(0, 200));

    const loginTemp = await fazerLogin(paginaTec, loginTec, senhaTemporaria);
    exec.check('Login com senha temporária retornou 201 com exigência de troca', loginTemp.status === 201 && loginTemp.corpo?.usuario?.exigirTrocaSenha === true, { status: loginTemp.status, usuario: loginTemp.corpo?.usuario });
    await esperarHash(paginaTec, '#troca-senha');
    await esperarSelector(paginaTec, '#troca-nova');
    exec.check('Tela obrigatória de alteração de senha exibida antes do sistema', (await texto(paginaTec, '.auth-card h1')).includes('Alteração obrigatória de senha'));

    // Tentar contornar a tela obrigatória pelo hash e pela API
    await paginaTec.evaluate(() => { location.hash = 'clientes'; });
    await new Promise((r) => setTimeout(r, 350));
    exec.check('Navegar para #clientes continua bloqueado pela troca obrigatória',
      (await texto(paginaTec, '.auth-card h1')).includes('Alteração obrigatória de senha') && await paginaTec.$('#troca-nova') !== null,
      await paginaTec.evaluate(() => location.hash));
    const apiBloqueada = await sessaoApi(paginaTec, '/clientes');
    exec.check('API recusa rota de negócio durante troca obrigatória (403 TROCA_SENHA_OBRIGATORIA)',
      apiBloqueada.status === 403 && apiBloqueada.corpo?.erro?.codigo === 'TROCA_SENHA_OBRIGATORIA',
      { status: apiBloqueada.status, codigo: apiBloqueada.corpo?.erro?.codigo });

    // Validação de política no primeiro acesso
    await preencher(paginaTec, '#troca-atual', senhaTemporaria);
    await preencher(paginaTec, '#troca-nova', 'curta');
    await preencher(paginaTec, '#troca-confirmar', 'curta');
    await clicarBotao(paginaTec, 'Alterar senha', { escopo: '.auth-card form' });
    await esperar(paginaTec, () => document.querySelector('#troca-error')?.textContent.includes('12 e 128'), { descricao: 'erro de política de senha' });
    exec.check('Nova senha curta é recusada pela política (12–128)', true);
    await preencher(paginaTec, '#troca-atual', senhaTemporaria);
    await preencher(paginaTec, '#troca-nova', senhaTemporaria);
    await preencher(paginaTec, '#troca-confirmar', senhaTemporaria);
    await clicarBotao(paginaTec, 'Alterar senha', { escopo: '.auth-card form' });
    await esperar(paginaTec, () => document.querySelector('#troca-error')?.textContent.includes('diferente da atual'), { descricao: 'erro de senha repetida' });
    exec.check('Nova senha igual à atual é recusada', true);

    await preencher(paginaTec, '#troca-atual', senhaTemporaria);
    await preencher(paginaTec, '#troca-nova', senhaFinal);
    await preencher(paginaTec, '#troca-confirmar', senhaFinal);
    const respTroca = paginaTec.waitForResponse((r) => r.url().endsWith('/api/v1/sessoes/senha') && r.request().method() === 'POST', { timeout: 20000 });
    await clicarBotao(paginaTec, 'Alterar senha', { escopo: '.auth-card form' });
    const resTroca = await respTroca;
    exec.check('Troca de senha do primeiro acesso retornou 204', resTroca.status() === 204, { status: resTroca.status() });
    await aguardarToast(paginaTec, 'Senha alterada.');
    await esperarHash(paginaTec, '#home');
    await esperarSelector(paginaTec, '.dashboard');
    await aguardarSemCarregando(paginaTec, 'Ações Rápidas');
    const sessaoTec = await paginaTec.evaluate(() => SystemOSApi.usuario);
    exec.check('Técnico autenticado como Padrão após a troca', sessaoTec.nivel === 'Padrão' && sessaoTec.funcionarioId === tecnicoId, sessaoTec);
    const [tecFinal] = await pool.query('SELECT deve_trocar_senha FROM usuario WHERE id_usuario = ?', [ctx.tecnico.usuarioId]);
    exec.check('Exigência de troca de senha removida no banco', Boolean(tecFinal[0].deve_trocar_senha) === false, tecFinal[0]);

    const menusTec = await paginaTec.$$eval('#main-nav .nav', (botoes) => botoes.map((b) => b.textContent.replace(/\s+/g, ' ').trim()));
    exec.check('Menu Funcionários oculto para perfil Padrão', !menusTec.includes('Funcionários'), menusTec);
    exec.check('Demais itens permanecem no menu do Padrão',
      ['Página Inicial', 'Clientes', 'Ordens de Serviço', 'Eventos do Sistema'].every((m) => menusTec.includes(m)), menusTec);

    await paginaTec.evaluate(() => { location.hash = 'funcionarios-novo'; });
    await aguardarToast(paginaTec, 'Acesso restrito ao administrador.');
    await esperarHash(paginaTec, '#funcionarios');
    exec.check('Padrão não acessa o formulário de cadastro de funcionário', await paginaTec.$('.employee-form') === null);
    await nav(paginaTec, 'Página Inicial');
    await esperarHash(paginaTec, '#home');
    await esperarSelector(paginaTec, '.dashboard');
    await screenshot(paginaTec, exec, '3-home-tecnico-padrao', logArquivo('03-home-tecnico-padrao.png'));
    exec.evidencia('tecnico', { id: tecnicoId, usuarioId: ctx.tecnico.usuarioId, login: loginTec, menus: menusTec });
    exec.finalizarPasso();
  }

  // ---------------------------------------------------------------------------
  // ETAPA 4 — Ciclo completo da OS (Fluxo Feliz) + impressão + arquivamento
  // ---------------------------------------------------------------------------
  exec.registrarPasso('4', 'Ciclo completo da OS (Fluxo Feliz), impressão A4 e arquivamento');
  {
    const titulo = `Fluxo Feliz E2E ${unico}`;
    const os = await abrirNovaOs(paginaAdmin, {
      clienteId: ctx.clientePF.id, funcionarioId: ctx.tecnico.id, titulo,
      prioridade: 'Média', tipo: 'Notebook', marca: 'Dell', modelo: 'Inspiron 15',
      serie: `SN-FF-${unico}`, conservacao: 'Bom estado (riscos leves)',
      problema: 'Notebook não liga após oscilação de energia.',
      obs: 'Fluxo feliz E2E.',
    });
    const osId = os.id;
    ctx.os.feliz = { id: osId, codigo: os.codigo, titulo };
    await aguardarToast(paginaAdmin, 'Ordem de serviço salva.');
    exec.check('Código da OS gerado pelo servidor no padrão OS-AAAA-NNNN', /^OS-\d{4}-\d{4,}$/.test(os.codigo || ''), os.codigo);
    const [osDb] = await pool.query(
      `SELECT o.*, e.tipo_equipamento, e.marca, e.modelo, e.numero_serie, e.estado_conservacao
         FROM ordem_servico o JOIN equipamento e ON e.id_os = o.id_os WHERE o.id_os = ?`, [osId],
    );
    exec.check('OS criada com cliente PF, responsável técnico, etapa Diagnóstico e status Aberta',
      Number(osDb[0].id_cliente) === ctx.clientePF.id && Number(osDb[0].id_funcionario) === ctx.tecnico.id
      && osDb[0].etapa_atual === 'Diagnostico' && osDb[0].status === 'Aberta',
      { cliente: osDb[0].id_cliente, responsavel: osDb[0].id_funcionario, etapa: osDb[0].etapa_atual, status: osDb[0].status });
    exec.check('Equipamento persistido na mesma transação da OS',
      osDb[0].tipo_equipamento === 'Notebook' && osDb[0].marca === 'Dell' && osDb[0].numero_serie === `SN-FF-${unico}`,
      { tipo: osDb[0].tipo_equipamento, marca: osDb[0].marca, serie: osDb[0].numero_serie });
    const [evAberta] = await pool.query(`SELECT * FROM eventos_sistema WHERE id_os = ? AND tipo_evento = 'OS_ABERTA'`, [osId]);
    exec.check('Evento OS_ABERTA registrado com autoria', evAberta[0]?.id_usuario === ctx.adminInfo.usuarioId && evAberta[0]?.autor_snapshot === ctx.adminInfo.nome, { autor: evAberta[0]?.autor_snapshot });
    const corpoDetalhe = await textoCorpo(paginaAdmin);
    exec.check('Detalhamento exibe título, status Aberta e etapa Diagnóstico',
      corpoDetalhe.includes(titulo) && corpoDetalhe.includes('Aberta') && corpoDetalhe.includes('Diagnóstico'), corpoDetalhe.slice(0, 400));

    // Diagnóstico
    const diag = 'Diagnóstico E2E: capacitor estufado na placa de vídeo.';
    await salvarDiagnosticoUi(paginaAdmin, osId, diag, 'Substituição do capacitor e limpeza interna.');
    const [osAposDiag] = await pool.query('SELECT status, etapa_atual FROM ordem_servico WHERE id_os = ?', [osId]);
    exec.check('Salvar diagnóstico avança a OS para Orçamento mantendo status Aberta', osAposDiag[0].etapa_atual === 'Orcamento' && osAposDiag[0].status === 'Aberta', osAposDiag[0]);
    const [diagDb] = await pool.query('SELECT * FROM diagnostico WHERE id_os = ?', [osId]);
    exec.check('Diagnóstico único persistido', diagDb.length === 1 && diagDb[0].descricao === diag && diagDb[0].solucao_proposta === 'Substituição do capacitor e limpeza interna.', diagDb[0]);
    const [evDiag] = await pool.query(`SELECT * FROM eventos_sistema WHERE id_os = ? AND tipo_evento = 'OS_DIAGNOSTICO_SALVO'`, [osId]);
    exec.check('Evento de diagnóstico com autoria (C20)', evDiag[0]?.id_usuario === ctx.adminInfo.usuarioId && evDiag[0]?.autor_snapshot === ctx.adminInfo.nome, { autor: evDiag[0]?.autor_snapshot });

    // Orçamento
    await salvarOrcamentoUi(paginaAdmin, osId, [
      { tipo: 'Serviço', desc: 'Troca de capacitor E2E', q: 1, valor: '150,00' },
      { tipo: 'Peça', desc: 'Capacitor 25V E2E', q: 2, valor: '25,00' },
    ], { total: 'R$ 200,00', servicos: 'R$ 150,00', pecas: 'R$ 50,00' });
    const resBudgetDb = await dbResumoFinanceiro(osId);
    const itensOrcDb = await itensOrcamentoDb(osId);
    exec.check('Orçamento único salvo como Pendente com 2 itens', resBudgetDb.orcamento_status === 'Pendente' && itensOrcDb.length === 2, { status: resBudgetDb.orcamento_status, itens: itensOrcDb });
    exec.check('Valores monetários persistidos em DECIMAL com centavos corretos',
      itensOrcDb[0].valor_unitario === '150.00' && itensOrcDb[1].valor_unitario === '25.00' && itensOrcDb[1].subtotal === '50.00',
      itensOrcDb.map((i) => ({ tipo: i.tipo_item, unit: i.valor_unitario, subtotal: i.subtotal })));
    const corpoOrcamento = await textoCorpo(paginaAdmin);
    exec.check('Detalhamento exibe resumo financeiro "Orçado — R$ 200,00"', corpoOrcamento.includes('Orçado') && corpoOrcamento.includes('R$ 200,00'), corpoOrcamento.match(/Resumo financeiro.{0,100}/)?.[0]);

    // Aprovação
    await decidirOrcamentoUi(paginaAdmin, osId, 'Aprovado');
    await aguardarToast(paginaAdmin, 'Decisão do orçamento registrada.');
    const estAprovado = await dbResumoFinanceiro(osId);
    exec.check('Aprovação move OS para Em andamento / Finalização', estAprovado.status === 'Em andamento' && estAprovado.etapa_atual === 'Finalizacao' && estAprovado.orcamento_status === 'Aprovado', estAprovado);
    const [decRow] = await pool.query(
      `SELECT b.*, o.status AS os_status, o.etapa_atual FROM orcamento b JOIN ordem_servico o ON o.id_os = b.id_os WHERE b.id_os = ?`, [osId],
    );
    exec.check('Decisão registra usuário da sessão e mantém orçamento bloqueado', Number(decRow[0].id_usuario_decisao) === ctx.adminInfo.usuarioId, { id_usuario_decisao: decRow[0].id_usuario_decisao });
    const corpoAprovado = await textoCorpo(paginaAdmin);
    exec.check('Detalhamento após aprovação exibe Aprovado e R$ 200,00', corpoAprovado.includes('Aprovado') && corpoAprovado.includes('R$ 200,00'));
    exec.check('Botão de edição do orçamento não é exibido após decisão', !corpoAprovado.includes('Editar orçamento'));
    const [evDecisao] = await pool.query(`SELECT * FROM eventos_sistema WHERE id_os = ? AND tipo_evento = 'OS_ORCAMENTO_DECIDIDO'`, [osId]);
    exec.check('Evento de decisão do orçamento com autoria (C20)', evDecisao[0]?.id_usuario === ctx.adminInfo.usuarioId && evDecisao[0]?.autor_snapshot === ctx.adminInfo.nome, { descricao: evDecisao[0]?.descricao, autor: evDecisao[0]?.autor_snapshot });

    // Bloqueio de edição de diagnóstico/orçamento após decisão
    await paginaAdmin.evaluate((id) => go('diagnostico', id), osId);
    await aguardarToast(paginaAdmin, 'Operação indisponível');
    await esperarHash(paginaAdmin, `#detalhes/${osId}`);
    exec.check('Acesso direto à edição de diagnóstico após decisão é bloqueado com retorno ao detalhamento', true);

    // Finalização
    await abrirFinalizacao(paginaAdmin, osId);
    await esperarSelector(paginaAdmin, '#final-items, #budget-items tr');
    exec.check('Finalização pré-carrega 2 itens do orçamento aprovado', await paginaAdmin.$$eval('#budget-items tr', (trs) => trs.length) === 2);
    exec.check('Total executado inicial igual ao aprovado (R$ 200,00)', (await texto(paginaAdmin, '#budget-total')) === 'R$ 200,00');
    await preencher(paginaAdmin, '#final-solution', 'Substituição do capacitor realizada e equipamento testado por 2 horas.');
    await preencher(paginaAdmin, '#final-notes', 'Considerações do fluxo feliz E2E.');
    const concluida = await concluirFinalizacaoUi(paginaAdmin, osId);
    await aguardarToast(paginaAdmin, 'Ordem de serviço finalizada.');
    const estFinal = await dbResumoFinanceiro(osId);
    exec.check('Finalização conclui a OS (Finalizada / Concluída)', estFinal.status === 'Finalizada' && estFinal.etapa_atual === 'Concluida' && estFinal.finalizacao_estado === 'Concluida', estFinal);
    const finDb = await pool.query('SELECT * FROM finalizacao WHERE id_os = ?', [osId]);
    const itensFinDb = await itensFinalizacaoDb(osId);
    exec.check('Finalização registra resultado "Reparo executado" e itens executados',
      finDb[0][0].resultado === 'Reparo executado' && finDb[0][0].solucao_aplicada.includes('Substituição do capacitor') && itensFinDb.length === 2,
      { resultado: finDb[0][0].resultado, itens: itensFinDb.length });
    exec.check('Resumo financeiro retornado pela conclusão é Executado R$ 200,00',
      concluida?.resumoFinanceiro?.situacao === 'executado' && concluida?.resumoFinanceiro?.rotulo === 'Executado' && concluida?.resumoFinanceiro?.valorCentavos === 20000,
      concluida?.resumoFinanceiro);
    const [evRascunho] = await pool.query(`SELECT * FROM eventos_sistema WHERE id_os = ? AND tipo_evento = 'OS_FINALIZACAO_RASCUNHO_SALVO'`, [osId]);
    const [evConcluida] = await pool.query(`SELECT * FROM eventos_sistema WHERE id_os = ? AND tipo_evento = 'OS_CONCLUIDA'`, [osId]);
    exec.check('Eventos de rascunho e conclusão registrados com autoria (C20)',
      evRascunho.length === 1 && evConcluida.length === 1
      && evConcluida[0].id_usuario === ctx.adminInfo.usuarioId && evConcluida[0].autor_snapshot === ctx.adminInfo.nome,
      { rascunho: evRascunho.length, conclusao: evConcluida.length, autor: evConcluida[0]?.autor_snapshot });
    const corpoFinalizado = await textoCorpo(paginaAdmin);
    exec.check('Detalhamento finalizado exibe status Finalizada e resumo Executado — R$ 200,00',
      corpoFinalizado.includes('Finalizada') && corpoFinalizado.includes('Executado — R$ 200,00'), corpoFinalizado.match(/Resumo financeiro.{0,80}/)?.[0]);

    // Impressão A4
    const botaoImprimirExiste = await paginaAdmin.evaluate(() => [...document.querySelectorAll('.ux-toolbar button')].some((b) => b.textContent.includes('Imprimir')));
    exec.check('Vista de detalhe oferece botão Imprimir', botaoImprimirExiste);
    const printAcionado = await paginaAdmin.evaluate(() => {
      let chamado = false;
      const original = window.print;
      window.print = () => { chamado = true; };
      const botao = [...document.querySelectorAll('.ux-toolbar button')].find((b) => b.textContent.includes('Imprimir'));
      botao?.click();
      window.print = original;
      return chamado;
    });
    exec.check('Botão Imprimir aciona window.print()', printAcionado === true);
    await paginaAdmin.evaluate(() => {
      document.querySelectorAll('.ux-details .ux-section').forEach((d) => { d.open = false; });
    });
    const secoesAntes = await paginaAdmin.$$eval('.ux-details .ux-section', (ds) => ds.map((d) => d.open));
    await paginaAdmin.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    const secoesDurante = await paginaAdmin.$$eval('.ux-details .ux-section', (ds) => ds.map((d) => d.open));
    await paginaAdmin.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    const secoesDepois = await paginaAdmin.$$eval('.ux-details .ux-section', (ds) => ds.map((d) => d.open));
    exec.check('Evento beforeprint expande todas as seções e afterprint restaura o estado',
      secoesDurante.every(Boolean) && JSON.stringify(secoesAntes) === JSON.stringify(secoesDepois),
      { antes: secoesAntes, durante: secoesDurante, depois: secoesDepois });
    await paginaAdmin.emulateMediaType('print');
    const midiaImpressao = await paginaAdmin.evaluate(() => {
      const escondido = (seletor) => {
        const el = document.querySelector(seletor);
        if (!el) return true;
        const estilo = getComputedStyle(el);
        return estilo.display === 'none' || estilo.visibility === 'hidden';
      };
      return {
        menuOculto: escondido('#main-nav'),
        cabecalhoOculto: escondido('main > header'),
        botoesOcultos: [...document.querySelectorAll('.ux-toolbar button')].every((b) => getComputedStyle(b).display === 'none'),
        printHeadingVisivel: !escondido('.print-heading'),
        corposSecoes: [...document.querySelectorAll('.ux-details .ux-section-body')].map((el) => getComputedStyle(el).display),
      };
    });
    await paginaAdmin.emulateMediaType('screen');
    exec.check('Mídia de impressão oculta menu, cabeçalho e botões e exibe cabeçalho de impressão',
      midiaImpressao.menuOculto && midiaImpressao.cabecalhoOculto && midiaImpressao.botoesOcultos && midiaImpressao.printHeadingVisivel,
      midiaImpressao);
    exec.check('Mídia de impressão mantém os corpos das seções visíveis', midiaImpressao.corposSecoes.length >= 4 && midiaImpressao.corposSecoes.every((d) => d !== 'none'), midiaImpressao.corposSecoes);
    const pdfPath = logArquivo('04-impressao-os-fluxo-feliz.pdf');
    await paginaAdmin.pdf({ path: pdfPath, format: 'A4', printBackground: true, margin: { top: '12mm', bottom: '12mm', left: '12mm', right: '12mm' } });
    const pdfConteudo = fs.readFileSync(pdfPath);
    const pdfTexto = pdfConteudo.toString('latin1');
    const paginasPdf = (pdfTexto.match(/\/Type\s*\/Page\b/g) || []).length;
    exec.check('Vista de impressão gera PDF A4 válido', pdfConteudo.subarray(0, 5).toString() === '%PDF-' && pdfConteudo.length > 1000 && paginasPdf >= 1, {
      arquivo: pdfPath, bytes: pdfConteudo.length, paginas: paginasPdf,
    });
    await screenshot(paginaAdmin, exec, '4-os-fluxo-feliz-finalizada', logArquivo('04-os-fluxo-feliz-finalizada.png'));

    // Arquivamento como Administrador
    const resumoAntesArquivo = await sessaoApi(paginaAdmin, `/ordens-servico/${osId}`);
    exec.check('Resumo financeiro antes do arquivamento é Executado 20000',
      resumoAntesArquivo.corpo?.resumoFinanceiro?.situacao === 'executado' && resumoAntesArquivo.corpo?.resumoFinanceiro?.valorCentavos === 20000,
      resumoAntesArquivo.corpo?.resumoFinanceiro);
    await esperarSelector(paginaAdmin, '.archive-os-button');
    await clicarBotao(paginaAdmin, 'Arquivar OS', { escopo: '.ux-toolbar' });
    await esperarSelector(paginaAdmin, '#api-modal', { visible: true });
    const modalArquivar = await texto(paginaAdmin, '#api-modal');
    exec.check('Arquivamento exige confirmação personalizada com código e aviso de Histórico',
      modalArquivar.includes('OS-') && modalArquivar.includes('Histórico')
      && modalArquivar.includes('não poderá ser desarquivada pela interface')
      && modalArquivar.includes('Cancelar') && modalArquivar.includes('Arquivar OS'),
      modalArquivar);
    const respArquivar = paginaAdmin.waitForResponse((r) => r.url().includes(`/api/v1/ordens-servico/${osId}/arquivamento`) && r.request().method() === 'POST', { timeout: 15000 });
    await clicarBotao(paginaAdmin, 'Arquivar OS', { escopo: '#api-modal', exato: true });
    const resArquivar = await respArquivar;
    const corpoArquivar = await resArquivar.json().catch(() => null);
    exec.check('Arquivamento retornou 200', resArquivar.status() === 200, { status: resArquivar.status(), corpo: corpoArquivar?.erro });
    await aguardarToast(paginaAdmin, 'OS arquivada.');
    await esperar(paginaAdmin, () => !document.querySelector('.archive-os-button'), { descricao: 'remoção do botão de arquivamento após arquivar' });
    const [osArquivada] = await pool.query('SELECT status, etapa_atual, arquivado_em FROM ordem_servico WHERE id_os = ?', [osId]);
    exec.check('OS arquivada preserva status Finalizada e preenche arquivado_em', osArquivada[0].status === 'Finalizada' && osArquivada[0].arquivado_em !== null, osArquivada[0]);
    const resumoDepoisArquivo = await sessaoApi(paginaAdmin, `/ordens-servico/${osId}`);
    exec.check('Resumo financeiro não muda após arquivamento (Executado 20000)',
      resumoDepoisArquivo.corpo?.resumoFinanceiro?.situacao === 'executado' && resumoDepoisArquivo.corpo?.resumoFinanceiro?.valorCentavos === 20000
      && resumoDepoisArquivo.corpo?.arquivada === true,
      { resumo: resumoDepoisArquivo.corpo?.resumoFinanceiro, arquivada: resumoDepoisArquivo.corpo?.arquivada });
    const [evArquivada] = await pool.query(`SELECT * FROM eventos_sistema WHERE id_os = ? AND tipo_evento = 'OS_ARQUIVADA'`, [osId]);
    exec.check('Evento OS_ARQUIVADA com autoria do Administrador (C20)',
      evArquivada[0]?.id_usuario === ctx.adminInfo.usuarioId && evArquivada[0]?.autor_snapshot === ctx.adminInfo.nome,
      { autor: evArquivada[0]?.autor_snapshot });
    await expandirSecoesDetalhe(paginaAdmin);
    const corpoPosArquivo = await textoCorpo(paginaAdmin);
    exec.check('Detalhamento pós-arquivamento mantém Executado — R$ 200,00', corpoPosArquivo.includes('Executado — R$ 200,00'));
    ctx.os.feliz.arquivada = true;
    exec.evidencia('osFeliz', { id: osId, codigo: os.codigo, paginasImpressao: paginasPdf, pdf: path.relative(ROOT_DIR, pdfPath) });
    exec.finalizarPasso();
  }

  // ---------------------------------------------------------------------------
  // ETAPA 5 — Acréscimo de valor, autorização adicional e invalidação automática
  // ---------------------------------------------------------------------------
  exec.registrarPasso('5', 'Acréscimo de valor: rascunho 150, bloqueio sem autorização, autorização, edição para 160 e reautorização');
  {
    const titulo = `Acrescimo E2E ${unico}`;
    const os = await abrirNovaOs(paginaAdmin, {
      clienteId: ctx.clientePF.id, funcionarioId: ctx.tecnico.id, titulo,
      problema: 'Equipamento com ruído na fonte de alimentação.',
    });
    const osId = os.id;
    ctx.os.acrescimo = { id: osId, codigo: os.codigo, titulo };
    await abrirContinuarOs(paginaAdmin, osId, 'diagnostico');
    await esperarSelector(paginaAdmin, '#diagnostico');
    await preencher(paginaAdmin, '#diagnostico', 'Diagnóstico E2E: fonte desgastada.');
    await preencher(paginaAdmin, '#solucao_proposta', 'Troca da fonte e revisão geral.');
    const respDiag = paginaAdmin.waitForResponse((r) => r.url().includes(`/api/v1/ordens-servico/${osId}/diagnostico`) && r.request().method() === 'PUT', { timeout: 15000 });
    await clicarBotao(paginaAdmin, 'Salvar diagnóstico', { escopo: '.diagnosis-module form', exato: true });
    await respDiag;
    await esperarHash(paginaAdmin, `#detalhes/${osId}`);
    await esperarSelector(paginaAdmin, '.ux-details');
    await aguardarSemCarregando(paginaAdmin, 'Diagnóstico E2E');
    await salvarOrcamentoUi(paginaAdmin, osId, [
      { tipo: 'Serviço', desc: 'Reparo inicial E2E', q: 1, valor: '100,00' },
    ], { total: 'R$ 100,00' });
    await decidirOrcamentoUi(paginaAdmin, osId, 'Aprovado');
    await aguardarToast(paginaAdmin, 'Decisão do orçamento registrada.');
    await abrirFinalizacao(paginaAdmin, osId);
    await esperarSelector(paginaAdmin, '#budget-items tr');
    exec.check('Finalização inicia com item de R$ 100,00 do orçamento', (await texto(paginaAdmin, '#budget-total')) === 'R$ 100,00');
    await preencher(paginaAdmin, '#budget-items tr:nth-child(1) .b-v', '150,00');
    await esperar(paginaAdmin, () => !document.getElementById('final-extra')?.hidden, { descricao: 'exibição do bloco de justificativa do acréscimo' });
    exec.check('Acréscimo para R$ 150,00 calcula diferença de R$ 50,00', (await texto(paginaAdmin, '#final-diff')) === 'R$ 50,00', await texto(paginaAdmin, '#final-diff'));
    const justificativa = 'Acréscimo E2E: peça extra autorizada pelo cliente.';
    await preencher(paginaAdmin, '#final-reason', justificativa);
    await preencher(paginaAdmin, '#final-solution', 'Reparo executado com peça extra E2E.');
    await preencher(paginaAdmin, '#final-notes', 'Rascunho de acréscimo E2E.');
    exec.check('Checkbox de autorização inicia desmarcado', await paginaAdmin.$eval('#final-authorized', (el) => el.checked) === false);
    const respRascunho1 = paginaAdmin.waitForResponse((r) => r.url().includes(`/api/v1/ordens-servico/${osId}/finalizacao/rascunho`) && r.request().method() === 'PUT', { timeout: 15000 });
    await clicarBotao(paginaAdmin, 'Salvar como rascunho', { escopo: '#final-form .actions', exato: true });
    const resRascunho1 = await respRascunho1;
    exec.check('Salvar rascunho de finalização retornou 200', resRascunho1.status() === 200, { status: resRascunho1.status() });
    await aguardarToast(paginaAdmin, 'Rascunho salvo.');
    await esperarHash(paginaAdmin, `#detalhes/${osId}`);
    await esperarSelector(paginaAdmin, '.ux-details');
    await aguardarSemCarregando(paginaAdmin, 'Rascunho');
    await expandirSecoesDetalhe(paginaAdmin);
    const estRasc = await dbResumoFinanceiro(osId);
    const itensRasc = await itensFinalizacaoDb(osId);
    const [finRasc] = await pool.query('SELECT * FROM finalizacao WHERE id_os = ?', [osId]);
    exec.check('Rascunho mantém OS Em andamento / Finalização e não encerra',
      estRasc.status === 'Em andamento' && estRasc.etapa_atual === 'Finalizacao' && finRasc[0].estado === 'Rascunho', estRasc);
    exec.check('Rascunho persiste item de R$ 150,00, justificativa e nenhuma autorização',
      itensRasc.length === 1 && itensRasc[0].valor_unitario === '150.00' && finRasc[0].justificativa_acrescimo === justificativa && finRasc[0].data_autorizacao === null,
      { itens: itensRasc, justificativa: finRasc[0].justificativa_acrescimo, data_autorizacao: finRasc[0].data_autorizacao });
    const corpoRasc = await textoCorpo(paginaAdmin);
    exec.check('Detalhamento do rascunho exibe "Autorização adicional Não confirmada"',
      corpoRasc.includes('Autorização adicional') && corpoRasc.includes('Não confirmada'), corpoRasc.match(/Autorização adicional.{0,80}/)?.[0]);

    // Bloqueio de conclusão sem autorização
    const dialogsAntes = exec.dialogos.length;
    const redeAntes = exec.rede.length;
    await abrirFinalizacao(paginaAdmin, osId);
    await esperarSelector(paginaAdmin, '#budget-items tr');
    exec.check('Retomada carrega item de R$ 150,00 e justificativa', (await texto(paginaAdmin, '#budget-total')) === 'R$ 150,00'
      && await paginaAdmin.$eval('#final-reason', (el) => el.value) === justificativa);
    exec.check('Retomada inicia com autorização desmarcada', await paginaAdmin.$eval('#final-authorized', (el) => el.checked) === false);
    await clicarBotao(paginaAdmin, 'Finalizar OS', { escopo: '#final-form .actions', exato: true });
    await esperar(paginaAdmin, () => document.querySelector('#final-error')?.textContent.includes('Justifique o acréscimo'), { descricao: 'erro de justificativa/autorização obrigatória' });
    exec.check('Conclusão sem autorização é bloqueada com mensagem de justificativa/autorização', true);
    exec.check('Bloqueio não dispara confirmação nem chamada de conclusão',
      exec.dialogos.length === dialogsAntes && !exec.rede.slice(redeAntes).some((r) => r.url.includes(`/ordens-servico/${osId}/finalizacao/concluir`)),
      { dialogs: exec.dialogos.slice(dialogsAntes), rede: exec.rede.slice(redeAntes) });
    const [finAposBloqueio] = await pool.query('SELECT estado, data_autorizacao FROM finalizacao WHERE id_os = ?', [osId]);
    exec.check('OS continua em rascunho sem autorização após tentativa bloqueada', finAposBloqueio[0].estado === 'Rascunho' && finAposBloqueio[0].data_autorizacao === null);
    exec.check('Rascunho não aparece como concluído no resumo financeiro', estRasc.status !== 'Finalizada');
    await screenshot(paginaAdmin, exec, '5-bloqueio-conclusao-sem-autorizacao', logArquivo('05-bloqueio-sem-autorizacao.png'));

    // Registrar autorização adicional
    await paginaAdmin.evaluate(() => document.getElementById('final-error').textContent = '');
    let respAuth = paginaAdmin.waitForResponse((r) => r.url().includes(`/api/v1/ordens-servico/${osId}/finalizacao/autorizacao`) && r.request().method() === 'POST', { timeout: 15000 });
    await clicarBotao(paginaAdmin, 'Autorizar acréscimo', { escopo: '#final-form .actions' });
    const resAuth = await respAuth;
    const corpoAuth = await resAuth.json().catch(() => null);
    exec.check('Autorização adicional retornou 200', resAuth.status() === 200, { status: resAuth.status(), corpo: corpoAuth?.erro });
    await aguardarToast(paginaAdmin, 'Acréscimo autorizado.');
    await esperarHash(paginaAdmin, `#detalhes/${osId}`);
    await esperarSelector(paginaAdmin, '.ux-details');
    await aguardarSemCarregando(paginaAdmin, 'Acréscimo');
    await expandirSecoesDetalhe(paginaAdmin);
    const [finAuth1] = await pool.query('SELECT * FROM finalizacao WHERE id_os = ?', [osId]);
    exec.check('Autorização registra data e autor da sessão',
      finAuth1[0].data_autorizacao !== null && Number(finAuth1[0].id_usuario_autorizacao) === ctx.adminInfo.usuarioId, {
        data: finAuth1[0].data_autorizacao, autor: finAuth1[0].id_usuario_autorizacao,
      });
    const [evAuth1] = await pool.query(`SELECT * FROM eventos_sistema WHERE id_os = ? AND tipo_evento = 'OS_AUTORIZACAO_ACRESCIMO'`, [osId]);
    exec.check('Evento de autorização adicional com autoria (C20)',
      evAuth1.length === 1 && evAuth1[0].id_usuario === ctx.adminInfo.usuarioId && evAuth1[0].autor_snapshot === ctx.adminInfo.nome,
      { quantidade: evAuth1.length, autor: evAuth1[0]?.autor_snapshot });
    const corpoAuthDetalhe = await textoCorpo(paginaAdmin);
    exec.check('Detalhamento exibe autorização confirmada pelo Administrador',
      corpoAuthDetalhe.includes('Autorização adicional') && corpoAuthDetalhe.includes(`Confirmada por ${ctx.adminInfo.nome}`), corpoAuthDetalhe.match(/Autorização adicional.{0,100}/)?.[0]);

    // Editar item para R$ 160,00 e confirmar invalidação
    await abrirFinalizacao(paginaAdmin, osId);
    await esperarSelector(paginaAdmin, '#budget-items tr');
    exec.check('Retomada após autorização recarrega checkbox marcado', await paginaAdmin.$eval('#final-authorized', (el) => el.checked) === true);
    await preencher(paginaAdmin, '#budget-items tr:nth-child(1) .b-v', '160,00');
    await esperar(paginaAdmin, () => document.getElementById('final-diff')?.textContent.includes('60,00'), { descricao: 'diferença de R$ 60,00' });
    exec.check('Editar item para R$ 160,00 recalcula diferença para R$ 60,00 e desmarca autorização local',
      await paginaAdmin.$eval('#final-authorized', (el) => el.checked) === false && (await texto(paginaAdmin, '#final-diff')) === 'R$ 60,00');
    const respRascunho2 = paginaAdmin.waitForResponse((r) => r.url().includes(`/api/v1/ordens-servico/${osId}/finalizacao/rascunho`) && r.request().method() === 'PUT', { timeout: 15000 });
    await clicarBotao(paginaAdmin, 'Salvar como rascunho', { escopo: '#final-form .actions', exato: true });
    const resRascunho2 = await respRascunho2;
    const corpoRascunho2 = await resRascunho2.json().catch(() => null);
    exec.check('Segundo rascunho salvo com sucesso', resRascunho2.status() === 200 && corpoRascunho2?.autorizacaoAdicional === null, {
      status: resRascunho2.status(), autorizacao: corpoRascunho2?.autorizacaoAdicional,
    });
    await aguardarToast(paginaAdmin, 'Rascunho salvo.');
    await esperarHash(paginaAdmin, `#detalhes/${osId}`);
    await esperarSelector(paginaAdmin, '.ux-details');
    await aguardarSemCarregando(paginaAdmin, 'Não confirmada');
    await expandirSecoesDetalhe(paginaAdmin);
    const [finInval] = await pool.query('SELECT * FROM finalizacao WHERE id_os = ?', [osId]);
    const itensInval = await itensFinalizacaoDb(osId);
    exec.check('Servidor invalida automaticamente a autorização anterior ao mudar o item para R$ 160,00',
      finInval[0].data_autorizacao === null && finInval[0].id_usuario_autorizacao === null && itensInval[0].valor_unitario === '160.00',
      { data_autorizacao: finInval[0].data_autorizacao, autor: finInval[0].id_usuario_autorizacao, item: itensInval[0] });
    const corpoInval = await textoCorpo(paginaAdmin);
    exec.check('Detalhamento volta a exibir "Autorização adicional Não confirmada"',
      corpoInval.includes('Autorização adicional') && corpoInval.includes('Não confirmada'), corpoInval.match(/Autorização adicional.{0,80}/)?.[0]);

    // Reautorizar e concluir
    await abrirFinalizacao(paginaAdmin, osId);
    await esperarSelector(paginaAdmin, '#budget-items tr');
    exec.check('Formulário reaberto com autorização desmarcada após invalidação', await paginaAdmin.$eval('#final-authorized', (el) => el.checked) === false);
    respAuth = paginaAdmin.waitForResponse((r) => r.url().includes(`/api/v1/ordens-servico/${osId}/finalizacao/autorizacao`) && r.request().method() === 'POST', { timeout: 15000 });
    await clicarBotao(paginaAdmin, 'Autorizar acréscimo', { escopo: '#final-form .actions' });
    const resAuth2 = await respAuth;
    exec.check('Reautorização retornou 200', resAuth2.status() === 200, { status: resAuth2.status() });
    await aguardarToast(paginaAdmin, 'Acréscimo autorizado.');
    await esperarHash(paginaAdmin, `#detalhes/${osId}`);
    await esperarSelector(paginaAdmin, '.ux-details');
    await aguardarSemCarregando(paginaAdmin, 'Confirmada por');
    await expandirSecoesDetalhe(paginaAdmin);
    const [evAuthTodos] = await pool.query(`SELECT * FROM eventos_sistema WHERE id_os = ? AND tipo_evento = 'OS_AUTORIZACAO_ACRESCIMO' ORDER BY id_evento`, [osId]);
    exec.check('Nova autorização gera novo evento auditado', evAuthTodos.length === 2 && evAuthTodos[1].autor_snapshot === ctx.adminInfo.nome, { eventos: evAuthTodos.length });
    await abrirFinalizacao(paginaAdmin, osId);
    await esperarSelector(paginaAdmin, '#budget-items tr');
    exec.check('Finalização reaberta reconhece a nova autorização marcada', await paginaAdmin.$eval('#final-authorized', (el) => el.checked) === true);
    exec.check('Total executado final é R$ 160,00', (await texto(paginaAdmin, '#budget-total')) === 'R$ 160,00');
    const concluidaAcrescimo = await concluirFinalizacaoUi(paginaAdmin, osId);
    await aguardarToast(paginaAdmin, 'Ordem de serviço finalizada.');
    const estAcresc = await dbResumoFinanceiro(osId);
    const itensFinAcresc = await itensFinalizacaoDb(osId);
    exec.check('OS com acréscimo conclui como Finalizada / Concluída', estAcresc.status === 'Finalizada' && estAcresc.etapa_atual === 'Concluida' && estAcresc.finalizacao_estado === 'Concluida', estAcresc);
    exec.check('Execução persistida com R$ 160,00 e resumo financeiro Executado 16000',
      itensFinAcresc[0].valor_unitario === '160.00'
      && concluidaAcrescimo?.resumoFinanceiro?.situacao === 'executado' && concluidaAcrescimo?.resumoFinanceiro?.valorCentavos === 16000,
      { item: itensFinAcresc[0], resumo: concluidaAcrescimo?.resumoFinanceiro });
    const [orcOriginal] = await pool.query(
      `SELECT i.valor_unitario FROM item_orcamento i JOIN orcamento o ON o.id_orcamento = i.id_orcamento WHERE o.id_os = ?`, [osId],
    );
    exec.check('Orçamento original permanece intacto em R$ 100,00', orcOriginal[0].valor_unitario === '100.00', orcOriginal[0]);
    const corpoAcresc = await textoCorpo(paginaAdmin);
    exec.check('Detalhamento do acréscimo exibe Executado — R$ 160,00', corpoAcresc.includes('Executado — R$ 160,00'), corpoAcresc.match(/Resumo financeiro.{0,80}/)?.[0]);
    await screenshot(paginaAdmin, exec, '5-os-acrescimo-concluida', logArquivo('05-os-acrescimo-concluida.png'));
    exec.evidencia('osAcrescimo', { id: osId, codigo: os.codigo, resumo: concluidaAcrescimo?.resumoFinanceiro, autorizacoes: evAuthTodos.length });
    exec.finalizarPasso();
  }

  // ---------------------------------------------------------------------------
  // ETAPA 6 — Reprovação com motivo e Cortesia
  // ---------------------------------------------------------------------------
  exec.registrarPasso('6', 'Reprovação com motivo (permanece Aberta) e fluxo de Cortesia (R$ 0,00)');
  {
    // Reprovação
    const tituloRep = `Reprovacao E2E ${unico}`;
    const osRep = await abrirNovaOs(paginaAdmin, {
      clienteId: ctx.clientePF.id, funcionarioId: ctx.tecnico.id, titulo: tituloRep,
      problema: 'Notebook com tela trincada.', tipo: 'Notebook', marca: 'Acer', modelo: 'Aspire 3',
    });
    const osRepId = osRep.id;
    ctx.os.reprovacao = { id: osRepId, codigo: osRep.codigo, titulo: tituloRep };
    await abrirContinuarOs(paginaAdmin, osRepId, 'diagnostico');
    await esperarSelector(paginaAdmin, '#diagnostico');
    await preencher(paginaAdmin, '#diagnostico', 'Diagnóstico E2E: tela danificada por impacto.');
    await preencher(paginaAdmin, '#solucao_proposta', 'Substituição completa do display.');
    const respDiagRep = paginaAdmin.waitForResponse((r) => r.url().includes(`/api/v1/ordens-servico/${osRepId}/diagnostico`) && r.request().method() === 'PUT', { timeout: 15000 });
    await clicarBotao(paginaAdmin, 'Salvar diagnóstico', { escopo: '.diagnosis-module form', exato: true });
    await respDiagRep;
    await esperarHash(paginaAdmin, `#detalhes/${osRepId}`);
    await esperarSelector(paginaAdmin, '.ux-details');
    await aguardarSemCarregando(paginaAdmin, 'Diagnóstico E2E');
    await salvarOrcamentoUi(paginaAdmin, osRepId, [
      { tipo: 'Serviço', desc: 'Troca de tela E2E', q: 1, valor: '300,00' },
    ], { total: 'R$ 300,00' });
    await clicarBotao(paginaAdmin, 'Reprovar orçamento', { escopo: '.ux-details' });
    await esperarSelector(paginaAdmin, '#budget-decision', { visible: true });
    await clicarBotao(paginaAdmin, 'Confirmar decisão', { escopo: '#budget-decision' });
    await esperar(paginaAdmin, () => document.querySelector('#budget-decision')?.innerText.includes('Informe o motivo da reprovação'), { descricao: 'exigência de motivo da reprovação' });
    exec.check('Reprovação sem motivo é bloqueada na interface', true);
    const motivo = 'Cliente não autorizou o custo do reparo E2E.';
    await preencher(paginaAdmin, '#budget-reason', motivo);
    const respDecRep = paginaAdmin.waitForResponse((r) => r.url().includes(`/api/v1/ordens-servico/${osRepId}/orcamento/decisao`) && r.request().method() === 'POST', { timeout: 15000 });
    await clicarBotao(paginaAdmin, 'Confirmar decisão', { escopo: '#budget-decision' });
    const resDecRep = await respDecRep;
    const corpoDecRep = await resDecRep.json().catch(() => null);
    exec.check('Decisão de reprovação retornou 200', resDecRep.status() === 200, { status: resDecRep.status(), corpo: corpoDecRep?.erro });
    await esperar(paginaAdmin, () => {
      const corpo = document.body.innerText;
      return !corpo.includes('Carregando dados do servidor') && corpo.includes('Reprovado');
    }, { descricao: 'detalhamento após reprovação' });
    await aguardarToast(paginaAdmin, 'Decisão do orçamento registrada.');
    const estRep = await dbResumoFinanceiro(osRepId);
    const [orcRep] = await pool.query('SELECT * FROM orcamento WHERE id_os = ?', [osRepId]);
    exec.check('Reprovação mantém OS Aberta na etapa Finalização', estRep.status === 'Aberta' && estRep.etapa_atual === 'Finalizacao' && orcRep[0].status === 'Reprovado', estRep);
    exec.check('Motivo da reprovação persistido', orcRep[0].motivo_reprovacao === motivo, orcRep[0].motivo_reprovacao);
    await expandirSecoesDetalhe(paginaAdmin);
    const corpoRepDet = await textoCorpo(paginaAdmin);
    exec.check('Detalhamento exibe status Aberta, etapa Finalização e Orçamento reprovado',
      corpoRepDet.includes('Aberta') && corpoRepDet.includes('Finalização') && corpoRepDet.includes('Orçamento reprovado'), corpoRepDet.match(/Resumo financeiro.{0,80}/)?.[0]);
    const [evDecRep] = await pool.query(`SELECT * FROM eventos_sistema WHERE id_os = ? AND tipo_evento = 'OS_ORCAMENTO_DECIDIDO'`, [osRepId]);
    exec.check('Evento de reprovação registra autoria (C20)', evDecRep[0]?.id_usuario === ctx.adminInfo.usuarioId && evDecRep[0]?.autor_snapshot === ctx.adminInfo.nome, { autor: evDecRep[0]?.autor_snapshot });

    await abrirFinalizacao(paginaAdmin, osRepId);
    exec.check('Finalização de reprovada não oferece itens executados', await paginaAdmin.$('#budget-items') === null);
    await clicarBotao(paginaAdmin, 'Finalizar OS (Reprovada)', { escopo: '#final-form .actions', exato: true });
    await esperar(paginaAdmin, () => document.querySelector('#final-error')?.textContent.includes('considerações finais') || document.querySelector('#final-notes')?.classList.contains('invalid'), { descricao: 'exigência de considerações finais' });
    exec.check('Encerramento reprovado sem considerações é bloqueado', true);
    await preencher(paginaAdmin, '#final-notes', 'Cliente optou por não realizar o reparo. Considerações E2E.');
    const concluidaRep = await concluirFinalizacaoUi(paginaAdmin, osRepId, { aprovada: false });
    await aguardarToast(paginaAdmin, 'Ordem de serviço finalizada.');
    const estRepFin = await dbResumoFinanceiro(osRepId);
    const itensRepFin = await itensFinalizacaoDb(osRepId);
    const [finRep] = await pool.query('SELECT * FROM finalizacao WHERE id_os = ?', [osRepId]);
    exec.check('OS reprovada encerra como Finalizada / Concluída com resultado "Sem reparo" e zero itens',
      estRepFin.status === 'Finalizada' && estRepFin.etapa_atual === 'Concluida' && finRep[0].resultado === 'Sem reparo' && itensRepFin.length === 0,
      { estado: finRep[0].estado, resultado: finRep[0].resultado, itens: itensRepFin.length });
    exec.check('Resumo financeiro de reprovada encerrada é Encerrada sem reparo com valor zero',
      concluidaRep?.resumoFinanceiro?.situacao === 'encerrada_sem_reparo' && concluidaRep?.resumoFinanceiro?.valorCentavos === 0
      && concluidaRep?.resumoFinanceiro?.rotulo === 'Encerrada sem reparo',
      concluidaRep?.resumoFinanceiro);
    const corpoRepFin = await textoCorpo(paginaAdmin);
    exec.check('Detalhamento exibe Encerrada sem reparo — R$ 0,00', corpoRepFin.includes('Encerrada sem reparo — R$ 0,00'), corpoRepFin.match(/Resumo financeiro.{0,80}/)?.[0]);

    // Cortesia
    const tituloCor = `Cortesia E2E ${unico}`;
    const osCor = await abrirNovaOs(paginaAdmin, {
      clienteId: ctx.clientePF.id, funcionarioId: ctx.tecnico.id, titulo: tituloCor,
      problema: 'Notebook lento para inicializar.', tipo: 'Notebook', marca: 'Lenovo', modelo: 'IdeaPad',
    });
    const osCorId = osCor.id;
    ctx.os.cortesia = { id: osCorId, codigo: osCor.codigo, titulo: tituloCor };
    await abrirContinuarOs(paginaAdmin, osCorId, 'diagnostico');
    await esperarSelector(paginaAdmin, '#diagnostico');
    await preencher(paginaAdmin, '#diagnostico', 'Diagnóstico E2E: excesso de programas na inicialização.');
    await preencher(paginaAdmin, '#solucao_proposta', 'Limpeza e otimização sem custo.');
    const respDiagCor = paginaAdmin.waitForResponse((r) => r.url().includes(`/api/v1/ordens-servico/${osCorId}/diagnostico`) && r.request().method() === 'PUT', { timeout: 15000 });
    await clicarBotao(paginaAdmin, 'Salvar diagnóstico', { escopo: '.diagnosis-module form', exato: true });
    await respDiagCor;
    await esperarHash(paginaAdmin, `#detalhes/${osCorId}`);
    await esperarSelector(paginaAdmin, '.ux-details');
    await aguardarSemCarregando(paginaAdmin, 'Diagnóstico E2E');
    await salvarOrcamentoUi(paginaAdmin, osCorId, [
      { tipo: 'Serviço', desc: 'Limpeza gratuita E2E', q: 1, valor: '0,00' },
    ], { total: 'R$ 0,00' });
    await aguardarSemCarregando(paginaAdmin, 'Cortesia');
    const corpoCorOrc = await textoCorpo(paginaAdmin);
    exec.check('Orçamento de R$ 0,00 pendente é exibido como Cortesia', corpoCorOrc.includes('Cortesia') && corpoCorOrc.includes('R$ 0,00'), corpoCorOrc.match(/Resumo financeiro.{0,80}/)?.[0]);
    await decidirOrcamentoUi(paginaAdmin, osCorId, 'Aprovado');
    await aguardarToast(paginaAdmin, 'Decisão do orçamento registrada.');
    await abrirFinalizacao(paginaAdmin, osCorId);
    await esperarSelector(paginaAdmin, '#budget-items tr');
    exec.check('Finalização da cortesia inicia com total executado R$ 0,00', (await texto(paginaAdmin, '#budget-total')) === 'R$ 0,00');
    await preencher(paginaAdmin, '#final-solution', 'Limpeza e otimização realizadas sem custo.');
    await preencher(paginaAdmin, '#final-notes', 'Atendimento cortesia E2E.');
    const concluidaCor = await concluirFinalizacaoUi(paginaAdmin, osCorId);
    await aguardarToast(paginaAdmin, 'Ordem de serviço finalizada.');
    const estCor = await dbResumoFinanceiro(osCorId);
    const itensCor = await itensFinalizacaoDb(osCorId);
    exec.check('OS cortesia conclui como Finalizada / Concluída', estCor.status === 'Finalizada' && estCor.etapa_atual === 'Concluida' && estCor.finalizacao_estado === 'Concluida', estCor);
    exec.check('Item executado de cortesia permanece com valor zero', itensCor.length === 1 && itensCor[0].valor_unitario === '0.00' && itensCor[0].subtotal === '0.00', itensCor[0]);
    exec.check('Resumo financeiro da cortesia é Cortesia com valor zero',
      concluidaCor?.resumoFinanceiro?.situacao === 'cortesia' && concluidaCor?.resumoFinanceiro?.rotulo === 'Cortesia' && concluidaCor?.resumoFinanceiro?.valorCentavos === 0,
      concluidaCor?.resumoFinanceiro);
    const corpoCorFin = await textoCorpo(paginaAdmin);
    exec.check('Detalhamento exibe Cortesia — R$ 0,00', corpoCorFin.includes('Cortesia — R$ 0,00'), corpoCorFin.match(/Resumo financeiro.{0,80}/)?.[0]);
    await screenshot(paginaAdmin, exec, '6-os-cortesia-concluida', logArquivo('06-os-cortesia-concluida.png'));
    exec.evidencia('reprovacao', { id: osRepId, codigo: osRep.codigo, resumo: concluidaRep?.resumoFinanceiro });
    exec.evidencia('cortesia', { id: osCorId, codigo: osCor.codigo, resumo: concluidaCor?.resumoFinanceiro });
    exec.finalizarPasso();
  }

  // ---------------------------------------------------------------------------
  // ETAPA 7 — Concorrência entre duas abas com ETag / 412
  // ---------------------------------------------------------------------------
  exec.registrarPasso('7', 'Concorrência em duas abas na mesma OS: gravação da aba 1 vence e aba 2 recebe 412');
  {
    const tituloOriginal = `Concorrencia E2E ${unico} Original`;
    const os = await abrirNovaOs(paginaAdmin, {
      clienteId: ctx.clientePF.id, funcionarioId: ctx.tecnico.id, titulo: tituloOriginal,
      problema: 'Teste de concorrência otimista com duas abas.',
    });
    const osId = os.id;
    ctx.os.concorrencia = { id: osId, codigo: os.codigo, titulo: tituloOriginal };

    tab2Concorrencia = await novaPagina(contextoAdmin, 'admin-aba2');
    await tab2Concorrencia.goto(`${BASE_URL}/#editar/${osId}`, { waitUntil: 'domcontentloaded' });
    await esperarSelector(tab2Concorrencia, '#titulo');
    await esperar(tab2Concorrencia, (titulo) => document.getElementById('titulo')?.value === titulo && !document.body.innerText.includes('Carregando dados do servidor'), { args: [tituloOriginal], descricao: 'formulário da aba 2' });

    await paginaAdmin.bringToFront();
    await clicarBotao(paginaAdmin, 'Editar OS', { escopo: '.ux-toolbar' });
    await esperarHash(paginaAdmin, `#editar/${osId}`);
    await esperarSelector(paginaAdmin, '#titulo');
    exec.check('Aba 1 carregou o título original', await paginaAdmin.$eval('#titulo', (el) => el.value) === tituloOriginal);
    const etags = await Promise.all([
      paginaAdmin.evaluate((id) => SystemOSApi.etags.get(`os:${id}`), osId),
      tab2Concorrencia.evaluate((id) => SystemOSApi.etags.get(`os:${id}`), osId),
    ]);
    exec.check('As duas abas mantêm o mesmo ETag inicial da OS', Boolean(etags[0]) && etags[0] === etags[1], etags);

    const tituloAba1 = `${tituloOriginal} Aba 1`;
    await preencher(paginaAdmin, '#titulo', tituloAba1);
    const respAba1 = paginaAdmin.waitForResponse((r) => r.url().includes(`/api/v1/ordens-servico/${osId}/dados-iniciais`) && r.request().method() === 'PUT', { timeout: 15000 });
    await clicarBotao(paginaAdmin, 'Salvar Alterações', { escopo: '.os-module form', exato: true });
    const resAba1 = await respAba1;
    exec.check('Aba 1 gravou com sucesso (200)', resAba1.status() === 200, { status: resAba1.status() });
    await esperarHash(paginaAdmin, `#detalhes/${osId}`);
    await esperarSelector(paginaAdmin, '.ux-details');
    await aguardarSemCarregando(paginaAdmin, tituloAba1);
    const [osAba1Db] = await pool.query('SELECT titulo FROM ordem_servico WHERE id_os = ?', [osId]);
    exec.check('Título da Aba 1 persistido', osAba1Db[0].titulo === tituloAba1, osAba1Db[0]);

    const tituloAba2 = `${tituloOriginal} Aba 2`;
    await tab2Concorrencia.bringToFront();
    await preencher(tab2Concorrencia, '#titulo', tituloAba2);
    const dialogsAba2Antes = exec.dialogos.filter((d) => d.pagina === 'admin-aba2').length;
    const respAba2 = tab2Concorrencia.waitForResponse((r) => r.url().includes(`/api/v1/ordens-servico/${osId}/dados-iniciais`) && r.request().method() === 'PUT', { timeout: 15000 });
    await clicarBotao(tab2Concorrencia, 'Salvar Alterações', { escopo: '.os-module form', exato: true });
    const resAba2 = await respAba2;
    const corpoAba2 = await resAba2.json().catch(() => null);
    exec.check('Aba 2 com ETag antigo recebe HTTP 412', resAba2.status() === 412, { status: resAba2.status(), corpo: corpoAba2 });
    await esperar(tab2Concorrencia, () => document.querySelector('.toast')?.textContent.includes('alterados por outra sessão'), { descricao: 'toast de conflito 412 na aba 2' });
    exec.check('Tratamento visual exibe toast de alteração por outra sessão',
      (await texto(tab2Concorrencia, '.toast')).includes('Os dados foram alterados por outra sessão. Recarregue para ver a versão atual.'));
    await esperarSelector(tab2Concorrencia, '#precondition-conflict-modal', { visible: true });
    const modal412 = await texto(tab2Concorrencia, '#precondition-conflict-modal');
    exec.check('Confirmação visual oferece recarregar a versão atualizada',
      modal412.includes('alterados por outra pessoa') && modal412.includes('Deseja recarregar a versão atualizada?')
      && modal412.includes('Continuar nesta tela') && modal412.includes('Recarregar'),
      modal412);
    await clicarBotao(tab2Concorrencia, 'Continuar nesta tela', { escopo: '#precondition-conflict-modal', exato: true });
    await esperar(tab2Concorrencia, () => !document.getElementById('precondition-conflict-modal'), { descricao: 'fechamento da confirmação 412' });
    const [osFinalDb] = await pool.query('SELECT titulo FROM ordem_servico WHERE id_os = ?', [osId]);
    exec.check('Gravação da Aba 2 não sobrescreve a da Aba 1', osFinalDb[0].titulo === tituloAba1 && osFinalDb[0].titulo !== tituloAba2, osFinalDb[0]);
    const [evDados] = await pool.query(`SELECT * FROM eventos_sistema WHERE id_os = ? AND tipo_evento = 'OS_DADOS_INICIAIS_ATUALIZADOS'`, [osId]);
    exec.check('Apenas uma atualização foi registrada na auditoria', evDados.length === 1 && evDados[0].autor_snapshot === ctx.adminInfo.nome, { eventos: evDados.length });
    exec.evidencia('concorrencia', { osId, etagInicial: etags[0], statusAba1: resAba1.status(), statusAba2: resAba2.status(), dialogo: modal412, tituloPersistido: osFinalDb[0].titulo });
    await screenshot(tab2Concorrencia, exec, '7-conflito-412-aba2', logArquivo('07-conflito-412-aba2.png'));
    await tab2Concorrencia.close();
    tab2Concorrencia = null;
    exec.finalizarPasso();
  }

  // ---------------------------------------------------------------------------
  // ETAPA 8 — Inativação bloqueada com OS vinculada, inativação válida sem OS e auditoria
  // ---------------------------------------------------------------------------
  exec.registrarPasso('8', 'Inativação bloqueada com OS não concluída (409) e transferência, inativação válida sem OS, Painel, Eventos e C18/C19');
  {
    const tituloPend = `OS Pendente Inativacao E2E ${unico}`;
    const osPend = await abrirNovaOs(paginaAdmin, {
      clienteId: ctx.clientePF.id, funcionarioId: ctx.tecnico.id, titulo: tituloPend,
      problema: 'OS aberta para validar inativação com pendência.',
    });
    const osPendId = osPend.id;
    ctx.os.pendente = { id: osPendId, codigo: osPend.codigo, titulo: tituloPend };
    const osConcId = ctx.os.concorrencia.id;

    // Sessão do técnico ativa: ele próprio registra o diagnóstico da OS pendente (autoria C20)
    const sessaoAntes = await sessaoApi(paginaTec, '/sessoes/atual');
    exec.check('Sessão do técnico continua ativa na segunda janela antes da inativação', sessaoAntes.status === 200 && sessaoAntes.corpo?.usuario?.funcionarioId === ctx.tecnico.id, {
      status: sessaoAntes.status, usuario: sessaoAntes.corpo?.usuario,
    });
    await paginaTec.evaluate((id) => go('diagnostico', id), osPendId);
    await esperarHash(paginaTec, `#diagnostico/${osPendId}`);
    await esperarSelector(paginaTec, '#diagnostico');
    const diagTec = 'Diagnóstico realizado pelo técnico E2E antes da inativação.';
    await preencher(paginaTec, '#diagnostico', diagTec);
    await preencher(paginaTec, '#solucao_proposta', 'Aguardando orçamento do Administrador.');
    const respDiagTec = paginaTec.waitForResponse((r) => r.url().includes(`/api/v1/ordens-servico/${osPendId}/diagnostico`) && r.request().method() === 'PUT', { timeout: 15000 });
    await clicarBotao(paginaTec, 'Salvar diagnóstico', { escopo: '.diagnosis-module form', exato: true });
    const resDiagTec = await respDiagTec;
    exec.check('Técnico Padrão salva diagnóstico da própria OS com sucesso', resDiagTec.status() === 200, { status: resDiagTec.status() });
    await esperarHash(paginaTec, `#detalhes/${osPendId}`);
    await esperarSelector(paginaTec, '.ux-details');
    await aguardarSemCarregando(paginaTec, diagTec.slice(0, 30));
    const [evDiagTec] = await pool.query(
      `SELECT * FROM eventos_sistema WHERE id_os = ? AND tipo_evento = 'OS_DIAGNOSTICO_SALVO' ORDER BY id_evento DESC LIMIT 1`, [osPendId],
    );
    exec.check('Evento do diagnóstico registra o técnico como autor real (C20)',
      Number(evDiagTec[0].id_usuario) === ctx.tecnico.usuarioId && evDiagTec[0].autor_snapshot === ctx.tecnico.nome,
      { id_usuario: evDiagTec[0].id_usuario, autor_snapshot: evDiagTec[0].autor_snapshot });
    const [osPendAposDiag] = await pool.query('SELECT * FROM ordem_servico WHERE id_os = ?', [osPendId]);
    exec.check('OS pendente permanece Aberta (etapa Orçamento) para o teste de inativação',
      osPendAposDiag[0].status === 'Aberta' && osPendAposDiag[0].etapa_atual === 'Orcamento', { status: osPendAposDiag[0].status, etapa: osPendAposDiag[0].etapa_atual });

    const [pendentesAntes] = await pool.query(
      `SELECT id_os, codigo_os FROM ordem_servico WHERE id_funcionario = ? AND status <> 'Finalizada' ORDER BY id_os`, [ctx.tecnico.id],
    );
    exec.check('Técnico possui OS não encerradas pendentes (inclui a OS designada)', pendentesAntes.some((o) => Number(o.id_os) === osPendId), pendentesAntes);
    exec.evidencia('pendentesAntes', pendentesAntes);

    const [sessoesAntesDb] = await pool.query('SELECT COUNT(*) AS total FROM sessao WHERE id_usuario = ?', [ctx.tecnico.usuarioId]);
    exec.check('Há sessão persistida do técnico antes da inativação', Number(sessoesAntesDb[0].total) >= 1, sessoesAntesDb[0]);

    // Nova regra: inativação bloqueada enquanto houver OS não concluída
    await abrirPerfilFuncionario(paginaAdmin, ctx.tecnico.nome);
    await esperarSelector(paginaAdmin, '.employee-module .client-profile-actions button.danger');
    exec.check('Perfil do técnico oferece "Inativar Funcionário" para Administrador',
      (await texto(paginaAdmin, '.employee-module .client-profile-actions button.danger')) === 'Inativar Funcionário');
    const respInativarTec = paginaAdmin.waitForResponse((r) => r.url().endsWith(`/api/v1/funcionarios/${ctx.tecnico.id}/situacao`) && r.request().method() === 'PATCH', { timeout: 20000 });
    await clicarBotao(paginaAdmin, 'Inativar Funcionário', { escopo: '.employee-module .client-profile-actions', exato: true });
    const resInativarTec = await respInativarTec;
    const corpoInativarTec = await resInativarTec.json().catch(() => null);
    const mensagemVinculo = 'Não é possível desativar este funcionário, pois existem ordens de serviço não concluídas sob sua responsabilidade. Finalize ou transfira os atendimentos pendentes para outro funcionário ativo antes de prosseguir.';
    exec.check('Inativação do técnico com OS não concluída é recusada com HTTP 409 FUNCIONARIO_COM_ORDENS_NAO_CONCLUIDAS',
      resInativarTec.status() === 409
      && corpoInativarTec?.erro?.motivo === 'FUNCIONARIO_COM_ORDENS_NAO_CONCLUIDAS'
      && corpoInativarTec?.erro?.mensagem === mensagemVinculo,
      { status: resInativarTec.status(), erro: corpoInativarTec?.erro });
    await aguardarToast(paginaAdmin, mensagemVinculo);
    const botaoBloqueado = await paginaAdmin.$eval('.employee-module .client-profile-actions button.danger', (b) => ({ disabled: b.disabled, title: b.title }));
    exec.check('Botão Inativar fica desabilitado com título explicativo após 409',
      botaoBloqueado.disabled === true && botaoBloqueado.title === mensagemVinculo, botaoBloqueado);

    const [tecInativo] = await pool.query(
      `SELECT f.status, u.id_usuario FROM funcionario f JOIN usuario u ON u.id_funcionario = f.id_funcionario WHERE f.id_funcionario = ?`, [ctx.tecnico.id],
    );
    exec.check('Funcionário técnico permanece Ativo após bloqueio', tecInativo[0].status === 'Ativo', tecInativo[0]);
    const [sessoesDepoisDb] = await pool.query('SELECT COUNT(*) AS total FROM sessao WHERE id_usuario = ?', [ctx.tecnico.usuarioId]);
    exec.check('Sessão do técnico não é revogada quando a inativação é recusada', Number(sessoesDepoisDb[0].total) >= 1, sessoesDepoisDb[0]);
    const [evInativacao] = await pool.query(
      `SELECT * FROM eventos_sistema WHERE id_funcionario = ? AND tipo_evento = 'FUNCIONARIO_SITUACAO_ALTERADA' ORDER BY id_evento DESC LIMIT 1`, [ctx.tecnico.id],
    );
    exec.check('Nenhum evento de inativação é registrado no bloqueio', !evInativacao[0], evInativacao[0] || null);
    const sessaoPreservadaApi = await sessaoApi(paginaTec, '/sessoes/atual');
    exec.check('API mantém a sessão do técnico válida após o bloqueio', sessaoPreservadaApi.status === 200, { status: sessaoPreservadaApi.status });
    const [[osPendVinculo]] = await pool.query('SELECT id_funcionario FROM ordem_servico WHERE id_os = ?', [osPendId]);
    exec.check('OS pendente permanece vinculada ao técnico bloqueado', Number(osPendVinculo.id_funcionario) === ctx.tecnico.id, osPendVinculo);
    await esperarSelector(paginaAdmin, '#api-modal', { visible: true });
    const modalPendentes = await texto(paginaAdmin, '#api-modal');
    exec.check('Modal de transferência lista a OS não concluída do técnico',
      modalPendentes.includes('OS pendentes de transferência') && modalPendentes.includes(osPend.codigo),
      modalPendentes.slice(0, 400));
    await clicarBotao(paginaAdmin, 'Fechar', { escopo: '#api-modal' });
    await esperar(paginaAdmin, () => !document.getElementById('api-modal'), { descricao: 'fechamento do modal de transferência' });

    // Inativação válida em técnico sem OS vinculada
    const cpfSemOs = await criarDocUnico('CPF');
    const nomeSemOs = `Tecnico Sem OS E2E ${unico}`;
    const loginSemOs = `sem.os.e2e.${unico}@systemos.local`;
    const senhaSemOs = `InicialSemOS!${unico}`;
    await nav(paginaAdmin, 'Funcionários');
    await esperarSelector(paginaAdmin, '#employee-results tbody tr');
    await clicarBotao(paginaAdmin, '+ Novo Funcionário', { escopo: '.employee-module', exato: true });
    await esperarHash(paginaAdmin, '#funcionarios-novo');
    await esperarSelector(paginaAdmin, '#cargo');
    await preencher(paginaAdmin, '#cargo', 'Técnico');
    await preencher(paginaAdmin, '#nome', nomeSemOs);
    await preencher(paginaAdmin, '#doc', cpfSemOs);
    await preencher(paginaAdmin, '#login', loginSemOs);
    await preencher(paginaAdmin, '#senha', senhaSemOs);
    await preencher(paginaAdmin, '#email', loginSemOs);
    await preencherEndereco(paginaAdmin, {
      cep: '62920000', logradouro: `Rua Sem OS E2E ${unico}`, numero: `${Number(unico.slice(-3)) + 500}`,
      complemento: '', bairro: 'Centro', cidade: 'Aracati', uf: 'CE',
    });
    const respSemOs = paginaAdmin.waitForResponse((r) => r.url().endsWith('/api/v1/funcionarios') && r.request().method() === 'POST', { timeout: 20000 });
    await clicarBotao(paginaAdmin, 'Salvar Cadastro', { escopo: '.employee-form .actions', exato: true });
    const resSemOs = await respSemOs;
    const corpoSemOs = await resSemOs.json().catch(() => null);
    exec.check('Cadastro do técnico sem OS retornou 201', resSemOs.status() === 201, { status: resSemOs.status(), corpo: corpoSemOs });
    const tecnicoSemOsId = corpoSemOs.id;
    ctx.tecnicoSemOs = { id: tecnicoSemOsId, nome: nomeSemOs, login: loginSemOs };
    await esperarHash(paginaAdmin, '#funcionarios-perfil/');
    await esperar(paginaAdmin, (nome) => document.querySelector('.profile-summary h1')?.textContent.includes(nome) && !document.body.innerText.includes('Carregando dados do servidor'), { args: [nomeSemOs], descricao: 'perfil do técnico sem OS' });
    const [[semOsCriado]] = await pool.query('SELECT status FROM funcionario WHERE id_funcionario = ?', [tecnicoSemOsId]);
    exec.check('Técnico sem OS criado ativo', semOsCriado.status === 'Ativo', semOsCriado);
    const respInativarSemOs = paginaAdmin.waitForResponse((r) => r.url().endsWith(`/api/v1/funcionarios/${tecnicoSemOsId}/situacao`) && r.request().method() === 'PATCH', { timeout: 20000 });
    await clicarBotao(paginaAdmin, 'Inativar Funcionário', { escopo: '.employee-module .client-profile-actions', exato: true });
    const resInativarSemOs = await respInativarSemOs;
    const corpoInativarSemOs = await resInativarSemOs.json().catch(() => null);
    exec.check('Inativação válida de técnico sem OS retorna 200 com status Inativo',
      resInativarSemOs.status() === 200 && corpoInativarSemOs?.status === 'Inativo'
      && Number(corpoInativarSemOs?.ordensNaoEncerradasPendentes?.total) === 0,
      { status: resInativarSemOs.status(), corpo: corpoInativarSemOs });
    await aguardarToast(paginaAdmin, 'Funcionário inativo.');
    exec.check('Inativação válida não abre modal de transferência', await paginaAdmin.$('#api-modal') === null);
    const [[semOsInativo]] = await pool.query('SELECT status FROM funcionario WHERE id_funcionario = ?', [tecnicoSemOsId]);
    exec.check('Técnico sem OS marcado como Inativo no banco', semOsInativo.status === 'Inativo', semOsInativo);
    const [evInativacaoSemOs] = await pool.query(
      `SELECT * FROM eventos_sistema WHERE id_funcionario = ? AND tipo_evento = 'FUNCIONARIO_SITUACAO_ALTERADA' ORDER BY id_evento DESC LIMIT 1`, [tecnicoSemOsId],
    );
    exec.check('Evento de inativação válida com autoria do Administrador (C20)',
      evInativacaoSemOs[0]?.id_usuario === ctx.adminInfo.usuarioId && evInativacaoSemOs[0]?.autor_snapshot === ctx.adminInfo.nome && evInativacaoSemOs[0]?.descricao.includes('Inativo'),
      { descricao: evInativacaoSemOs[0]?.descricao, autor: evInativacaoSemOs[0]?.autor_snapshot });
    const [[semOsVinculos]] = await pool.query('SELECT COUNT(*) AS total FROM ordem_servico WHERE id_funcionario = ?', [tecnicoSemOsId]);
    exec.check('Técnico inativado não possui OS vinculada', Number(semOsVinculos.total) === 0, semOsVinculos);

    const detalhePend = await sessaoApi(paginaAdmin, `/ordens-servico/${osPendId}`);
    exec.check('OS pendente permanece sob responsabilidade do técnico ativo', detalhePend.corpo?.responsavel?.id === ctx.tecnico.id, detalhePend.corpo?.responsavel);
    const [evReatrib] = await pool.query(
      `SELECT * FROM eventos_sistema WHERE id_os = ? AND tipo_evento = 'OS_RESPONSAVEL_REATRIBUIDO'`, [osPendId],
    );
    exec.check('Nenhuma reatribuição foi registrada para a OS pendente', evReatrib.length === 0, evReatrib);

    // Painel
    await nav(paginaAdmin, 'Página Inicial');
    await esperarHash(paginaAdmin, '#home');
    await esperarSelector(paginaAdmin, '.dashboard .stat-card');
    await aguardarSemCarregando(paginaAdmin, 'Ações Rápidas');
    const painelApi = await sessaoApi(paginaAdmin, '/painel/resumo');
    exec.check('GET /painel/resumo retornou 200', painelApi.status === 200, { status: painelApi.status });
    const [[contagemAberta], [contagemAndamento], [contagemFinalizada]] = await Promise.all([
      pool.query(`SELECT COUNT(*) AS n FROM ordem_servico WHERE status = 'Aberta'`),
      pool.query(`SELECT COUNT(*) AS n FROM ordem_servico WHERE status = 'Em andamento'`),
      pool.query(`SELECT COUNT(*) AS n FROM ordem_servico WHERE status = 'Finalizada'`),
    ]);
    const contagensDb = { abertas: Number(contagemAberta[0].n), emAndamento: Number(contagemAndamento[0].n), finalizadas: Number(contagemFinalizada[0].n) };
    exec.check('Contagens do Painel na API conferem com o banco',
      painelApi.corpo?.contagens?.abertas === contagensDb.abertas
      && painelApi.corpo?.contagens?.emAndamento === contagensDb.emAndamento
      && painelApi.corpo?.contagens?.finalizadas === contagensDb.finalizadas,
      { api: painelApi.corpo?.contagens, db: contagensDb });
    const cartoesUi = await paginaAdmin.$$eval('.dash-stats .stat-card', (cards) => cards.map((c) => ({
      titulo: c.querySelector('h3')?.textContent.trim(),
      valor: c.querySelector('.stat')?.textContent.trim(),
    })));
    exec.check('Cartões do Painel exibem as contagens formatadas',
      cartoesUi.find((c) => c.titulo === 'OS ABERTAS')?.valor === String(contagensDb.abertas).padStart(2, '0')
      && cartoesUi.find((c) => c.titulo === 'EM ANDAMENTO')?.valor === String(contagensDb.emAndamento).padStart(2, '0')
      && cartoesUi.find((c) => c.titulo === 'FINALIZADAS')?.valor === String(contagensDb.finalizadas).padStart(2, '0'),
      { cartoes: cartoesUi, db: contagensDb });
    exec.check('Painel mantém somente OS não finalizadas em "Abertas e em Andamento"',
      (painelApi.corpo?.ultimasAbertas || []).every((o) => o.status !== 'Finalizada') && (painelApi.corpo?.ultimasAbertas || []).length <= 4,
      (painelApi.corpo?.ultimasAbertas || []).map((o) => ({ id: o.id, status: o.status })));
    const linhasPainel = await paginaAdmin.$$eval('.dash-table tbody tr', (trs) => trs.map((tr) => tr.innerText.replace(/\s+/g, ' ').trim()));
    exec.check('Tabela do Painel lista as mesmas OS abertas da API',
      linhasPainel.length === (painelApi.corpo?.ultimasAbertas || []).length
      && (painelApi.corpo?.ultimasAbertas || []).every((o) => linhasPainel.some((linha) => linha.includes(o.codigo))),
      { linhas: linhasPainel.length, api: (painelApi.corpo?.ultimasAbertas || []).map((o) => o.codigo) });
    await screenshot(paginaAdmin, exec, '8-painel-final', logArquivo('08-painel-final.png'));

    // Eventos do Sistema (paginação, filtros e autoria C20)
    await nav(paginaAdmin, 'Eventos do Sistema');
    await esperarHash(paginaAdmin, '#eventos');
    await esperarSelector(paginaAdmin, '#event-results tbody tr');
    const eventoApiPag1 = await sessaoApi(paginaAdmin, '/eventos?pagina=1&porPagina=10');
    exec.check('Tela de eventos carrega primeira página paginada', eventoApiPag1.status === 200 && eventoApiPag1.corpo.itens.length <= 10 && eventoApiPag1.corpo.total > 10, {
      total: eventoApiPag1.corpo?.total, itens: eventoApiPag1.corpo?.itens?.length,
    });
    const paginaNumero1 = await texto(paginaAdmin, '#event-results .page-number');
    exec.check('Paginação exibe "1 / N"', /^1 \/ \d+$/.test(paginaNumero1), paginaNumero1);
    const primeiraLinhaPag1 = await paginaAdmin.$eval('#event-results tbody tr', (tr) => tr.innerText.replace(/\s+/g, ' ').trim());
    const respPag2 = paginaAdmin.waitForResponse((r) => r.url().includes('/api/v1/eventos?') && r.url().includes('pagina=2'), { timeout: 10000 });
    await paginaAdmin.evaluate(() => {
      const botoes = [...document.querySelectorAll('#event-results .client-pagination button')];
      botoes[botoes.length - 1].click();
    });
    await respPag2;
    await esperar(paginaAdmin, () => document.querySelector('#event-results .page-number')?.textContent.trim().startsWith('2 /'), { descricao: 'página 2 dos eventos' });
    const primeiraLinhaPag2 = await paginaAdmin.$eval('#event-results tbody tr', (tr) => tr.innerText.replace(/\s+/g, ' ').trim());
    exec.check('Navegação para a página 2 carrega registros diferentes', primeiraLinhaPag2 !== primeiraLinhaPag1);

    // Filtro por tipo OS_DIAGNOSTICO_SALVO: primeiro registro deve ser do técnico
    await preencher(paginaAdmin, '#event-type', 'OS_DIAGNOSTICO_SALVO');
    const respFiltroDiag = paginaAdmin.waitForResponse((r) => r.url().includes('/api/v1/eventos?') && r.url().includes('tipoEvento=OS_DIAGNOSTICO_SALVO'), { timeout: 10000 });
    await clicarBotao(paginaAdmin, 'Filtrar', { escopo: 'form.client-filter', exato: true });
    await respFiltroDiag;
    await esperar(paginaAdmin, () => {
      const linhas = [...document.querySelectorAll('#event-results tbody tr')];
      return linhas.length > 0 && linhas.every((tr) => tr.children[2]?.textContent.trim() === 'OS_DIAGNOSTICO_SALVO');
    }, { descricao: 'filtro por tipo OS_DIAGNOSTICO_SALVO' });
    const linhasDiag = await paginaAdmin.$$eval('#event-results tbody tr', (trs) => trs.map((tr) => [...tr.children].map((td) => td.innerText.replace(/\s+/g, ' ').trim())));
    exec.check('Filtro de eventos por tipo funciona e exibe autoria do técnico (C20)',
      linhasDiag[0]?.[1] === ctx.tecnico.nome && linhasDiag.some((l) => l[1] === ctx.adminInfo.nome),
      linhasDiag.slice(0, 5).map((l) => ({ usuario: l[1], tipo: l[2], descricao: l[3] })));

    await preencher(paginaAdmin, '#event-type', 'OS_ARQUIVADA');
    const respFiltroArq = paginaAdmin.waitForResponse((r) => r.url().includes('/api/v1/eventos?') && r.url().includes('tipoEvento=OS_ARQUIVADA'), { timeout: 10000 });
    await clicarBotao(paginaAdmin, 'Filtrar', { escopo: 'form.client-filter', exato: true });
    await respFiltroArq;
    await esperar(paginaAdmin, () => {
      const linhas = [...document.querySelectorAll('#event-results tbody tr')];
      return linhas.length > 0 && linhas.every((tr) => tr.children[2]?.textContent.trim() === 'OS_ARQUIVADA');
    }, { descricao: 'filtro por tipo OS_ARQUIVADA' });
    const textoEventosArq = await texto(paginaAdmin, '#event-results');
    exec.check('Evento de arquivamento aparece no filtro com autor Administrador', textoEventosArq.includes(ctx.adminInfo.nome), textoEventosArq.slice(0, 300));
    await preencher(paginaAdmin, '#event-type', '');
    await clicarBotao(paginaAdmin, 'Filtrar', { escopo: 'form.client-filter', exato: true });
    await esperarSelector(paginaAdmin, '#event-results tbody tr');
    const corpoEventos = await textoCorpo(paginaAdmin);
    exec.check('Eventos do Sistema não expõem senhas', !Object.values(ctx.senhas).some((s) => corpoEventos.includes(s)), Object.keys(ctx.senhas));
    const eventosApiPorOs = await sessaoApi(paginaAdmin, `/eventos?ordemServicoId=${osPendId}&porPagina=100`);
    const evDiagNaApi = (eventosApiPorOs.corpo?.itens || []).find((e) => e.tipoEvento === 'OS_DIAGNOSTICO_SALVO');
    exec.check('API de eventos preserva snapshot do técnico mesmo após tentativa de inativação bloqueada',
      evDiagNaApi?.autor?.nome === ctx.tecnico.nome && evDiagNaApi?.autor?.usuarioId === ctx.tecnico.usuarioId,
      evDiagNaApi?.autor);
    await screenshot(paginaAdmin, exec, '8-eventos-sistema', logArquivo('08-eventos-sistema.png'));

    // C20: eventos cadastrais e autores dos eventos criados
    const [evClientes] = await pool.query(
      `SELECT id_usuario, autor_snapshot, tipo_evento FROM eventos_sistema WHERE id_cliente IN (?, ?)`, [ctx.clientePF.id, ctx.clientePJ.id],
    );
    exec.check('Eventos cadastrais dos clientes têm autoria do Administrador (C20)',
      evClientes.length >= 4 && evClientes.every((e) => Number(e.id_usuario) === ctx.adminInfo.usuarioId && e.autor_snapshot === ctx.adminInfo.nome),
      evClientes.map((e) => ({ tipo: e.tipo_evento, autor: e.autor_snapshot })));
    const [evFunc] = await pool.query(
      `SELECT id_usuario, autor_snapshot, tipo_evento, descricao FROM eventos_sistema WHERE id_funcionario = ? ORDER BY id_evento`, [ctx.tecnico.id],
    );
    const evFuncAdmin = evFunc.filter((e) => e.tipo_evento !== 'SENHA_ALTERADA');
    const evFuncAutoSenha = evFunc.filter((e) => e.tipo_evento === 'SENHA_ALTERADA');
    exec.check('Eventos administrativos do técnico têm autoria do Administrador; troca da própria senha tem autoria do técnico (C20)',
      evFuncAdmin.length >= 2 && evFuncAdmin.every((e) => Number(e.id_usuario) === ctx.adminInfo.usuarioId && e.autor_snapshot === ctx.adminInfo.nome)
      && evFuncAutoSenha.length === 1 && Number(evFuncAutoSenha[0].id_usuario) === ctx.tecnico.usuarioId && evFuncAutoSenha[0].autor_snapshot === ctx.tecnico.nome
      && !evFunc.some((e) => Object.values(ctx.senhas).some((s) => (e.descricao || '').includes(s))),
      evFunc.map((e) => ({ tipo: e.tipo_evento, autor: e.autor_snapshot, usuarioId: Number(e.id_usuario) })));
    const osCriadas = Object.values(ctx.os).map((o) => o.id);
    const marcas = osCriadas.map(() => '?').join(',');
    const [evOs] = await pool.query(
      `SELECT id_os, id_usuario, autor_snapshot, tipo_evento FROM eventos_sistema WHERE id_os IN (${marcas}) ORDER BY id_evento`, osCriadas,
    );
    const evTechDiag = evOs.filter((e) => Number(e.id_usuario) === ctx.tecnico.usuarioId);
    exec.check('Somente o diagnóstico executado pelo técnico tem autoria dele; demais eventos são do Administrador (C20)',
      evTechDiag.length === 1 && evTechDiag[0].tipo_evento === 'OS_DIAGNOSTICO_SALVO' && evTechDiag[0].autor_snapshot === ctx.tecnico.nome
      && evOs.filter((e) => e.id_os !== osPendId || e.tipo_evento !== 'OS_DIAGNOSTICO_SALVO').every((e) => Number(e.id_usuario) === ctx.adminInfo.usuarioId && e.autor_snapshot === ctx.adminInfo.nome),
      { totalEventosOs: evOs.length, eventosTecnico: evTechDiag.map((e) => ({ tipo: e.tipo_evento, autor: e.autor_snapshot })) });

    // C18/C19 — histórico financeiro do cliente PF
    const historicoPfApi = await sessaoApi(paginaAdmin, `/clientes/${ctx.clientePF.id}/historico-os?porPagina=100`);
    const resumosPf = new Map((historicoPfApi.corpo?.itens || []).map((i) => [i.ordem.id, i.resumoFinanceiro]));
    const esperadoPf = [
      [ctx.os.feliz.id, 'executado', 20000, 'Executado'],
      [ctx.os.acrescimo.id, 'executado', 16000, 'Executado'],
      [ctx.os.reprovacao.id, 'encerrada_sem_reparo', 0, 'Encerrada sem reparo'],
      [ctx.os.cortesia.id, 'cortesia', 0, 'Cortesia'],
      [ctx.os.concorrencia.id, 'sem_orcamento', null, 'Sem orçamento'],
      [ctx.os.pendente.id, 'sem_orcamento', null, 'Sem orçamento'],
    ];
    exec.check('API do histórico do cliente retorna os 6 atendimentos', historicoPfApi.status === 200 && resumosPf.size === 6, { total: resumosPf.size });
    for (const [idOs, situacao, valor, rotulo] of esperadoPf) {
      const r = resumosPf.get(idOs);
      exec.check(`C18/C19 cliente — ${rotulo} (${valor === null ? 'traço' : valor})`,
        r?.situacao === situacao && r?.valorCentavos === valor && r?.rotulo === rotulo,
        { osId: idOs, resumo: r });
    }
    await abrirPerfilCliente(paginaAdmin, ctx.clientePF.nome);
    const linhasHistPf = [];
    for (let paginaHist = 1; paginaHist <= 3; paginaHist += 1) {
      await esperarSelector(paginaAdmin, '#profile-orders tbody tr');
      const pag = await paginaAdmin.$$eval('#profile-orders tbody tr', (trs) => trs.map((tr) => [...tr.children].map((td) => td.innerText.replace(/\s+/g, ' ').trim())));
      linhasHistPf.push(...pag);
      const temProxima = await paginaAdmin.evaluate(() => {
        const botoes = [...document.querySelectorAll('#profile-orders .client-pagination button')];
        return botoes.length >= 2 && !botoes[botoes.length - 1].disabled;
      });
      if (!temProxima) break;
      await paginaAdmin.evaluate(() => {
        const botoes = [...document.querySelectorAll('#profile-orders .client-pagination button')];
        botoes[botoes.length - 1].click();
      });
      await new Promise((r) => setTimeout(r, 150));
    }
    exec.check('Perfil do cliente lista os 6 atendimentos na paginação local', linhasHistPf.length === 6, linhasHistPf.length);
    for (const [idOs, , valor, rotulo] of esperadoPf) {
      const tituloOs = Object.values(ctx.os).find((o) => o.id === idOs).titulo;
      const linha = linhasHistPf.find((l) => l[2]?.includes(tituloOs));
      const valorEsperado = valor === null ? '—' : `R$ ${(valor / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      exec.check(`UI histórico cliente — ${rotulo}: ${valorEsperado}`,
        Boolean(linha) && linha[6].includes(valorEsperado) && linha[6].includes(rotulo),
        { linha: linha?.[6], tituloOs });
    }

    // C18/C19 — perfil do técnico: Todos e Últimos Atendimentos
    const historicoTecApi = await sessaoApi(paginaAdmin, `/funcionarios/${ctx.tecnico.id}/historico-os?porPagina=100`);
    const idsTec = (historicoTecApi.corpo?.itens || []).map((i) => i.ordem.id);
    const finalizadasEsperadas = [ctx.os.feliz.id, ctx.os.acrescimo.id, ctx.os.reprovacao.id, ctx.os.cortesia.id].sort((a, b) => a - b);
    // Expectativa derivada apenas das OS criadas por este roteiro para o técnico do teste
    // (inclui a OS de concorrência da etapa 7, que também permanece vinculada a ele).
    const idsTecEsperados = Object.values(ctx.os)
      .map((os) => os.id)
      .sort((a, b) => a - b);
    exec.check('Histórico do técnico contém todas as OS do roteiro vinculadas a ele (4 finalizadas, concorrência e pendente)',
      JSON.stringify(idsTec.slice().sort((a, b) => a - b)) === JSON.stringify(idsTecEsperados),
      { api: idsTec, esperado: idsTecEsperados });
    const historicoTecFinalizadas = await sessaoApi(paginaAdmin, `/funcionarios/${ctx.tecnico.id}/historico-os?porPagina=100&finalizadas=true`);
    exec.check('Filtro finalizadas=true do histórico confirma somente Finalizadas',
      (historicoTecFinalizadas.corpo?.itens || []).every((i) => i.ordem.status === 'Finalizada') && historicoTecFinalizadas.corpo?.total === 4,
      { total: historicoTecFinalizadas.corpo?.total });
    await abrirPerfilFuncionario(paginaAdmin, ctx.tecnico.nome);
    await esperarSelector(paginaAdmin, '#employee-history tbody tr');
    await clicarBotao(paginaAdmin, 'Últimos Atendimentos', { escopo: '.employee-tabs' });
    await esperar(paginaAdmin, () => document.querySelector('#employee-history')?.innerText.includes('Últimos Atendimentos'), { descricao: 'aba Últimos Atendimentos' });
    const linhasUltimos = await paginaAdmin.$$eval('#employee-history tbody tr', (trs) => trs.map((tr) => [...tr.children].map((td) => td.innerText.replace(/\s+/g, ' ').trim())));
    exec.check('Aba Últimos Atendimentos exibe somente as 4 OS finalizadas do técnico',
      linhasUltimos.length === 4 && linhasUltimos.every((l) => l[5] === 'Finalizada'),
      linhasUltimos.map((l) => ({ os: l[0], status: l[5], valor: l[7] })));
    const linhaArquivada = linhasUltimos.find((l) => l[3]?.includes(ctx.os.feliz.titulo));
    exec.check('OS arquivada permanece listada nos Últimos Atendimentos com valor Executado',
      Boolean(linhaArquivada) && linhaArquivada[7].includes('R$ 200,00') && linhaArquivada[7].includes('Executado'),
      { linha: linhaArquivada?.[7], titulo: ctx.os.feliz.titulo });
    const linhaCortesiaUlt = linhasUltimos.find((l) => l[3]?.includes(ctx.os.cortesia.titulo));
    exec.check('Últimos Atendimentos exibe Cortesia — R$ 0,00',
      Boolean(linhaCortesiaUlt) && linhaCortesiaUlt[7].includes('R$ 0,00') && linhaCortesiaUlt[7].includes('Cortesia'),
      linhaCortesiaUlt?.[7]);
    const linhaReprovUlt = linhasUltimos.find((l) => l[3]?.includes(ctx.os.reprovacao.titulo));
    exec.check('Últimos Atendimentos exibe Encerrada sem reparo — R$ 0,00',
      Boolean(linhaReprovUlt) && linhaReprovUlt[7].includes('R$ 0,00') && linhaReprovUlt[7].includes('Encerrada sem reparo'),
      linhaReprovUlt?.[7]);
    const linhaAcrescUlt = linhasUltimos.find((l) => l[3]?.includes(ctx.os.acrescimo.titulo));
    exec.check('Últimos Atendimentos exibe Executado — R$ 160,00',
      Boolean(linhaAcrescUlt) && linhaAcrescUlt[7].includes('R$ 160,00') && linhaAcrescUlt[7].includes('Executado'),
      linhaAcrescUlt?.[7]);
    await screenshot(paginaAdmin, exec, '8-ultimos-atendimentos-tecnico', logArquivo('08-ultimos-atendimentos-tecnico.png'));

    exec.evidencia('auditoria', {
      painel: { api: painelApi.corpo?.contagens, db: contagensDb, cartoes: cartoesUi },
      eventos: { total: eventoApiPag1.corpo?.total, filtroDiagnostico: linhasDiag.slice(0, 3) },
      historicoCliente: Object.fromEntries(resumosPf),
      ultimosAtendimentosTecnico: linhasUltimos.map((l) => ({ os: l[0], titulo: l[3], status: l[5], valor: l[7] })),
    });
    exec.finalizarPasso();
  }

  // Verificações finais de erros de página
  exec.check('Nenhum erro JavaScript não tratado durante o roteiro', exec.errosPagina.length === 0, exec.errosPagina);

  const relatorio = {
    runId,
    executadoEm: new Date().toISOString(),
    baseUrl: BASE_URL,
    banco: `${config.db.database}@${config.db.host}:${config.db.port}`,
    navegador: await navegador.version(),
    admin: { login: ctx.adminInfo.login, nome: ctx.adminInfo.nome, provisionado: Boolean(adminProv.provisionado) },
    resumo: {
      passos: exec.passos.length,
      aprovados: exec.passos.filter((p) => p.status === 'aprovado').length,
      assercoes: exec.passos.reduce((s, p) => s + p.assercoes.length, 0),
      falhas: exec.passos.filter((p) => p.status === 'falhou').length,
    },
    passos: exec.passos,
    dadosCriados: {
      adminTemporario: ctx.dados.adminTemporario || null,
      clientePF: ctx.clientePF,
      clientePJ: ctx.clientePJ,
      tecnico: ctx.tecnico ? { id: ctx.tecnico.id, usuarioId: ctx.tecnico.usuarioId, login: ctx.tecnico.login, nome: ctx.tecnico.nome } : null,
      tecnicoSemOs: ctx.tecnicoSemOs || null,
      os: ctx.os,
    },
    rede: exec.rede,
    dialogos: exec.dialogos,
    errosPagina: exec.errosPagina,
  };
  salvarJson(logArquivo('relatorio-e2e-bloc5.json'), relatorio);

  const resumoMd = [];
  resumoMd.push(`# Relatório E2E — Homologação Bloco 5`);
  resumoMd.push('');
  resumoMd.push(`- Execução: ${relatorio.executadoEm}`);
  resumoMd.push(`- Base: ${BASE_URL} (${relatorio.banco})`);
  resumoMd.push(`- Navegador: ${relatorio.navegador}`);
  resumoMd.push(`- Administrador: ${ctx.adminInfo.nome} (${ctx.adminInfo.login})${adminProv.provisionado ? ' — temporário criado para o teste' : ''}`);
  resumoMd.push(`- Resultado: ${relatorio.resumo.aprovados}/${relatorio.resumo.passos} etapas aprovadas, ${relatorio.resumo.assercoes} asserções verificadas, ${relatorio.resumo.falhas} falhas`);
  resumoMd.push('');
  resumoMd.push('## Correções de UI/integração aplicadas durante a homologação');
  resumoMd.push('');
  resumoMd.push('- `frontend/js/views.js`: o menu **Funcionários** passou a ser ocultado para perfis que não são Administrador (permanece visível para Administrador; o backend continua autorizando no servidor).');
  resumoMd.push('- `frontend/js/api-integration.js`: o **Resumo financeiro** do detalhamento da OS passou a ser exibido também quando a seção não possui `<div class="actions">` (OS decidida/encerrada), garantindo os rótulos C18/C19 Executado, Cortesia, Encerrada sem reparo e Sem orçamento no detalhe.');
  resumoMd.push('');
  resumoMd.push('Observações: execução em Chrome real headless contra o servidor local e base descartável `system_os_v3_0`; o roteiro cria um Administrador temporário e dados fictícios identificados por sufixo numérico. O estado legado "Valor executado indisponível" não existe nesta base e não foi fabricado; os demais estados C18/C19 foram exercitados pela API, pelo banco e pela interface. O aceite manual/visual final e a impressão física continuam com a equipe.');
  resumoMd.push('');
  for (const p of exec.passos) {
    resumoMd.push(`## Etapa ${p.id} — ${p.titulo}`);
    resumoMd.push('');
    resumoMd.push(`Status: **${p.status}**`);
    resumoMd.push('');
    for (const a of p.assercoes) resumoMd.push(`- [${a.ok ? 'x' : ' '}] ${a.descricao}`);
    if (Object.keys(p.evidencias).length) {
      resumoMd.push('');
      resumoMd.push('Evidências principais:');
      for (const [chave, valor] of Object.entries(p.evidencias)) {
        resumoMd.push(`- \`${chave}\`: \`${JSON.stringify(valor).slice(0, 900)}\``);
      }
    }
    resumoMd.push('');
  }
  fs.writeFileSync(logArquivo('RELATORIO_E2E_BLOCO5.md'), resumoMd.join('\n'), 'utf8');

  console.log(`\nRESULTADO: ${relatorio.resumo.aprovados}/${relatorio.resumo.passos} etapas aprovadas, ${relatorio.resumo.assercoes} asserções, ${relatorio.resumo.falhas} falhas.`);
  console.log(`Relatório: ${logArquivo('RELATORIO_E2E_BLOCO5.md')}`);
  console.log(`JSON: ${logArquivo('relatorio-e2e-bloc5.json')}`);
} catch (erro) {
  console.error(`\nERRO NA EXECUÇÃO: ${erro.message}`);
  if (paginaAdmin) {
    try {
      const falhaPng = logArquivo('falha-admin.png');
      await paginaAdmin.screenshot({ path: falhaPng, fullPage: true });
      exec.falharPasso(erro, falhaPng);
    } catch { exec.falharPasso(erro, null); }
  } else {
    exec.falharPasso(erro, null);
  }
  if (tab2Concorrencia) await tab2Concorrencia.close().catch(() => {});
  if (paginaTec) {
    try { await paginaTec.screenshot({ path: logArquivo('falha-tecnico.png'), fullPage: true }); } catch { /* ignore */ }
  }
  const relatorioFalha = {
    runId,
    executadoEm: new Date().toISOString(),
    baseUrl: BASE_URL,
    resumo: {
      passos: exec.passos.length,
      aprovados: exec.passos.filter((p) => p.status === 'aprovado').length,
      assercoes: exec.passos.reduce((s, p) => s + p.assercoes.length, 0),
      falhas: exec.passos.filter((p) => p.status === 'falhou').length,
    },
    erro: { mensagem: erro.message, stack: erro.stack },
    passos: exec.passos,
    rede: exec.rede,
    dialogos: exec.dialogos,
    errosPagina: exec.errosPagina,
  };
  salvarJson(logArquivo('relatorio-e2e-bloc5.json'), relatorioFalha);
  fs.writeFileSync(logArquivo('RELATORIO_E2E_BLOCO5.md'), `# Relatório E2E — Homologação Bloco 5 (FALHA)\n\n${erro.stack}\n\nEtapas: ${JSON.stringify(relatorioFalha.resumo)}\n`, 'utf8');
  process.exitCode = 1;
} finally {
  if (tab2Concorrencia) await tab2Concorrencia.close().catch(() => {});
  if (navegador) await navegador.close().catch(() => {});
  await pool.end().catch(() => {});
}
