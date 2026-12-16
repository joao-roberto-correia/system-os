import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import dotenv from 'dotenv';
import { loadConfig } from '../src/config.js';
import { createPool, withTransaction } from '../src/db.js';
import { createPasswordService } from '../src/security/password.js';
import { assertPasswordPolicy, normalizeEmail } from '../src/auth/policy.js';
import { cpfValido } from '../src/cadastros/validators.js';

const aqui = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(aqui, '..', '.env') });

function lerSenhaOculta(pergunta) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    return Promise.reject(new Error('O script exige um terminal interativo.'));
  }
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    let valor = '';
    process.stdout.write(pergunta);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const limpar = () => {
      stdin.removeListener('data', aoReceber);
      stdin.setRawMode(false);
      stdin.pause();
    };
    const aoReceber = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\u0003') {
          limpar(); process.stdout.write('\n'); reject(new Error('Operação cancelada.')); return;
        }
        if (ch === '\r' || ch === '\n') {
          limpar(); process.stdout.write('\n'); resolve(valor); return;
        }
        if (ch === '\u007f' || ch === '\b') {
          valor = [...valor].slice(0, -1).join('');
          continue;
        }
        if (ch >= ' ') valor += ch;
      }
    };
    stdin.on('data', aoReceber);
  });
}

async function main() {
  if (process.argv.length > 2) {
    throw new Error('Este script não aceita argumentos; informe os dados somente no terminal.');
  }
  const config = loadConfig(process.env);
  const pool = createPool(config.db);
  let senha = '';
  let confirmacao = '';
  const naoInterativo = process.env.SYSOS_ADMIN_BOOTSTRAP === '1';
  try {
    let nome;
    let cpf;
    let email;
    let cep;
    let logradouro;
    let numero;
    let complemento;
    let bairro;
    let cidade;
    let uf;
    if (naoInterativo) {
      const exigir = (chave) => {
        const valor = process.env[chave];
        if (valor === undefined || valor === '') throw new Error(`Variável ${chave} obrigatória no modo não interativo.`);
        return valor;
      };
      nome = exigir('SYSOS_ADMIN_NOME').trim();
      cpf = exigir('SYSOS_ADMIN_CPF').replace(/\D/g, '');
      email = normalizeEmail(exigir('SYSOS_ADMIN_EMAIL'));
      cep = exigir('SYSOS_ADMIN_CEP').replace(/\D/g, '');
      logradouro = exigir('SYSOS_ADMIN_LOGRADOURO').trim();
      numero = exigir('SYSOS_ADMIN_NUMERO').trim();
      complemento = (process.env.SYSOS_ADMIN_COMPLEMENTO || '').trim() || null;
      bairro = exigir('SYSOS_ADMIN_BAIRRO').trim();
      cidade = exigir('SYSOS_ADMIN_CIDADE').trim();
      uf = exigir('SYSOS_ADMIN_UF').trim().toUpperCase();
      senha = exigir('SYSOS_ADMIN_SENHA');
      confirmacao = senha;
      delete process.env.SYSOS_ADMIN_SENHA;
    } else {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      nome = (await rl.question('Nome completo do Administrador: ')).trim();
      cpf = (await rl.question('CPF (11 dígitos): ')).replace(/\D/g, '');
      email = normalizeEmail(await rl.question('E-mail de acesso: '));
      cep = (await rl.question('CEP (8 dígitos): ')).replace(/\D/g, '');
      logradouro = (await rl.question('Logradouro: ')).trim();
      numero = (await rl.question('Número: ')).trim();
      complemento = (await rl.question('Complemento (opcional): ')).trim() || null;
      bairro = (await rl.question('Bairro: ')).trim();
      cidade = (await rl.question('Cidade: ')).trim();
      uf = (await rl.question('UF (2 letras): ')).trim().toUpperCase();
      rl.close();
    }

    if (!nome || nome.length > 150) throw new Error('Informe um nome válido.');
    if (!cpfValido(cpf)) throw new Error('CPF inválido.');
    if (!email) throw new Error('Informe um e-mail válido.');
    if (!/^\d{8}$/.test(cep)) throw new Error('CEP deve ter 8 dígitos.');
    if (!logradouro || !numero || !bairro || !cidade || !/^[A-Z]{2}$/.test(uf)) {
      throw new Error('Endereço incompleto.');
    }

    if (!naoInterativo) {
      senha = await lerSenhaOculta('Senha inicial (não aparece ao digitar): ');
      confirmacao = await lerSenhaOculta('Confirme a senha inicial: ');
    }
    assertPasswordPolicy(senha, 'senhaInicial');
    if (senha !== confirmacao) throw new Error('As senhas não coincidem.');

    const passwords = await createPasswordService(config.argon2);
    const hash = await passwords.hash(senha);

    await withTransaction(pool, async (conn) => {
      const [admins] = await conn.query(
        `SELECT f.id_funcionario
           FROM funcionario f
           JOIN cargo c ON c.id_cargo = f.id_cargo
           JOIN nivel_acesso n ON n.id_nivel_acesso = c.id_nivel_acesso
          WHERE f.status = 'Ativo' AND c.nome_cargo = 'Administrador'
            AND n.nome_nivel = 'Administrador'
          LIMIT 1 FOR UPDATE`,
      );
      if (admins.length > 0) {
        throw new Error('Já existe Administrador ativo; use a redefinição administrativa ou a CLI de recuperação.');
      }
      const [cargos] = await conn.query(
        `SELECT c.id_cargo
           FROM cargo c JOIN nivel_acesso n ON n.id_nivel_acesso = c.id_nivel_acesso
          WHERE c.nome_cargo = 'Administrador' AND n.nome_nivel = 'Administrador'`,
      );
      if (!cargos[0]) throw new Error('Cargo Administrador não encontrado. Aplique o SQL 001/002.');
      const [estados] = await conn.query('SELECT uf FROM estado WHERE uf = ?', [uf]);
      if (!estados[0]) throw new Error('UF inválida.');
      const [endereco] = await conn.query(
        `INSERT INTO endereco (cep, logradouro, numero, complemento, bairro, cidade, uf)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [cep, logradouro, numero, complemento, bairro, cidade, uf],
      );
      const [funcionario] = await conn.query(
        `INSERT INTO funcionario (nome, cpf, id_endereco, id_cargo, status)
         VALUES (?, ?, ?, ?, 'Ativo')`,
        [nome, cpf, endereco.insertId, cargos[0].id_cargo],
      );
      await conn.query(
        `INSERT INTO usuario (login, senha_hash, id_funcionario, deve_trocar_senha)
         VALUES (?, ?, ?, TRUE)`,
        [email, hash, funcionario.insertId],
      );
      await conn.query(
        `INSERT INTO eventos_sistema
           (id_usuario, id_funcionario, autor_snapshot, tipo_evento, descricao, data_hora)
         VALUES (NULL, ?, 'Sistema (criação inicial)', 'ADMIN_INICIAL_CRIADO',
                 'Administrador inicial criado por provisionamento local.', ?)`,
        [funcionario.insertId, new Date()],
      );
    });
    console.log('Administrador inicial criado. No primeiro login será exigida a troca de senha.');
  } finally {
    senha = '';
    confirmacao = '';
    await pool.end().catch(() => {});
  }
}

main().catch((error) => {
  console.error(`Não foi possível criar o Administrador inicial: ${error.message}`);
  process.exit(1);
});
