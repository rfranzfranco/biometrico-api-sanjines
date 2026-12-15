-- =============================================================================
-- MIGRACION FASE 10 - DIAS EXCEPCIONALES (JORNADA VIRTUAL, FERIADO, ACTIVIDAD, SUSPENSION)
-- Idempotente para MySQL 8 (puede ejecutarse multiples veces sin error)
-- =============================================================================

USE `bd_biocheck_web_sanjines`;
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS `t_dia_excepcional` (
  `id_dia_excepcional` int NOT NULL AUTO_INCREMENT,
  `fecha` date NOT NULL,
  `tipo` varchar(20) NOT NULL,
  `motivo` varchar(200) NOT NULL,
  `codigo_acceso` varchar(12) DEFAULT NULL,
  `estado` varchar(15) NOT NULL DEFAULT 'Activa',
  `id_usuario_autoriza` int NOT NULL,
  `fecha_autorizacion` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `id_usuario_cierre` int DEFAULT NULL,
  `fecha_cierre` datetime DEFAULT NULL,
  PRIMARY KEY (`id_dia_excepcional`),
  UNIQUE KEY `uq_dia_excepcional_fecha` (`fecha`),
  KEY `idx_dia_excepcional_estado_fecha` (`estado`, `fecha`),
  KEY `fk_dia_excepcional_autoriza` (`id_usuario_autoriza`),
  KEY `fk_dia_excepcional_cierre` (`id_usuario_cierre`),
  CONSTRAINT `chk_dia_excepcional_tipo` CHECK (`tipo` IN ('Virtual', 'Feriado', 'Actividad', 'Suspension')),
  CONSTRAINT `chk_dia_excepcional_estado` CHECK (`estado` IN ('Activa', 'Desactivada')),
  CONSTRAINT `fk_dia_excepcional_autoriza` FOREIGN KEY (`id_usuario_autoriza`) REFERENCES `t_usuario` (`id_usuario`),
  CONSTRAINT `fk_dia_excepcional_cierre` FOREIGN KEY (`id_usuario_cierre`) REFERENCES `t_usuario` (`id_usuario`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_spanish_ci;
