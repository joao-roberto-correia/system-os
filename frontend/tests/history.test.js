const fs=require('fs'),vm=require('vm'),assert=require('assert');
let stored=null;const ctx=vm.createContext({document:{querySelector:()=>null,addEventListener:()=>{}},localStorage:{getItem:k=>{assert.equal(k,'system-os');return stored},setItem:(k,v)=>{assert.equal(k,'system-os');stored=v}},sessionStorage:{getItem:()=> 'admin'},console});
for(const f of ['storage','core','views','clientes','funcionarios','ordens','orcamentos','finalizacao','consistencia'])vm.runInContext(fs.readFileSync('js/'+f+'.js','utf8'),ctx);
const run=s=>vm.runInContext(s,ctx);
run('dataStore.save({os:[{id:99}],clientes:[]})');assert.equal(run('dataStore.load(seed).os[0].id'),99);stored='invalid';assert(run('dataStore.load(seed)===seed'));
assert(run(`((c)=>{db.clientes.push(c);return clientProfile(c)})({id:999,tipo:'Pessoa Jurídica',nome:'Empresa Teste',doc:'11222333000181',fantasia:'Fantasia Teste',inscricao:'123',municipal:'456'}).includes('Fantasia Teste')`));
assert(run(`budgetSum([{tipo:'Serviço',q:2,centavos:123456},{tipo:'Peça',q:3,centavos:9990}])===276882`));
assert(run(`budgetSum([{tipo:'Serviço',q:2,centavos:123456},{tipo:'Peça',q:3,centavos:9990}],'Peça')===29970`));
assert(run(`esc('<img onerror="x">').includes('&lt;img')`));
console.log('Persistência, perfil PJ, totais em centavos e escape: OK');
const cases=[
 [{},null,'Sem orçamento'],
 [{orcamento:{status:'Pendente',itens:[{q:3,centavos:10}]}},30,'Orçado'],
 [{orcamento:{status:'Aprovado',itens:[{q:1,centavos:12500}]},finalizacao:{estado:'Rascunho',itens:[{q:1,centavos:14000}]}},12500,'Aprovado'],
 [{orcamento:{status:'Reprovado',itens:[{q:1,centavos:12500}]}},12500,'Orçamento reprovado'],
 [{status:'Finalizada',orcamento:{status:'Aprovado'},finalizacao:{estado:'Concluída',itens:[{q:1,centavos:14000}]}},14000,'Executado'],
 [{status:'Finalizada',orcamento:{status:'Reprovado'}},0,'Encerrada sem reparo'],
 [{orcamento:{status:'Pendente',itens:[{q:1,centavos:0}]}},0,'Cortesia'],
 [{status:'Finalizada'},null,'Valor executado indisponível']];
for(const [o,amount,label] of cases){const result=run(`historyOSAmount(${JSON.stringify(o)})`);assert.equal(result.amount,amount);assert.equal(result.label,label)}
console.log('C18: oito cenários aprovados');
