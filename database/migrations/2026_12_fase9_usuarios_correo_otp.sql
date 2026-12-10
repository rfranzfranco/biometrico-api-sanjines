-- =============================================================================
-- MIGRACION FASE 9 (ETAPAS 9.3 / 9.4) - CUENTAS POR CORREO Y CLAVE TEMPORAL
-- Idempotente para MySQL 8 (puede ejecutarse multiples veces sin error)
-- =============================================================================

USE `bd_biocheck_web_sanjines`;
SET NAMES utf8mb4;

-- 1. Ampliar nombre_usuario a VARCHAR(120) para almacenar correos electronicos
ALTER TABLE `t_usuario`
  MODIFY COLUMN `nombre_usuario` VARCHAR(120) NOT NULL;

-- 2. Agregar columna debe_cambiar_contrasena si no existe
SET @sql := (
  SELECT IF(
    EXISTS (
      SELECT 1
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 't_usuario'
        AND COLUMN_NAME = 'debe_cambiar_contrasena'
    ),
    'SELECT 1',
    'ALTER TABLE `t_usuario` ADD COLUMN `debe_cambiar_contrasena` TINYINT(1) NOT NULL DEFAULT 0 AFTER `estado`'
  )
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 3. Agregar columna fecha_cambio_contrasena si no existe
SET @sql := (
  SELECT IF(
    EXISTS (
      SELECT 1
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 't_usuario'
        AND COLUMN_NAME = 'fecha_cambio_contrasena'
    ),
    'SELECT 1',
    'ALTER TABLE `t_usuario` ADD COLUMN `fecha_cambio_contrasena` DATETIME DEFAULT NULL AFTER `debe_cambiar_contrasena`'
  )
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 4. Migrar cuentas semilla iniciales a correos institucionales manteniendo debe_cambiar_contrasena = 0
UPDATE `t_usuario`
SET `nombre_usuario` = 'directora@sanjines1.edu.bo', `debe_cambiar_contrasena` = 0
WHERE LOWER(`nombre_usuario`) = 'directora';

UPDATE `t_usuario`
SET `nombre_usuario` = 'secretaria@sanjines1.edu.bo', `debe_cambiar_contrasena` = 0
WHERE LOWER(`nombre_usuario`) = 'secretaria';

UPDATE `t_usuario`
SET `nombre_usuario` = 'admin@sanjines1.edu.bo', `debe_cambiar_contrasena` = 0
WHERE LOWER(`nombre_usuario`) = 'admin';

UPDATE `t_usuario`
SET `nombre_usuario` = 'docente@sanjines1.edu.bo', `debe_cambiar_contrasena` = 0
WHERE LOWER(`nombre_usuario`) = 'docente';

-- 5. Normalizar cualquier cuenta previa sin dominio al dominio institucional
UPDATE `t_usuario`
SET `nombre_usuario` = CONCAT(LOWER(TRIM(`nombre_usuario`)), '@sanjines1.edu.bo')
WHERE `nombre_usuario` NOT LIKE '%@%';
