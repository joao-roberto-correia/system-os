import { errors } from '../errors.js';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function texto(value, campo, max, add, { obrigatorio = false } = {}) {
  if (value === undefined || value === null) {
    if (obrigatorio) add(campo, 'OBRIGATORIO', 'Campo obrigatório.');
    return null;
  }
  if (typeof value !== 'string') {
    add(campo, 'TIPO_INVALIDO', 'Informe um texto.');
    return null;
  }
  const normalizado = value.replace(/\s+/g, ' ').trim();
  if (!normalizado) {
    if (obrigatorio) add(campo, 'OBRIGATORIO', 'Campo obrigatório.');
    return null;
  }
  if ([...normalizado].length > max) add(campo, 'FORA_DO_LIMITE', `Máximo de ${max} caracteres.`);
  return normalizado;
}

function extras(value, permitidos, base, add) {
  for (const chave of Object.keys(value)) {
    if (!permitidos.includes(chave)) {
      const campo = base ? `${base}.${chave}` : chave;
      add(campo, 'CAMPO_NAO_PERMITIDO', 'Campo não permitido.');
    }
  }
}

function validarEquipamento(value, add) {
  if (!isObject(value)) {
    add('equipamento', 'OBRIGATORIO', 'Informe o equipamento.');
    return null;
  }
  extras(value, ['tipo', 'marca', 'modelo', 'serie', 'conservacao'], 'equipamento', add);
  return {
    tipo: texto(value.tipo, 'equipamento.tipo', 100, add, { obrigatorio: true }),
    marca: texto(value.marca, 'equipamento.marca', 100, add),
    modelo: texto(value.modelo, 'equipamento.modelo', 100, add),
    serie: texto(value.serie, 'equipamento.serie', 100, add),
    conservacao: texto(value.conservacao, 'equipamento.conservacao', 500, add, { obrigatorio: true }),
  };
}

const PRIORIDADES = new Map([['Baixa', 'Baixa'], ['Média', 'Media'], ['Media', 'Media'], ['Alta', 'Alta']]);
const TIPOS_ITEM = new Map([['Serviço', 'Servico'], ['Servico', 'Servico'], ['Peça', 'Peca'], ['Peca', 'Peca']]);

function prioridade(value, add) {
  const banco = typeof value === 'string' ? PRIORIDADES.get(value.trim()) : null;
  if (!banco) add('prioridade', 'FORMATO_INVALIDO', 'Use Baixa, Média ou Alta.');
  return banco;
}

function inteiroPositivo(value) {
  return Number.isSafeInteger(value) && value >= 1 && value <= 4294967295;
}

export function validateOsCreate(body) {
  const campos = [];
  const add = (campo, codigo, mensagem) => campos.push({ campo, codigo, mensagem });
  if (!isObject(body)) throw errors.requisicaoInvalida('O corpo deve ser um objeto JSON.');
  extras(body, ['clienteId', 'responsavelId', 'titulo', 'prioridade', 'problema', 'observacoes', 'equipamento'], '', add);
  if (!inteiroPositivo(body.clienteId)) add('clienteId', 'TIPO_INVALIDO', 'Informe o cliente.');
  let responsavelId = null;
  if (body.responsavelId !== undefined && body.responsavelId !== null) {
    if (!inteiroPositivo(body.responsavelId)) add('responsavelId', 'TIPO_INVALIDO', 'Informe um funcionário.');
    else responsavelId = body.responsavelId;
  }
  const resultado = {
    clienteId: body.clienteId,
    responsavelId,
    titulo: texto(body.titulo, 'titulo', 150, add, { obrigatorio: true }),
    prioridade: prioridade(body.prioridade, add),
    problema: texto(body.problema, 'problema', 1000, add, { obrigatorio: true }),
    observacoes: texto(body.observacoes, 'observacoes', 1000, add),
    equipamento: validarEquipamento(body.equipamento, add),
  };
  if (campos.length) throw errors.validacao('Revise os dados da OS.', campos);
  return resultado;
}

export function validateDadosIniciais(body) {
  const campos = [];
  const add = (campo, codigo, mensagem) => campos.push({ campo, codigo, mensagem });
  if (!isObject(body)) throw errors.requisicaoInvalida('O corpo deve ser um objeto JSON.');
  extras(body, ['titulo', 'prioridade', 'problema', 'observacoes', 'equipamento'], '', add);
  const resultado = {
    titulo: texto(body.titulo, 'titulo', 150, add, { obrigatorio: true }),
    prioridade: prioridade(body.prioridade, add),
    problema: texto(body.problema, 'problema', 1000, add, { obrigatorio: true }),
    observacoes: texto(body.observacoes, 'observacoes', 1000, add),
    equipamento: validarEquipamento(body.equipamento, add),
  };
  if (campos.length) throw errors.validacao('Revise os dados iniciais.', campos);
  return resultado;
}

export function validateDiagnostico(body) {
  const campos = [];
  const add = (campo, codigo, mensagem) => campos.push({ campo, codigo, mensagem });
  if (!isObject(body)) throw errors.requisicaoInvalida('O corpo deve ser um objeto JSON.');
  extras(body, ['descricao', 'solucaoProposta'], '', add);
  const resultado = {
    descricao: texto(body.descricao, 'descricao', 2000, add, { obrigatorio: true }),
    solucaoProposta: texto(body.solucaoProposta, 'solucaoProposta', 2000, add),
  };
  if (campos.length) throw errors.validacao('Revise o diagnóstico.', campos);
  return resultado;
}

export function formatarCentavos(centavos) {
  const n = BigInt(centavos);
  return `${n / 100n}.${String(n % 100n).padStart(2, '0')}`;
}

function validarItens(value, campoBase, add, { permitirVazio }) {
  if (!Array.isArray(value)) {
    add(campoBase, 'TIPO_INVALIDO', 'Informe uma lista de itens.');
    return [];
  }
  if (!permitirVazio && value.length === 0) {
    add(campoBase, 'OBRIGATORIO', 'Inclua pelo menos um item.');
    return [];
  }
  const itens = [];
  let total = 0n;
  value.forEach((item, indice) => {
    const prefixo = `${campoBase}[${indice}]`;
    if (!isObject(item)) {
      add(prefixo, 'TIPO_INVALIDO', 'Item inválido.');
      return;
    }
    extras(item, ['tipo', 'descricao', 'quantidade', 'valorUnitarioCentavos'], prefixo, add);
    const tipoBanco = typeof item.tipo === 'string' ? TIPOS_ITEM.get(item.tipo.trim()) : null;
    if (!tipoBanco) add(`${prefixo}.tipo`, 'FORMATO_INVALIDO', 'Use Serviço ou Peça.');
    const descricao = texto(item.descricao, `${prefixo}.descricao`, 500, add, { obrigatorio: true });
    const quantidade = item.quantidade;
    if (!Number.isSafeInteger(quantidade) || quantidade < 1 || quantidade > 99_999_999) {
      add(`${prefixo}.quantidade`, 'FORA_DO_LIMITE', 'Quantidade inteira entre 1 e 99.999.999.');
    }
    const centavos = item.valorUnitarioCentavos;
    if (!Number.isSafeInteger(centavos) || centavos < 0 || centavos > 9_999_999_999) {
      add(`${prefixo}.valorUnitarioCentavos`, 'FORA_DO_LIMITE', 'Valor unitário fora do limite.');
    }
    if (tipoBanco && descricao && Number.isSafeInteger(quantidade) && quantidade >= 1
      && Number.isSafeInteger(centavos) && centavos >= 0) {
      const subtotal = BigInt(quantidade) * BigInt(centavos);
      if (subtotal > 999_999_999_999n) {
        add(`${prefixo}.valorUnitarioCentavos`, 'FORA_DO_LIMITE', 'Subtotal acima do limite.');
      } else if (total + subtotal > BigInt(Number.MAX_SAFE_INTEGER)) {
        add(prefixo, 'FORA_DO_LIMITE', 'Total acima do limite seguro.');
      } else {
        total += subtotal;
        itens.push({
          tipo_item: tipoBanco,
          descricao,
          quantidade,
          valor_unitario: formatarCentavos(centavos),
          centavos,
          subtotal: Number(subtotal),
        });
      }
    }
  });
  return itens;
}

export function validateOrcamentoWrite(body) {
  const campos = [];
  const add = (campo, codigo, mensagem) => campos.push({ campo, codigo, mensagem });
  if (!isObject(body)) throw errors.requisicaoInvalida('O corpo deve ser um objeto JSON.');
  extras(body, ['observacoes', 'itens'], '', add);
  const observacoes = texto(body.observacoes, 'observacoes', 1000, add);
  const itens = validarItens(body.itens, 'itens', add, { permitirVazio: false });
  if (campos.length) throw errors.validacao('Revise o orçamento.', campos);
  return { observacoes, itens };
}

export function validateFinalizacaoWrite(body) {
  const campos = [];
  const add = (campo, codigo, mensagem) => campos.push({ campo, codigo, mensagem });
  if (!isObject(body)) throw errors.requisicaoInvalida('O corpo deve ser um objeto JSON.');
  extras(body, ['itens', 'solucaoAplicada', 'consideracoes', 'justificativaAcrescimo'], '', add);
  const itens = validarItens(body.itens, 'itens', add, { permitirVazio: true });
  const resultado = {
    itens,
    solucaoAplicada: texto(body.solucaoAplicada, 'solucaoAplicada', 2000, add),
    consideracoes: texto(body.consideracoes, 'consideracoes', 2000, add),
    justificativaAcrescimo: texto(body.justificativaAcrescimo, 'justificativaAcrescimo', 1000, add),
  };
  if (campos.length) throw errors.validacao('Revise a finalização.', campos);
  return resultado;
}

export function validateDecisao(body) {
  const campos = [];
  const add = (campo, codigo, mensagem) => campos.push({ campo, codigo, mensagem });
  if (!isObject(body)) throw errors.requisicaoInvalida('O corpo deve ser um objeto JSON.');
  extras(body, ['decisao', 'motivoReprovacao'], '', add);
  const decisao = body.decisao;
  if (!['Aprovado', 'Reprovado'].includes(decisao)) {
    add('decisao', 'FORMATO_INVALIDO', 'Use Aprovado ou Reprovado.');
  }
  const motivo = typeof body.motivoReprovacao === 'string' ? body.motivoReprovacao.trim() : '';
  if (decisao === 'Reprovado') {
    if (!motivo || motivo.length > 1000) {
      add('motivoReprovacao', motivo ? 'FORA_DO_LIMITE' : 'MOTIVO_OBRIGATORIO', 'Informe o motivo de 1 a 1000 caracteres.');
    }
  } else if (decisao === 'Aprovado' && body.motivoReprovacao !== undefined
    && body.motivoReprovacao !== null && body.motivoReprovacao !== '') {
    add('motivoReprovacao', 'CAMPO_NAO_PERMITIDO', 'Aprovação não aceita motivo.');
  }
  if (campos.length) throw errors.validacao('Revise a decisão.', campos);
  return { decisao, motivoReprovacao: decisao === 'Reprovado' ? motivo : null };
}

export function validateAutorizacao(body) {
  if (!isObject(body)) throw errors.requisicaoInvalida('O corpo deve ser um objeto JSON.');
  const campos = [];
  for (const chave of Object.keys(body)) {
    if (chave !== 'confirmada') campos.push({ campo: chave, codigo: 'CAMPO_NAO_PERMITIDO', mensagem: 'Campo não permitido.' });
  }
  if (body.confirmada !== true) {
    campos.push({ campo: 'confirmada', codigo: 'FORMATO_INVALIDO', mensagem: 'Use true para confirmar.' });
  }
  if (campos.length) throw errors.validacao('Autorização inválida.', campos);
}

export function validateCorpoVazio(body) {
  if (body === undefined || body === null) return;
  if (!isObject(body)) throw errors.requisicaoInvalida('O corpo deve ser um objeto JSON.');
  const campos = [];
  for (const chave of Object.keys(body)) {
    campos.push({ campo: chave, codigo: 'CAMPO_NAO_PERMITIDO', mensagem: 'Campo não permitido.' });
  }
  if (campos.length) throw errors.validacao('Este corpo deve estar vazio.', campos);
}
