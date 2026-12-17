const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const ctx = vm.createContext({
  document: { querySelector: () => null, addEventListener: () => {} },
  localStorage: { getItem: () => null, setItem: () => {} },
  sessionStorage: { getItem: () => 'admin' },
  console,
});
for (const arquivo of ['storage', 'core']) {
  vm.runInContext(fs.readFileSync(`js/${arquivo}.js`, 'utf8'), ctx);
}
vm.runInContext(`
  const docComUm = '52998224725';
  const casos = [
    ['Nome Inexistente Alfa 1', ['Nome Inexistente Alfa'], docComUm, false],
    ['Nome Inexistente Alfa 1', ['Nome Inexistente Alfa 1'], '00000000000', true],
    ['jose', ['José da Conceição'], null, true],
    ['JOSÉ DA CONCEIÇÃO', ['Jose da Conceicao'], null, true],
    ['529.982.247-25', ['Outro Nome'], docComUm, true],
    ['52998224725', ['Outro Nome'], '529.982.247-25', true],
    ['loja 24', ['Loja 24 Horas'], null, true],
    ['loja 25', ['Loja 24 Horas'], docComUm, false],
    ['OS-2026-0001', ['OS-2026-0001'], null, true],
  ];
  for (const [termo, textos, doc, esperado] of casos) {
    if (combinaBusca(termo, textos, doc) !== esperado) {
      throw new Error('combinaBusca falhou para ' + JSON.stringify([termo, textos, doc]));
    }
  }
  if (!buscaEhDocumento('529.982.247-25') || buscaEhDocumento('Nome Inexistente Alfa 1')) {
    throw new Error('buscaEhDocumento incorreta');
  }
`, ctx);
console.log('Pesquisa: termo completo, acentos, documentos e nomes com números OK');
