import { errors } from '../errors.js';
import { assertPasswordPolicy, cargoBancoPorApi, normalizeEmail } from '../auth/policy.js';

const UFS = new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function unknownKeys(value, allowed, campoBase, add) {
  for (const chave of Object.keys(value)) {
    if (!allowed.includes(chave)) {
      add(campoBase ? `${campoBase}.${chave}` : chave, 'CAMPO_NAO_PERMITIDO', 'Campo não permitido.');
    }
  }
}

function texto(value, campo, max, add, { obrigatorio = false, maiusculo = false } = {}) {
  if (value === undefined || value === null) {
    if (obrigatorio) add(campo, 'OBRIGATORIO', 'Campo obrigatório.');
    return null;
  }
  if (typeof value !== 'string') {
    add(campo, 'TIPO_INVALIDO', 'Informe um texto.');
    return null;
  }
  let normalizado = value.replace(/\s+/g, ' ').trim();
  if (maiusculo) normalizado = normalizado.toUpperCase();
  if (!normalizado) {
    if (obrigatorio) add(campo, 'OBRIGATORIO', 'Campo obrigatório.');
    return null;
  }
  if ([...normalizado].length > max) add(campo, 'FORA_DO_LIMITE', `Máximo de ${max} caracteres.`);
  return normalizado;
}

function digitos(value, campo, add, { obrigatorio = false, tamanhos, mascara = true } = {}) {
  if (value === undefined || value === null || value === '') {
    if (obrigatorio) add(campo, 'OBRIGATORIO', 'Campo obrigatório.');
    return null;
  }
  if (typeof value !== 'string') {
    add(campo, 'TIPO_INVALIDO', 'Informe os dígitos como texto.');
    return null;
  }
  const valor = mascara ? value.replace(/\D/g, '') : value.trim();
  if (!mascara && !/^\d+$/.test(valor)) {
    add(campo, 'FORMATO_INVALIDO', 'Use somente dígitos.');
    return null;
  }
  if (!tamanhos.includes(valor.length)) {
    add(campo, 'FORMATO_INVALIDO', `Informe ${tamanhos.join(' ou ')} dígitos.`);
    return null;
  }
  return valor;
}

function emailOpcional(value, campo, add) {
  if (value === undefined || value === null || value === '') return null;
  const normalizado = normalizeEmail(value);
  if (!normalizado) add(campo, 'FORMATO_INVALIDO', 'Informe um e-mail válido.');
  return normalizado;
}

function dataOpcional(value, campo, add) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    add(campo, 'FORMATO_INVALIDO', 'Use o formato AAAA-MM-DD.');
    return null;
  }
  const [ano, mes, dia] = value.split('-').map(Number);
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  if (data.getUTCFullYear() !== ano || data.getUTCMonth() !== mes - 1 || data.getUTCDate() !== dia) {
    add(campo, 'FORMATO_INVALIDO', 'Data inválida.');
    return null;
  }
  if (value > new Date().toISOString().slice(0, 10)) {
    add(campo, 'FORA_DO_LIMITE', 'A data não pode estar no futuro.');
    return null;
  }
  return value;
}

export function cpfValido(cpf) {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  for (let posicao = 9; posicao <= 10; posicao += 1) {
    let soma = 0;
    for (let i = 0; i < posicao; i += 1) soma += Number(cpf[i]) * (posicao + 1 - i);
    const resto = soma % 11;
    const digito = resto < 2 ? 0 : 11 - resto;
    if (Number(cpf[posicao]) !== digito) return false;
  }
  return true;
}

export function cnpjValido(cnpj) {
  if (!/^\d{14}$/.test(cnpj) || /^(\d)\1{13}$/.test(cnpj)) return false;
  const pesos1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const pesos2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const calcular = (base, pesos) => {
    const soma = [...base].reduce((total, d, i) => total + Number(d) * pesos[i], 0);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  const d1 = calcular(cnpj.slice(0, 12), pesos1);
  if (Number(cnpj[12]) !== d1) return false;
  const d2 = calcular(cnpj.slice(0, 13), pesos2);
  return Number(cnpj[13]) === d2;
}

function documento(value, tipoEsperado, add, { cpfObrigatorio = false, cnpjObrigatorio = false } = {}) {
  if (!isObject(value)) {
    add('documento', 'TIPO_INVALIDO', 'Informe o documento.');
    return null;
  }
  const extras = [];
  unknownKeys(value, ['tipo', 'numero'], 'documento', (campo, codigo, mensagem) => extras.push({ campo, codigo, mensagem }));
  for (const item of extras) add(item.campo, item.codigo, item.mensagem);
  const tipo = typeof value.tipo === 'string' ? value.tipo.trim().toUpperCase() : '';
  if (!['CPF', 'CNPJ'].includes(tipo)) {
    add('documento.tipo', 'FORMATO_INVALIDO', 'Use CPF ou CNPJ.');
    return null;
  }
  if (tipoEsperado && tipo !== tipoEsperado) {
    add('documento.tipo', 'FORMATO_INVALIDO', `Use ${tipoEsperado}.`);
  }
  if (cpfObrigatorio && tipo !== 'CPF') add('documento.tipo', 'CAMPO_NAO_PERMITIDO', 'Pessoa Física exige CPF.');
  if (cnpjObrigatorio && tipo !== 'CNPJ') add('documento.tipo', 'CAMPO_NAO_PERMITIDO', 'Pessoa Jurídica exige CNPJ.');
  const numero = digitos(value.numero, 'documento.numero', add, {
    obrigatorio: true, tamanhos: [tipo === 'CNPJ' ? 14 : 11], mascara: false,
  });
  if (numero && ((tipo === 'CPF' && !cpfValido(numero)) || (tipo === 'CNPJ' && !cnpjValido(numero)))) {
    add('documento.numero', 'FORMATO_INVALIDO', 'CPF/CNPJ inválido.');
  }
  return { tipo, numero };
}

function endereco(value, add) {
  if (!isObject(value)) {
    add('endereco', 'TIPO_INVALIDO', 'Informe o endereço.');
    return null;
  }
  unknownKeys(value, ['cep', 'logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf'], 'endereco', add);
  const cep = digitos(value.cep, 'endereco.cep', add, { obrigatorio: true, tamanhos: [8] });
  const logradouro = texto(value.logradouro, 'endereco.logradouro', 150, add, { obrigatorio: true });
  const numero = texto(value.numero, 'endereco.numero', 20, add, { obrigatorio: true });
  const complemento = texto(value.complemento, 'endereco.complemento', 100, add);
  const bairro = texto(value.bairro, 'endereco.bairro', 100, add, { obrigatorio: true });
  const cidade = texto(value.cidade, 'endereco.cidade', 100, add, { obrigatorio: true });
  const uf = texto(value.uf, 'endereco.uf', 2, add, { obrigatorio: true, maiusculo: true });
  if (uf && !UFS.has(uf)) add('endereco.uf', 'FORMATO_INVALIDO', 'UF inválida.');
  return { cep, logradouro, numero, complemento, bairro, cidade, uf };
}

export function validateClienteInput(body) {
  const campos = [];
  const add = (campo, codigo, mensagem) => campos.push({ campo, codigo, mensagem });
  if (!isObject(body)) throw errors.requisicaoInvalida('O corpo deve ser um objeto JSON.');
  unknownKeys(body, [
    'tipoCliente', 'nome', 'documento', 'nomeFantasia', 'inscricaoEstadual',
    'inscricaoMunicipal', 'dataNascimento', 'telefone', 'telefoneAdicional',
    'email', 'endereco', 'observacoes',
  ], '', add);

  const tipoCliente = body.tipoCliente;
  if (!['Pessoa Física', 'Pessoa Jurídica'].includes(tipoCliente)) {
    add('tipoCliente', 'FORMATO_INVALIDO', 'Use Pessoa Física ou Pessoa Jurídica.');
  }
  const pf = tipoCliente === 'Pessoa Física';
  const pj = tipoCliente === 'Pessoa Jurídica';
  const nome = texto(body.nome, 'nome', 150, add, { obrigatorio: true });
  const doc = documento(body.documento, pf ? 'CPF' : pj ? 'CNPJ' : null, add);
  const nomeFantasia = texto(body.nomeFantasia, 'nomeFantasia', 150, add);
  const inscricaoEstadual = texto(body.inscricaoEstadual, 'inscricaoEstadual', 30, add);
  const inscricaoMunicipal = texto(body.inscricaoMunicipal, 'inscricaoMunicipal', 30, add);
  const dataNascimento = dataOpcional(body.dataNascimento, 'dataNascimento', add);
  if (pf) {
    if (nomeFantasia || inscricaoEstadual || inscricaoMunicipal) {
      add('nomeFantasia', 'CAMPO_NAO_PERMITIDO', 'Campos de PJ não são aceitos para PF.');
    }
  }
  if (pj && dataNascimento) add('dataNascimento', 'CAMPO_NAO_PERMITIDO', 'Nascimento não é aceito para PJ.');

  const telefone = digitos(body.telefone, 'telefone', add, { obrigatorio: true, tamanhos: [10, 11] });
  const telefoneAdicional = digitos(body.telefoneAdicional, 'telefoneAdicional', add, { tamanhos: [10, 11] });
  const email = emailOpcional(body.email, 'email', add);
  const end = endereco(body.endereco, add);
  const observacoes = texto(body.observacoes, 'observacoes', 1000, add);

  if (campos.length) throw errors.validacao('Revise os dados do cliente.', campos);
  return {
    tipoCliente, nome, documento: doc, nomeFantasia, inscricaoEstadual,
    inscricaoMunicipal, dataNascimento, telefone, telefoneAdicional, email,
    endereco: end, observacoes,
  };
}

export function validateFuncionarioInput(body, { criacao = false } = {}) {
  const campos = [];
  const add = (campo, codigo, mensagem) => campos.push({ campo, codigo, mensagem });
  if (!isObject(body)) throw errors.requisicaoInvalida('O corpo deve ser um objeto JSON.');
  const permitidos = [
    'nome', 'documento', 'dataNascimento', 'cargo', 'telefone',
    'telefoneAdicional', 'email', 'endereco',
  ];
  if (criacao) permitidos.push('acesso');
  unknownKeys(body, permitidos, '', add);

  const nome = texto(body.nome, 'nome', 150, add, { obrigatorio: true });
  const doc = documento(body.documento, null, add);
  const dataNascimento = dataOpcional(body.dataNascimento, 'dataNascimento', add);
  const cargo = typeof body.cargo === 'string' ? body.cargo.trim() : '';
  const cargoBanco = cargoBancoPorApi(cargo);
  if (!cargoBanco) add('cargo', 'FORMATO_INVALIDO', 'Selecione um cargo válido.');
  const telefone = digitos(body.telefone, 'telefone', add, { tamanhos: [10, 11] });
  const telefoneAdicional = digitos(body.telefoneAdicional, 'telefoneAdicional', add, { tamanhos: [10, 11] });
  const email = emailOpcional(body.email, 'email', add);
  const end = endereco(body.endereco, add);

  let acesso = null;
  if (criacao) {
    if (!isObject(body.acesso)) {
      add('acesso', 'OBRIGATORIO', 'Informe login e senha inicial.');
    } else {
      unknownKeys(body.acesso, ['login', 'senhaInicial'], 'acesso', add);
      const login = normalizeEmail(body.acesso.login);
      if (!login || login.length > 150) add('acesso.login', 'FORMATO_INVALIDO', 'Informe um e-mail válido.');
      try {
        assertPasswordPolicy(body.acesso.senhaInicial, 'acesso.senhaInicial');
      } catch (error) {
        for (const item of error.campos || []) add(item.campo, item.codigo, item.mensagem);
      }
      acesso = { login, senhaInicial: body.acesso.senhaInicial };
    }
  }

  if (campos.length) throw errors.validacao('Revise os dados do funcionário.', campos);
  return {
    nome, documento: doc, dataNascimento, cargo, cargoBanco,
    telefone, telefoneAdicional, email, endereco: end, acesso,
  };
}

export function validateSituacao(body) {
  if (!isObject(body)) throw errors.requisicaoInvalida('O corpo deve ser um objeto JSON.');
  const campos = [];
  const extras = Object.keys(body).filter((chave) => chave !== 'status');
  for (const chave of extras) campos.push({ campo: chave, codigo: 'CAMPO_NAO_PERMITIDO', mensagem: 'Campo não permitido.' });
  if (!['Ativo', 'Inativo'].includes(body.status)) {
    campos.push({ campo: 'status', codigo: 'FORMATO_INVALIDO', mensagem: 'Use Ativo ou Inativo.' });
  }
  if (campos.length) throw errors.validacao('Situação inválida.', campos);
  return body.status;
}

export function validateSenhaBody(body) {
  if (!isObject(body)) throw errors.requisicaoInvalida('O corpo deve ser um objeto JSON.');
  const campos = [];
  for (const chave of Object.keys(body)) {
    if (chave !== 'senhaNova') campos.push({ campo: chave, codigo: 'CAMPO_NAO_PERMITIDO', mensagem: 'Campo não permitido.' });
  }
  if (typeof body.senhaNova !== 'string') {
    campos.push({ campo: 'senhaNova', codigo: 'OBRIGATORIO', mensagem: 'Informe a nova senha.' });
  }
  if (campos.length) throw errors.validacao('Dados inválidos.', campos);
  assertPasswordPolicy(body.senhaNova);
  return body.senhaNova;
}
