export class AppError extends Error {
  constructor(status, codigo, mensagem, { campos, motivo, headers } = {}) {
    super(mensagem);
    this.name = 'AppError';
    this.status = status;
    this.codigo = codigo;
    this.mensagem = mensagem;
    this.campos = campos;
    this.motivo = motivo;
    this.headers = headers;
  }
}

export const errors = {
  naoAutenticado() {
    return new AppError(401, 'NAO_AUTENTICADO', 'Sessão ausente ou inválida.');
  },
  credenciaisInvalidas() {
    return new AppError(401, 'CREDENCIAIS_INVALIDAS', 'E-mail ou senha inválidos.');
  },
  csrfInvalido() {
    return new AppError(403, 'CSRF_INVALIDO', 'Token CSRF ausente ou inválido.');
  },
  semPermissao() {
    return new AppError(403, 'SEM_PERMISSAO', 'Você não tem permissão para esta ação.');
  },
  contaInativa() {
    return new AppError(403, 'CONTA_INATIVA', 'A conta está inativa.');
  },
  trocaObrigatoria() {
    return new AppError(403, 'TROCA_SENHA_OBRIGATORIA', 'Altere a senha antes de continuar.');
  },
  naoEncontrado() {
    return new AppError(404, 'NAO_ENCONTRADO', 'Recurso não encontrado.');
  },
  requisicaoInvalida(mensagem = 'Requisição inválida.') {
    return new AppError(400, 'REQUISICAO_INVALIDA', mensagem);
  },
  formatoNaoSuportado() {
    return new AppError(415, 'FORMATO_NAO_SUPORTADO', 'Use corpo JSON.');
  },
  validacao(mensagem, campos) {
    return new AppError(422, 'VALIDACAO', mensagem, { campos });
  },
  campoNaoPermitido(campos) {
    return new AppError(422, 'CAMPO_NAO_PERMITIDO', 'A requisição contém campos não permitidos.', { campos });
  },
  conflito(motivo, mensagem = 'O estado atual não permite a operação.') {
    return new AppError(409, 'CONFLITO_DE_ESTADO', mensagem, { motivo });
  },
  versaoDesatualizada() {
    return new AppError(412, 'VERSAO_DESATUALIZADA', 'O recurso foi alterado por outra operação.');
  },
  precondicaoObrigatoria() {
    return new AppError(428, 'PRECONDICAO_OBRIGATORIA', 'Envie o cabeçalho If-Match com o ETag atual.');
  },
  limiteRequisicoes(retryAfterSeconds) {
    return new AppError(429, 'LIMITE_REQUISICOES', 'Tentativas excessivas. Aguarde para tentar novamente.', {
      headers: { 'Retry-After': String(retryAfterSeconds) },
    });
  },
  erroInterno() {
    return new AppError(500, 'ERRO_INTERNO', 'Não foi possível concluir a operação.');
  },
  indisponivel() {
    return new AppError(503, 'INDISPONIVEL', 'Serviço temporariamente indisponível.');
  },
};
