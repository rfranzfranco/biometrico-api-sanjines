// Modelo de t_usuario (1:1 con t_personal): consultas sin exponer hash de contraseña y baja estrictamente lógica.
const db = require('../config/db')
const Auth = require('./Auth')

const Usuario = {}

const BASE_USUARIO_SELECT = `
  SELECT
    u.id_usuario,
    u.id_personal,
    u.id_rol,
    u.nombre_usuario,
    u.estado,
    u.debe_cambiar_contrasena,
    DATE_FORMAT(u.fecha_cambio_contrasena, '%Y-%m-%d %H:%i:%s') AS fecha_cambio_contrasena,
    DATE_FORMAT(u.ultimo_acceso, '%Y-%m-%d %H:%i:%s') AS ultimo_acceso,
    r.nombre_rol,
    r.descripcion AS rol_descripcion,
    p.id_cargo,
    p.servicio,
    s.nivel,
    p.ci,
    p.rda,
    p.nombres,
    p.apellido_paterno,
    p.apellido_materno,
    p.celular,
    p.especialidad,
    p.formacion,
    p.categoria,
    p.anos_servicio,
    p.asignatura_grado,
    p.item,
    p.carga_horaria,
    p.estado_laboral,
    c.codigo_cargo,
    c.nombre_cargo,
    c.tipo_personal,
    (SELECT COUNT(*) FROM t_huella_biometrica h WHERE h.id_personal = p.id_personal) AS huellas
  FROM t_usuario u
  INNER JOIN t_rol r ON u.id_rol = r.id_rol
  INNER JOIN t_personal p ON u.id_personal = p.id_personal
  INNER JOIN t_cargo c ON p.id_cargo = c.id_cargo
  INNER JOIN t_servicio_educativo s ON p.servicio = s.codigo_servicio
`

Usuario.getAll = async ({ q = '', rol = '', estado = '' } = {}) => {
  const condiciones = []
  const params = []

  if (q && q.trim()) {
    const like = `%${q.trim()}%`
    condiciones.push(
      `(u.nombre_usuario LIKE ?
        OR CONCAT_WS(' ', p.nombres, p.apellido_paterno, p.apellido_materno) LIKE ?
        OR p.ci LIKE ?
        OR r.nombre_rol LIKE ?)`,
    )
    params.push(like, like, like, like)
  }

  if (rol && rol !== 'Todos') {
    condiciones.push('LOWER(r.nombre_rol) = LOWER(?)')
    params.push(rol.trim())
  }

  if (estado && estado !== 'Todos') {
    condiciones.push('LOWER(u.estado) = LOWER(?)')
    params.push(estado.trim())
  }

  const whereClause = condiciones.length > 0 ? `WHERE ${condiciones.join(' AND ')}` : ''
  const [rows] = await db.query(
    `${BASE_USUARIO_SELECT} ${whereClause} ORDER BY u.id_usuario ASC`,
    params,
  )
  return rows.map(Auth.formatearUsuarioRespuesta)
}

Usuario.getById = async (idUsuario) => {
  const [rows] = await db.query(`${BASE_USUARIO_SELECT} WHERE u.id_usuario = ? LIMIT 1`, [
    idUsuario,
  ])
  return Auth.formatearUsuarioRespuesta(rows[0])
}

Usuario.getByPersonalId = async (idPersonal) => {
  const [rows] = await db.query(`${BASE_USUARIO_SELECT} WHERE u.id_personal = ? LIMIT 1`, [
    idPersonal,
  ])
  return Auth.formatearUsuarioRespuesta(rows[0])
}

Usuario.existeUsername = async (nombreUsuario, excluirId = null) => {
  const [rows] = await db.query(
    excluirId
      ? 'SELECT id_usuario FROM t_usuario WHERE LOWER(nombre_usuario) = LOWER(?) AND id_usuario <> ? LIMIT 1'
      : 'SELECT id_usuario FROM t_usuario WHERE LOWER(nombre_usuario) = LOWER(?) LIMIT 1',
    excluirId ? [nombreUsuario, excluirId] : [nombreUsuario],
  )
  return rows.length > 0
}

Usuario.existePersonalAsignado = async (idPersonal, excluirId = null) => {
  const [rows] = await db.query(
    excluirId
      ? 'SELECT id_usuario FROM t_usuario WHERE id_personal = ? AND id_usuario <> ? LIMIT 1'
      : 'SELECT id_usuario FROM t_usuario WHERE id_personal = ? LIMIT 1',
    excluirId ? [idPersonal, excluirId] : [idPersonal],
  )
  return rows.length > 0
}

Usuario.existeRol = async (idRol) => {
  const [rows] = await db.query('SELECT id_rol, nombre_rol FROM t_rol WHERE id_rol = ? LIMIT 1', [
    idRol,
  ])
  return rows[0] || null
}

Usuario.create = async ({
  id_personal,
  id_rol,
  nombre_usuario,
  contrasenaHash,
  estado = 'Activo',
  debe_cambiar_contrasena = 1,
}) => {
  const [result] = await db.query(
    `INSERT INTO t_usuario (id_personal, id_rol, nombre_usuario, contrasena, estado, debe_cambiar_contrasena)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id_personal, id_rol, nombre_usuario, contrasenaHash, estado, debe_cambiar_contrasena ? 1 : 0],
  )
  return Usuario.getById(result.insertId)
}

Usuario.update = async (idUsuario, { nombre_usuario, id_rol, estado }) => {
  const [result] = await db.query(
    `UPDATE t_usuario
     SET nombre_usuario = ?, id_rol = ?, estado = ?
     WHERE id_usuario = ?`,
    [nombre_usuario, id_rol, estado, idUsuario],
  )
  if (result.affectedRows === 0) return null
  return Usuario.getById(idUsuario)
}

Usuario.updateEstado = async (idUsuario, estado) => {
  const [result] = await db.query('UPDATE t_usuario SET estado = ? WHERE id_usuario = ?', [
    estado,
    idUsuario,
  ])
  if (result.affectedRows === 0) return null
  return Usuario.getById(idUsuario)
}

Usuario.updatePassword = async (idUsuario, contrasenaHash, debeCambiarContrasena = 1) => {
  const [result] = await db.query(
    'UPDATE t_usuario SET contrasena = ?, debe_cambiar_contrasena = ? WHERE id_usuario = ?',
    [contrasenaHash, debeCambiarContrasena ? 1 : 0, idUsuario],
  )
  return result.affectedRows > 0
}

Usuario.darBajaLogica = async (idUsuario) => {
  return Usuario.updateEstado(idUsuario, 'Inactivo')
}

Usuario.listarCorreosActivos = async () => {
  const [rows] = await db.query(
    `SELECT u.nombre_usuario
     FROM t_usuario u
     INNER JOIN t_personal p ON u.id_personal = p.id_personal
     WHERE u.estado = 'Activo'
       AND p.estado_laboral <> 'Baja Lógica'
       AND u.nombre_usuario LIKE '%@%'`,
  )
  return [
    ...new Set(
      rows
        .map((r) => String(r.nombre_usuario || '').trim().toLowerCase())
        .filter((correo) => correo.includes('@')),
    ),
  ]
}

module.exports = Usuario
