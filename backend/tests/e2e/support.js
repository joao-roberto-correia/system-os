/* Suporte ao roteiro E2E do Bloco 5: banco descartável, Chrome real e helpers de DOM. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import puppeteer from 'puppeteer-core';
import { loadConfig } from '../../src/config.js';
import { createPasswordService } from '../../src/security/password.js';

const aqui = path.dirname(fileURLToPath(import.meta.url));
export const BACKEND_DIR = path.resolve(aqui, '../..');
export const ROOT_DIR = path.resolve(BACKEND_DIR, '..');

dotenv.config({ path: path.resolve(BACKEND_DIR, '.env') });

export const BASE_URL = (process.env.E2E_BASE_URL || `http://${process.env.HOST || '127.0.0.1'}:${process.env.PORT || 3000}`).replace(/\/$/, '');

export const config = loadConfig(process.env);

export async function criarBanco() {
  return mysql.createPool({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: config.db.database,
    waitForConnections: true,
    connectionLimit: 4,
    decimalNumbers: false,
  });
}

export function gerarCpf(base9) {
  let d = String(base9).slice(0, 9).padStart(9, '0');
  for (let n = 9; n <= 10; n += 1) {
    let soma = 0;
    for (let i = 0; i < n; i += 1) soma += Number(d[i]) * (n + 1 - i);
    const resto = soma % 11;
    d += resto < 2 ? 0 : 11 - resto;
  }
  return d;
}

export function gerarCnpj(base12) {
  let d = String(base12).slice(0, 12).padStart(12, '0');
  const pesos1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const pesos2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const calcular = (base, pesos) => {
    const soma = [...base].reduce((total, digito, i) => total + Number(digito) * pesos[i], 0);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  d += calcular(d, pesos1);
  d += calcular(d, pesos2);
  return d;
}

export function detectarChrome() {
  const candidatos = [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  const encontrado = candidatos.find((caminho) => fs.existsSync(caminho));
  if (!encontrado) {
    throw new Error('Chrome/Edge não encontrado. Defina CHROME_PATH para o executável do navegador.');
  }
  return encontrado;
}

export async function abrirNavegador() {
  return puppeteer.launch({
    executablePath: detectarChrome(),
    headless: process.env.E2E_HEADLESS === 'false' ? false : true,
    defaultViewport: { width: 1440, height: 1000 },
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--lang=pt-BR'],
    protocolTimeout: 60000,
  });
}

export function criarExecutor() {
  const passos = [];
  const rede = [];
  const dialogos = [];
  const errosPagina = [];
  let passoAtual = null;

  function registrarPasso(id, titulo) {
    passoAtual = {
      id,
      titulo,
      status: 'executando',
      inicio: new Date().toISOString(),
      assercoes: [],
      evidencias: {},
      screenshots: [],
    };
    passos.push(passoAtual);
    console.log(`\n=== ${id}. ${titulo} ===`);
    return passoAtual;
  }

  function check(descricao, condicao, evidencia) {
    const ok = Boolean(condicao);
    const item = { descricao, ok, evidencia: evidencia === undefined ? null : evidencia };
    if (passoAtual) passoAtual.assercoes.push(item);
    if (ok) {
      console.log(`  [OK] ${descricao}`);
    } else {
      console.error(`  [FALHA] ${descricao}`, evidencia === undefined ? '' : evidencia);
      const erro = new Error(`Asserção falhou: ${descricao}`);
      erro.evidencia = evidencia;
      throw erro;
    }
  }

  function evidencia(chave, valor) {
    if (passoAtual) passoAtual.evidencias[chave] = valor;
    return valor;
  }

  function anexarScreenshot(nome, caminho) {
    if (passoAtual) passoAtual.screenshots.push({ nome, caminho });
  }

  function finalizarPasso() {
    if (passoAtual) {
      passoAtual.status = 'aprovado';
      passoAtual.fim = new Date().toISOString();
      passoAtual = null;
    }
  }

  function falharPasso(erro, screenshot) {
    if (passoAtual) {
      passoAtual.status = 'falhou';
      passoAtual.erro = { mensagem: erro.message, stack: erro.stack, evidencia: erro.evidencia ?? null };
      passoAtual.fim = new Date().toISOString();
      if (screenshot) passoAtual.screenshots.push({ nome: 'falha', caminho: screenshot });
      passoAtual = null;
    }
  }

  return {
    passos, rede, dialogos, errosPagina,
    registrarPasso, check, evidencia, anexarScreenshot, finalizarPasso, falharPasso,
  };
}

export function anexarLogsPagina(page, exec, nome) {
  page.on('response', (res) => {
    const url = res.url();
    if (!url.includes('/api/v1/')) return;
    const item = {
      pagina: nome,
      metodo: res.request().method(),
      url: url.replace(BASE_URL, ''),
      status: res.status(),
      quando: new Date().toISOString(),
    };
    exec.rede.push(item);
    if (res.status() >= 400) {
      res.text().then((texto) => {
        try { item.corpo = JSON.parse(texto); } catch { item.corpo = texto.slice(0, 400); }
      }).catch(() => {});
    }
  });
  page.on('dialog', async (dialog) => {
    const registro = {
      pagina: nome,
      tipo: dialog.type(),
      mensagem: dialog.message(),
      acao: null,
      quando: new Date().toISOString(),
    };
    exec.dialogos.push(registro);
    try {
      if (dialog.type() === 'confirm' && dialog.message().includes('alterados por outra pessoa')) {
        registro.acao = 'dispensado';
        await dialog.dismiss();
      } else {
        registro.acao = 'aceito';
        await dialog.accept();
      }
    } catch { /* diálogo já encerrado */ }
  });
  page.on('pageerror', (erro) => {
    const registro = { pagina: nome, mensagem: erro.message, stack: erro.stack, quando: new Date().toISOString() };
    exec.errosPagina.push(registro);
    console.error(`  [pageerror:${nome}] ${erro.message}`);
  });
}

export async function esperar(page, fn, { timeout = 15000, args = [], polling = 100, descricao = 'condição' } = {}) {
  try {
    await page.waitForFunction(fn, { timeout, polling }, ...args);
  } catch (erro) {
    const hash = await page.evaluate(() => location.hash).catch(() => '?');
    const texto = await page.evaluate(() => document.body?.innerText?.slice(0, 700)).catch(() => '');
    throw new Error(`Timeout aguardando ${descricao} (hash=${hash}). Tela: ${texto.replace(/\s+/g, ' ')} :: ${erro.message}`);
  }
}

export async function esperarHash(page, prefixo, timeout = 15000) {
  await esperar(page, (p) => location.hash === p || location.hash.startsWith(p.endsWith('/') ? p : `${p}/`), {
    timeout, args: [prefixo], descricao: `hash ${prefixo}`,
  });
}

export async function esperarSelector(page, seletor, { visible = true, timeout = 15000 } = {}) {
  try {
    return await page.waitForSelector(seletor, { visible, timeout });
  } catch (erro) {
    const hash = await page.evaluate(() => location.hash).catch(() => '?');
    const texto = await page.evaluate(() => document.body?.innerText?.slice(0, 700)).catch(() => '');
    throw new Error(`Timeout aguardando seletor ${seletor} (hash=${hash}). Tela: ${texto.replace(/\s+/g, ' ')} :: ${erro.message}`);
  }
}

export async function preencher(page, seletor, valor) {
  await esperarSelector(page, seletor, { visible: true });
  const resultado = await page.$eval(seletor, (el, value) => {
    const proto = el.tagName === 'TEXTAREA'
      ? HTMLTextAreaElement.prototype
      : el.tagName === 'SELECT'
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    el.focus();
    if (setter) setter.call(el, value); else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return el.value;
  }, String(valor));
  if (await page.$eval(seletor, (el) => el.tagName === 'SELECT')) {
    const atual = String(resultado);
    if (atual !== String(valor)) {
      const opcoes = await page.$eval(seletor, (el) => [...el.options].map((o) => o.value));
      throw new Error(`Opção "${valor}" não existe em ${seletor}. Opções: ${opcoes.join(', ')}`);
    }
  }
  return resultado;
}

export async function clicarBotao(page, texto, { escopo = 'body', exato = false, timeout = 10000, silencioso = false } = {}) {
  const prazo = Date.now() + timeout;
  let ultimoErro = null;
  while (Date.now() < prazo) {
    const handle = await page.evaluateHandle(({ texto, escopo, exato, silencioso }) => {
      const root = document.querySelector(escopo) || document;
      const normalizar = (s) => String(s || '').replace(/\s+/g, ' ').trim();
      const botoes = [...root.querySelectorAll('button')].filter((b) => {
        if (b.disabled) return false;
        if (b.hidden) return false;
        const estilo = getComputedStyle(b);
        if (estilo.display === 'none' || estilo.visibility === 'hidden') return false;
        if (b.offsetParent === null && estilo.position !== 'fixed') return false;
        if (silencioso && b.closest('[hidden]')) return false;
        return exato ? normalizar(b.textContent) === texto : normalizar(b.textContent).includes(texto);
      });
      return botoes[0] || null;
    }, { texto, escopo, exato, silencioso });
    const elemento = handle.asElement();
    if (elemento) {
      try {
        await elemento.click();
        await handle.dispose();
        return;
      } catch (erro) {
        ultimoErro = erro;
      }
    }
    await handle.dispose();
    await new Promise((r) => setTimeout(r, 120));
  }
  const botoes = await page.evaluate((escopo) => {
    const root = document.querySelector(escopo) || document;
    return [...root.querySelectorAll('button')].map((b) => String(b.textContent || '').replace(/\s+/g, ' ').trim());
  }, escopo);
  throw new Error(`Botão "${texto}" não encontrado em ${escopo}. Botões visíveis: ${botoes.join(' | ')} ${ultimoErro ? ultimoErro.message : ''}`);
}

export async function clicar(page, seletor) {
  await esperarSelector(page, seletor, { visible: true });
  await page.click(seletor);
}

export async function texto(page, seletor) {
  await esperarSelector(page, seletor, { visible: true });
  return page.$eval(seletor, (el) => String(el.textContent || '').replace(/\s+/g, ' ').trim());
}

export async function textoCorpo(page) {
  return page.evaluate(() => String(document.body?.innerText || '').replace(/\s+/g, ' ').trim());
}

export async function aguardarToast(page, contendo = null, timeout = 12000) {
  try {
    await page.waitForFunction((contendo) => {
      const t = document.querySelector('.toast');
      if (!t || !t.textContent) return false;
      return contendo ? t.textContent.includes(contendo) : true;
    }, { timeout, polling: 80 }, contendo);
  } catch (erro) {
    const corpo = await textoCorpo(page).catch(() => '');
    throw new Error(`Toast "${contendo || '*'}" não apareceu. Tela: ${corpo.slice(0, 600)} :: ${erro.message}`);
  }
  return page.$eval('.toast', (el) => el.textContent.trim());
}

export async function screenshot(page, exec, nome, arquivo) {
  try {
    await page.screenshot({ path: arquivo, fullPage: true });
    exec.anexarScreenshot(nome, arquivo);
  } catch (erro) {
    console.error(`  [aviso] falha ao capturar screenshot ${nome}: ${erro.message}`);
  }
}

export async function fazerLogin(page, email, senha) {
  await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
  await esperarSelector(page, '#email', { visible: true });
  await preencher(page, '#email', email);
  await preencher(page, '#senha', senha);
  const resposta = page.waitForResponse((r) => r.url().includes('/api/v1/sessoes') && r.request().method() === 'POST', { timeout: 20000 });
  await clicarBotao(page, 'Entrar no Sistema');
  const res = await resposta;
  const corpo = await res.json().catch(() => null);
  return { status: res.status(), corpo };
}

export async function sessaoApi(page, caminho, opcoes = {}) {
  return page.evaluate(async ({ caminho, opcoes }) => {
    const resposta = await fetch(`/api/v1${caminho}`, {
      method: opcoes.method || 'GET',
      credentials: 'include',
      headers: opcoes.body ? { 'Content-Type': 'application/json' } : undefined,
      body: opcoes.body ? JSON.stringify(opcoes.body) : undefined,
    });
    const texto = await resposta.text();
    let corpo = null;
    try { corpo = texto ? JSON.parse(texto) : null; } catch { corpo = texto; }
    return { status: resposta.status, corpo };
  }, { caminho, opcoes });
}

export async function provisionarAdminTemporario(pool, executadoEm) {
  const emailEnv = process.env.SYSOS_HOMOLOG_EMAIL;
  const senhaEnv = process.env.SYSOS_HOMOLOG_SENHA;
  if (emailEnv && senhaEnv) {
    return { email: emailEnv, senha: senhaEnv, nome: null, id: null, provisionado: false };
  }

  const sufixo = String(executadoEm).slice(-7);
  const nome = `Administrador E2E ${sufixo}`;
  const email = `admin.e2e.${executadoEm}@systemos.local`;
  const senha = `AdminE2E!${sufixo}x`;
  const passwords = await createPasswordService(config.argon2);
  const hash = await passwords.hash(senha);

  let cpf = null;
  for (let tentativa = 0; tentativa < 20 && !cpf; tentativa += 1) {
    const base = String(700000000 + ((executadoEm + tentativa * 7919) % 199999999)).slice(0, 9);
    const candidato = gerarCpf(base);
    const [existe] = await pool.query('SELECT 1 FROM funcionario WHERE cpf = ?', [candidato]);
    if (!existe.length) cpf = candidato;
  }
  if (!cpf) throw new Error('Não foi possível gerar CPF único para o Administrador E2E.');

  const [cargoRows] = await pool.query(
    `SELECT c.id_cargo FROM cargo c JOIN nivel_acesso n ON n.id_nivel_acesso = c.id_nivel_acesso
      WHERE c.nome_cargo = 'Administrador' AND n.nome_nivel = 'Administrador'`,
  );
  if (!cargoRows[0]) throw new Error('Cargo Administrador não encontrado no banco.');

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [end] = await conn.query(
      `INSERT INTO endereco (cep, logradouro, numero, complemento, bairro, cidade, uf)
       VALUES ('62900000', 'Avenida Homologação E2E', ?, 'Sala E2E', 'Centro', 'Aracati', 'CE')`,
      [sufixo.slice(-4)],
    );
    const [func] = await conn.query(
      `INSERT INTO funcionario (nome, cpf, email, id_endereco, id_cargo, status)
       VALUES (?, ?, ?, ?, ?, 'Ativo')`,
      [nome, cpf, email, end.insertId, cargoRows[0].id_cargo],
    );
    const [usu] = await conn.query(
      `INSERT INTO usuario (login, senha_hash, id_funcionario, deve_trocar_senha)
       VALUES (?, ?, ?, FALSE)`,
      [email, hash, func.insertId],
    );
    await conn.commit();
    return { email, senha, nome, id: func.insertId, usuarioId: usu.insertId, cpf, provisionado: true };
  } catch (erro) {
    await conn.rollback().catch(() => {});
    throw erro;
  } finally {
    conn.release();
  }
}

export function criarDiretorioArtefatos(runId) {
  const dir = path.resolve(ROOT_DIR, 'frontend', 'homologacao', 'evidencias-e2e', String(runId));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function salvarJson(caminho, dados) {
  fs.writeFileSync(caminho, JSON.stringify(dados, null, 2), 'utf8');
}

export { puppeteer };
