import mysql from 'mysql2/promise';

export function createPool(dbConfig) {
  const local = dbConfig.host === '127.0.0.1' || dbConfig.host === 'localhost';
  const pool = mysql.createPool({
    host: dbConfig.host,
    port: dbConfig.port,
    user: dbConfig.user,
    password: dbConfig.password,
    database: dbConfig.database,
    charset: 'utf8mb4',
    timezone: 'Z',
    dateStrings: true,
    waitForConnections: true,
    connectionLimit: dbConfig.connectionLimit || 10,
    queueLimit: 0,
    connectTimeout: 10_000,
    ...(local ? { allowPublicKeyRetrieval: true } : {}),
  });
  pool.on('connection', (connection) => {
    connection.query("SET time_zone = '+00:00'");
  });
  return pool;
}

export async function withTransaction(pool, fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const resultado = await fn(conn);
    await conn.commit();
    return resultado;
  } catch (error) {
    try { await conn.rollback(); } catch { /* a conexão será descartada pelo pool se estiver inválida */ }
    throw error;
  } finally {
    conn.release();
  }
}
