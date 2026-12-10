// Modelo de autenticación: hidrata rol y ficha personal y formatea la respuesta pública sin datos sensibles.
const db = require('../config/db')

const Auth = {}

const BASE_USER_SELECT = `
  SELECT
    u.id_usuario,
    u.id_personal,
    u.id_rol,
    u.nombre_usuario,
    u.contrasena,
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

Auth.buscarPorUsername = async (nombreUsuario) => {
  const [rows] = await db.query(
    `${BASE_USER_SELECT} WHERE LOWER(u.nombre_usuario) = LOWER(?) LIMIT 1`,
    [nombreUsuario],
  )
  return rows[0] || null
}

Auth.buscarPorIdUsuario = async (idUsuario) => {
  const [rows] = await db.query(`${BASE_USER_SELECT} WHERE u.id_usuario = ? LIMIT 1`, [idUsuario])
  return rows[0] || null
}

Auth.actualizarUltimoAcceso = async (idUsuario) => {
  await db.query('UPDATE t_usuario SET ultimo_acceso = NOW() WHERE id_usuario = ?', [idUsuario])
}

Auth.actualizarCelularPersonal = async (idPersonal, celular) => {
  const [result] = await db.query('UPDATE t_personal SET celular = ? WHERE id_personal = ?', [
    celular || null,
    idPersonal,
  ])
  return result.affectedRows
}

Auth.actualizarContrasenaDefinitiva = async (idUsuario, contrasenaHash) => {
  const [result] = await db.query(
    `UPDATE t_usuario
     SET contrasena = ?, debe_cambiar_contrasena = 0, fecha_cambio_contrasena = NOW()
     WHERE id_usuario = ?`,
    [contrasenaHash, idUsuario],
  )
  return result.affectedRows > 0
}

Auth.formatearUsuarioRespuesta = (row) => {
  if (!row) return null

  const apellidos = [row.apellido_paterno, row.apellido_materno].filter(Boolean).join(' ').trim()
  const totalHuellas = Number(row.huellas || 0)

  return {
    id_usuario: Number(row.id_usuario),
    id_personal: Number(row.id_personal),
    id_rol: Number(row.id_rol),
    nombre_usuario: row.nombre_usuario,
    estado: row.estado,
    debe_cambiar_contrasena: Boolean(row.debe_cambiar_contrasena),
    fecha_cambio_contrasena: row.fecha_cambio_contrasena || null,
    ultimo_acceso: row.ultimo_acceso || 'Sin registro previo',
    nombres: row.nombres,
    apellidos,
    ci: row.ci,
    celular: row.celular || '',
    rol: {
      id_rol: Number(row.id_rol),
      nombre_rol: row.nombre_rol,
      descripcion: row.rol_descripcion || '',
    },
    personal: {
      id_personal: Number(row.id_personal),
      id_cargo: Number(row.id_cargo),
      servicio: row.servicio,
      nivel: row.nivel,
      ci: row.ci,
      rda: row.rda,
      nombres: row.nombres,
      apellido_paterno: row.apellido_paterno,
      apellido_materno: row.apellido_materno || '',
      celular: row.celular || '',
      especialidad: row.especialidad || '',
      formacion: row.formacion || 'Maestro Normalista',
      categoria: row.categoria || '0',
      anos_servicio: Number(row.anos_servicio || 0),
      asignatura_grado: row.asignatura_grado || '',
      item: row.item !== null ? Number(row.item) : null,
      carga_horaria: row.carga_horaria !== null ? Number(row.carga_horaria) : null,
      estado_laboral: row.estado_laboral,
      huellas: totalHuellas,
      tiene_huella: totalHuellas > 0,
      cargo: {
        id_cargo: Number(row.id_cargo),
        codigo_cargo: row.codigo_cargo || '',
        nombre_cargo: row.nombre_cargo,
        tipo_personal: row.tipo_personal,
      },
    },
  }
}

module.exports = Auth
