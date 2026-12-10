-- =============================================================================
-- SISTEMA WEB BIOCHECK SANJINES - SEMILLAS INSTITUCIONALES LIMPIAS (UTF-8)
-- Unidad Educativa Jose Ignacio de Sanjines 1 - Oruro, Bolivia
-- Contrasena inicial de desarrollo para los 4 usuarios de prueba: admin123
-- (Almacenada con hash bcryptjs factor 10, sal unica por usuario)
-- =============================================================================

USE `bd_biocheck_web_sanjines`;
SET NAMES utf8mb4;

-- 1. Catalogo de servicios educativos (3FN: codigo_servicio -> nivel)
INSERT INTO `t_servicio_educativo` (`codigo_servicio`, `nivel`, `descripcion`) VALUES
('40111', 'Inicial', 'Educación Inicial en Familia Comunitaria'),
('40112', 'Primario', 'Educación Primaria Comunitaria Vocacional'),
('40113', 'Secundario', 'Educación Secundaria Comunitaria Productiva');

-- 2. Catalogo oficial de cargos escolares
INSERT INTO `t_cargo` (`id_cargo`, `codigo_cargo`, `nombre_cargo`, `tipo_personal`) VALUES
(1, '4020', 'Director(a)', 'Administrativo'),
(2, '4064', 'Docente de Aula', 'Docente'),
(3, '4036', 'Técnica Tecnológica', 'Docente'),
(4, '4032', 'Educación Musical', 'Docente'),
(5, '4028', 'Educación Física y Deportes', 'Docente'),
(6, '4057', 'Valores, Espiritualidad y Religiones', 'Docente'),
(7, '4080', 'Secretario(a)', 'Administrativo'),
(8, '4081', 'Regente', 'Administrativo'),
(9, '4083', 'Portero(a)', 'Administrativo');

-- 3. Catalogo oficial de roles RBAC (sincronizado con PRD, UWE y Rol.js)
INSERT INTO `t_rol` (`id_rol`, `nombre_rol`, `descripcion`) VALUES
(1, 'Directora', 'Supervisión, fiscalización general y dictamen de licencias'),
(2, 'Secretaria', 'Operación diaria, control de asistencia y registro de personal'),
(3, 'Administrador', 'Configuración técnica, seguridad, gestión de cuentas y auditoría'),
(4, 'Docente', 'Consulta de marcaciones propias y trámites de licencias');

-- 4. Turnos institucionales y tolerancia reglamentaria (5 minutos)
INSERT INTO `t_turno` (`id_turno`, `nombre_turno`, `tolerancia_minutos`) VALUES
(1, 'Mañana', 5),
(2, 'Tarde', 5);

-- 5. Catalogo oficial de tipos de justificacion y licencias
INSERT INTO `t_tipo_justificacion` (
  `id_tipo_justificacion`, `codigo`, `nombre_tipo`, `descripcion`,
  `dias_sugeridos`, `requiere_adjunto`, `tipo_documento_requerido`
) VALUES
(1, 'MED', 'Licencia Médica', 'Atención médica o reposo prescrito por la Caja Nacional de Salud (CNS) o médico tratante.', NULL, 1, 'Certificado Médico CNS / Formulario AVC-04'),
(2, 'COM', 'Comisión Oficial', 'Convocatorias distritales, departamentales, eventos pedagógicos, científicos o deportivos del Ministerio.', NULL, 1, 'Memorándum de Comisión / Circular Distrital'),
(3, 'DUE', 'Duelo Familiar', 'Fallecimiento de cónyuge, padres o hijos (3 días hábiles normativos según normativa laboral).', 3, 1, 'Certificado de Defunción'),
(4, 'PER', 'Permiso Particular', 'Permiso personal normado por reglamento escolar (hasta 2 días continuos, máximo 6 días al año).', 2, 0, 'Nota de Solicitud Formal'),
(5, 'CAP', 'Capacitación Institucional', 'Talleres oficiales UNEFCO, PROFOCOM o cursos de actualización docente autorizados.', 1, 1, 'Convocatoria Oficial / Constancia de Asistencia');

-- 6. Nomina oficial de 35 funcionarios reales (UTF-8 limpio, sin columna nivel redundante)
INSERT INTO `t_personal` (
  `id_personal`, `id_cargo`, `servicio`, `ci`, `rda`,
  `nombres`, `apellido_paterno`, `apellido_materno`, `celular`,
  `especialidad`, `formacion`, `categoria`, `anos_servicio`,
  `asignatura_grado`, `item`, `carga_horaria`, `estado_laboral`
) VALUES
(1, 1, '40112', '3055891', '124587', 'Betty', 'Cortez', 'Choque', '72381920', 'LICENCIADA', 'Licenciatura', '0', 24, 'Directora institucionalizada', 6084, NULL, 'Activo'),
(2, 2, '40112', '2797198', '279719', 'Carmen Antonieta', 'Mamani', 'Lima', '71829301', 'ED.BASICA', 'Maestro Normalista', '0', 23, 'MAEP 4°C', 6088, 88, 'Activo'),
(3, 2, '40112', '3072404', '307240', 'Rosmery', 'Flores', 'Nuñez', '71829302', 'ED.BASICA', 'Maestro Normalista', 'M', 26, 'MAEP 5°B', 6092, 88, 'Activo'),
(4, 2, '40112', '3509917', '350991', 'Marisol', 'Ocaña', 'Colque', '71829303', 'ED.BASICA', 'Maestro Normalista', '2da', 20, 'MAEP 6°B', 6096, 88, 'Activo'),
(5, 2, '40112', '2775571', '277557', 'Rossemary', 'Angulo', 'Rodriguez', '71829304', 'ED.BASICA', 'Maestro Normalista', 'M', 35, 'MAEP 6°A', 6100, 88, 'Activo'),
(6, 2, '40112', '3088187', '308818', 'Celia', 'Andrade', 'Palacios', '71829305', 'ED.BASICA', 'Maestro Normalista', '1ra', 21, 'MAEP 3°B', 6102, 88, 'Activo'),
(7, 2, '40112', '2756793', '275679', 'Elizabeth', 'Bedoya', 'Rocha', '71829306', 'ED.BASICA', 'Maestro Normalista', '4ta', 20, 'MAEP 1° "B"', 6104, 88, 'Activo'),
(8, 2, '40112', '3674484', '367448', 'Ruth', 'Espada', 'Chumacero', '71829307', 'ED.BASICA', 'Maestro Normalista', '3ra', 17, 'MAEP 2° "A"', 6108, 88, 'Activo'),
(9, 2, '40112', '2775288', '277528', 'Adriana', 'Callapa', 'Condori', '71829308', 'ED.BASICA', 'Maestro Normalista', 'M', 32, 'MAEP 5° "A"', 6110, 88, 'Activo'),
(10, 2, '40112', '2737595', '273759', 'Esther E.', 'Parrado', 'Sarmiento', '71829309', 'ED.BASICA', 'Maestro Normalista', '0', 30, 'MAEP 3° "C"', 6112, 88, 'Activo'),
(11, 2, '40112', '3050941', '305094', 'Rosario', 'Ordoñez', 'Tapia', '71829310', 'ED.BASICA', 'Maestro Normalista', 'M', 30, 'MAEP 4° "B"', 6116, 88, 'Activo'),
(12, 2, '40112', '4024941', '402494', 'Martha Rocio', 'Pacoricona', 'Martinez', '71829311', 'ED.BASICA', 'Maestro Normalista', '0', 22, 'MAEP 2° "C"', 6120, 88, 'Activo'),
(13, 2, '40112', '2763210', '276321', 'Sonia', 'Huarachi', 'Coro', '71829312', 'ED.BASICA', 'Maestro Normalista', 'M', 35, 'MAEP 6° "C"', 6124, 88, 'Activo'),
(14, 5, '40112', '5739829', '573982', 'Jhosset Fernando', 'Perez', 'Mamani', '71829313', 'PROF. EFD P-S', 'Maestro Normalista', '3ra', 16, 'EFD (2-4) ABC', 6128, 48, 'Activo'),
(15, 5, '40112', '5723894', '572389', 'Reynaldo', 'Vidal', 'Saravia', '71829314', 'PROF. EFD P-S', 'Maestro Normalista', '1ra', 16, 'EDF (3-5-6) ABC', 6130, 72, 'Activo'),
(16, 4, '40112', '5737173', '573717', 'Litto', 'Huanca', 'Condori', '71829315', 'PROF. EMU P-S', 'Maestro Normalista', '5ta', 8, 'EM (1-2-3) ABC', 6132, 64, 'Activo'),
(17, 4, '40112', '3057140', '305714', 'Irineo', 'Antonio', 'Ibarra', '71829316', 'PROF. EMU P-S', 'Maestro Normalista', '0', 31, 'EM (3-4-5-6) 3B,5AB,ABC', 6134, 80, 'Activo'),
(18, 3, '40112', '3059576', '305957', 'Maria Sandra G.', 'Cespedes', 'Camargo', '71829317', 'PROF TEC TECNG', 'Maestro Normalista', 'M', 31, 'TT 1A,B,C-2A,B,C,3A,B,C,4AB,5B', 6136, 96, 'Activo'),
(19, 2, '40112', '2734665', '273466', 'Elizabeth', 'Ignacio', 'Ramirez', '71829318', 'ED.BASICA', 'Maestro Normalista', 'M', 34, 'MAEP 3° "A"', 6138, 88, 'Activo'),
(20, 3, '40112', '6603741', '660374', 'Maria Cristina', 'Requena', 'Laime', '71829319', 'PROF TEC TECNG', 'Maestro Normalista', '4ta', 8, 'TT (4-5-6) A-,A-C-A,B,C', 6140, 48, 'Activo'),
(21, 2, '40112', '2805607', '280560', 'Maritza', 'Vasquez', 'Medina', '71829320', 'ED.BASICA', 'Maestro Normalista', '0', 24, 'MAEP 1° "C"', 6142, 88, 'Activo'),
(22, 5, '40112', '3512052', '351205', 'Dayana Giomara', 'Sejas', 'Toro', '71829321', 'PROF. EFD P-S', 'Maestro Normalista', 'M', 24, 'EFD 1 ABC', 6144, 24, 'Activo'),
(23, 6, '40112', '3089635', '308963', 'Norma', 'Montaño', 'Siles', '71829322', 'PROF. REL P-S', 'Maestro Normalista', 'M', 26, 'RVE (2-4-5-6) 4A,BC,6B,ABC', 6148, 80, 'Activo'),
(24, 2, '40112', '3094000', '309400', 'Gimena', 'Mendoza', 'Flores', '71829323', 'ED.BASICA', 'Maestro Normalista', 'M', 24, 'MAEP 5° "C"', 6150, 88, 'Activo'),
(25, 8, '40112', '4043254', '404325', 'Iran Anacely', 'Flores', 'Melendres', '71829324', 'OPERADOR DE COMP.', 'Técnico Medio', '5ta', 9, 'Asis. Administrativo', 6154, NULL, 'Activo'),
(26, 6, '40112', '3058121', '305812', 'Gladis', 'Marca', 'Huanca', '71829325', 'VER PRIM', 'Maestro Normalista', '0', 23, 'RVE (1-3-6) ABC', 6156, 64, 'Activo'),
(27, 2, '40112', '3055961', '305596', 'Rose Mary', 'Pérez', 'Quispe', '71829326', 'ED.BASICA', 'Maestro Normalista', 'M', 24, 'MAEP 4° "A"', 13492, 88, 'Activo'),
(28, 2, '40112', '2738388', '273838', 'Marina', 'Yucra', 'Chambi', '71829327', 'ED.BASICA', 'Maestro Normalista', 'M', 34, 'MAEP 2° "B"', 13506, 88, 'Activo'),
(29, 7, '40112', '3073948', '307394', 'Florentino', 'Marza', 'Martinez', '71829328', 'C.JURIDICAS', 'Licenciatura', '0', 34, 'Adm. - Secretario', 13546, NULL, 'Activo'),
(30, 9, '40112', '5724094', '572409', 'Rolando', 'Aguilar', 'Flores', '71829329', 'Bachiller', 'Bachiller', 's/c', 1, 'Portero', 13548, NULL, 'Activo'),
(31, 2, '40112', '3066961', '306696', 'Janisse Frida', 'Pérez', 'Luna', '71829330', 'ED.BASICA', 'Maestro Normalista', 'M', 26, 'MAEP 1° "A"', 21624, 88, 'Activo'),
(32, 2, '40111', '4024582', '402458', 'Silvia Rocio', 'Copacaba', 'Vergara', '71829331', 'ED. INICIAL FAM COM', 'Maestro Normalista', '5ta', 8, 'MAEI 2 SECC A', 974, 88, 'Activo'),
(33, 2, '40111', '2772939-1R', '277293', 'Olga Ninfa', 'Guzman', 'Miranda', '71829332', 'ED. INICIAL FAM COM', 'Maestro Normalista', 'M', 33, 'MAEI 2 SECC B', 975, 88, 'Activo'),
(34, 2, '40111', '3504898', '350489', 'Cecilia Celia', 'Cayoja', 'Ninaja', '71829333', 'ED. INICIAL FAM COM', 'Maestro Normalista', '2da', 20, 'MAEI 1 SECC A', 984, 88, 'Activo'),
(35, 2, '40111', '3061199', '306119', 'Eva Rudht', 'Challapa', 'Quechover', '71829334', 'ED. INICIAL FAM COM', 'Maestro Normalista', 'M', 28, 'MAEI 1 SECC B', 986, 88, 'Activo');

-- 7. Cuentas de usuario iniciales por correo institucional (hash bcryptjs de 'admin123')
INSERT INTO `t_usuario` (`id_usuario`, `id_personal`, `id_rol`, `nombre_usuario`, `contrasena`, `estado`, `debe_cambiar_contrasena`, `fecha_cambio_contrasena`, `ultimo_acceso`) VALUES
(1, 1, 1, 'directora@sanjines1.edu.bo', '$2a$10$UT8E1lTdR4uqfL3vlP/ls.0m4gI8uCmLLuET2KcGDkwH.jwwcI8Qq', 'Activo', 0, NULL, NULL),
(2, 29, 2, 'secretaria@sanjines1.edu.bo', '$2a$10$KxiOpE1nWUJ9SGa0OQOsN.NaU2CxGtbMFZDZrUqFc0TusrL8zCMBC', 'Activo', 0, NULL, NULL),
(3, 25, 3, 'admin@sanjines1.edu.bo', '$2a$10$Kfoay.Q3NAMdUCYY0sAGfu6E.GlwdQscwmh81mazrMPUgFDu9t3Wi', 'Activo', 0, NULL, NULL),
(4, 2, 4, 'docente@sanjines1.edu.bo', '$2a$10$4vIB.lmHxP0c.QglvezzC.ZOv0emY9O9nkL/x7SKh6iv3NkwLx4U6', 'Activo', 0, NULL, NULL);

-- 8. Muestras biometricas iniciales de ejemplo (dedos 0..9)
INSERT INTO `t_huella_biometrica` (`id_personal`, `numero_dedo`, `plantilla_fmd`, `calidad_muestra`) VALUES
(1, 3, UNHEX('464D445F53414E4A494E45535F303030315F4433'), 100),
(2, 3, UNHEX('464D445F53414E4A494E45535F303030325F4433'), 98),
(30, 1, UNHEX('464D445F53414E4A494E45535F303033305F4431'), 100),
(30, 2, UNHEX('464D445F53414E4A494E45535F303033305F4432'), 100),
(30, 3, UNHEX('464D445F53414E4A494E45535F303033305F4433'), 100);

-- 9. Franjas horarias deduplicadas para gestion 2026 (Manana y Tarde)
INSERT INTO `t_horario` (`id_horario`, `id_turno`, `dia_semana`, `hora_entrada`, `hora_salida`, `vigencia_gestion`) VALUES
(1, 1, 'Lunes', '08:00:00', '12:30:00', 2026),
(2, 1, 'Martes', '08:00:00', '12:30:00', 2026),
(3, 1, 'Miércoles', '08:00:00', '12:30:00', 2026),
(4, 1, 'Jueves', '08:00:00', '12:30:00', 2026),
(5, 1, 'Viernes', '08:00:00', '12:30:00', 2026),
(6, 2, 'Lunes', '14:00:00', '18:30:00', 2026),
(7, 2, 'Martes', '14:00:00', '18:30:00', 2026),
(8, 2, 'Miércoles', '14:00:00', '18:30:00', 2026),
(9, 2, 'Jueves', '14:00:00', '18:30:00', 2026),
(10, 2, 'Viernes', '14:00:00', '18:30:00', 2026);

-- 10. Asignacion horaria base activa (Lunes a Viernes, Turno Manana, 2026) para los 35 funcionarios
INSERT INTO `t_asignacion_horario` (`id_personal`, `id_horario`, `estado`)
SELECT p.`id_personal`, h.`id_horario`, 'Activo'
FROM `t_personal` p
CROSS JOIN `t_horario` h
WHERE h.`id_turno` = 1 AND h.`vigencia_gestion` = 2026
ORDER BY p.`id_personal`, h.`id_horario`;

-- 11. Justificacion inicial de referencia
INSERT INTO `t_justificacion` (
  `id_justificacion`, `id_personal`, `id_tipo_justificacion`,
  `fecha_solicitud`, `fecha_inicio`, `fecha_fin`, `motivo`,
  `estado_aprobacion`, `documento_adjunto`, `id_usuario_dictamen`,
  `fecha_dictamen`, `observacion_dictamen`
) VALUES
(1, 1, 1, '2026-09-29', '2026-09-29', '2026-09-29', 'Consulta médica programada con respaldo de Caja Nacional de Salud.', 'Aprobada', NULL, 1, '2026-09-29 10:15:00', 'Licencia autorizada por Dirección Institucional.');

-- 12. Marcaciones iniciales limpias de referencia
INSERT INTO `t_asistencia` (
  `id_personal`, `id_horario`, `id_justificacion`, `fecha`,
  `hora_marcada`, `tipo_marca`, `minutos_atraso`, `estado_asistencia`, `observaciones`
) VALUES
(1, 1, NULL, '2026-09-28', '08:00:00', 'Entrada', 0, 'Puntual', 'Ingreso puntual reglamentario (08:00)'),
(1, 2, 1, '2026-09-29', '08:08:00', 'Entrada', 3, 'Justificado', 'Atraso de 3 min justificado por licencia médica aprobada'),
(1, 4, NULL, '2026-10-01', '08:04:00', 'Entrada', 4, 'Tolerancia', 'Ingreso con tolerancia de 4 min (Límite: 5 min)'),
(30, 1, NULL, '2026-10-19', '08:02:34', 'Entrada', 2, 'Tolerancia', 'Ingreso con tolerancia de 2 min (Límite: 5 min)');

-- 13. Evento inicial de auditoria
INSERT INTO `t_auditoria` (`id_usuario`, `modulo`, `accion`, `descripcion`, `ip_origen`, `nivel_severidad`) VALUES
(3, 'Sistema', 'INIT_DB', 'Inicialización del esquema relacional normalizado 3FN de BioCheck Sanjinés.', '127.0.0.1', 'Info');
