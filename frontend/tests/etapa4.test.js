const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

// ---------- Paginação local: oculta com 0 ou 1 página e mantém múltiplas ----------
{
  const ctx = vm.createContext({
    document: { querySelector: () => null, addEventListener: () => {} },
    localStorage: { getItem: () => null, setItem: () => {} },
    sessionStorage: { getItem: () => 'admin' },
    console,
  });
  for (const f of ['storage', 'core', 'clientes', 'funcionarios']) {
    vm.runInContext(fs.readFileSync(`js/${f}.js`, 'utf8'), ctx);
  }
  const run = (s) => vm.runInContext(s, ctx);
  assert.equal(run("employeePagination(0,0,10,1,1,'fn')"), '', 'listagem vazia sem paginação');
  assert.equal(run("employeePagination(1,0,10,1,1,'fn')"), '', 'uma página sem paginação');
  assert.equal(run("employeePagination(10,0,10,1,1,'fn')"), '', 'limite exato de uma página sem paginação');
  const multiplas = run("employeePagination(27,0,10,1,3,'fn')");
  assert.ok(multiplas.includes('Mostrando 1–10 de 27 registros'), 'contagem preservada');
  assert.ok(multiplas.includes('1 / 3'), 'indicador de páginas preservado');
  assert.ok(multiplas.includes('fn(1)'), 'navegação preservada');
}

// ---------- Paginação da API: mesma regra para clientes, funcionários, OS e eventos ----------
{
  const src = fs.readFileSync('js/api-integration.js', 'utf8');
  const inicio = src.indexOf('function paginacao(');
  const fim = src.indexOf('\n  }', inicio) + 4;
  assert.ok(inicio >= 0 && fim > inicio, 'função paginacao localizada');
  const ctx = vm.createContext({});
  vm.runInContext(src.slice(inicio, fim), ctx);
  const run = (expr) => vm.runInContext(expr, ctx);
  assert.equal(run("paginacao('clientes',0,1,10,1,'fn')"), '', 'total zero oculta');
  assert.equal(run("paginacao('clientes',1,1,10,1,'fn')"), '', 'total em uma página oculta');
  assert.equal(run("paginacao('clientes',10,1,10,1,'fn')"), '', 'dez registros em uma página oculta');
  const tres = run("paginacao('clientes',27,1,10,3,'fn')");
  assert.ok(tres.includes('Mostrando 1–10 de 27 registros'));
  assert.ok(tres.includes('1 / 3'));
  assert.ok(tres.includes('fn(1)'));
  assert.ok(src.includes('if (!total || paginas <= 1) return \'\';'), 'guarda de paginação única na API');
}

// ---------- QA-08: sem larguras mínimas fixas, fontes >= 11px e filtros flexíveis ----------
{
  const arquivosCss = fs.readdirSync('css').filter((f) => f.endsWith('.css'));
  const css = Object.fromEntries(arquivosCss.map((f) => [f, fs.readFileSync(`css/${f}`, 'utf8')]));
  const tudo = Object.values(css).join('\n');
  for (const largura of ['min-width:780px', 'min-width:850px', 'min-width:1000px', 'min-width:760px', 'min-width:660px', 'min-width:650px', 'min-width:620px']) {
    assert.ok(!tudo.includes(largura), `largura mínima fixa removida: ${largura}`);
  }
  assert.ok(!/font-size:\s*(?:[0-9]|10)px/.test(Object.entries(css).filter(([f]) => f !== 'print.css').map(([, v]) => v).join('\n')), 'sem fontes inferiores a 11px no CSS de tela');
  assert.ok(css['modal.css'].includes('max-height:calc(100vh - 64px)'), 'modal com limite de altura');
  assert.ok(css['modal.css'].includes('overflow-y:auto'), 'rolagem interna do modal');
  assert.ok(css['modal.css'].includes('position:sticky'), 'ações do modal sempre acessíveis');
  assert.ok(css['lists.css'].includes('button:has(> .ico)'), 'alinhamento de ícones em botões');
  assert.ok(css['lists.css'].includes('.client-filter .filter-fields .field'), 'filtros flexíveis');
  assert.ok(css['ux.css'].includes('max-width:1250px'), 'faixa estreita de desktop tratada');
  assert.ok(css['ux.css'].includes('font-size:11px'), 'fontes mínimas de 11px na faixa estreita');
}

// ---------- QA-08: paginação escondida nos módulos locais ----------
{
  const clientes = fs.readFileSync('js/clientes.js', 'utf8');
  const ordens = fs.readFileSync('js/ordens.js', 'utf8');
  assert.ok(clientes.includes('n>0&&pages>1?'), 'Clientes só pagina com múltiplas páginas');
  assert.ok(clientes.includes('if(!orders.length||pages<=1)return html;'), 'Histórico só pagina com múltiplas páginas');
  assert.ok(ordens.includes('a.length>0&&pages>1?'), 'OS só pagina com múltiplas páginas');
}

// ---------- QA-03: impressão A4 sem página residual ----------
{
  const print = fs.readFileSync('css/print.css', 'utf8');
  assert.ok(print.includes('@page{size:A4'), 'papel A4 preservado');
  assert.ok(print.includes('QA-03'), 'bloco de impressão revisado presente');
  assert.ok(print.includes('grid-template-columns:minmax(64pt,28%) minmax(0,1fr)'), 'campos em linha rótulo/valor no A4');
  assert.ok(print.includes('.budget-status-row{margin:0 0 3pt!important'), 'espaçamento compacto do orçamento');
  assert.ok(!/font-size:\s*[0-7](?:\.[0-9]+)?pt/.test(print), 'sem redução excessiva de fontes no A4');
  assert.ok(print.includes('break-inside:avoid'), 'blocos evitam corte no meio');
}

console.log('Etapa 4: QA-08 responsividade/paginação/filtros/modais e QA-03 impressão A4 OK');
