import { errors } from './errors.js';

export function requireJsonObject(body, allowedKeys) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw errors.requisicaoInvalida('O corpo deve ser um objeto JSON.');
  }
  const extras = Object.keys(body).filter((key) => !allowedKeys.includes(key));
  if (extras.length > 0) {
    throw errors.campoNaoPermitido(extras.map((campo) => ({
      campo,
      codigo: 'CAMPO_NAO_PERMITIDO',
      mensagem: 'Campo não permitido.',
    })));
  }
  const faltando = allowedKeys.filter((key) => body[key] === undefined || body[key] === null);
  if (faltando.length > 0) {
    throw errors.validacao('Preencha os campos obrigatórios.', faltando.map((campo) => ({
      campo,
      codigo: 'OBRIGATORIO',
      mensagem: 'Campo obrigatório.',
    })));
  }
  return body;
}

export function requireStringField(body, campo, mensagem = 'Informe um texto.') {
  if (typeof body[campo] !== 'string') {
    throw errors.validacao('Valor inválido.', [{
      campo,
      codigo: 'TIPO_INVALIDO',
      mensagem,
    }]);
  }
}
