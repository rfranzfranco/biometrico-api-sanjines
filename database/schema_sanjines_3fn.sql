-- =============================================================================
-- SISTEMA WEB BIOCHECK SANJINES - ESQUEMA RELACIONAL NORMALIZADO (3FN)
-- Unidad Educativa Jose Ignacio de Sanjines 1 - Oruro, Bolivia
-- Motor: MySQL 8.0+ | Codificacion: utf8mb4 / utf8mb4_spanish_ci
-- =============================================================================

CREATE DATABASE IF NOT EXISTS `bd_biocheck_web_sanjines`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_spanish_ci;

USE `bd_biocheck_web_sanjines`;

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS `t_dia_excepcional`;
DROP TABLE IF EXISTS `t_auditoria`;
DROP TABLE IF EXISTS `t_asistencia`;
DROP TABLE IF EXISTS `t_justificacion`;
DROP TABLE IF EXISTS `t_asignacion_horario`;
DROP TABLE IF EXISTS `t_horario`;
DROP TABLE IF EXISTS `t_huella_biometrica`;
DROP TABLE IF EXISTS `t_usuario`;
DROP TABLE IF EXISTS `t_personal`;
DROP TABLE IF EXISTS `t_tipo_justificacion`;
DROP TABLE IF EXISTS `t_turno`;
DROP TABLE IF EXISTS `t_rol`;
DROP TABLE IF EXISTS `t_cargo`;
DROP TABLE IF EXISTS `t_servicio_educativo`;

SET FOREIGN_KEY_CHECKS = 1;

-- -----------------------------------------------------------------------------
-- 1. Catalogo fisico de servicio educativo (elimina dependencia transitiva
--    servicio -> nivel en t_personal para cumplir estrictamente 3FN)
-- -----------------------------------------------------------------------------
CREATE TABLE `t_servicio_educativo` (
  `codigo_servicio` varchar(10) NOT NULL,
  `nivel` varchar(20) NOT NULL,
  `descripcion` varchar(80) DEFAULT NULL,
  PRIMARY KEY (`codigo_servicio`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_spanish_ci;

-- -----------------------------------------------------------------------------
-- 2. Catalogo de cargos institucionales
-- -----------------------------------------------------------------------------
CREATE TABLE `t_cargo` (
  `id_cargo` int NOT NULL AUTO_INCREMENT,
  `codigo_cargo` varchar(10) DEFAULT NULL,
  `nombre_cargo` varchar(50) NOT NULL,
  `tipo_personal` varchar(25) NOT NULL,
  PRIMARY KEY (`id_cargo`),
  UNIQUE KEY `uq_cargo_codigo` (`codigo_cargo`),
  UNIQUE KEY `uq_cargo_nombre` (`nombre_cargo`),
  CONSTRAINT `chk_cargo_tipo` CHECK (`tipo_personal` IN ('Docente', 'Administrativo'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_spanish_ci;

-- -----------------------------------------------------------------------------
-- 3. Catalogo de roles RBAC
-- -----------------------------------------------------------------------------
CREATE TABLE `t_rol` (
  `id_rol` int NOT NULL AUTO_INCREMENT,
  `nombre_rol` varchar(30) NOT NULL,
  `descripcion` varchar(100) DEFAULT NULL,
  PRIMARY KEY (`id_rol`),
  UNIQUE KEY `uq_rol_nombre` (`nombre_rol`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_spanish_ci;

-- -----------------------------------------------------------------------------
-- 4. Catalogo de turnos laborales y margen de tolerancia
-- -----------------------------------------------------------------------------
CREATE TABLE `t_turno` (
  `id_turno` int NOT NULL AUTO_INCREMENT,
  `nombre_turno` varchar(20) NOT NULL,
  `tolerancia_minutos` int NOT NULL DEFAULT 5,
  PRIMARY KEY (`id_turno`),
  UNIQUE KEY `uq_turno_nombre` (`nombre_turno`),
  CONSTRAINT `chk_turno_tolerancia` CHECK (`tolerancia_minutos` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_spanish_ci;

-- -----------------------------------------------------------------------------
-- 5. Catalogo de tipos de justificacion y licencias
-- -----------------------------------------------------------------------------
CREATE TABLE `t_tipo_justificacion` (
  `id_tipo_justificacion` int NOT NULL AUTO_INCREMENT,
  `codigo` varchar(10) NOT NULL,
  `nombre_tipo` varchar(40) NOT NULL,
  `descripcion` varchar(200) DEFAULT NULL,
  `dias_sugeridos` int DEFAULT NULL,
  `requiere_adjunto` tinyint(1) NOT NULL DEFAULT 1,
  `tipo_documento_requerido` varchar(120) DEFAULT NULL,
  PRIMARY KEY (`id_tipo_justificacion`),
  UNIQUE KEY `uq_tipo_justificacion_codigo` (`codigo`),
  UNIQUE KEY `uq_tipo_justificacion_nombre` (`nombre_tipo`),
  CONSTRAINT `chk_tipo_justificacion_dias` CHECK (`dias_sugeridos` IS NULL OR `dias_sugeridos` > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_spanish_ci;

-- -----------------------------------------------------------------------------
-- 6. Nomina de personal docente y administrativo
-- -----------------------------------------------------------------------------
CREATE TABLE `t_personal` (
  `id_personal` int NOT NULL AUTO_INCREMENT,
  `id_cargo` int NOT NULL,
  `servicio` varchar(10) NOT NULL DEFAULT '40112',
  `ci` varchar(15) NOT NULL,
  `rda` varchar(15) NOT NULL,
  `nombres` varchar(60) NOT NULL,
  `apellido_paterno` varchar(40) NOT NULL,
  `apellido_materno` varchar(40) DEFAULT NULL,
  `celular` varchar(15) DEFAULT NULL,
  `especialidad` varchar(50) DEFAULT NULL,
  `formacion` varchar(50) DEFAULT 'Maestro Normalista',
  `categoria` varchar(10) DEFAULT '0',
  `anos_servicio` int NOT NULL DEFAULT 0,
  `asignatura_grado` varchar(100) DEFAULT NULL,
  `item` int DEFAULT NULL,
  `carga_horaria` int DEFAULT NULL,
  `estado_laboral` varchar(15) NOT NULL DEFAULT 'Activo',
  PRIMARY KEY (`id_personal`),
  UNIQUE KEY `uq_personal_ci` (`ci`),
  UNIQUE KEY `uq_personal_rda` (`rda`),
  UNIQUE KEY `uq_personal_item` (`item`),
  KEY `fk_personal_cargo` (`id_cargo`),
  KEY `fk_personal_servicio` (`servicio`),
  CONSTRAINT `chk_personal_anos` CHECK (`anos_servicio` >= 0),
  CONSTRAINT `chk_personal_carga` CHECK (`carga_horaria` IS NULL OR `carga_horaria` >= 0),
  CONSTRAINT `chk_personal_estado` CHECK (`estado_laboral` IN ('Activo', 'Licencia', 'Baja Lógica')),
  CONSTRAINT `fk_personal_cargo` FOREIGN KEY (`id_cargo`) REFERENCES `t_cargo` (`id_cargo`),
  CONSTRAINT `fk_personal_servicio` FOREIGN KEY (`servicio`) REFERENCES `t_servicio_educativo` (`codigo_servicio`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_spanish_ci;

-- -----------------------------------------------------------------------------
-- 7. Cuentas de usuario (relacion 1:1 con t_personal, hash bcryptjs)
-- -----------------------------------------------------------------------------
CREATE TABLE `t_usuario` (
  `id_usuario` int NOT NULL AUTO_INCREMENT,
  `id_personal` int NOT NULL,
  `id_rol` int NOT NULL,
  `nombre_usuario` varchar(120) NOT NULL,
  `contrasena` varchar(255) NOT NULL,
  `estado` varchar(15) NOT NULL DEFAULT 'Activo',
  `debe_cambiar_contrasena` tinyint(1) NOT NULL DEFAULT '0',
  `fecha_cambio_contrasena` datetime DEFAULT NULL,
  `ultimo_acceso` datetime DEFAULT NULL,
  PRIMARY KEY (`id_usuario`),
  UNIQUE KEY `uq_usuario_personal` (`id_personal`),
  UNIQUE KEY `uq_usuario_nombre` (`nombre_usuario`),
  KEY `fk_usuario_rol` (`id_rol`),
  CONSTRAINT `chk_usuario_estado` CHECK (`estado` IN ('Activo', 'Suspendido', 'Inactivo')),
  CONSTRAINT `fk_usuario_personal` FOREIGN KEY (`id_personal`) REFERENCES `t_personal` (`id_personal`),
  CONSTRAINT `fk_usuario_rol` FOREIGN KEY (`id_rol`) REFERENCES `t_rol` (`id_rol`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_spanish_ci;

-- -----------------------------------------------------------------------------
-- 8. Huellas biometricas enroladas (composicion 1 -> 0..3 por persona)
-- -----------------------------------------------------------------------------
CREATE TABLE `t_huella_biometrica` (
  `id_huella` int NOT NULL AUTO_INCREMENT,
  `id_personal` int NOT NULL,
  `numero_dedo` int NOT NULL,
  `plantilla_fmd` blob NOT NULL,
  `calidad_muestra` int NOT NULL,
  `fecha_registro` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id_huella`),
  UNIQUE KEY `uq_personal_dedo` (`id_personal`, `numero_dedo`),
  CONSTRAINT `chk_huella_dedo` CHECK (`numero_dedo` BETWEEN 0 AND 9),
  CONSTRAINT `chk_huella_calidad` CHECK (`calidad_muestra` BETWEEN 0 AND 100),
  CONSTRAINT `fk_huella_personal` FOREIGN KEY (`id_personal`) REFERENCES `t_personal` (`id_personal`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_spanish_ci;

-- -----------------------------------------------------------------------------
-- 9. Franjas horarias oficiales (sin duplicados por clave unica natural)
-- -----------------------------------------------------------------------------
CREATE TABLE `t_horario` (
  `id_horario` int NOT NULL AUTO_INCREMENT,
  `id_turno` int NOT NULL,
  `dia_semana` varchar(12) NOT NULL,
  `hora_entrada` time NOT NULL,
  `hora_salida` time NOT NULL,
  `vigencia_gestion` int NOT NULL,
  PRIMARY KEY (`id_horario`),
  UNIQUE KEY `uq_horario_franja` (`id_turno`, `dia_semana`, `hora_entrada`, `hora_salida`, `vigencia_gestion`),
  KEY `fk_horario_turno` (`id_turno`),
  CONSTRAINT `chk_horario_dia` CHECK (`dia_semana` IN ('Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado')),
  CONSTRAINT `chk_horario_horas` CHECK (`hora_salida` > `hora_entrada`),
  CONSTRAINT `chk_horario_gestion` CHECK (`vigencia_gestion` BETWEEN 2020 AND 2100),
  CONSTRAINT `fk_horario_turno` FOREIGN KEY (`id_turno`) REFERENCES `t_turno` (`id_turno`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_spanish_ci;

-- -----------------------------------------------------------------------------
-- 10. Asignacion semanal de horarios por funcionario
-- -----------------------------------------------------------------------------
CREATE TABLE `t_asignacion_horario` (
  `id_asignacion` int NOT NULL AUTO_INCREMENT,
  `id_personal` int NOT NULL,
  `id_horario` int NOT NULL,
  `estado` varchar(15) NOT NULL DEFAULT 'Activo',
  `fecha_asignacion` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id_asignacion`),
  KEY `idx_asig_personal_estado` (`id_personal`, `estado`),
  KEY `fk_asig_horario` (`id_horario`),
  CONSTRAINT `chk_asig_estado` CHECK (`estado` IN ('Activo', 'Inactivo')),
  CONSTRAINT `fk_asig_personal` FOREIGN KEY (`id_personal`) REFERENCES `t_personal` (`id_personal`) ON DELETE CASCADE,
  CONSTRAINT `fk_asig_horario` FOREIGN KEY (`id_horario`) REFERENCES `t_horario` (`id_horario`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_spanish_ci;

-- -----------------------------------------------------------------------------
-- 11. Solicitudes de justificacion y licencias (con respaldo fisico)
-- -----------------------------------------------------------------------------
CREATE TABLE `t_justificacion` (
  `id_justificacion` int NOT NULL AUTO_INCREMENT,
  `id_personal` int NOT NULL,
  `id_tipo_justificacion` int NOT NULL,
  `fecha_solicitud` date NOT NULL,
  `fecha_inicio` date NOT NULL,
  `fecha_fin` date NOT NULL,
  `motivo` varchar(255) NOT NULL,
  `estado_aprobacion` varchar(20) NOT NULL DEFAULT 'Pendiente',
  `documento_adjunto` varchar(255) DEFAULT NULL,
  `id_usuario_dictamen` int DEFAULT NULL,
  `fecha_dictamen` datetime DEFAULT NULL,
  `observacion_dictamen` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id_justificacion`),
  KEY `fk_justificacion_personal` (`id_personal`),
  KEY `fk_justificacion_tipo` (`id_tipo_justificacion`),
  KEY `fk_justificacion_dictamen` (`id_usuario_dictamen`),
  KEY `idx_justificacion_estado_fechas` (`estado_aprobacion`, `fecha_inicio`, `fecha_fin`),
  CONSTRAINT `chk_justificacion_fechas` CHECK (`fecha_fin` >= `fecha_inicio`),
  CONSTRAINT `chk_justificacion_estado` CHECK (`estado_aprobacion` IN ('Pendiente', 'Aprobada', 'Rechazada', 'Cancelada')),
  CONSTRAINT `fk_justificacion_personal` FOREIGN KEY (`id_personal`) REFERENCES `t_personal` (`id_personal`),
  CONSTRAINT `fk_justificacion_tipo` FOREIGN KEY (`id_tipo_justificacion`) REFERENCES `t_tipo_justificacion` (`id_tipo_justificacion`),
  CONSTRAINT `fk_justificacion_dictamen` FOREIGN KEY (`id_usuario_dictamen`) REFERENCES `t_usuario` (`id_usuario`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_spanish_ci;

-- -----------------------------------------------------------------------------
-- 12. Registro inmutable de marcaciones de asistencia
-- -----------------------------------------------------------------------------
CREATE TABLE `t_asistencia` (
  `id_asistencia` int NOT NULL AUTO_INCREMENT,
  `id_personal` int NOT NULL,
  `id_horario` int DEFAULT NULL,
  `id_justificacion` int DEFAULT NULL,
  `fecha` date NOT NULL,
  `hora_marcada` time NOT NULL,
  `tipo_marca` varchar(10) NOT NULL,
  `minutos_atraso` int NOT NULL DEFAULT 0,
  `estado_asistencia` varchar(20) NOT NULL,
  `observaciones` text DEFAULT NULL,
  PRIMARY KEY (`id_asistencia`),
  UNIQUE KEY `uq_personal_fecha_tipo` (`id_personal`, `fecha`, `tipo_marca`),
  KEY `idx_asistencia_fecha_personal` (`fecha`, `id_personal`),
  KEY `fk_asistencia_horario` (`id_horario`),
  KEY `fk_asistencia_justificacion` (`id_justificacion`),
  CONSTRAINT `chk_asistencia_tipo` CHECK (`tipo_marca` IN ('Entrada', 'Salida')),
  CONSTRAINT `chk_asistencia_minutos` CHECK (`minutos_atraso` >= 0),
  CONSTRAINT `chk_asistencia_estado` CHECK (`estado_asistencia` IN ('Puntual', 'Tolerancia', 'Atraso', 'Falta', 'Justificado')),
  CONSTRAINT `fk_asistencia_personal` FOREIGN KEY (`id_personal`) REFERENCES `t_personal` (`id_personal`),
  CONSTRAINT `fk_asistencia_horario` FOREIGN KEY (`id_horario`) REFERENCES `t_horario` (`id_horario`) ON DELETE SET NULL,
  CONSTRAINT `fk_asistencia_justificacion` FOREIGN KEY (`id_justificacion`) REFERENCES `t_justificacion` (`id_justificacion`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_spanish_ci;

-- -----------------------------------------------------------------------------
-- 13. Bitacora de auditoria institucional
-- -----------------------------------------------------------------------------
CREATE TABLE `t_auditoria` (
  `id_auditoria` int NOT NULL AUTO_INCREMENT,
  `id_usuario` int NOT NULL,
  `modulo` varchar(50) NOT NULL,
  `accion` varchar(30) NOT NULL,
  `descripcion` text NOT NULL,
  `ip_origen` varchar(60) DEFAULT NULL,
  `nivel_severidad` varchar(15) NOT NULL DEFAULT 'Info',
  `fecha_hora` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id_auditoria`),
  KEY `fk_auditoria_usuario` (`id_usuario`),
  KEY `idx_auditoria_fecha_modulo` (`fecha_hora`, `modulo`),
  CONSTRAINT `chk_auditoria_severidad` CHECK (`nivel_severidad` IN ('Info', 'Advertencia', 'Crítico')),
  CONSTRAINT `fk_auditoria_usuario` FOREIGN KEY (`id_usuario`) REFERENCES `t_usuario` (`id_usuario`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_spanish_ci;

-- -----------------------------------------------------------------------------
-- 14. Dias excepcionales (jornada virtual, feriados, actividades y suspensiones)
-- -----------------------------------------------------------------------------
CREATE TABLE `t_dia_excepcional` (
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
