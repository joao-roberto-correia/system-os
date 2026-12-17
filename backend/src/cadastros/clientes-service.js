import { errors } from '../errors.js';
import { withTransaction } from '../db.js';
import { validateClienteInput, validateSituacao } from './validators.js';
import { obterOuCriarEndereco, enderecoDto } from './enderecos.js';
import {
  EVENTO, EVENTOS_CADASTRAIS_CLIENTE, autoriaDaPessoa, registrarEvento, ultimoEventoId,
} from './eventos.js';
import {
  assertActorAtivo, assertIfMatch, buscaEhDocumento, contarOrdensNaoConcluidas,
  dbDateTimeToIso, digitosDocumento, eventActor, likeContains, makeEtag, mapUniqueError,
  pageResult, parsePagination,
} from './common.js';
import { obterHistoricoOs } from './historicos.js';

const SELECT_CLIENTE = `
  SELECT c.*, e.cep, e.logradouro, e.numero, e.complemento, e.bairro, e.cidade, e.uf
    FROM cliente c
    JOIN endereco e ON e.id_endereco = c.id_endereco`;

function documentoDe(row) {
  if (row.tipo_cliente === 'PF') return { tipo: 'CPF', numero: row.cpf };
  return { tipo: 'CNPJ', numero: row.cnpj };
}

function etagDe(row, eventoId) {
  return makeEtag([
    'cliente', row.id_cliente, row.tipo_cliente, row.nome, row.cpf, row.cnpj,
    row.nome_fantasia, row.inscricao_estadual, row.inscricao_municipal, row.data_nascimento,
    row.telefone_principal, row.telefone_adicional, row.email, row.observacoes, row.status,
    row.data_cadastro, row.ultima_atualizacao, row.id_endereco, enderecoDto(row), eventoId,
  ]);
}

async function carregarCliente(conn, id, { bloquear = false } = {}) {
  if (bloquear) {
    const [bloqueio] = await conn.query('SELECT id_cliente FROM cliente WHERE id_cliente = ? FOR UPDATE', [id]);
    if (!bloqueio[0]) throw errors.naoEncontrado();
  }
  const [rows] = await conn.query(`${SELECT_CLIENTE} WHERE c.id_cliente = ?`, [id]);
  if (!rows[0]) throw errors.naoEncontrado();
  return rows[0];
}

async function etagCliente(conn, row) {
  return etagDe(row, await ultimoEventoId(conn, 'id_cliente', row.id_cliente));
}

async function dtoCliente(conn, row) {
  const autoria = await autoriaDaPessoa(
    conn, 'id_cliente', row.id_cliente, EVENTOS_CADASTRAIS_CLIENTE, EVENTO.CLIENTE_CRIADO,
  );
  return {
    id: Number(row.id_cliente),
    tipoCliente: row.tipo_cliente === 'PF' ? 'Pessoa Física' : 'Pessoa Jurídica',
    nome: row.nome,
    documento: documentoDe(row),
    nomeFantasia: row.nome_fantasia,
    inscricaoEstadual: row.inscricao_estadual,
    inscricaoMunicipal: row.inscricao_municipal,
    dataNascimento: row.data_nascimento,
    telefone: row.telefone_principal,
    telefoneAdicional: row.telefone_adicional,
    email: row.email,
    endereco: enderecoDto(row),
    observacoes: row.observacoes,
    status: row.status,
    criadoEm: dbDateTimeToIso(row.data_cadastro),
    atualizadoEm: dbDateTimeToIso(row.ultima_atualizacao),
    autoria,
  };
}

function colunasDocumento(input) {
  const cpf = input.documento.tipo === 'CPF' ? input.documento.numero : null;
  const cnpj = input.documento.tipo === 'CNPJ' ? input.documento.numero : null;
  return { cpf, cnpj };
}

export function createClientesService({ pool }) {
  async function listar(auth, query) {
    const { pagina, porPagina, offset } = parsePagination(query);
    const status = query.status;
    if (status !== undefined && status !== '' && !['Ativo', 'Inativo'].includes(status)) {
      throw errors.requisicaoInvalida('status inválido.');
    }
    const busca = typeof query.busca === 'string' ? query.busca.trim() : '';
    const condicoes = ['1=1'];
    const params = [];
    if (status) {
      condicoes.push('c.status = ?');
      params.push(status);
    }
    if (busca) {
      const padraoTexto = likeContains(busca);
      const partes = ['c.nome LIKE ?', 'c.nome_fantasia LIKE ?'];
      params.push(padraoTexto, padraoTexto);
      if (buscaEhDocumento(busca)) {
        const padraoDoc = likeContains(digitosDocumento(busca));
        partes.push('c.cpf LIKE ?', 'c.cnpj LIKE ?');
        params.push(padraoDoc, padraoDoc);
      }
      condicoes.push(`(${partes.join(' OR ')})`);
    }
    const where = condicoes.join(' AND ');
    const [totalRows] = await pool.query(`SELECT COUNT(*) AS total FROM cliente c WHERE ${where}`, params);
    const [rows] = await pool.query(
      `SELECT c.id_cliente, c.tipo_cliente, c.nome, c.cpf, c.cnpj, c.telefone_principal, c.status,
              (SELECT COUNT(*) FROM ordem_servico o WHERE o.id_cliente = c.id_cliente) AS total_ordens
         FROM cliente c
        WHERE ${where}
        ORDER BY c.id_cliente DESC
        LIMIT ? OFFSET ?`,
      [...params, porPagina, offset],
    );
    const itens = rows.map((row) => ({
      id: Number(row.id_cliente),
      nome: row.nome,
      documento: documentoDe(row),
      telefone: row.telefone_principal,
      status: row.status,
      totalOrdens: Number(row.total_ordens),
    }));
    return pageResult(itens, Number(totalRows[0].total), pagina, porPagina);
  }

  async function detalhe(auth, id) {
    const row = await carregarCliente(pool, id);
    return { cliente: await dtoCliente(pool, row), etag: await etagCliente(pool, row) };
  }

  async function criar(auth, body) {
    const input = validateClienteInput(body);
    try {
      return await withTransaction(pool, async (conn) => {
        await assertActorAtivo(conn, auth);
        const idEndereco = await obterOuCriarEndereco(conn, input.endereco);
        const { cpf, cnpj } = colunasDocumento(input);
        const [resultado] = await conn.query(
          `INSERT INTO cliente
             (tipo_cliente, nome, cpf, cnpj, nome_fantasia, inscricao_estadual,
              inscricao_municipal, data_nascimento, telefone_principal, telefone_adicional,
              email, id_endereco, observacoes, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Ativo')`,
          [input.tipoCliente === 'Pessoa Física' ? 'PF' : 'PJ', input.nome, cpf, cnpj,
            input.nomeFantasia, input.inscricaoEstadual, input.inscricaoMunicipal,
            input.dataNascimento, input.telefone, input.telefoneAdicional, input.email,
            idEndereco, input.observacoes],
        );
        const id = resultado.insertId;
        const ator = eventActor(auth);
        await registrarEvento(conn, {
          idUsuario: ator.idUsuario, idCliente: id, snapshot: ator.snapshot,
          tipo: EVENTO.CLIENTE_CRIADO, descricao: 'Cliente cadastrado.',
        });
        const row = await carregarCliente(conn, id);
        return { cliente: await dtoCliente(conn, row), etag: await etagCliente(conn, row) };
      });
    } catch (error) {
      throw mapUniqueError(error);
    }
  }

  async function atualizar(auth, id, body, ifMatch) {
    const input = validateClienteInput(body);
    try {
      return await withTransaction(pool, async (conn) => {
        const atual = await carregarCliente(conn, id, { bloquear: true });
        assertIfMatch(ifMatch, await etagCliente(conn, atual));
        await assertActorAtivo(conn, auth);
        const idEndereco = await obterOuCriarEndereco(conn, input.endereco);
        const { cpf, cnpj } = colunasDocumento(input);
        await conn.query(
          `UPDATE cliente
              SET tipo_cliente = ?, nome = ?, cpf = ?, cnpj = ?, nome_fantasia = ?,
                  inscricao_estadual = ?, inscricao_municipal = ?, data_nascimento = ?,
                  telefone_principal = ?, telefone_adicional = ?, email = ?, id_endereco = ?,
                  observacoes = ?
            WHERE id_cliente = ?`,
          [input.tipoCliente === 'Pessoa Física' ? 'PF' : 'PJ', input.nome, cpf, cnpj,
            input.nomeFantasia, input.inscricaoEstadual, input.inscricaoMunicipal,
            input.dataNascimento, input.telefone, input.telefoneAdicional, input.email,
            idEndereco, input.observacoes, id],
        );
        const ator = eventActor(auth);
        await registrarEvento(conn, {
          idUsuario: ator.idUsuario, idCliente: id, snapshot: ator.snapshot,
          tipo: EVENTO.CLIENTE_ATUALIZADO, descricao: 'Cadastro de cliente atualizado.',
        });
        const row = await carregarCliente(conn, id);
        return { cliente: await dtoCliente(conn, row), etag: await etagCliente(conn, row) };
      });
    } catch (error) {
      throw mapUniqueError(error);
    }
  }

  async function alterarSituacao(auth, id, body, ifMatch) {
    const status = validateSituacao(body);
    return withTransaction(pool, async (conn) => {
      const atual = await carregarCliente(conn, id, { bloquear: true });
      assertIfMatch(ifMatch, await etagCliente(conn, atual));
      await assertActorAtivo(conn, auth);
      if (status === 'Inativo' && atual.status !== 'Inativo') {
        const ordensNaoConcluidas = await contarOrdensNaoConcluidas(conn, 'id_cliente', id);
        if (ordensNaoConcluidas > 0) {
          throw errors.conflito(
            'CLIENTE_COM_ORDENS_NAO_CONCLUIDAS',
            'Não é possível desativar este cliente, pois existem ordens de serviço não concluídas vinculadas ao seu cadastro. Finalize os atendimentos pendentes antes de prosseguir.',
          );
        }
      }
      if (atual.status !== status) {
        await conn.query('UPDATE cliente SET status = ? WHERE id_cliente = ?', [status, id]);
        const ator = eventActor(auth);
        await registrarEvento(conn, {
          idUsuario: ator.idUsuario, idCliente: id, snapshot: ator.snapshot,
          tipo: EVENTO.CLIENTE_SITUACAO,
          descricao: `Situação do cliente alterada para ${status}.`,
        });
      }
      const row = await carregarCliente(conn, id);
      return { cliente: await dtoCliente(conn, row), etag: await etagCliente(conn, row) };
    });
  }

  async function historico(auth, id, query) {
    await carregarCliente(pool, id);
    return obterHistoricoOs(pool, {
      coluna: 'o.id_cliente', pessoaId: id, query, finalizadas: null,
    });
  }

  return { listar, detalhe, criar, atualizar, alterarSituacao, historico };
}
