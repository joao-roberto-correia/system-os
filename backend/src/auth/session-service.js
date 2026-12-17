import { AppError, errors } from '../errors.js';
import { withTransaction } from '../db.js';
import {
  assertPasswordPolicy, normalizeEmail, resolveCargo, sessionUser,
} from './policy.js';
import {
  hashSessionToken, newCsrfToken, newSessionToken,
} from '../security/tokens.js';
import { EVENTO, registrarEvento } from '../cadastros/eventos.js';

const SYSTEM_RESET_SNAPSHOT = 'Recuperação local (CLI)';
const FALHA_EVENTO_COOLDOWN_MS = 60_000;
const FALHA_EVENTO_MAX_ORIGENS = 10_000;

export function createSessionService({ pool, config, passwords, clock = () => new Date() }) {
  const now = () => {
    const value = clock();
    return value instanceof Date ? value : new Date(value);
  };

  async function accountByLogin(conn, login) {
    const [rows] = await conn.query(
      `SELECT u.id_usuario, u.login, u.senha_hash, u.deve_trocar_senha,
              f.id_funcionario, f.nome, f.status, f.id_cargo,
              c.nome_cargo, n.nome_nivel
         FROM usuario u
         JOIN funcionario f ON f.id_funcionario = u.id_funcionario
         JOIN cargo c ON c.id_cargo = f.id_cargo
         JOIN nivel_acesso n ON n.id_nivel_acesso = c.id_nivel_acesso
        WHERE u.login = ?`,
      [login],
    );
    return rows[0] || null;
  }

  async function perfilDoCargo(conn, idCargo) {
    const [rows] = await conn.query(
      `SELECT c.nome_cargo, n.nome_nivel
         FROM cargo c
         JOIN nivel_acesso n ON n.id_nivel_acesso = c.id_nivel_acesso
        WHERE c.id_cargo = ?`,
      [idCargo],
    );
    return rows[0] || null;
  }

  // Ordem fixa de bloqueio: funcionario, depois usuario.
  async function bloquearFuncionario(conn, idFuncionario) {
    const [rows] = await conn.query(
      'SELECT id_funcionario, nome, status, id_cargo FROM funcionario WHERE id_funcionario = ? FOR UPDATE',
      [idFuncionario],
    );
    return rows[0] || null;
  }

  async function bloquearUsuario(conn, idUsuario) {
    const [rows] = await conn.query(
      `SELECT id_usuario, login, senha_hash, deve_trocar_senha, id_funcionario
         FROM usuario WHERE id_usuario = ? FOR UPDATE`,
      [idUsuario],
    );
    return rows[0] || null;
  }

  async function inserirSessao(conn, idUsuario, dataAtual) {
    const token = newSessionToken();
    const tokenHash = hashSessionToken(token);
    const csrfToken = newCsrfToken();
    const expiraEm = new Date(dataAtual.getTime() + config.session.absoluteMs);
    await conn.query(
      `INSERT INTO sessao
         (id_sessao_hash, id_usuario, csrf_token, criada_em, ultimo_uso_em, expira_em)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [tokenHash, idUsuario, csrfToken, dataAtual, dataAtual, expiraEm],
    );
    return { token, tokenHash, csrfToken };
  }

  const ultimasFalhasRegistradas = new Map();

  async function registrarFalhaLoginEvento(origem) {
    const chave = String(origem || 'desconhecido').trim().slice(0, 200) || 'desconhecido';
    const agora = now().getTime();
    const anterior = ultimasFalhasRegistradas.get(chave);
    if (anterior !== undefined && agora - anterior < FALHA_EVENTO_COOLDOWN_MS) return;
    ultimasFalhasRegistradas.set(chave, agora);
    if (ultimasFalhasRegistradas.size > FALHA_EVENTO_MAX_ORIGENS) {
      for (const [k, ts] of ultimasFalhasRegistradas) {
        if (agora - ts >= FALHA_EVENTO_COOLDOWN_MS) ultimasFalhasRegistradas.delete(k);
      }
    }
    try {
      await registrarEvento(pool, {
        tipo: EVENTO.LOGIN_MALSUSCEDIDO,
        descricao: 'Tentativa de login malsucedida.',
        dataHora: new Date(agora),
      });
    } catch { /* falha ao auditar não substitui nem altera a resposta genérica de login */ }
  }

  async function login({ login, senha, tokenAnterior, origem }) {
    try {
      return await executarLogin({ login, senha, tokenAnterior });
    } catch (error) {
      if (error instanceof AppError && error.codigo === 'CREDENCIAIS_INVALIDAS') {
        await registrarFalhaLoginEvento(origem);
      }
      throw error;
    }
  }

  async function executarLogin({ login, senha, tokenAnterior }) {
    const email = normalizeEmail(login);
    if (!email) {
      await passwords.verifyDummy(senha);
      throw errors.credenciaisInvalidas();
    }

    const conta = await accountByLogin(pool, email);
    if (!conta) {
      await passwords.verifyDummy(senha);
      throw errors.credenciaisInvalidas();
    }

    const senhaCorreta = await passwords.verify(senha, conta.senha_hash);
    if (!senhaCorreta) throw errors.credenciaisInvalidas();

    const hashVerificado = conta.senha_hash;
    const perfilInicial = resolveCargo(conta.nome_cargo, conta.nome_nivel);
    if (conta.status !== 'Ativo' || !perfilInicial) throw errors.credenciaisInvalidas();

    const dataAtual = now();
    const resultado = await withTransaction(pool, async (conn) => {
      const funcionario = await bloquearFuncionario(conn, conta.id_funcionario);
      const usuario = await bloquearUsuario(conn, conta.id_usuario);
      if (!funcionario || !usuario || usuario.id_funcionario !== funcionario.id_funcionario) {
        throw errors.credenciaisInvalidas();
      }
      if (funcionario.status !== 'Ativo' || usuario.senha_hash !== hashVerificado) {
        throw errors.credenciaisInvalidas();
      }
      const cargo = await perfilDoCargo(conn, funcionario.id_cargo);
      const perfil = cargo && resolveCargo(cargo.nome_cargo, cargo.nome_nivel);
      if (!perfil) throw errors.credenciaisInvalidas();

      const hashAnterior = hashSessionToken(tokenAnterior);
      if (hashAnterior) {
        await conn.query('DELETE FROM sessao WHERE id_sessao_hash = ?', [hashAnterior]);
      }

      const sessao = await inserirSessao(conn, usuario.id_usuario, dataAtual);
      await registrarEvento(conn, {
        idUsuario: usuario.id_usuario,
        snapshot: funcionario.nome,
        tipo: EVENTO.LOGIN_SUCESSO,
        descricao: 'Login realizado com sucesso.',
        dataHora: dataAtual,
      });
      return {
        sessao,
        usuario: sessionUser({
          id_usuario: usuario.id_usuario,
          id_funcionario: funcionario.id_funcionario,
          nome: funcionario.nome,
          login: usuario.login,
          deve_trocar_senha: usuario.deve_trocar_senha,
          nome_cargo: cargo.nome_cargo,
          nome_nivel: cargo.nome_nivel,
        }),
      };
    });

    return {
      token: resultado.sessao.token,
      csrfToken: resultado.sessao.csrfToken,
      usuario: resultado.usuario,
    };
  }

  async function authenticate(token) {
    const tokenHash = hashSessionToken(token);
    if (!tokenHash) return null;
    const dataAtual = now();
    const corteInatividade = new Date(dataAtual.getTime() - config.session.idleMs);
    const corteToque = new Date(dataAtual.getTime() - config.session.touchIntervalMs);

    const [rows] = await pool.query(
      `SELECT s.id_usuario, s.csrf_token,
              (s.ultimo_uso_em < ?) AS precisa_tocar,
              u.login, u.deve_trocar_senha,
              f.id_funcionario, f.nome, f.status,
              c.nome_cargo, n.nome_nivel
         FROM sessao s
         JOIN usuario u ON u.id_usuario = s.id_usuario
         JOIN funcionario f ON f.id_funcionario = u.id_funcionario
         JOIN cargo c ON c.id_cargo = f.id_cargo
         JOIN nivel_acesso n ON n.id_nivel_acesso = c.id_nivel_acesso
        WHERE s.id_sessao_hash = ?
          AND s.expira_em > ?
          AND s.ultimo_uso_em > ?`,
      [corteToque, tokenHash, dataAtual, corteInatividade],
    );
    const row = rows[0];
    if (!row) {
      await pool.query(
        `DELETE FROM sessao
          WHERE id_sessao_hash = ?
            AND (expira_em <= ? OR ultimo_uso_em <= ?)`,
        [tokenHash, dataAtual, corteInatividade],
      );
      return null;
    }

    if (row.status !== 'Ativo') {
      await pool.query('DELETE FROM sessao WHERE id_usuario = ?', [row.id_usuario]);
      throw errors.contaInativa();
    }

    const usuario = sessionUser(row);
    if (!usuario) {
      await pool.query('DELETE FROM sessao WHERE id_sessao_hash = ?', [tokenHash]);
      throw errors.semPermissao();
    }

    if (Number(row.precisa_tocar) === 1) {
      await pool.query(
        'UPDATE sessao SET ultimo_uso_em = ? WHERE id_sessao_hash = ?',
        [dataAtual, tokenHash],
      );
    }

    return {
      tokenHash,
      csrfToken: row.csrf_token,
      usuario,
      isAdmin: usuario.nivel === 'Administrador',
    };
  }

  async function logout(auth) {
    await withTransaction(pool, async (conn) => {
      const [resultado] = await conn.query(
        'DELETE FROM sessao WHERE id_sessao_hash = ? AND id_usuario = ?',
        [auth.tokenHash, auth.usuario.id],
      );
      if (resultado.affectedRows > 0) {
        await registrarEvento(conn, {
          idUsuario: auth.usuario.id,
          snapshot: auth.usuario.nome,
          tipo: EVENTO.LOGOUT,
          descricao: 'Logout realizado.',
          dataHora: now(),
        });
      }
    });
  }

  async function changePassword({ auth, senhaAtual, senhaNova }) {
    const [atuais] = await pool.query(
      'SELECT senha_hash FROM usuario WHERE id_usuario = ?',
      [auth.usuario.id],
    );
    if (!atuais[0]) throw errors.naoAutenticado();
    const hashAtual = atuais[0].senha_hash;
    if (!(await passwords.verify(senhaAtual, hashAtual))) {
      throw errors.credenciaisInvalidas();
    }
    assertPasswordPolicy(senhaNova);
    if (senhaNova === senhaAtual) {
      throw errors.validacao('A nova senha deve ser diferente da atual.', [{
        campo: 'senhaNova',
        codigo: 'SENHA_REPETIDA',
        mensagem: 'Escolha uma senha diferente da atual.',
      }]);
    }
    const novoHash = await passwords.hash(senhaNova);

    let inativa = false;
    await withTransaction(pool, async (conn) => {
      const funcionario = await bloquearFuncionario(conn, auth.usuario.funcionarioId);
      const usuario = await bloquearUsuario(conn, auth.usuario.id);
      if (!funcionario || !usuario || usuario.id_funcionario !== funcionario.id_funcionario) {
        throw errors.naoAutenticado();
      }
      if (funcionario.status !== 'Ativo') {
        inativa = true;
        return;
      }
      const cargo = await perfilDoCargo(conn, funcionario.id_cargo);
      if (!cargo || !resolveCargo(cargo.nome_cargo, cargo.nome_nivel)) {
        throw errors.semPermissao();
      }
      if (usuario.senha_hash !== hashAtual) throw errors.credenciaisInvalidas();

      const [sessaoAtual] = await conn.query(
        `SELECT 1 FROM sessao
          WHERE id_sessao_hash = ? AND id_usuario = ? FOR UPDATE`,
        [auth.tokenHash, usuario.id_usuario],
      );
      if (sessaoAtual.length === 0) throw errors.naoAutenticado();

      await conn.query(
        'UPDATE usuario SET senha_hash = ?, deve_trocar_senha = FALSE WHERE id_usuario = ?',
        [novoHash, usuario.id_usuario],
      );
      await conn.query(
        'DELETE FROM sessao WHERE id_usuario = ? AND id_sessao_hash <> ?',
        [usuario.id_usuario, auth.tokenHash],
      );
      await registrarEvento(conn, {
        idUsuario: usuario.id_usuario,
        idFuncionario: funcionario.id_funcionario,
        snapshot: funcionario.nome || auth.usuario.nome,
        tipo: EVENTO.SENHA_ALTERADA,
        descricao: 'Senha alterada pela própria conta.',
        dataHora: now(),
      });
    });
    if (inativa) {
      await pool.query('DELETE FROM sessao WHERE id_usuario = ?', [auth.usuario.id]);
      throw errors.contaInativa();
    }
  }

  async function resetAdminPasswordByEmail({ email, senhaNova }) {
    const login = normalizeEmail(email);
    if (!login) {
      throw new AppError(404, 'NAO_ENCONTRADO', 'Administrador ativo não encontrado.');
    }
    assertPasswordPolicy(senhaNova);
    const localizado = await accountByLogin(pool, login);
    if (!localizado || localizado.status !== 'Ativo'
      || !resolveCargo(localizado.nome_cargo, localizado.nome_nivel)?.admin) {
      throw new AppError(404, 'NAO_ENCONTRADO', 'Administrador ativo não encontrado.');
    }
    const novoHash = await passwords.hash(senhaNova);

    await withTransaction(pool, async (conn) => {
      const funcionario = await bloquearFuncionario(conn, localizado.id_funcionario);
      const usuario = await bloquearUsuario(conn, localizado.id_usuario);
      if (!funcionario || !usuario || usuario.id_funcionario !== funcionario.id_funcionario
        || funcionario.status !== 'Ativo' || usuario.login !== login) {
        throw new AppError(404, 'NAO_ENCONTRADO', 'Administrador ativo não encontrado.');
      }
      const cargo = await perfilDoCargo(conn, funcionario.id_cargo);
      const perfil = cargo && resolveCargo(cargo.nome_cargo, cargo.nome_nivel);
      if (!perfil?.admin) {
        throw new AppError(404, 'NAO_ENCONTRADO', 'Administrador ativo não encontrado.');
      }
      if (await passwords.verify(senhaNova, usuario.senha_hash)) {
        throw errors.validacao('A nova senha deve ser diferente da atual.', [{
          campo: 'senhaNova',
          codigo: 'SENHA_REPETIDA',
          mensagem: 'Escolha uma senha diferente da atual.',
        }]);
      }

      await conn.query(
        'UPDATE usuario SET senha_hash = ?, deve_trocar_senha = TRUE WHERE id_usuario = ?',
        [novoHash, usuario.id_usuario],
      );
      await conn.query('DELETE FROM sessao WHERE id_usuario = ?', [usuario.id_usuario]);
      await registrarEvento(conn, {
        idUsuario: null,
        idFuncionario: funcionario.id_funcionario,
        snapshot: SYSTEM_RESET_SNAPSHOT,
        tipo: EVENTO.SENHA_RECUPERACAO_LOCAL,
        descricao: 'Senha redefinida por recuperação local no servidor.',
        dataHora: now(),
      });
    });

    return { funcionarioId: localizado.id_funcionario };
  }

  return {
    login,
    authenticate,
    logout,
    changePassword,
    resetAdminPasswordByEmail,
  };
}
