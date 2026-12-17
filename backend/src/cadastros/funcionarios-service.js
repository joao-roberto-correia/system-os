import { errors } from '../errors.js';
import { withTransaction } from '../db.js';
import { cargoBancoPorApi, resolveCargo } from '../auth/policy.js';
import {
  validateFuncionarioInput, validateSenhaBody, validateSituacao,
} from './validators.js';
import { obterOuCriarEndereco, enderecoDto } from './enderecos.js';
import {
  EVENTO, EVENTOS_CADASTRAIS_FUNCIONARIO, autoriaDaPessoa, registrarEvento, ultimoEventoId,
} from './eventos.js';
import {
  assertActorAtivo, assertIfMatch, bloquearFuncionarios, buscaEhDocumento,
  contarOrdensNaoConcluidas, dbDateTimeToIso, digitosDocumento, eventActor, likeContains,
  makeEtag, mapUniqueError, pageResult, parsePagination,
} from './common.js';
import { obterHistoricoOs } from './historicos.js';

const SELECT_FUNCIONARIO = `
  SELECT f.*, e.cep, e.logradouro, e.numero, e.complemento, e.bairro, e.cidade, e.uf,
         c.nome_cargo, n.nome_nivel,
         u.id_usuario, u.login, u.deve_trocar_senha,
         u.data_criacao AS usuario_criado_em, u.ultima_atualizacao AS usuario_atualizado_em
    FROM funcionario f
    JOIN endereco e ON e.id_endereco = f.id_endereco
    JOIN cargo c ON c.id_cargo = f.id_cargo
    JOIN nivel_acesso n ON n.id_nivel_acesso = c.id_nivel_acesso
    LEFT JOIN usuario u ON u.id_funcionario = f.id_funcionario`;

function documentoDe(row) {
  return row.cpf ? { tipo: 'CPF', numero: row.cpf } : { tipo: 'CNPJ', numero: row.cnpj };
}

function perfilDerivado(row) {
  const perfil = resolveCargo(row.nome_cargo, row.nome_nivel);
  if (!perfil) throw errors.erroInterno();
  return perfil;
}

function etagDe(row, eventoId) {
  return makeEtag([
    'funcionario', row.id_funcionario, row.nome, row.cpf, row.cnpj, row.data_nascimento,
    row.telefone_principal, row.telefone_adicional, row.email, row.id_endereco, row.id_cargo,
    row.status, row.data_cadastro, row.ultima_atualizacao, enderecoDto(row),
    row.id_usuario, row.login, row.deve_trocar_senha,
    row.usuario_criado_em, row.usuario_atualizado_em, eventoId,
  ]);
}

async function carregarFuncionario(conn, id, { bloquear = false } = {}) {
  if (bloquear) {
    const [bloqueio] = await conn.query(
      'SELECT id_funcionario FROM funcionario WHERE id_funcionario = ? FOR UPDATE', [id],
    );
    if (!bloqueio[0]) throw errors.naoEncontrado();
  }
  const [rows] = await conn.query(`${SELECT_FUNCIONARIO} WHERE f.id_funcionario = ?`, [id]);
  if (!rows[0]) throw errors.naoEncontrado();
  return rows[0];
}

async function etagFuncionario(conn, row) {
  return etagDe(row, await ultimoEventoId(conn, 'id_funcionario', row.id_funcionario));
}

async function dtoFuncionario(conn, row, { incluirAutoria = false } = {}) {
  const perfil = perfilDerivado(row);
  const autoria = incluirAutoria
    ? await autoriaDaPessoa(
      conn, 'id_funcionario', row.id_funcionario,
      EVENTOS_CADASTRAIS_FUNCIONARIO, EVENTO.FUNCIONARIO_CRIADO,
    )
    : null;
  return {
    id: Number(row.id_funcionario),
    nome: row.nome,
    documento: documentoDe(row),
    dataNascimento: row.data_nascimento,
    cargo: perfil.apiCargo,
    nivel: perfil.apiNivel,
    telefone: row.telefone_principal,
    telefoneAdicional: row.telefone_adicional,
    email: row.email,
    endereco: enderecoDto(row),
    status: row.status,
    login: row.login,
    exigirTrocaSenha: Boolean(row.deve_trocar_senha),
    criadoEm: dbDateTimeToIso(row.data_cadastro),
    atualizadoEm: dbDateTimeToIso(row.ultima_atualizacao),
    autoria,
  };
}

function colunasDocumento(input) {
  return {
    cpf: input.documento.tipo === 'CPF' ? input.documento.numero : null,
    cnpj: input.documento.tipo === 'CNPJ' ? input.documento.numero : null,
  };
}

async function idCargo(conn, nomeCargoBanco) {
  const [rows] = await conn.query('SELECT id_cargo FROM cargo WHERE nome_cargo = ?', [nomeCargoBanco]);
  if (!rows[0]) throw errors.validacao('Cargo inválido.', [{
    campo: 'cargo', codigo: 'FORMATO_INVALIDO', mensagem: 'Selecione um cargo válido.',
  }]);
  return rows[0].id_cargo;
}

const CAMPOS_SITUACAO_EDICAO = ['status', 'situacao', 'ativo'];

function separarCamposSituacao(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { corpoCadastral: body, camposSituacao: [] };
  }
  const camposSituacao = CAMPOS_SITUACAO_EDICAO.filter(
    (chave) => Object.prototype.hasOwnProperty.call(body, chave),
  );
  if (camposSituacao.length === 0) return { corpoCadastral: body, camposSituacao };
  const corpoCadastral = { ...body };
  for (const chave of camposSituacao) delete corpoCadastral[chave];
  return { corpoCadastral, camposSituacao };
}

function solicitaInativacao(camposSituacao, body) {
  const valoresInativos = new Set(['inativo', 'inativa', 'false', '0']);
  return camposSituacao.some((chave) => {
    const valor = body[chave];
    if (valor === false || valor === 0) return true;
    return typeof valor === 'string' && valoresInativos.has(valor.trim().toLowerCase());
  });
}

async function validarInativacao(conn, auth, atual, status) {
  if (status !== 'Inativo' || atual.status === 'Inativo') return;
  if (Number(atual.id_funcionario) === Number(auth.usuario.funcionarioId)) {
    throw errors.conflito('AUTO_INATIVACAO', 'Você não pode desativar o seu próprio usuário.');
  }
  const perfil = perfilDerivado(atual);
  if (perfil.admin) {
    const [adminsAtivos] = await conn.query(
      `SELECT f.id_funcionario
         FROM funcionario f
         JOIN cargo c ON c.id_cargo = f.id_cargo
         JOIN nivel_acesso n ON n.id_nivel_acesso = c.id_nivel_acesso
        WHERE f.status = 'Ativo' AND n.nome_nivel = 'Administrador'
        ORDER BY f.id_funcionario
          FOR UPDATE`,
    );
    if (adminsAtivos.length <= 1) {
      throw errors.conflito(
        'ULTIMO_ADMINISTRADOR',
        'Não é possível desativar o último Administrador ativo do sistema.',
      );
    }
  }
  const ordensNaoConcluidas = await contarOrdensNaoConcluidas(
    conn, 'id_funcionario', atual.id_funcionario,
  );
  if (ordensNaoConcluidas > 0) {
    throw errors.conflito(
      'FUNCIONARIO_COM_ORDENS_NAO_CONCLUIDAS',
      'Não é possível desativar este funcionário, pois existem ordens de serviço não concluídas sob sua responsabilidade. Finalize ou transfira os atendimentos pendentes para outro funcionário ativo antes de prosseguir.',
    );
  }
}

async function ordensPendentes(conn, idFuncionario) {
  const [rows] = await conn.query(
    `SELECT id_os, codigo_os, titulo, etapa_atual, status
       FROM ordem_servico
      WHERE id_funcionario = ? AND etapa_atual <> 'Concluida'
      ORDER BY data_abertura DESC, id_os DESC`,
    [idFuncionario],
  );
  const etapas = { Diagnostico: 1, Orcamento: 2, Finalizacao: 3, Concluida: 4 };
  const itens = rows.map((row) => ({
    id: Number(row.id_os),
    codigo: row.codigo_os,
    titulo: row.titulo,
    etapa: etapas[row.etapa_atual],
    status: row.status,
  }));
  return { total: itens.length, itens };
}

export function createFuncionariosService({ pool, passwords }) {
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
      condicoes.push('f.status = ?');
      params.push(status);
    }
    if (query.cargo !== undefined && query.cargo !== '') {
      if (typeof query.cargo !== 'string') throw errors.requisicaoInvalida('cargo inválido.');
      const cargoBanco = cargoBancoPorApi(query.cargo.trim());
      if (!cargoBanco) throw errors.requisicaoInvalida('cargo inválido.');
      condicoes.push('c.nome_cargo = ?');
      params.push(cargoBanco);
    }
    if (busca) {
      const padraoTexto = likeContains(busca);
      const partes = ['f.nome LIKE ?', 'u.login LIKE ?'];
      params.push(padraoTexto, padraoTexto);
      if (buscaEhDocumento(busca)) {
        const padraoDoc = likeContains(digitosDocumento(busca));
        partes.push('f.cpf LIKE ?', 'f.cnpj LIKE ?');
        params.push(padraoDoc, padraoDoc);
      }
      condicoes.push(`(${partes.join(' OR ')})`);
    }
    const where = condicoes.join(' AND ');
    const [totalRows] = await pool.query(
      `SELECT COUNT(*) AS total
         FROM funcionario f
         JOIN cargo c ON c.id_cargo = f.id_cargo
         JOIN nivel_acesso n ON n.id_nivel_acesso = c.id_nivel_acesso
         LEFT JOIN usuario u ON u.id_funcionario = f.id_funcionario
        WHERE ${where}`,
      params,
    );
    const [rows] = await pool.query(
      `SELECT f.id_funcionario, f.nome, f.cpf, f.cnpj, f.telefone_principal, f.email, f.status,
              c.nome_cargo, n.nome_nivel, u.login, u.deve_trocar_senha
         FROM funcionario f
         JOIN cargo c ON c.id_cargo = f.id_cargo
         JOIN nivel_acesso n ON n.id_nivel_acesso = c.id_nivel_acesso
         LEFT JOIN usuario u ON u.id_funcionario = f.id_funcionario
        WHERE ${where}
        ORDER BY f.id_funcionario DESC
        LIMIT ? OFFSET ?`,
      [...params, porPagina, offset],
    );
    const itens = rows.map((row) => {
      const perfil = perfilDerivado(row);
      return {
        id: Number(row.id_funcionario),
        nome: row.nome,
        documento: documentoDe(row),
        cargo: perfil.apiCargo,
        nivel: perfil.apiNivel,
        telefone: row.telefone_principal,
        email: row.email,
        status: row.status,
        login: row.login,
        exigirTrocaSenha: Boolean(row.deve_trocar_senha),
      };
    });
    return pageResult(itens, Number(totalRows[0].total), pagina, porPagina);
  }

  async function listarCargos() {
    const [rows] = await pool.query(
      `SELECT c.nome_cargo, n.nome_nivel
         FROM cargo c
         JOIN nivel_acesso n ON n.id_nivel_acesso = c.id_nivel_acesso
        ORDER BY c.id_cargo`,
    );
    const cargos = [];
    for (const row of rows) {
      const perfil = resolveCargo(row.nome_cargo, row.nome_nivel);
      if (perfil && !cargos.includes(perfil.apiCargo)) cargos.push(perfil.apiCargo);
    }
    return { cargos };
  }

  async function detalhe(auth, id) {
    const row = await carregarFuncionario(pool, id);
    return {
      funcionario: await dtoFuncionario(pool, row, { incluirAutoria: Boolean(auth?.isAdmin) }),
      etag: await etagFuncionario(pool, row),
    };
  }

  async function criar(auth, body) {
    const input = validateFuncionarioInput(body, { criacao: true });
    const hash = await passwords.hash(input.acesso.senhaInicial);
    try {
      return await withTransaction(pool, async (conn) => {
        await assertActorAtivo(conn, auth);
        const idEndereco = await obterOuCriarEndereco(conn, input.endereco);
        const cargoId = await idCargo(conn, input.cargoBanco);
        const { cpf, cnpj } = colunasDocumento(input);
        const [resultado] = await conn.query(
          `INSERT INTO funcionario
             (nome, cpf, cnpj, data_nascimento, telefone_principal, telefone_adicional,
              email, id_endereco, id_cargo, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Ativo')`,
          [input.nome, cpf, cnpj, input.dataNascimento, input.telefone,
            input.telefoneAdicional, input.email, idEndereco, cargoId],
        );
        const id = resultado.insertId;
        await conn.query(
          `INSERT INTO usuario (login, senha_hash, id_funcionario, deve_trocar_senha)
           VALUES (?, ?, ?, TRUE)`,
          [input.acesso.login, hash, id],
        );
        const ator = eventActor(auth);
        await registrarEvento(conn, {
          idUsuario: ator.idUsuario, idFuncionario: id, snapshot: ator.snapshot,
          tipo: EVENTO.FUNCIONARIO_CRIADO, descricao: 'Funcionário e conta cadastrados.',
        });
        const row = await carregarFuncionario(conn, id);
        return {
          funcionario: await dtoFuncionario(conn, row, { incluirAutoria: Boolean(auth?.isAdmin) }),
          etag: await etagFuncionario(conn, row),
        };
      });
    } catch (error) {
      throw mapUniqueError(error);
    }
  }

  async function atualizar(auth, id, body, ifMatch) {
    const { corpoCadastral, camposSituacao } = separarCamposSituacao(body);
    const input = validateFuncionarioInput(corpoCadastral, { criacao: false });
    try {
      return await withTransaction(pool, async (conn) => {
        await bloquearFuncionarios(conn, [id, auth.usuario.funcionarioId]);
        const atual = await carregarFuncionario(conn, id, { bloquear: true });
        assertIfMatch(ifMatch, await etagFuncionario(conn, atual));
        await assertActorAtivo(conn, auth);
        if (camposSituacao.length > 0) {
          if (solicitaInativacao(camposSituacao, body)
            && Number(atual.id_funcionario) === Number(auth.usuario.funcionarioId)) {
            throw errors.conflito(
              'AUTO_INATIVACAO',
              'Você não pode desativar o seu próprio usuário.',
            );
          }
          throw errors.validacao('Revise os dados do funcionário.', camposSituacao.map((chave) => ({
            campo: chave, codigo: 'CAMPO_NAO_PERMITIDO', mensagem: 'Campo não permitido.',
          })));
        }
        if (atual.status === 'Ativo' && perfilDerivado(atual).admin
          && input.cargoBanco !== 'Administrador') {
          const [adminsAtivos] = await conn.query(
            `SELECT f.id_funcionario
               FROM funcionario f
               JOIN cargo c ON c.id_cargo = f.id_cargo
               JOIN nivel_acesso n ON n.id_nivel_acesso = c.id_nivel_acesso
              WHERE f.status = 'Ativo' AND n.nome_nivel = 'Administrador'
              ORDER BY f.id_funcionario
                FOR UPDATE`,
          );
          const outrosAdmins = adminsAtivos.filter(
            (row) => Number(row.id_funcionario) !== Number(atual.id_funcionario),
          );
          if (outrosAdmins.length === 0) {
            throw errors.conflito(
              'ULTIMO_ADMINISTRADOR_CARGO',
              'Não é possível alterar o cargo do último Administrador ativo do sistema.',
            );
          }
        }
        const idEndereco = await obterOuCriarEndereco(conn, input.endereco);
        const cargoId = await idCargo(conn, input.cargoBanco);
        const { cpf, cnpj } = colunasDocumento(input);
        await conn.query(
          `UPDATE funcionario
              SET nome = ?, cpf = ?, cnpj = ?, data_nascimento = ?, telefone_principal = ?,
                  telefone_adicional = ?, email = ?, id_endereco = ?, id_cargo = ?
            WHERE id_funcionario = ?`,
          [input.nome, cpf, cnpj, input.dataNascimento, input.telefone,
            input.telefoneAdicional, input.email, idEndereco, cargoId, id],
        );
        const ator = eventActor(auth);
        await registrarEvento(conn, {
          idUsuario: ator.idUsuario, idFuncionario: id, snapshot: ator.snapshot,
          tipo: EVENTO.FUNCIONARIO_ATUALIZADO, descricao: 'Cadastro de funcionário atualizado.',
        });
        const row = await carregarFuncionario(conn, id);
        return {
          funcionario: await dtoFuncionario(conn, row, { incluirAutoria: Boolean(auth?.isAdmin) }),
          etag: await etagFuncionario(conn, row),
        };
      });
    } catch (error) {
      throw mapUniqueError(error);
    }
  }

  async function alterarSituacao(auth, id, body, ifMatch) {
    const status = validateSituacao(body);
    return withTransaction(pool, async (conn) => {
      await bloquearFuncionarios(conn, [id, auth.usuario.funcionarioId]);
      const atual = await carregarFuncionario(conn, id, { bloquear: true });
      assertIfMatch(ifMatch, await etagFuncionario(conn, atual));
      await assertActorAtivo(conn, auth);
      await validarInativacao(conn, auth, atual, status);
      if (atual.status !== status) {
        await conn.query('UPDATE funcionario SET status = ? WHERE id_funcionario = ?', [status, id]);
        const ator = eventActor(auth);
        await registrarEvento(conn, {
          idUsuario: ator.idUsuario, idFuncionario: id, snapshot: ator.snapshot,
          tipo: EVENTO.FUNCIONARIO_SITUACAO,
          descricao: `Situação do funcionário alterada para ${status}.`,
        });
      }
      if (status === 'Inativo') {
        await conn.query(
          `DELETE s FROM sessao s
             JOIN usuario u ON u.id_usuario = s.id_usuario
            WHERE u.id_funcionario = ?`,
          [id],
        );
      }
      const row = await carregarFuncionario(conn, id);
      const resultado = {
        funcionario: await dtoFuncionario(conn, row, { incluirAutoria: Boolean(auth?.isAdmin) }),
        etag: await etagFuncionario(conn, row),
      };
      if (status === 'Inativo') {
        resultado.ordensNaoEncerradasPendentes = await ordensPendentes(conn, id);
      }
      return resultado;
    });
  }

  async function redefinirSenha(auth, id, body, ifMatch) {
    const senhaNova = validateSenhaBody(body);
    const novoHash = await passwords.hash(senhaNova);
    return withTransaction(pool, async (conn) => {
      await bloquearFuncionarios(conn, [id, auth.usuario.funcionarioId]);
      const atual = await carregarFuncionario(conn, id, { bloquear: true });
      const [usuarios] = await conn.query(
        'SELECT id_usuario FROM usuario WHERE id_funcionario = ? FOR UPDATE', [id],
      );
      if (!usuarios[0]) throw errors.naoEncontrado();
      assertIfMatch(ifMatch, await etagFuncionario(conn, atual));
      await assertActorAtivo(conn, auth);
      await conn.query(
        'UPDATE usuario SET senha_hash = ?, deve_trocar_senha = TRUE WHERE id_usuario = ?',
        [novoHash, usuarios[0].id_usuario],
      );
      await conn.query('DELETE FROM sessao WHERE id_usuario = ?', [usuarios[0].id_usuario]);
      const ator = eventActor(auth);
      await registrarEvento(conn, {
        idUsuario: ator.idUsuario, idFuncionario: id, snapshot: ator.snapshot,
        tipo: EVENTO.FUNCIONARIO_SENHA, descricao: 'Senha temporária definida pelo Administrador.',
      });
      const row = await carregarFuncionario(conn, id);
      return { etag: await etagFuncionario(conn, row) };
    });
  }

  async function historico(auth, id, query) {
    await carregarFuncionario(pool, id);
    let finalizadas = null;
    if (query.finalizadas !== undefined && query.finalizadas !== '') {
      if (!['true', 'false'].includes(query.finalizadas)) {
        throw errors.requisicaoInvalida('finalizadas inválido.');
      }
      finalizadas = query.finalizadas === 'true';
    }
    return obterHistoricoOs(pool, {
      coluna: 'o.id_funcionario', pessoaId: id, query, finalizadas,
    });
  }

  return { listar, listarCargos, detalhe, criar, atualizar, alterarSituacao, redefinirSenha, historico };
}
