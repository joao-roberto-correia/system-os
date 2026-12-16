-- SYSTEM OS | Bloco 2: sessoes autenticadas revogaveis
-- Aplicar depois de 001 e 002. Nao altera os arquivos anteriores.
-- O cookie contem o token aleatorio; esta tabela guarda somente seu hash SHA-256.

CREATE TABLE sessao (
  id_sessao_hash BINARY(32)      NOT NULL,
  id_usuario     INT UNSIGNED    NOT NULL,
  csrf_token     CHAR(43) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  criada_em      DATETIME(6)     NOT NULL,
  ultimo_uso_em  DATETIME(6)     NOT NULL,
  expira_em      DATETIME(6)     NOT NULL,
  PRIMARY KEY (id_sessao_hash),
  KEY idx_sessao_usuario (id_usuario),
  KEY idx_sessao_expira (expira_em),
  CONSTRAINT fk_sessao_usuario FOREIGN KEY (id_usuario)
    REFERENCES usuario (id_usuario)
) ENGINE=InnoDB;
