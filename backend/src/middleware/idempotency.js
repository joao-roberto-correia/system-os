import crypto from 'node:crypto';
import { errors } from '../errors.js';

const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,200}$/;
const TTL_PADRAO_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRADAS_PADRAO = 5000;

function canonico(valor) {
  if (valor === null || typeof valor !== 'object') return JSON.stringify(valor);
  if (Array.isArray(valor)) return `[${valor.map(canonico).join(',')}]`;
  return `{${Object.keys(valor).sort().map((chave) => `${JSON.stringify(chave)}:${canonico(valor[chave])}`).join(',')}}`;
}

function fingerprint(body) {
  return crypto.createHash('sha256').update(canonico(body ?? null)).digest('base64url');
}

function cabecalhosRelevantes(res) {
  const headers = {};
  for (const nome of ['etag', 'location']) {
    const valor = res.getHeader(nome);
    if (valor !== undefined && valor !== null) headers[nome] = String(valor);
  }
  return headers;
}

function reenviar(res, resultado) {
  res.setHeader('Idempotent-Replayed', 'true');
  for (const [nome, valor] of Object.entries(resultado.headers)) res.setHeader(nome, valor);
  res.status(resultado.status).json(resultado.body);
}

// Idempotência de processo para criações POST com Idempotency-Key opcional.
// Cobre reenvio após queda de conexão no mesmo processo. Persistência entre
// reinícios ou múltiplas instâncias exige tabela própria (migração a aprovar).
export function createIdempotencyMiddleware({
  clock = () => new Date(),
  ttlMs = TTL_PADRAO_MS,
  maxEntries = MAX_ENTRADAS_PADRAO,
} = {}) {
  const registros = new Map();

  const agora = () => {
    const valor = clock();
    return valor instanceof Date ? valor : new Date(valor);
  };

  function limparExpirados() {
    const tempo = agora().getTime();
    for (const [chave, entrada] of registros) {
      if (entrada.estado === 'concluida' && entrada.expiraEm <= tempo) registros.delete(chave);
    }
  }

  function executarPrimeira(chave, fingerprintCorpo, req, res, next) {
    let resolver;
    const entrada = {
      fingerprint: fingerprintCorpo,
      estado: 'pendente',
      resultado: null,
      expiraEm: 0,
      finalizada: new Promise((resolve) => { resolver = resolve; }),
    };
    registros.set(chave, entrada);

    const jsonOriginal = res.json.bind(res);
    res.json = (body) => {
      if (entrada.estado === 'pendente') {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          const resultado = {
            status: res.statusCode,
            body,
            headers: cabecalhosRelevantes(res),
          };
          entrada.estado = 'concluida';
          entrada.resultado = resultado;
          entrada.expiraEm = agora().getTime() + ttlMs;
          resolver(resultado);
          if (registros.size > maxEntries) {
            for (const [k, v] of registros) {
              if (registros.size <= maxEntries) break;
              if (v.estado === 'concluida') registros.delete(k);
            }
          }
        } else {
          // Erros não são memorizados: o cliente pode corrigir e reenviar com a mesma chave.
          if (registros.get(chave) === entrada) registros.delete(chave);
          entrada.estado = 'falhou';
          resolver(null);
        }
      }
      return jsonOriginal(body);
    };
    next();
  }

  return function idempotencyMiddleware(req, res, next) {
    const bruto = req.get('Idempotency-Key');
    if (bruto === undefined) return next();
    const chaveHeader = String(bruto).trim();
    if (!KEY_PATTERN.test(chaveHeader)) {
      return next(errors.requisicaoInvalida('Idempotency-Key inválido.'));
    }
    limparExpirados();
    const escopo = `${req.auth?.usuario?.id ?? 'anon'}:${req.method}:${req.originalUrl.split('?')[0]}:${chaveHeader}`;
    const fingerprintCorpo = fingerprint(req.body);

    const processar = async () => {
      for (;;) {
        const existente = registros.get(escopo);
        if (!existente) {
          executarPrimeira(escopo, fingerprintCorpo, req, res, next);
          return;
        }
        if (existente.fingerprint !== fingerprintCorpo) {
          return next(errors.conflito(
            'IDEMPOTENCY_KEY_REUTILIZADA',
            'Esta chave de idempotência já foi usada com outro conteúdo.',
          ));
        }
        if (existente.estado === 'concluida') {
          reenviar(res, existente.resultado);
          return;
        }
        const resultado = await existente.finalizada;
        if (resultado) {
          reenviar(res, resultado);
          return;
        }
        // A primeira tentativa falhou antes de concluir; este reenvio pode executar.
      }
    };

    Promise.resolve(processar()).catch(next);
  };
}
