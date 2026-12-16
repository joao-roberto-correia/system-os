import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import dotenv from 'dotenv';
import { loadConfig } from '../src/config.js';
import { createPool } from '../src/db.js';
import { createPasswordService } from '../src/security/password.js';
import { createSessionService } from '../src/auth/session-service.js';
import { assertPasswordPolicy } from '../src/auth/policy.js';
import { AppError } from '../src/errors.js';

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
          limpar();
          process.stdout.write('\n');
          reject(new Error('Operação cancelada.'));
          return;
        }
        if (ch === '\r' || ch === '\n') {
          limpar();
          process.stdout.write('\n');
          resolve(valor);
          return;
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
  try {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const email = (await rl.question('E-mail do Administrador ativo: ')).trim();
    rl.close();
    if (!email) throw new Error('Informe o e-mail do Administrador.');

    senha = await lerSenhaOculta('Nova senha temporária (não aparece ao digitar): ');
    assertPasswordPolicy(senha);
    confirmacao = await lerSenhaOculta('Confirme a nova senha: ');
    if (senha !== confirmacao) throw new Error('As senhas não coincidem.');

    const passwords = await createPasswordService(config.argon2);
    const service = createSessionService({ pool, config, passwords });
    const resultado = await service.resetAdminPasswordByEmail({ email, senhaNova: senha });
    console.log(`Senha redefinida para o funcionário ${resultado.funcionarioId}. No próximo acesso será solicitada a troca de senha.`);
  } finally {
    senha = '';
    confirmacao = '';
    await pool.end().catch(() => {});
  }
}

main().catch((error) => {
  if (error instanceof AppError) {
    console.error(`Não foi possível redefinir: ${error.mensagem}`);
    for (const campo of error.campos || []) console.error(`- ${campo.campo}: ${campo.mensagem}`);
  } else if (error?.code) {
    console.error(`Não foi possível redefinir (${error.code}).`);
  } else {
    console.error(`Não foi possível redefinir: ${error.message}`);
  }
  process.exit(1);
});
