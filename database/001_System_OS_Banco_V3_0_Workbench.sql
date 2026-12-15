-- SYSTEM OS V3.0 | Candidato para MySQL 8.0.46 | Base nova, sem migracao automatica.
-- Enderecos imutaveis; API troca FK em transacao. Validar em servidor antes de integrar.
SET NAMES utf8mb4;

CREATE DATABASE IF NOT EXISTS system_os_v3_0
  CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE system_os_v3_0;

-- =============================================================================
-- 1. TABELAS DE APOIO
-- =============================================================================
CREATE TABLE estado (
  uf   CHAR(2)     NOT NULL,
  nome VARCHAR(30) NOT NULL,
  PRIMARY KEY (uf),
  UNIQUE KEY uq_estado_nome (nome)
) ENGINE=InnoDB;

CREATE TABLE nivel_acesso (
  id_nivel_acesso TINYINT UNSIGNED NOT NULL AUTO_INCREMENT,
  nome_nivel      VARCHAR(50)      NOT NULL,
  descricao       VARCHAR(255)     NULL,
  PRIMARY KEY (id_nivel_acesso),
  UNIQUE KEY uq_nivel_acesso_nome (nome_nivel)
) ENGINE=InnoDB;

CREATE TABLE cargo (
  id_cargo        SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  nome_cargo      VARCHAR(100)      NOT NULL,
  id_nivel_acesso TINYINT UNSIGNED  NOT NULL,
  PRIMARY KEY (id_cargo),
  UNIQUE KEY uq_cargo_nome (nome_cargo),
  KEY idx_cargo_nivel (id_nivel_acesso),
  CONSTRAINT fk_cargo_nivel FOREIGN KEY (id_nivel_acesso)
    REFERENCES nivel_acesso (id_nivel_acesso)
) ENGINE=InnoDB;

-- =============================================================================
-- 2. ENDERECO (compartilhado por cliente e funcionario)
-- =============================================================================
-- O mesmo registro de endereco pode ser referenciado por varias pessoas (N:1).
-- Backend: ao excluir uma pessoa, o backend deve verificar se o id_endereco 
-- ainda e referenciado por outro cliente ou funcionario antes de exclui-lo, 
-- para nao apagar o endereco de terceiros nem deixar registros orfaos.
CREATE TABLE endereco (
  id_endereco        INT UNSIGNED NOT NULL AUTO_INCREMENT,
  cep                CHAR(8)      NOT NULL,
  logradouro         VARCHAR(150) NOT NULL,
  numero             VARCHAR(20)  NOT NULL COMMENT 'Texto livre: aceita S/N',
  complemento        VARCHAR(100) NULL,
  bairro             VARCHAR(100) NOT NULL,
  cidade             VARCHAR(100) NOT NULL,
  uf                 CHAR(2)      NOT NULL,
  data_cadastro      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ultima_atualizacao DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_endereco),
  KEY idx_endereco_uf (uf),
  CONSTRAINT fk_endereco_estado FOREIGN KEY (uf) REFERENCES estado (uf),
  CONSTRAINT chk_endereco_cep CHECK (REGEXP_LIKE(cep, '^[0-9]{8}$'))
) ENGINE=InnoDB;

-- =============================================================================
-- 3. CLIENTES
-- =============================================================================
CREATE TABLE cliente (
  id_cliente          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  tipo_cliente        ENUM('PF','PJ') NOT NULL,
  nome                VARCHAR(150) NOT NULL COMMENT 'Nome (PF) ou razao social (PJ)',
  cpf                 CHAR(11)     NULL,
  cnpj                CHAR(14)     NULL,
  nome_fantasia       VARCHAR(150) NULL COMMENT 'Somente PJ',
  inscricao_estadual  VARCHAR(30)  NULL COMMENT 'Somente PJ',
  inscricao_municipal VARCHAR(30)  NULL COMMENT 'Somente PJ',
  data_nascimento     DATE         NULL COMMENT 'Somente PF',
  telefone_principal  VARCHAR(15)  NOT NULL,
  telefone_adicional  VARCHAR(15)  NULL,
  email               VARCHAR(254) NULL,
  id_endereco         INT UNSIGNED NOT NULL,
  observacoes         VARCHAR(1000) NULL,
  status              ENUM('Ativo','Inativo') NOT NULL DEFAULT 'Ativo',
  data_cadastro       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ultima_atualizacao  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_cliente),
  UNIQUE KEY uq_cliente_cpf (cpf),
  UNIQUE KEY uq_cliente_cnpj (cnpj),
  KEY idx_cliente_nome (nome),
  KEY idx_cliente_endereco (id_endereco),
  KEY idx_cliente_telefone (telefone_principal),
  CONSTRAINT fk_cliente_endereco FOREIGN KEY (id_endereco) REFERENCES endereco (id_endereco),
  CONSTRAINT chk_cliente_pf CHECK (
    tipo_cliente <> 'PF'
    OR (cpf IS NOT NULL AND REGEXP_LIKE(cpf, '^[0-9]{11}$') AND cnpj IS NULL
        AND nome_fantasia IS NULL AND inscricao_estadual IS NULL AND inscricao_municipal IS NULL)
  ),
  CONSTRAINT chk_cliente_pj CHECK (
    tipo_cliente <> 'PJ'
    OR (cnpj IS NOT NULL AND REGEXP_LIKE(cnpj, '^[0-9]{14}$') AND cpf IS NULL
        AND data_nascimento IS NULL)
  ),
  CONSTRAINT chk_cliente_telefones CHECK (
    REGEXP_LIKE(telefone_principal, '^[0-9]{10,15}$')
    AND (telefone_adicional IS NULL OR REGEXP_LIKE(telefone_adicional, '^[0-9]{10,15}$'))
  ),
  CONSTRAINT chk_cliente_email CHECK (email IS NULL OR email LIKE '%_@_%._%')
) ENGINE=InnoDB;

-- =============================================================================
-- 4. FUNCIONARIOS E CONTAS
-- =============================================================================
CREATE TABLE funcionario (
  id_funcionario     INT UNSIGNED      NOT NULL AUTO_INCREMENT,
  nome               VARCHAR(150)      NOT NULL,
  cpf                CHAR(11)          NULL,
  cnpj               CHAR(14)          NULL COMMENT 'Prestador PJ (ex.: MEI); exclusivo com cpf',
  data_nascimento    DATE              NULL,
  telefone_principal VARCHAR(15)       NULL,
  telefone_adicional VARCHAR(15)       NULL,
  email              VARCHAR(254)      NULL,
  id_endereco        INT UNSIGNED      NOT NULL,
  id_cargo           SMALLINT UNSIGNED NOT NULL,
  status             ENUM('Ativo','Inativo') NOT NULL DEFAULT 'Ativo',
  data_cadastro      DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ultima_atualizacao DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_funcionario),
  UNIQUE KEY uq_funcionario_cpf (cpf),
  UNIQUE KEY uq_funcionario_cnpj (cnpj),
  KEY idx_funcionario_endereco (id_endereco),
  KEY idx_funcionario_cargo (id_cargo),
  KEY idx_funcionario_nome (nome),
  CONSTRAINT fk_funcionario_endereco FOREIGN KEY (id_endereco) REFERENCES endereco (id_endereco),
  CONSTRAINT fk_funcionario_cargo FOREIGN KEY (id_cargo) REFERENCES cargo (id_cargo),
  CONSTRAINT chk_funcionario_documento CHECK (
    (cpf IS NOT NULL AND cnpj IS NULL AND REGEXP_LIKE(cpf, '^[0-9]{11}$'))
    OR (cpf IS NULL AND cnpj IS NOT NULL AND REGEXP_LIKE(cnpj, '^[0-9]{14}$'))
  ),
  CONSTRAINT chk_funcionario_telefones CHECK (
    (telefone_principal IS NULL OR REGEXP_LIKE(telefone_principal, '^[0-9]{10,15}$'))
    AND (telefone_adicional IS NULL OR REGEXP_LIKE(telefone_adicional, '^[0-9]{10,15}$'))
  ),
  CONSTRAINT chk_funcionario_email CHECK (email IS NULL OR email LIKE '%_@_%._%')
) ENGINE=InnoDB;

CREATE TABLE usuario (
  id_usuario         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  login              VARCHAR(150) NOT NULL,
  senha_hash         VARCHAR(255) NOT NULL,
  id_funcionario     INT UNSIGNED NOT NULL,
  deve_trocar_senha  BOOLEAN      NOT NULL DEFAULT TRUE,
  data_criacao       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ultima_atualizacao DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_usuario),
  UNIQUE KEY uq_usuario_login (login),
  UNIQUE KEY uq_usuario_funcionario (id_funcionario),
  CONSTRAINT fk_usuario_funcionario FOREIGN KEY (id_funcionario)
    REFERENCES funcionario (id_funcionario)
) ENGINE=InnoDB;

ALTER TABLE cliente ADD id_usuario_atualizacao INT UNSIGNED NULL, ADD FOREIGN KEY (id_usuario_atualizacao) REFERENCES usuario(id_usuario);
ALTER TABLE funcionario ADD id_usuario_atualizacao INT UNSIGNED NULL, ADD FOREIGN KEY (id_usuario_atualizacao) REFERENCES usuario(id_usuario);
-- =============================================================================
-- 5. ORDENS DE SERVICO
-- =============================================================================
CREATE TABLE ordem_servico (
  id_os              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  id_cliente         INT UNSIGNED NOT NULL,
  id_funcionario     INT UNSIGNED NOT NULL COMMENT 'Responsavel atual; historico em eventos_sistema',
  data_abertura      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  titulo             VARCHAR(150) NOT NULL,
  descricao_problema VARCHAR(1000) NOT NULL,
  observacoes        VARCHAR(1000) NULL,
  prioridade         ENUM('Baixa','Media','Alta') NOT NULL DEFAULT 'Media',
  etapa_atual        ENUM('Diagnostico','Orcamento','Finalizacao','Concluida')
                     NOT NULL DEFAULT 'Diagnostico',
  status ENUM('Aberta','Em andamento','Finalizada') NOT NULL DEFAULT 'Aberta',
  arquivado_em DATETIME NULL,
  codigo_os VARCHAR(32) NULL UNIQUE,
  CONSTRAINT chk_os_fluxo CHECK ((etapa_atual IN ('Diagnostico','Orcamento') AND status='Aberta') OR (etapa_atual='Finalizacao' AND status IN ('Aberta','Em andamento')) OR (etapa_atual='Concluida' AND status='Finalizada')),
  CONSTRAINT chk_os_arquivo CHECK (arquivado_em IS NULL OR status='Finalizada'),
  ultima_atualizacao DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_os),
  KEY idx_os_cliente (id_cliente, data_abertura),
  KEY idx_os_responsavel (id_funcionario, etapa_atual),
  KEY idx_os_fila (status, prioridade, data_abertura),
  CONSTRAINT fk_os_cliente FOREIGN KEY (id_cliente) REFERENCES cliente (id_cliente),
  CONSTRAINT fk_os_funcionario FOREIGN KEY (id_funcionario) REFERENCES funcionario (id_funcionario)
) ENGINE=InnoDB;

CREATE TABLE equipamento (
  id_equipamento     INT UNSIGNED NOT NULL AUTO_INCREMENT,
  id_os              INT UNSIGNED NOT NULL,
  tipo_equipamento   VARCHAR(100) NOT NULL,
  marca              VARCHAR(100) NULL,
  modelo             VARCHAR(100) NULL,
  numero_serie       VARCHAR(100) NULL,
  estado_conservacao VARCHAR(500) NOT NULL,
  PRIMARY KEY (id_equipamento),
  UNIQUE KEY uq_equipamento_os (id_os),
  KEY idx_equipamento_serie (numero_serie),
  CONSTRAINT fk_equipamento_os FOREIGN KEY (id_os) REFERENCES ordem_servico (id_os)
) ENGINE=InnoDB;

CREATE TABLE diagnostico (
  id_diagnostico     INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  id_os              INT UNSIGNED  NOT NULL,
  descricao          VARCHAR(2000) NOT NULL,
  solucao_proposta   VARCHAR(2000) NULL,
  data_diagnostico   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ultima_atualizacao DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_diagnostico),
  UNIQUE KEY uq_diagnostico_os (id_os),
  CONSTRAINT fk_diagnostico_os FOREIGN KEY (id_os) REFERENCES ordem_servico (id_os)
) ENGINE=InnoDB;

ALTER TABLE diagnostico ADD id_usuario_atualizacao INT UNSIGNED NULL, ADD FOREIGN KEY (id_usuario_atualizacao) REFERENCES usuario(id_usuario);
CREATE TABLE orcamento (
  id_orcamento       INT UNSIGNED NOT NULL AUTO_INCREMENT,
  id_os              INT UNSIGNED NOT NULL,
  status             ENUM('Pendente','Aprovado','Reprovado') NOT NULL DEFAULT 'Pendente',
  observacoes        VARCHAR(1000) NULL,
  data_criacao       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  motivo_reprovacao VARCHAR(1000) NULL,
  data_decisao       DATETIME     NULL,
  id_usuario_decisao INT UNSIGNED NULL COMMENT 'Usuario que registrou a decisao',
  ultima_atualizacao DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_orcamento),
  UNIQUE KEY uq_orcamento_os (id_os),
  KEY idx_orcamento_usuario (id_usuario_decisao),
  CONSTRAINT fk_orcamento_os FOREIGN KEY (id_os) REFERENCES ordem_servico (id_os),
  CONSTRAINT fk_orcamento_usuario_decisao FOREIGN KEY (id_usuario_decisao)
    REFERENCES usuario (id_usuario),
  CONSTRAINT chk_orcamento_decisao CHECK (
    (status = 'Pendente' AND data_decisao IS NULL AND id_usuario_decisao IS NULL)
    OR (status IN ('Aprovado','Reprovado') AND data_decisao IS NOT NULL
        AND id_usuario_decisao IS NOT NULL)
  )
) ENGINE=InnoDB;

CREATE TABLE item_orcamento (
  id_item        INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  id_orcamento   INT UNSIGNED  NOT NULL,
  tipo_item      ENUM('Servico','Peca') NOT NULL,
  descricao      VARCHAR(500)  NOT NULL,
  quantidade     INT UNSIGNED NOT NULL DEFAULT 1,
  valor_unitario DECIMAL(10,2) NOT NULL,
  subtotal       DECIMAL(12,2) GENERATED ALWAYS AS (ROUND(quantidade * valor_unitario, 2)) STORED,
  PRIMARY KEY (id_item),
  KEY idx_item_orcamento (id_orcamento),
  CONSTRAINT fk_item_orcamento FOREIGN KEY (id_orcamento) REFERENCES orcamento (id_orcamento),
  CONSTRAINT chk_item_quantidade CHECK (quantidade BETWEEN 1 AND 99999999 AND quantidade * valor_unitario <= 9999999999.99),
  CONSTRAINT chk_item_valor CHECK (valor_unitario >= 0)
) ENGINE=InnoDB;

CREATE TABLE finalizacao (
 id_finalizacao INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 id_os INT UNSIGNED NOT NULL UNIQUE,
 estado ENUM('Rascunho','Concluida') NOT NULL DEFAULT 'Rascunho',
 resultado ENUM('Reparo executado','Sem reparo') NOT NULL,
 solucao_aplicada VARCHAR(2000) NULL,
 consideracoes VARCHAR(2000) NULL,
 justificativa_acrescimo VARCHAR(1000) NULL,
 data_autorizacao DATETIME NULL,
 id_usuario_autorizacao INT UNSIGNED NULL,
 id_usuario_atualizacao INT UNSIGNED NULL,
 data_finalizacao DATETIME NULL,
 ultima_atualizacao DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 FOREIGN KEY (id_os) REFERENCES ordem_servico(id_os),
 FOREIGN KEY (id_usuario_autorizacao) REFERENCES usuario(id_usuario),
 FOREIGN KEY (id_usuario_atualizacao) REFERENCES usuario(id_usuario),
 CHECK ((data_autorizacao IS NULL) = (id_usuario_autorizacao IS NULL)),
 CHECK ((estado='Rascunho' AND data_finalizacao IS NULL) OR (estado='Concluida' AND data_finalizacao IS NOT NULL AND id_usuario_atualizacao IS NOT NULL))
) ENGINE=InnoDB;
CREATE TABLE item_finalizacao (
 id_item INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 id_finalizacao INT UNSIGNED NOT NULL,
 tipo_item ENUM('Servico','Peca') NOT NULL,
 descricao VARCHAR(500) NOT NULL,
 quantidade INT UNSIGNED NOT NULL,
 valor_unitario DECIMAL(10,2) NOT NULL,
 subtotal DECIMAL(12,2) GENERATED ALWAYS AS (quantidade*valor_unitario) STORED,
 FOREIGN KEY (id_finalizacao) REFERENCES finalizacao(id_finalizacao),
 CHECK (quantidade BETWEEN 1 AND 99999999 AND valor_unitario>=0 AND quantidade*valor_unitario<=9999999999.99)
) ENGINE=InnoDB;

-- =============================================================================
-- 6. AUDITORIA
-- =============================================================================
CREATE TABLE eventos_sistema (
  id_evento   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  id_usuario  INT UNSIGNED    NULL,
  id_os       INT UNSIGNED    NULL,
  id_cliente INT UNSIGNED NULL,
  id_funcionario INT UNSIGNED NULL,
  autor_snapshot VARCHAR(150) NULL,
  FOREIGN KEY (id_cliente) REFERENCES cliente(id_cliente),
  FOREIGN KEY (id_funcionario) REFERENCES funcionario(id_funcionario),
  tipo_evento VARCHAR(80)     NOT NULL,
  descricao   VARCHAR(2000)   NOT NULL,
  data_hora   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id_evento),
  KEY idx_evento_os (id_os, data_hora),
  KEY idx_evento_usuario (id_usuario, data_hora),
  KEY idx_evento_tipo (tipo_evento, data_hora),
  KEY idx_evento_data (data_hora),
  CONSTRAINT fk_evento_usuario FOREIGN KEY (id_usuario) REFERENCES usuario (id_usuario),
  CONSTRAINT fk_evento_os FOREIGN KEY (id_os) REFERENCES ordem_servico (id_os)
) ENGINE=InnoDB;

-- =============================================================================
-- 7. PROCEDURES AUXILIARES E TRIGGERS DE INTEGRIDADE
-- =============================================================================
DELIMITER $$

CREATE PROCEDURE sp_garantir_os_editavel(IN p_id_os INT UNSIGNED)
BEGIN
  DECLARE v_etapa VARCHAR(20) DEFAULT NULL;
  SELECT etapa_atual INTO v_etapa FROM ordem_servico WHERE id_os = p_id_os;
  IF v_etapa IS NULL OR v_etapa = 'Concluida' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'OS inexistente ou finalizada: operacao nao permitida';
  END IF;
END$$

CREATE PROCEDURE sp_garantir_orcamento_pendente(IN p_id_orcamento INT UNSIGNED)
BEGIN
  DECLARE v_status VARCHAR(20) DEFAULT NULL;
  SELECT status INTO v_status FROM orcamento WHERE id_orcamento = p_id_orcamento;
  IF v_status IS NULL OR v_status <> 'Pendente' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Orcamento inexistente ou nao esta pendente';
  END IF;
END$$

-- ---- ordem_servico ----------------------------------------------------------
CREATE TRIGGER trg_os_bi BEFORE INSERT ON ordem_servico
FOR EACH ROW
BEGIN
  IF NEW.etapa_atual <> 'Diagnostico' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A OS deve ser criada na etapa Abertura';
  END IF;
END$$

CREATE TRIGGER trg_os_bu BEFORE UPDATE ON ordem_servico FOR EACH ROW
BEGIN
 IF OLD.etapa_atual='Concluida' THEN
   IF NOT (OLD.arquivado_em IS NULL AND NEW.arquivado_em IS NOT NULL AND NEW.id_os=OLD.id_os AND NEW.id_cliente=OLD.id_cliente AND NEW.id_funcionario=OLD.id_funcionario AND NEW.data_abertura=OLD.data_abertura AND NEW.titulo=OLD.titulo AND NEW.descricao_problema=OLD.descricao_problema AND NEW.observacoes <=> OLD.observacoes AND NEW.prioridade=OLD.prioridade AND NEW.etapa_atual=OLD.etapa_atual AND NEW.status=OLD.status AND NEW.codigo_os <=> OLD.codigo_os) THEN
     SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='OS encerrada: somente arquivamento permitido';
   END IF;
 ELSEIF NEW.etapa_atual='Concluida' AND NOT EXISTS (SELECT 1 FROM finalizacao WHERE id_os=OLD.id_os AND estado='Concluida') THEN
   SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Finalizacao concluida obrigatoria';
 END IF;
END$$

CREATE TRIGGER trg_os_bd BEFORE DELETE ON ordem_servico
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Exclusao de OS nao permitida';
END$$

CREATE TRIGGER trg_orcamento_au AFTER UPDATE ON orcamento FOR EACH ROW
BEGIN
 IF NEW.status<>'Pendente' THEN UPDATE ordem_servico SET etapa_atual='Finalizacao',status=IF(NEW.status='Aprovado','Em andamento','Aberta') WHERE id_os=NEW.id_os; END IF;
END$$
-- ---- equipamento ------------------------------------------------------------
CREATE TRIGGER trg_equipamento_bi BEFORE INSERT ON equipamento
FOR EACH ROW
BEGIN
  CALL sp_garantir_os_editavel(NEW.id_os);
END$$

CREATE TRIGGER trg_equipamento_bu BEFORE UPDATE ON equipamento
FOR EACH ROW
BEGIN
  CALL sp_garantir_os_editavel(OLD.id_os);
  IF NEW.id_os <> OLD.id_os THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Nao e permitido transferir equipamento';
  END IF;
END$$

CREATE TRIGGER trg_equipamento_bd BEFORE DELETE ON equipamento
FOR EACH ROW
BEGIN
  CALL sp_garantir_os_editavel(OLD.id_os);
END$$

-- ---- diagnostico ------------------------------------------------------------
CREATE TRIGGER trg_diagnostico_bi BEFORE INSERT ON diagnostico
FOR EACH ROW
BEGIN
  CALL sp_garantir_os_editavel(NEW.id_os);
END$$

CREATE TRIGGER trg_diagnostico_bu BEFORE UPDATE ON diagnostico
FOR EACH ROW
BEGIN
  CALL sp_garantir_os_editavel(OLD.id_os);
  IF EXISTS (SELECT 1 FROM orcamento WHERE id_os=OLD.id_os AND status<>'Pendente') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Diagnostico bloqueado'; END IF;
  IF NEW.id_os <> OLD.id_os THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Nao e permitido transferir diagnostico';
  END IF;
END$$

CREATE TRIGGER trg_diagnostico_bd BEFORE DELETE ON diagnostico
FOR EACH ROW
BEGIN
  CALL sp_garantir_os_editavel(OLD.id_os);
  IF EXISTS (SELECT 1 FROM orcamento WHERE id_os=OLD.id_os AND status<>'Pendente') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Diagnostico bloqueado'; END IF;
END$$

-- ---- orcamento e itens ------------------------------------------------------
CREATE TRIGGER trg_orcamento_bi BEFORE INSERT ON orcamento
FOR EACH ROW
BEGIN
  CALL sp_garantir_os_editavel(NEW.id_os);
  IF NEW.status <> 'Pendente' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Orcamento deve ser criado como Pendente';
  END IF;
END$$

CREATE TRIGGER trg_orcamento_bu BEFORE UPDATE ON orcamento
FOR EACH ROW
BEGIN
  IF OLD.status <> 'Pendente' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Orcamento decidido nao pode ser editado';
  END IF;
  IF NEW.id_os <> OLD.id_os THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Nao e permitido transferir orcamento';
  END IF;
  IF NEW.status='Reprovado' AND COALESCE(TRIM(NEW.motivo_reprovacao),'')='' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Motivo obrigatorio'; END IF;
  IF NEW.status <> 'Pendente'
     AND NOT EXISTS (SELECT 1 FROM item_orcamento WHERE id_orcamento = OLD.id_orcamento) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Orcamento sem itens nao pode ser decidido';
  END IF;
END$$

CREATE TRIGGER trg_orcamento_bd BEFORE DELETE ON orcamento
FOR EACH ROW
BEGIN
  IF OLD.status <> 'Pendente' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Orcamento decidido nao pode ser excluido';
  END IF;
END$$

CREATE TRIGGER trg_item_bi BEFORE INSERT ON item_orcamento
FOR EACH ROW
BEGIN
  CALL sp_garantir_orcamento_pendente(NEW.id_orcamento);
END$$

CREATE TRIGGER trg_item_bu BEFORE UPDATE ON item_orcamento
FOR EACH ROW
BEGIN
  CALL sp_garantir_orcamento_pendente(OLD.id_orcamento);
  IF NEW.id_orcamento <> OLD.id_orcamento THEN
    CALL sp_garantir_orcamento_pendente(NEW.id_orcamento);
  END IF;
END$$

CREATE TRIGGER trg_item_bd BEFORE DELETE ON item_orcamento
FOR EACH ROW
BEGIN
  CALL sp_garantir_orcamento_pendente(OLD.id_orcamento);
END$$

-- Enderecos imutaveis: alteracao cadastral troca a FK, nunca altera a linha.
CREATE TRIGGER trg_endereco_bu BEFORE UPDATE ON endereco FOR EACH ROW
BEGIN
 SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Endereco imutavel: crie ou reutilize outro registro';
END$$
CREATE TRIGGER trg_finalizacao_bi BEFORE INSERT ON finalizacao FOR EACH ROW
BEGIN
 CALL sp_garantir_os_editavel(NEW.id_os);
 IF NEW.estado <> 'Rascunho' OR NOT EXISTS (SELECT 1 FROM orcamento WHERE id_os=NEW.id_os AND ((status='Aprovado' AND NEW.resultado='Reparo executado') OR (status='Reprovado' AND NEW.resultado='Sem reparo'))) THEN
 SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Crie rascunho apos decisao compativel'; END IF;
END$$
CREATE TRIGGER trg_finalizacao_bu BEFORE UPDATE ON finalizacao FOR EACH ROW
BEGIN
 DECLARE v_original DECIMAL(20,2);
 DECLARE v_executado DECIMAL(20,2);
 IF OLD.estado='Concluida' OR NEW.id_os<>OLD.id_os OR NEW.resultado<>OLD.resultado THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Finalizacao imutavel ou transferencia invalida'; END IF;
 IF NEW.estado='Concluida' THEN
 SELECT COALESCE(SUM(i.subtotal),0) INTO v_original FROM orcamento o JOIN item_orcamento i ON i.id_orcamento=o.id_orcamento WHERE o.id_os=NEW.id_os;
 SELECT COALESCE(SUM(subtotal),0) INTO v_executado FROM item_finalizacao WHERE id_finalizacao=OLD.id_finalizacao;
 IF NEW.resultado='Sem reparo' AND (COALESCE(TRIM(NEW.consideracoes),'')='' OR EXISTS(SELECT 1 FROM item_finalizacao WHERE id_finalizacao=OLD.id_finalizacao)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Reprovacao exige consideracoes e nenhum item'; END IF;
 IF NEW.resultado='Reparo executado' AND COALESCE(TRIM(NEW.solucao_aplicada),'')='' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Solucao obrigatoria'; END IF;
 IF NEW.resultado='Reparo executado' AND v_executado>v_original AND (COALESCE(TRIM(NEW.justificativa_acrescimo),'')='' OR NEW.data_autorizacao IS NULL OR NEW.id_usuario_autorizacao IS NULL) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Acrescimo exige justificativa e autorizacao'; END IF;
 END IF;
END$$
CREATE TRIGGER trg_finalizacao_au AFTER UPDATE ON finalizacao FOR EACH ROW
BEGIN
 IF NEW.estado='Concluida' THEN UPDATE ordem_servico SET etapa_atual='Concluida',status='Finalizada' WHERE id_os=NEW.id_os; END IF;
END$$
CREATE TRIGGER trg_finalizacao_bd BEFORE DELETE ON finalizacao FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Finalizacao nao pode ser excluida'; END$$
CREATE TRIGGER trg_exec_insert BEFORE INSERT ON item_finalizacao FOR EACH ROW
BEGIN
 IF NOT EXISTS (SELECT 1 FROM finalizacao WHERE id_finalizacao=NEW.id_finalizacao AND estado='Rascunho' AND resultado='Reparo executado')  THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Itens executados bloqueados'; END IF;
END$$
CREATE TRIGGER trg_exec_update BEFORE UPDATE ON item_finalizacao FOR EACH ROW
BEGIN
 IF NOT EXISTS (SELECT 1 FROM finalizacao WHERE id_finalizacao=OLD.id_finalizacao AND estado='Rascunho' AND resultado='Reparo executado') OR NEW.id_finalizacao<>OLD.id_finalizacao THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Itens executados bloqueados'; END IF;
END$$
CREATE TRIGGER trg_exec_delete BEFORE DELETE ON item_finalizacao FOR EACH ROW
BEGIN
 IF NOT EXISTS (SELECT 1 FROM finalizacao WHERE id_finalizacao=OLD.id_finalizacao AND estado='Rascunho' AND resultado='Reparo executado')  THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Itens executados bloqueados'; END IF;
END$$
-- ---- eventos_sistema --------------------------------------------------------
CREATE TRIGGER trg_eventos_bu BEFORE UPDATE ON eventos_sistema
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Eventos sao imutaveis';
END$$

CREATE TRIGGER trg_eventos_bd BEFORE DELETE ON eventos_sistema
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Eventos nao podem ser excluidos';
END$$

DELIMITER ;

-- =============================================================================
-- 8. DADOS INICIAIS PROVISORIOS
-- =============================================================================
INSERT INTO estado (uf, nome) VALUES
 ('AC','Acre'), ('AL','Alagoas'), ('AP','Amapá'), ('AM','Amazonas'), ('BA','Bahia'),
 ('CE','Ceará'), ('DF','Distrito Federal'), ('ES','Espírito Santo'), ('GO','Goiás'),
 ('MA','Maranhão'), ('MT','Mato Grosso'), ('MS','Mato Grosso do Sul'),
 ('MG','Minas Gerais'), ('PA','Pará'), ('PB','Paraíba'), ('PR','Paraná'),
 ('PE','Pernambuco'), ('PI','Piauí'), ('RJ','Rio de Janeiro'),
 ('RN','Rio Grande do Norte'), ('RS','Rio Grande do Sul'), ('RO','Rondônia'),
 ('RR','Roraima'), ('SC','Santa Catarina'), ('SP','São Paulo'), ('SE','Sergipe'),
 ('TO','Tocantins');

INSERT INTO nivel_acesso (nome_nivel, descricao) VALUES
 ('Administrador', 'Acesso administrativo completo'),
 ('Padrao', 'Operacoes cotidianas, sem administracao de contas');

INSERT INTO cargo (nome_cargo, id_nivel_acesso)
SELECT v.nome_cargo, n.id_nivel_acesso
  FROM (SELECT 'Atendente'     AS nome_cargo, 'Padrao'        AS nome_nivel
        UNION ALL SELECT 'Tecnico',       'Padrao'
        UNION ALL SELECT 'Administrador', 'Administrador') AS v
  JOIN nivel_acesso n ON n.nome_nivel = v.nome_nivel;

-- =============================================================================
-- 9. VIEWS DE CONSULTA
-- =============================================================================
CREATE VIEW vw_cliente_completo AS
SELECT c.id_cliente, c.tipo_cliente, c.nome, c.cpf, c.cnpj, c.nome_fantasia,
       c.telefone_principal, c.telefone_adicional, c.email, c.status,
       e.id_endereco, e.cep, e.logradouro, e.numero, e.complemento,
       e.bairro, e.cidade, e.uf
  FROM cliente c
  JOIN endereco e ON e.id_endereco = c.id_endereco;

CREATE VIEW vw_funcionario_completo AS
SELECT f.id_funcionario, f.nome, f.cpf, f.cnpj,
       f.telefone_principal, f.telefone_adicional, f.email, f.status,
       cg.id_cargo, cg.nome_cargo,
       na.id_nivel_acesso, na.nome_nivel AS nivel_acesso,
       u.id_usuario, u.login,
       e.id_endereco, e.cep, e.logradouro, e.numero, e.complemento,
       e.bairro, e.cidade, e.uf
  FROM funcionario f
  JOIN endereco e       ON e.id_endereco = f.id_endereco
  JOIN cargo cg         ON cg.id_cargo = f.id_cargo
  JOIN nivel_acesso na  ON na.id_nivel_acesso = cg.id_nivel_acesso
  LEFT JOIN usuario u   ON u.id_funcionario = f.id_funcionario;

CREATE VIEW vw_orcamento_totais AS
SELECT o.id_orcamento, o.id_os, o.status,
       COALESCE(SUM(CASE WHEN i.tipo_item = 'Servico' THEN i.subtotal END), 0) AS total_servicos,
       COALESCE(SUM(CASE WHEN i.tipo_item = 'Peca'    THEN i.subtotal END), 0) AS total_pecas,
       COALESCE(SUM(i.subtotal), 0) AS total_geral
  FROM orcamento o
  LEFT JOIN item_orcamento i ON i.id_orcamento = o.id_orcamento
 GROUP BY o.id_orcamento, o.id_os, o.status;

CREATE VIEW vw_execucao_totais AS SELECT f.id_os,f.estado,COALESCE(SUM(i.subtotal),0) AS total_executado FROM finalizacao f LEFT JOIN item_finalizacao i ON i.id_finalizacao=f.id_finalizacao GROUP BY f.id_os,f.estado;
