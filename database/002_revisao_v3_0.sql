-- SYSTEM OS V3.0 | Revisao 002 sobre 001_System_OS_Banco_V3_0_Workbench.sql
-- Aprovada somente as duas correcoes abaixo. Aplicar na mesma base descartavel
-- depois do 001; o arquivo original permanece intacto.

-- 1. codigo_os obrigatorio. A verificacao previa recusa a alteracao se existir
--    qualquer OS sem codigo, em vez de converter NULL silenciosamente.
DELIMITER $$

CREATE PROCEDURE sp_revisao_v3_0_validar_codigo_os()
BEGIN
  IF EXISTS (SELECT 1 FROM ordem_servico WHERE codigo_os IS NULL) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Revisao 002 recusada: existe ordem_servico.codigo_os NULL';
  END IF;
END$$

DELIMITER ;

CALL sp_revisao_v3_0_validar_codigo_os();
DROP PROCEDURE sp_revisao_v3_0_validar_codigo_os;

ALTER TABLE ordem_servico
  MODIFY COLUMN codigo_os VARCHAR(32) NOT NULL;

-- 2. Execucao financeira considera somente finalizacao concluida.
CREATE OR REPLACE VIEW vw_execucao_totais AS
SELECT f.id_os,
       f.estado,
       COALESCE(SUM(i.subtotal), 0) AS total_executado
  FROM finalizacao f
  LEFT JOIN item_finalizacao i ON i.id_finalizacao = f.id_finalizacao
 WHERE f.estado = 'Concluida'
 GROUP BY f.id_os, f.estado;
