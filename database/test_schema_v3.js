'use strict';

/*
 * Valida o SQL V3.0 em uma base MySQL descartável.
 *
 * O arquivo original não é modificado. O teste cria uma base com prefixo
 * próprio, reescreve apenas as instruções que escolhem a base e a remove ao
 * final. Requer MySQL 8.0.46 e um usuário com permissão para criar e remover
 * essa base. Consulte database/README_BLOCO1.md para as variáveis de ambiente.
 */

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const mysql = require('mysql2/promise');

const ORIGINAL_DB = 'system_os_v3_0';
const SCHEMA_PREFIX = 'sysos_v3_test_';
const TARGET_VERSION = '8.0.46';
const REQUIRED_TABLES = [
  'cargo', 'cliente', 'diagnostico', 'endereco', 'equipamento', 'estado',
  'eventos_sistema', 'finalizacao', 'funcionario', 'item_finalizacao',
  'item_orcamento', 'nivel_acesso', 'orcamento', 'ordem_servico', 'usuario',
];
const REQUIRED_VIEWS = [
  'vw_cliente_completo', 'vw_funcionario_completo', 'vw_orcamento_totais',
  'vw_execucao_totais',
];
const REQUIRED_TRIGGERS = [
  'trg_diagnostico_bi', 'trg_diagnostico_bd', 'trg_diagnostico_bu',
  'trg_endereco_bu', 'trg_equipamento_bi', 'trg_equipamento_bd',
  'trg_equipamento_bu', 'trg_eventos_bd', 'trg_eventos_bu',
  'trg_exec_delete', 'trg_exec_insert', 'trg_exec_update',
  'trg_finalizacao_au', 'trg_finalizacao_bd', 'trg_finalizacao_bi',
  'trg_finalizacao_bu', 'trg_item_bd', 'trg_item_bi', 'trg_item_bu',
  'trg_orcamento_au', 'trg_orcamento_bd', 'trg_orcamento_bi',
  'trg_orcamento_bu', 'trg_os_bd', 'trg_os_bi', 'trg_os_bu',
];

function parseArgs(argv) {
  let keep = false;
  let allowRemote = false;
  const files = [];
  for (const arg of argv) {
    if (arg === '--keep') keep = true;
    else if (arg === '--allow-remote') allowRemote = true;
    else if (arg.startsWith('--')) throw new Error(`Opção desconhecida: ${arg}`);
    else files.push(arg);
  }
  return { keep, allowRemote, files };
}

function readConfig(allowRemote) {
  const env = process.env;
  if (!env.SYSOS_TEST_MYSQL_USER) {
    throw new Error('Defina SYSOS_TEST_MYSQL_USER com um usuário que possa criar e remover a base descartável.');
  }
  if (env.SYSOS_TEST_MYSQL_PASSWORD === undefined) {
    throw new Error('Defina SYSOS_TEST_MYSQL_PASSWORD (pode ser vazia em instalação local).');
  }
  const host = env.SYSOS_TEST_MYSQL_HOST || '127.0.0.1';
  const port = Number(env.SYSOS_TEST_MYSQL_PORT || 3306);
  const local = new Set(['127.0.0.1', 'localhost', '::1']);
  if (!local.has(host) && !allowRemote) {
    throw new Error('O destino não é local. Use --allow-remote somente para um servidor descartável autorizado.');
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('SYSOS_TEST_MYSQL_PORT deve ser uma porta TCP válida.');
  }
  return {
    host,
    port,
    user: env.SYSOS_TEST_MYSQL_USER,
    password: env.SYSOS_TEST_MYSQL_PASSWORD,
  };
}

function rewriteForSchema(sql, schema, file, firstFile) {
  const uses = sql.split(ORIGINAL_DB).length - 1;
  if ((firstFile && uses !== 2) || (!firstFile && uses !== 0 && uses !== 2)) {
    throw new Error(`${file}: o nome fixo do banco deve aparecer somente nas duas instruções conhecidas.`);
  }
  let rewritten = sql;
  if (uses > 0) {
    const knownCreate = /^CREATE DATABASE IF NOT EXISTS system_os_v3_0$/m;
    const knownUse = /^USE system_os_v3_0;$/m;
    if (!knownCreate.test(rewritten) || !knownUse.test(rewritten)) {
      throw new Error(`${file}: instrução de banco fora do formato permitido; nada foi executado.`);
    }
    rewritten = rewritten
      .replace(knownCreate, `CREATE DATABASE \`${schema}\``)
      .replace(knownUse, `USE \`${schema}\`;`);
  }
  if (rewritten.includes(ORIGINAL_DB)) {
    throw new Error(`${file}: ainda referencia o banco original após a preparação.`);
  }
  return rewritten;
}

/*
 * Separador mínimo para o script SQL do projeto. Reconhece DELIMITER,
 * comentários e literais; não executa nem reescreve regras do schema.
 */
function splitSqlScript(sql) {
  let delimiter = ';';
  let buffer = '';
  const statements = [];
  let state = 'normal';
  const lines = sql.split(/\r?\n/);

  for (let lineNumber = 0; lineNumber < lines.length; lineNumber += 1) {
    const line = lines[lineNumber];
    if (state === 'normal' && buffer.trim() === '') {
      const change = /^\s*DELIMITER\s+(\S+)\s*$/i.exec(line);
      if (change) {
        delimiter = change[1];
        buffer = '';
        continue;
      }
    }

    const ended = [];
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];

      if (state === 'block-comment') {
        if (ch === '*' && line[i + 1] === '/') {
          state = 'normal';
          i += 1;
        }
        continue;
      }

      if (state === 'single' || state === 'double' || state === 'backtick') {
        buffer += ch;
        const quote = state === 'single' ? "'" : state === 'double' ? '"' : '`';
        if (ch === '\\' && state !== 'backtick') {
          if (i + 1 < line.length) {
            buffer += line[i + 1];
            i += 1;
          }
          continue;
        }
        if (ch === quote) {
          if (line[i + 1] === quote) {
            buffer += line[i + 1];
            i += 1;
          } else {
            state = 'normal';
          }
        }
        continue;
      }

      if (ch === '-' && line[i + 1] === '-' && (i + 2 === line.length || /\s/.test(line[i + 2]))) {
        break;
      }
      if (ch === '#') break;
      if (ch === '/' && line[i + 1] === '*') {
        state = 'block-comment';
        i += 1;
        continue;
      }
      if (ch === "'") {
        state = 'single';
        buffer += ch;
        continue;
      }
      if (ch === '"') {
        state = 'double';
        buffer += ch;
        continue;
      }
      if (ch === '`') {
        state = 'backtick';
        buffer += ch;
        continue;
      }
      if (line.startsWith(delimiter, i)) {
        const statement = buffer.trim();
        if (statement) ended.push({ text: statement, line: lineNumber + 1 });
        buffer = '';
        i += delimiter.length - 1;
        continue;
      }
      buffer += ch;
    }

    if (buffer.trim()) buffer += '\n';
    statements.push(...ended);
  }

  if (state !== 'normal' || buffer.trim()) {
    const tail = buffer.trim().slice(0, 80);
    throw new Error(`Script SQL incompleto ou com delimitador não reconhecido perto de: ${tail}`);
  }
  return statements;
}

async function applySqlFile(connection, filePath, schema, firstFile) {
  const original = await fs.readFile(filePath, 'utf8');
  const rewritten = rewriteForSchema(original, schema, path.basename(filePath), firstFile);
  const statements = splitSqlScript(rewritten);
  if (statements.length === 0) throw new Error(`${filePath}: nenhum comando encontrado.`);

  for (const statement of statements) {
    try {
      await connection.query(statement.text);
    } catch (error) {
      error.message = `${path.basename(filePath)}:${statement.line}: ${error.message}`;
      throw error;
    }
  }
  return statements.length;
}

function messageOf(error) {
  return `${error.code || 'ERRO'}: ${error.message}`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const config = readConfig(args.allowRemote);
  const databaseDir = __dirname;
  const sqlFiles = args.files.length
    ? args.files.map((file) => path.resolve(process.cwd(), file))
    : [path.join(databaseDir, '001_System_OS_Banco_V3_0_Workbench.sql')];
  const schema = `${SCHEMA_PREFIX}${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const localHost = config.host === '127.0.0.1' || config.host === 'localhost';
  const connectionOptions = {
    ...config,
    charset: 'utf8mb4',
    timezone: 'Z',
    dateStrings: true,
    multipleStatements: false,
    // Necessário para caching_sha2_password sem TLS; habilitado só em host local.
    ...(localHost ? { allowPublicKeyRetrieval: true } : {}),
  };

  let created = false;
  let attemptedSql = false;
  let admin;
  let db;
  try {
    admin = await mysql.createConnection(connectionOptions);

    const [[versionRow]] = await admin.query('SELECT VERSION() AS version');
    const version = versionRow.version;
    if (!/^8\.0\.46(?:[-+].*)?$/.test(version)) {
      throw new Error(`Versão ${version} não é a exigida (${TARGET_VERSION}). Nada foi executado.`);
    }
    const [[existing]] = await admin.query(
      'SELECT COUNT(*) AS total FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?',
      [schema],
    );
    if (existing.total !== 0) throw new Error('A base descartável sorteada já existe; nada foi executado.');
    attemptedSql = true;

    console.log(`MySQL ${version}; base descartável: ${schema}`);
    let totalStatements = 0;
    for (let i = 0; i < sqlFiles.length; i += 1) {
      const file = sqlFiles[i];
      const source = await fs.readFile(file);
      const hash = crypto.createHash('sha256').update(source).digest('hex').slice(0, 16);
      totalStatements += await applySqlFile(admin, file, schema, i === 0);
      console.log(`Aplicado ${path.basename(file)} (sha256 ${hash}…, ${i === 0 ? 'base nova' : 'sobre o schema existente'})`);
      const [[found]] = await admin.query(
        'SELECT COUNT(*) AS total FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?',
        [schema],
      );
      if (found.total === 1) created = true;
      if (i + 1 < sqlFiles.length) await admin.query(`USE \`${schema}\``);
    }
    if (!created) throw new Error('O arquivo não criou a base descartável esperada.');

    db = await mysql.createConnection({ ...connectionOptions, database: schema });
    await db.query("SET time_zone = '+00:00'");
    await runSuites(db, schema);
  } catch (error) {
    console.error(`ERRO: ${error.message}`);
    process.exitCode = 1;
  } finally {
    if (db) await db.end().catch(() => {});
    if (admin && (created || attemptedSql)) {
      let exists = created;
      if (!exists) {
        const [[row]] = await admin.query(
          'SELECT COUNT(*) AS total FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?',
          [schema],
        );
        exists = row.total === 1;
      }
      if (exists && !args.keep) {
        try {
          await admin.query(`DROP DATABASE \`${schema}\``);
          console.log(`Base descartável removida: ${schema}`);
        } catch (error) {
          console.error(`ATENÇÃO: remova manualmente a base ${schema}: ${error.message}`);
          process.exitCode = 1;
        }
      } else if (exists) {
        console.log(`Base preservada para diagnóstico: ${schema}`);
      }
    }
    if (admin) await admin.end().catch(() => {});
  }
}

async function runSuites(db, schema) {
  const outcomes = { passed: 0, failed: 0, limits: 0 };
  const failures = [];
  const limitNotes = [];
  let sequence = 1000;

  const next = () => {
    sequence += 1;
    return sequence;
  };
  const query = (sql, params = []) => db.query(sql, params);
  const one = async (sql, params = []) => {
    const [rows] = await query(sql, params);
    return rows[0];
  };
  const insert = async (sql, params = []) => {
    const [result] = await query(sql, params);
    return result.insertId;
  };

  const [[versionRow]] = await query('SELECT VERSION() AS version');
  const version = versionRow.version;
  const money = (value) => {
    const [integer, fraction = ''] = String(value).replace('-', '').split('.');
    const cents = `${fraction}00`.slice(0, 2);
    return String(value).startsWith('-') ? `-${integer}.${cents}` : `${integer}.${cents}`;
  };

  const cargos = {};
  const [cargoRows] = await query('SELECT id_cargo, nome_cargo FROM cargo');
  for (const row of cargoRows) cargos[row.nome_cargo] = row.id_cargo;

  async function newAddress(complement = null) {
    const n = next();
    return insert(
      `INSERT INTO endereco (cep, logradouro, numero, complemento, bairro, cidade, uf)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['60000000', 'Rua de Teste', String(n), complement, 'Centro', 'Fortaleza', 'CE'],
    );
  }

  async function newEmployee(cargo = 'Tecnico') {
    const n = next();
    const endereco = await newAddress();
    const cpf = String(10000000000 + n);
    const id = await insert(
      `INSERT INTO funcionario (nome, cpf, id_endereco, id_cargo)
       VALUES (?, ?, ?, ?)`,
      [`Funcionário ${n}`, cpf, endereco, cargos[cargo]],
    );
    const login = `func${n}@teste.local`;
    const usuario = await insert(
      `INSERT INTO usuario (login, senha_hash, id_funcionario)
       VALUES (?, ?, ?)`,
      [login, 'TESTE:NAO_E_HASH_DE_PRODUCAO', id],
    );
    return { id, usuario, login };
  }

  async function newClient() {
    const n = next();
    const endereco = await newAddress();
    const cpf = String(20000000000 + n);
    const id = await insert(
      `INSERT INTO cliente (tipo_cliente, nome, cpf, telefone_principal, id_endereco)
       VALUES ('PF', ?, ?, '85999990000', ?)`,
      [`Cliente ${n}`, cpf, endereco],
    );
    return { id, cpf };
  }

  async function newOS({ cliente, funcionario, codigo } = {}) {
    const n = next();
    const client = cliente || await newClient();
    const worker = funcionario || await newEmployee();
    const code = codigo === undefined ? `OS-TESTE-${n}` : codigo;
    const id = await insert(
      `INSERT INTO ordem_servico
         (id_cliente, id_funcionario, titulo, descricao_problema, codigo_os)
       VALUES (?, ?, ?, ?, ?)`,
      [client.id, worker.id, `OS de teste ${n}`, 'Problema fictício', code],
    );
    return { id, cliente: client, funcionario: worker, codigo: code };
  }

  async function newBudget(osId, items = []) {
    const id = await insert(
      'INSERT INTO orcamento (id_os) VALUES (?)',
      [osId],
    );
    for (const item of items) {
      await insert(
        `INSERT INTO item_orcamento
           (id_orcamento, tipo_item, descricao, quantidade, valor_unitario)
         VALUES (?, ?, ?, ?, ?)`,
        [id, item.tipo || 'Servico', item.descricao || 'Item fictício', item.quantidade || 1,
          item.valor === undefined ? '100.00' : item.valor],
      );
    }
    return id;
  }

  async function decideBudget(budgetId, osId, usuario, decision, reason = null) {
    await query(
      `UPDATE orcamento
          SET status = ?, motivo_reprovacao = ?, data_decisao = NOW(), id_usuario_decisao = ?
        WHERE id_orcamento = ?`,
      [decision, reason, usuario, budgetId],
    );
    const os = await one('SELECT etapa_atual, status FROM ordem_servico WHERE id_os = ?', [osId]);
    return os;
  }

  async function expectReject(operation, label) {
    const integrityCodes = new Set([
      'ER_DUP_ENTRY', 'ER_CHECK_CONSTRAINT_VIOLATED', 'ER_NO_REFERENCED_ROW_2',
      'ER_ROW_IS_REFERENCED_2', 'ER_SIGNAL_EXCEPTION',
    ]);
    let rejected = false;
    try {
      await operation();
    } catch (error) {
      if (error.sqlState !== '45000' && !integrityCodes.has(error.code)) throw error;
      rejected = true;
    }
    assert.equal(rejected, true, `${label}: o banco aceitou uma operação que deveria recusar`);
  }

  async function tx(fn) {
    await db.beginTransaction();
    try {
      await fn();
      await db.rollback();
    } catch (error) {
      await db.rollback().catch(() => {});
      throw error;
    }
  }

  async function check(name, fn) {
    try {
      await tx(fn);
      outcomes.passed += 1;
      console.log(`  PASSOU  ${name}`);
    } catch (error) {
      outcomes.failed += 1;
      failures.push({ name, detail: messageOf(error) });
      console.log(`  FALHOU  ${name}`);
      console.log(`          ${messageOf(error)}`);
    }
  }

  async function checkOutside(name, fn) {
    try {
      await fn();
      outcomes.passed += 1;
      console.log(`  PASSOU  ${name}`);
    } catch (error) {
      outcomes.failed += 1;
      failures.push({ name, detail: messageOf(error) });
      console.log(`  FALHOU  ${name}`);
      console.log(`          ${messageOf(error)}`);
    }
  }

  function limit(name, detail) {
    outcomes.limits += 1;
    limitNotes.push({ name, detail });
    console.log(`  LIMITE  ${name}`);
    console.log(`          ${detail}`);
  }

  console.log('\n1. Instalação, objetos e regras exigidas do schema');
  await checkOutside('MySQL 8.0.46 confirmado', async () => {
    assert.match(version, /^8\.0\.46(?:[-+].*)?$/);
  });
  await checkOutside('Tabelas, views, procedures, triggers e carga inicial', async () => {
    const [tables] = await query(
      'SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = ?',
      [schema, 'BASE TABLE'],
    );
    const names = new Set(tables.map((row) => row.name));
    for (const name of REQUIRED_TABLES) assert.ok(names.has(name), `tabela ausente: ${name}`);

    const [views] = await query(
      'SELECT TABLE_NAME AS name FROM information_schema.VIEWS WHERE TABLE_SCHEMA = ?',
      [schema],
    );
    const viewNames = new Set(views.map((row) => row.name));
    for (const name of REQUIRED_VIEWS) assert.ok(viewNames.has(name), `view ausente: ${name}`);

    const [triggers] = await query(
      'SELECT TRIGGER_NAME AS name FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ?',
      [schema],
    );
    const triggerNames = new Set(triggers.map((row) => row.name));
    for (const name of REQUIRED_TRIGGERS) assert.ok(triggerNames.has(name), `trigger ausente: ${name}`);

    const [routines] = await query(
      'SELECT ROUTINE_NAME AS name FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ? AND ROUTINE_TYPE = ?',
      [schema, 'PROCEDURE'],
    );
    const routineNames = new Set(routines.map((row) => row.name));
    for (const name of ['sp_garantir_os_editavel', 'sp_garantir_orcamento_pendente']) {
      assert.ok(routineNames.has(name), `procedure ausente: ${name}`);
    }
    assert.equal((await one('SELECT COUNT(*) AS n FROM estado')).n, 27);
    assert.equal((await one('SELECT COUNT(*) AS n FROM nivel_acesso')).n, 2);
    assert.equal((await one('SELECT COUNT(*) AS n FROM cargo')).n, 3);
  });
  await checkOutside('Dinheiro é DECIMAL e subtotais são gerados no banco', async () => {
    const rows = await query(
      `SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE, EXTRA
         FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = ?
          AND COLUMN_NAME IN ('valor_unitario', 'subtotal')`,
      [schema],
    );
    const byKey = new Map(rows[0].map((row) => [`${row.TABLE_NAME}.${row.COLUMN_NAME}`, row]));
    for (const key of ['item_orcamento.valor_unitario', 'item_orcamento.subtotal',
      'item_finalizacao.valor_unitario', 'item_finalizacao.subtotal']) {
      const column = byKey.get(key);
      assert.ok(column, `coluna ausente: ${key}`);
      assert.equal(column.DATA_TYPE, 'decimal', `${key} não é DECIMAL`);
    }
    assert.match(byKey.get('item_orcamento.subtotal').EXTRA, /GENERATED/i);
    assert.match(byKey.get('item_finalizacao.subtotal').EXTRA, /GENERATED/i);
  });
  await checkOutside('Código da OS é obrigatório (regra aprovada para a revisão 002)', async () => {
    const row = await one(
      `SELECT IS_NULLABLE
         FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'ordem_servico' AND COLUMN_NAME = 'codigo_os'`,
      [schema],
    );
    assert.equal(row.IS_NULLABLE, 'NO', 'codigo_os permite NULL no SQL original; correção pertence à revisão 002');
  });
  await checkOutside('View de execução contém somente finalização concluída (revisão 002)', async () => {
    const definition = await one(
      `SELECT VIEW_DEFINITION AS definition
         FROM information_schema.VIEWS
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'vw_execucao_totais'`,
      [schema],
    );
    assert.match(definition.definition, /Concluida/i,
      'vw_execucao_totais não filtra estado; rascunho não pode ser execução final');
  });

  console.log('\n2. Restrições e integridade');
  await check('PF não mistura CNPJ e PJ exige CNPJ', async () => {
    const endereco = await newAddress();
    await expectReject(() => insert(
      `INSERT INTO cliente (tipo_cliente, nome, cpf, cnpj, telefone_principal, id_endereco)
       VALUES ('PF', 'Inválido', '12345678901', '12345678000199', '85999990000', ?)`,
      [endereco],
    ), 'PF com CNPJ');
    await expectReject(() => insert(
      `INSERT INTO cliente (tipo_cliente, nome, telefone_principal, id_endereco)
       VALUES ('PJ', 'Inválido', '85999990000', ?)`,
      [endereco],
    ), 'PJ sem CNPJ');
  });
  await check('Documento de cliente é único', async () => {
    const client = await newClient();
    const endereco = await newAddress();
    await expectReject(() => insert(
      `INSERT INTO cliente (tipo_cliente, nome, cpf, telefone_principal, id_endereco)
       VALUES ('PF', 'Duplicado', ?, '85999990000', ?)`,
      [client.cpf, endereco],
    ), 'CPF duplicado');
  });
  await check('Funcionário tem exatamente CPF ou CNPJ', async () => {
    const endereco = await newAddress();
    await expectReject(() => insert(
      `INSERT INTO funcionario (nome, id_endereco, id_cargo) VALUES ('Sem documento', ?, ?)`,
      [endereco, cargos.Tecnico],
    ), 'funcionário sem documento');
    await expectReject(() => insert(
      `INSERT INTO funcionario (nome, cpf, cnpj, id_endereco, id_cargo)
       VALUES ('Dois documentos', '12345678901', '12345678000199', ?, ?)`,
      [endereco, cargos.Tecnico],
    ), 'funcionário com dois documentos');
  });
  await check('Login de usuário é único', async () => {
    const worker = await newEmployee();
    const endereco = await newAddress();
    const other = await insert(
      `INSERT INTO funcionario (nome, cpf, id_endereco, id_cargo)
       VALUES ('Outro', '98765432100', ?, ?)`,
      [endereco, cargos.Tecnico],
    );
    await expectReject(() => insert(
      `INSERT INTO usuario (login, senha_hash, id_funcionario) VALUES (?, 'x', ?)`,
      [worker.login, other],
    ), 'login duplicado');
  });
  await check('Itens recusam quantidade zero, valor negativo e excesso', async () => {
    const os = await newOS();
    const budget = await newBudget(os.id);
    const base = `INSERT INTO item_orcamento
      (id_orcamento, tipo_item, descricao, quantidade, valor_unitario) VALUES (?, 'Servico', 'Teste', ?, ?)`;
    await expectReject(() => insert(base, [budget, 0, '1.00']), 'quantidade zero');
    await expectReject(() => insert(base, [budget, 1, '-0.01']), 'valor negativo');
    await expectReject(() => insert(base, [budget, 100000000, '1.00']), 'quantidade acima do limite');
  });
  await check('Código de OS não se repete quando informado', async () => {
    const client = await newClient();
    const worker = await newEmployee();
    const code = `COLISAO-${next()}`;
    await newOS({ cliente: client, funcionario: worker, codigo: code });
    await expectReject(() => newOS({ cliente: client, funcionario: worker, codigo: code }), 'código duplicado');
  });
  await check('Endereço é imutável e referenciado não pode ser apagado', async () => {
    const client = await newClient();
    const row = await one('SELECT id_endereco FROM cliente WHERE id_cliente = ?', [client.id]);
    await expectReject(() => query(
      'UPDATE endereco SET logradouro = ? WHERE id_endereco = ?',
      ['Outro logradouro', row.id_endereco],
    ), 'UPDATE de endereço');
    await expectReject(() => query('DELETE FROM endereco WHERE id_endereco = ?', [row.id_endereco]),
      'DELETE de endereço referenciado');
  });
  await check('Endereço equivalente pode ser compartilhado por duas pessoas', async () => {
    const address = await newAddress(null);
    const insertClient = (n) => insert(
      `INSERT INTO cliente (tipo_cliente, nome, cpf, telefone_principal, id_endereco)
       VALUES ('PF', ?, ?, '85999990000', ?)`,
      [`Compartilhado ${n}`, String(30000000000 + n), address],
    );
    await insertClient(next());
    await insertClient(next());
    assert.equal((await one(
      'SELECT COUNT(*) AS n FROM cliente WHERE id_endereco = ?',
      [address],
    )).n, 2);
  });

  console.log('\n3. Triggers, fluxo e imutabilidade');
  await check('OS nasce em Diagnóstico e não pode ser excluída', async () => {
    const os = await newOS();
    const row = await one('SELECT etapa_atual, status FROM ordem_servico WHERE id_os = ?', [os.id]);
    assert.deepEqual(row, { etapa_atual: 'Diagnostico', status: 'Aberta' });
    const client = await newClient();
    const worker = await newEmployee();
    await expectReject(() => insert(
      `INSERT INTO ordem_servico
         (id_cliente, id_funcionario, titulo, descricao_problema, etapa_atual, status)
       VALUES (?, ?, 'Salto', 'Teste', 'Finalizacao', 'Em andamento')`,
      [client.id, worker.id],
    ), 'OS fora de Diagnóstico');
    await expectReject(() => query('DELETE FROM ordem_servico WHERE id_os = ?', [os.id]), 'exclusão de OS');
  });
  await check('OS não conclui sem finalização concluída', async () => {
    const os = await newOS();
    await expectReject(() => query(
      `UPDATE ordem_servico SET etapa_atual = 'Concluida', status = 'Finalizada' WHERE id_os = ?`,
      [os.id],
    ), 'conclusão direta');
  });
  await check('Decisão exige itens, reprovação exige motivo e atualiza a OS', async () => {
    const os = await newOS();
    const worker = os.funcionario;
    const budget = await newBudget(os.id);
    await expectReject(() => decideBudget(budget, os.id, worker.usuario, 'Aprovado'), 'decisão sem itens');
    await insert(
      `INSERT INTO item_orcamento (id_orcamento, tipo_item, descricao, quantidade, valor_unitario)
       VALUES (?, 'Servico', 'Mão de obra', 1, '100.00')`,
      [budget],
    );
    await expectReject(() => decideBudget(budget, os.id, worker.usuario, 'Reprovado', '  '),
      'reprovação sem motivo');
    const approved = await decideBudget(budget, os.id, worker.usuario, 'Aprovado');
    assert.deepEqual(approved, { etapa_atual: 'Finalizacao', status: 'Em andamento' });
    await expectReject(() => query(
      `UPDATE orcamento SET status = 'Reprovado', motivo_reprovacao = 'Tentativa' WHERE id_orcamento = ?`,
      [budget],
    ), 'mudança de decisão');
    await expectReject(() => query(
      `UPDATE item_orcamento SET quantidade = 2 WHERE id_orcamento = ?`,
      [budget],
    ), 'item de orçamento decidido');
  });
  await check('Diagnóstico fica bloqueado depois da decisão', async () => {
    const os = await newOS();
    const worker = os.funcionario;
    await insert(
      `INSERT INTO diagnostico (id_os, descricao) VALUES (?, 'Diagnóstico fictício')`,
      [os.id],
    );
    const budget = await newBudget(os.id, [{ valor: '50.00' }]);
    await decideBudget(budget, os.id, worker.usuario, 'Aprovado');
    await expectReject(() => query(
      `UPDATE diagnostico SET descricao = 'Alterado' WHERE id_os = ?`,
      [os.id],
    ), 'edição de diagnóstico após decisão');
  });
  await check('Rascunho não encerra; conclusão aprovada exige solução e encerra pela trigger', async () => {
    const os = await newOS();
    const worker = os.funcionario;
    const budget = await newBudget(os.id, [{ valor: '100.00' }]);
    await decideBudget(budget, os.id, worker.usuario, 'Aprovado');
    const draft = await insert(
      `INSERT INTO finalizacao (id_os, resultado) VALUES (?, 'Reparo executado')`,
      [os.id],
    );
    assert.equal((await one('SELECT etapa_atual FROM ordem_servico WHERE id_os = ?', [os.id])).etapa_atual,
      'Finalizacao');
    await expectReject(() => query(
      `UPDATE finalizacao SET estado = 'Concluida', data_finalizacao = NOW(), id_usuario_atualizacao = ?
        WHERE id_finalizacao = ?`,
      [worker.usuario, draft],
    ), 'conclusão sem solução');
    await query(
      `UPDATE finalizacao
          SET estado = 'Concluida', data_finalizacao = NOW(), id_usuario_atualizacao = ?,
              solucao_aplicada = 'Solução fictícia'
        WHERE id_finalizacao = ?`,
      [worker.usuario, draft],
    );
    const closed = await one('SELECT etapa_atual, status FROM ordem_servico WHERE id_os = ?', [os.id]);
    assert.deepEqual(closed, { etapa_atual: 'Concluida', status: 'Finalizada' });
    await expectReject(() => query(
      `UPDATE ordem_servico SET titulo = 'Alterado' WHERE id_os = ?`,
      [os.id],
    ), 'edição de OS concluída');
    await query('UPDATE ordem_servico SET arquivado_em = NOW() WHERE id_os = ?', [os.id]);
    await expectReject(() => query(
      'UPDATE ordem_servico SET arquivado_em = NOW() WHERE id_os = ?',
      [os.id],
    ), 'rearquivamento');
    await expectReject(() => query(
      `INSERT INTO item_finalizacao
         (id_finalizacao, tipo_item, descricao, quantidade, valor_unitario)
       VALUES (?, 'Servico', 'Execução tardia', 1, '10.00')`,
      [draft],
    ), 'item após encerramento');
  });
  await check('Reprovação encerra com considerações e sem itens', async () => {
    const os = await newOS();
    const worker = os.funcionario;
    const budget = await newBudget(os.id, [{ valor: '100.00' }]);
    await decideBudget(budget, os.id, worker.usuario, 'Reprovado', 'Cliente não autorizou');
    const draft = await insert(
      `INSERT INTO finalizacao (id_os, resultado) VALUES (?, 'Sem reparo')`,
      [os.id],
    );
    await expectReject(() => insert(
      `INSERT INTO item_finalizacao
         (id_finalizacao, tipo_item, descricao, quantidade, valor_unitario)
       VALUES (?, 'Servico', 'Item indevido', 1, '10.00')`,
      [draft],
    ), 'item em reprovação');
    await expectReject(() => query(
      `UPDATE finalizacao SET estado = 'Concluida', data_finalizacao = NOW(), id_usuario_atualizacao = ?
        WHERE id_finalizacao = ?`,
      [worker.usuario, draft],
    ), 'reprovação sem considerações');
    await query(
      `UPDATE finalizacao
          SET estado = 'Concluida', data_finalizacao = NOW(), id_usuario_atualizacao = ?,
              consideracoes = 'Equipamento liberado sem reparo'
        WHERE id_finalizacao = ?`,
      [worker.usuario, draft],
    );
    const closed = await one('SELECT etapa_atual, status FROM ordem_servico WHERE id_os = ?', [os.id]);
    assert.deepEqual(closed, { etapa_atual: 'Concluida', status: 'Finalizada' });
  });
  await check('Acréscimo exige justificativa e autorização para concluir', async () => {
    const os = await newOS();
    const worker = os.funcionario;
    const budget = await newBudget(os.id, [{ valor: '100.00' }]);
    await decideBudget(budget, os.id, worker.usuario, 'Aprovado');
    const draft = await insert(
      `INSERT INTO finalizacao (id_os, resultado, solucao_aplicada, justificativa_acrescimo)
       VALUES (?, 'Reparo executado', 'Solução fictícia', 'Peça adicional autorizada verbalmente')`,
      [os.id],
    );
    await insert(
      `INSERT INTO item_finalizacao
         (id_finalizacao, tipo_item, descricao, quantidade, valor_unitario)
       VALUES (?, 'Peca', 'Peça adicional', 1, '200.00')`,
      [draft],
    );
    await expectReject(() => query(
      `UPDATE finalizacao SET estado = 'Concluida', data_finalizacao = NOW(), id_usuario_atualizacao = ?
        WHERE id_finalizacao = ?`,
      [worker.usuario, draft],
    ), 'acréscimo sem autorização');
    await query(
      `UPDATE finalizacao
          SET data_autorizacao = NOW(), id_usuario_autorizacao = ?, id_usuario_atualizacao = ?,
              estado = 'Concluida', data_finalizacao = NOW()
        WHERE id_finalizacao = ?`,
      [worker.usuario, worker.usuario, draft],
    );
    assert.equal((await one('SELECT etapa_atual FROM ordem_servico WHERE id_os = ?', [os.id])).etapa_atual,
      'Concluida');
  });
  await check('Eventos são imutáveis', async () => {
    const os = await newOS();
    const event = await insert(
      `INSERT INTO eventos_sistema (id_os, id_funcionario, autor_snapshot, tipo_evento, descricao)
       VALUES (?, ?, 'Funcionário de Teste', 'TESTE', 'Evento fictício')`,
      [os.id, os.funcionario.id],
    );
    await expectReject(() => query(
      `UPDATE eventos_sistema SET descricao = 'Alterado' WHERE id_evento = ?`,
      [event],
    ), 'UPDATE de evento');
    await expectReject(() => query('DELETE FROM eventos_sistema WHERE id_evento = ?', [event]),
      'DELETE de evento');
  });

  console.log('\n4. Valores financeiros e views');
  await check('Orçamento sem itens não é lido como cortesia', async () => {
    const os = await newOS();
    const budget = await newBudget(os.id);
    const view = await one(
      'SELECT total_geral FROM vw_orcamento_totais WHERE id_os = ?',
      [os.id],
    );
    const presence = await one(
      `SELECT COUNT(*) AS itens
         FROM item_orcamento i
         JOIN orcamento o ON o.id_orcamento = i.id_orcamento
        WHERE o.id_orcamento = ?`,
      [budget],
    );
    assert.equal(money(view.total_geral), '0.00');
    assert.equal(presence.itens, 0, 'zero sem itens precisa ser distinguido pela existência dos itens');
  });
  await check('Cortesia tem orçamento e item de valor zero', async () => {
    const os = await newOS();
    await newBudget(os.id, [{ valor: '0.00' }]);
    const view = await one(
      'SELECT total_geral FROM vw_orcamento_totais WHERE id_os = ?',
      [os.id],
    );
    const presence = await one(
      `SELECT COUNT(*) AS itens
         FROM item_orcamento i
         JOIN orcamento o ON o.id_orcamento = i.id_orcamento
        WHERE o.id_orcamento = (SELECT id_orcamento FROM orcamento WHERE id_os = ?)`,
      [os.id],
    );
    assert.equal(money(view.total_geral), '0.00');
    assert.equal(presence.itens, 1, 'zero de cortesia exige item existente');
  });
  await check('View de execução só deve conter finalização concluída (revisão 002)', async () => {
    const os = await newOS();
    const budget = await newBudget(os.id, [{ valor: '100.00' }]);
    await decideBudget(budget, os.id, os.funcionario.usuario, 'Aprovado');
    await insert(
      `INSERT INTO finalizacao (id_os, resultado) VALUES (?, 'Reparo executado')`,
      [os.id],
    );
    const draftRows = await query(
      'SELECT estado FROM vw_execucao_totais WHERE id_os = ? AND estado = ?',
      [os.id, 'Rascunho'],
    );
    assert.equal(draftRows[0].length, 0,
      'a view devolve rascunho; não pode ser usada como valor final antes da revisão 002');
  });
  await check('Execução concluída é somada e ausência não vira zero', async () => {
    const absent = await newOS();
    const absentView = await query('SELECT * FROM vw_execucao_totais WHERE id_os = ?', [absent.id]);
    assert.equal(absentView[0].length, 0);

    const os = await newOS();
    const worker = os.funcionario;
    const budget = await newBudget(os.id, [{ valor: '100.00' }]);
    await decideBudget(budget, os.id, worker.usuario, 'Aprovado');
    const draft = await insert(
      `INSERT INTO finalizacao (id_os, resultado, solucao_aplicada)
       VALUES (?, 'Reparo executado', 'Solução fictícia')`,
      [os.id],
    );
    await insert(
      `INSERT INTO item_finalizacao
         (id_finalizacao, tipo_item, descricao, quantidade, valor_unitario)
       VALUES (?, 'Peca', 'Peça aplicada', 2, '25.00')`,
      [draft],
    );
    await query(
      `UPDATE finalizacao
          SET estado = 'Concluida', data_finalizacao = NOW(), id_usuario_atualizacao = ?
        WHERE id_finalizacao = ?`,
      [worker.usuario, draft],
    );
    const view = await one(
      `SELECT total_executado FROM vw_execucao_totais WHERE id_os = ? AND estado = 'Concluida'`,
      [os.id],
    );
    assert.equal(money(view.total_executado), '50.00');
  });
  await check('Reprovação encerrada tem zero real, não ausência', async () => {
    const os = await newOS();
    const worker = os.funcionario;
    const budget = await newBudget(os.id, [{ valor: '100.00' }]);
    await decideBudget(budget, os.id, worker.usuario, 'Reprovado', 'Cliente desistiu');
    const draft = await insert(
      `INSERT INTO finalizacao (id_os, resultado, consideracoes)
       VALUES (?, 'Sem reparo', 'Equipamento devolvido')`,
      [os.id],
    );
    await query(
      `UPDATE finalizacao
          SET estado = 'Concluida', data_finalizacao = NOW(), id_usuario_atualizacao = ?
        WHERE id_finalizacao = ?`,
      [worker.usuario, draft],
    );
    const view = await one(
      `SELECT total_executado FROM vw_execucao_totais WHERE id_os = ? AND estado = 'Concluida'`,
      [os.id],
    );
    const exists = await one(
      'SELECT COUNT(*) AS n FROM finalizacao WHERE id_os = ? AND estado = ?',
      [os.id, 'Concluida'],
    );
    assert.equal(money(view.total_executado), '0.00');
    assert.equal(exists.n, 1);
  });

  console.log('\n5. Concorrência e limites do schema');
  const secondHost = process.env.SYSOS_TEST_MYSQL_HOST || '127.0.0.1';
  const second = await mysql.createConnection({
    host: secondHost,
    port: Number(process.env.SYSOS_TEST_MYSQL_PORT || 3306),
    user: process.env.SYSOS_TEST_MYSQL_USER,
    password: process.env.SYSOS_TEST_MYSQL_PASSWORD,
    database: schema,
    charset: 'utf8mb4',
    timezone: 'Z',
    dateStrings: true,
    multipleStatements: false,
    // Mesma regra da conexão principal: recuperação de chave RSA só em host local.
    ...(secondHost === '127.0.0.1' || secondHost === 'localhost'
      ? { allowPublicKeyRetrieval: true }
      : {}),
  });

  try {
    await checkOutside('Lock da OS faz a segunda conexão esperar e reler o estado confirmado', async () => {
      const os = await newOS();
      const locker = db;
      const waiter = second;
      await locker.beginTransaction();
      try {
        await locker.query('SELECT id_os FROM ordem_servico WHERE id_os = ? FOR UPDATE', [os.id]);
        await locker.query('UPDATE ordem_servico SET titulo = ? WHERE id_os = ?', ['Título confirmado', os.id]);

        await waiter.query("SET SESSION innodb_lock_wait_timeout = 5");
        let finished = false;
        const waiting = (async () => {
          await waiter.beginTransaction();
          const [rows] = await waiter.query(
            'SELECT titulo FROM ordem_servico WHERE id_os = ? FOR UPDATE',
            [os.id],
          );
          finished = true;
          return rows[0].titulo;
        })();
        await new Promise((resolve) => setTimeout(resolve, 200));
        assert.equal(finished, false, 'a segunda conexão não foi bloqueada pelo lock da OS');
        await locker.commit();
        const seen = await waiting;
        assert.equal(seen, 'Título confirmado');
        await waiter.commit();
      } finally {
        await locker.rollback().catch(() => {});
        await waiter.rollback().catch(() => {});
      }
    });

    await checkOutside('Código de OS simultâneo é recusado pela restrição única', async () => {
      const client = await newClient();
      const worker = await newEmployee();
      const code = `CONCORRENTE-${next()}`;
      const a = db;
      const b = second;
      await a.beginTransaction();
      await b.beginTransaction();
      try {
        await a.query(
          `INSERT INTO ordem_servico
             (id_cliente, id_funcionario, titulo, descricao_problema, codigo_os)
           VALUES (?, ?, 'Primeira', 'Teste', ?)`,
          [client.id, worker.id, code],
        );
        let rejected = false;
        const waiting = b.query(
          `INSERT INTO ordem_servico
             (id_cliente, id_funcionario, titulo, descricao_problema, codigo_os)
           VALUES (?, ?, 'Segunda', 'Teste', ?)`,
          [client.id, worker.id, code],
        ).catch((error) => {
          if (error.code === 'ER_DUP_ENTRY') rejected = true;
          else throw error;
        });
        await new Promise((resolve) => setTimeout(resolve, 200));
        await a.commit();
        await waiting;
        assert.equal(rejected, true, 'a segunda inserção deveria colidir com o código único');
      } finally {
        await a.rollback().catch(() => {});
        await b.rollback().catch(() => {});
      }
    }, 5000);

    await checkOutside('Endereços equivalentes concorrentes podem gerar duas linhas', async () => {
      const address = {
        cep: '60000000', logradouro: 'Rua Concorrente', numero: '10',
        complemento: null, bairro: 'Centro', cidade: 'Fortaleza', uf: 'CE',
      };
      const insertAddress = (connection) => connection.query(
        `INSERT INTO endereco (cep, logradouro, numero, complemento, bairro, cidade, uf)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [address.cep, address.logradouro, address.numero, address.complemento,
          address.bairro, address.cidade, address.uf],
      );
      await db.beginTransaction();
      await second.beginTransaction();
      try {
        await Promise.all([insertAddress(db), insertAddress(second)]);
        await db.commit();
        await second.commit();
        const row = await one(
          `SELECT COUNT(*) AS n FROM endereco
            WHERE logradouro = ? AND numero = ? AND complemento IS NULL`,
          [address.logradouro, address.numero],
        );
        assert.ok(row.n >= 2, 'o schema não deduplica endereços em concorrência; duplicatas são toleradas');
      } finally {
        await db.rollback().catch(() => {});
        await second.rollback().catch(() => {});
      }
    });

    const stale = await (async () => {
      await db.beginTransaction();
      try {
        const os = await newOS();
        const worker = os.funcionario;
        const budget = await newBudget(os.id, [{ valor: '100.00' }]);
        await decideBudget(budget, os.id, worker.usuario, 'Aprovado');
        const draft = await insert(
          `INSERT INTO finalizacao
             (id_os, resultado, solucao_aplicada, justificativa_acrescimo,
              data_autorizacao, id_usuario_autorizacao)
           VALUES (?, 'Reparo executado', 'Solução', 'Acréscimo justificado', NOW(), ?)`,
          [os.id, worker.usuario],
        );
        const item = await insert(
          `INSERT INTO item_finalizacao
             (id_finalizacao, tipo_item, descricao, quantidade, valor_unitario)
           VALUES (?, 'Peca', 'Peça', 1, '200.00')`,
          [draft],
        );
        await query('UPDATE item_finalizacao SET valor_unitario = ? WHERE id_item = ?', ['300.00', item]);
        await query(
          `UPDATE finalizacao
              SET estado = 'Concluida', data_finalizacao = NOW(), id_usuario_atualizacao = ?
            WHERE id_finalizacao = ?`,
          [worker.usuario, draft],
        );
        return true;
      } finally {
        await db.rollback().catch(() => {});
      }
    })().catch(() => false);
    if (stale) {
      limit('Autorização não está vinculada à versão dos itens',
        'O banco aceitou aumentar o item depois de autorizar e concluir com a autorização antiga. A invalidação continua obrigatória na API.');
    } else {
      outcomes.failed += 1;
      failures.push({ name: 'Limite da autorização', detail: 'cenário de autorização antiga não pôde ser montado' });
      console.log('  FALHOU  Limite da autorização: cenário não pôde ser montado');
    }
  } finally {
    await second.end().catch(() => {});
  }

  limit('Sessão, permissão e desativação não são verificadas pelo schema',
    'O banco não armazena sessões; bloqueio por troca de senha, revogação e revalidação de vínculo pertencem à API e deverão ser testados no Bloco 2.');
  limit('A conclusão concorrente depende do protocolo de bloqueio da API',
    'Os testes de conexão comprovam o comportamento do InnoDB e das restrições. Só os testes da API comprovarão que toda escrita segue esse protocolo.');

  console.log('\nResumo');
  console.log(`  Regras atendidas: ${outcomes.passed}`);
  console.log(`  Regras não atendidas pelo SQL atual: ${outcomes.failed}`);
  console.log(`  Limites registrados: ${outcomes.limits}`);
  if (failures.length) {
    console.log('\nPendências que impedem declarar o schema validado:');
    for (const failure of failures) console.log(`  - ${failure.name}: ${failure.detail}`);
    process.exitCode = 1;
  }
  if (limitNotes.length) {
    console.log('\nLimites que não são corrigidos por este teste:');
    for (const note of limitNotes) console.log(`  - ${note.name}: ${note.detail}`);
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`ERRO NÃO TRATADO: ${error.stack || error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { splitSqlScript, rewriteForSchema };
