export async function obterOuCriarEndereco(conn, endereco) {
  const [existentes] = await conn.query(
    `SELECT id_endereco
       FROM endereco
      WHERE cep <=> ? AND logradouro <=> ? AND numero <=> ? AND complemento <=> ?
        AND bairro <=> ? AND cidade <=> ? AND uf <=> ?
      ORDER BY id_endereco
      LIMIT 1`,
    [endereco.cep, endereco.logradouro, endereco.numero, endereco.complemento,
      endereco.bairro, endereco.cidade, endereco.uf],
  );
  if (existentes[0]) return existentes[0].id_endereco;
  const [resultado] = await conn.query(
    `INSERT INTO endereco (cep, logradouro, numero, complemento, bairro, cidade, uf)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [endereco.cep, endereco.logradouro, endereco.numero, endereco.complemento,
      endereco.bairro, endereco.cidade, endereco.uf],
  );
  return resultado.insertId;
}

export function enderecoDto(row) {
  return {
    cep: row.cep,
    logradouro: row.logradouro,
    numero: row.numero,
    complemento: row.complemento,
    bairro: row.bairro,
    cidade: row.cidade,
    uf: row.uf,
  };
}
