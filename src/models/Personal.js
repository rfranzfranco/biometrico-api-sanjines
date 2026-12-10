// Modelo 3FN de t_personal con baja lógica atómica (inactiva horarios y cuenta vinculada sin DELETE físico).
const db = require('../config/db')

const Personal = {}

const BASE_PERSONAL_SELECT = `
  SELECT
    p.id_personal,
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
  FROM t_personal p
  INNER JOIN t_cargo c ON p.id_cargo = c.id_cargo
  INNER JOIN t_servicio_educativo s ON p.servicio = s.codigo_servicio
`

Personal.formatearFila = (row) => {
  if (!row) return null
  const totalHuellas = Number(row.huellas || 0)
  return {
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
    item: row.item !== null && row.item !== undefined ? Number(row.item) : null,
    carga_horaria:
      row.carga_horaria !== null && row.carga_horaria !== undefined
        ? Number(row.carga_horaria)
        : null,
    estado_laboral: row.estado_laboral,
    huellas: totalHuellas,
    tiene_huella: totalHuellas > 0,
    cargo: {
      id_cargo: Number(row.id_cargo),
      codigo_cargo: row.codigo_cargo || '',
      nombre_cargo: row.nombre_cargo,
      tipo_personal: row.tipo_personal,
    },
  }
}

Personal.resolverCodigoServicio = async (servicio, nivel) => {
  const srv = String(servicio || '').trim()
  if (srv) {
    const [rows] = await db.query(
      'SELECT codigo_servicio FROM t_servicio_educativo WHERE codigo_servicio = ? LIMIT 1',
      [srv],
    )
    if (rows.length > 0) return rows[0].codigo_servicio
  }

  const niv = String(nivel || '').trim()
  if (niv) {
    const [rows] = await db.query(
      'SELECT codigo_servicio FROM t_servicio_educativo WHERE LOWER(nivel) = LOWER(?) LIMIT 1',
      [niv],
    )
    if (rows.length > 0) return rows[0].codigo_servicio
  }

  return '40112'
}

Personal.getAll = async ({ q = '', estado = '', tipo = '' } = {}) => {
  const condiciones = []
  const params = []

  if (q && q.trim()) {
    const like = `%${q.trim()}%`
    condiciones.push(
      `(CONCAT_WS(' ', p.nombres, p.apellido_paterno, p.apellido_materno) LIKE ?
        OR p.ci LIKE ?
        OR p.rda LIKE ?
        OR p.especialidad LIKE ?
        OR c.nombre_cargo LIKE ?)`,
    )
    params.push(like, like, like, like, like)
  }

  if (estado && estado !== 'Todos') {
    condiciones.push('LOWER(p.estado_laboral) = LOWER(?)')
    params.push(estado.trim())
  }

  if (tipo && tipo !== 'Todos') {
    condiciones.push('LOWER(c.tipo_personal) = LOWER(?)')
    params.push(tipo.trim())
  }

  const whereClause = condiciones.length > 0 ? `WHERE ${condiciones.join(' AND ')}` : ''
  const [rows] = await db.query(
    `${BASE_PERSONAL_SELECT} ${whereClause} ORDER BY p.id_personal ASC`,
    params,
  )
  return rows.map(Personal.formatearFila)
}

Personal.getById = async (idPersonal) => {
  const [rows] = await db.query(`${BASE_PERSONAL_SELECT} WHERE p.id_personal = ? LIMIT 1`, [
    idPersonal,
  ])
  return Personal.formatearFila(rows[0])
}

Personal.existeDuplicado = async ({ ci, rda, item }, excluirId = null) => {
  if (ci) {
    const [rows] = await db.query(
      excluirId
        ? 'SELECT id_personal FROM t_personal WHERE ci = ? AND id_personal <> ? LIMIT 1'
        : 'SELECT id_personal FROM t_personal WHERE ci = ? LIMIT 1',
      excluirId ? [ci, excluirId] : [ci],
    )
    if (rows.length > 0) return { campo: 'ci', valor: ci }
  }

  if (rda) {
    const [rows] = await db.query(
      excluirId
        ? 'SELECT id_personal FROM t_personal WHERE rda = ? AND id_personal <> ? LIMIT 1'
        : 'SELECT id_personal FROM t_personal WHERE rda = ? LIMIT 1',
      excluirId ? [rda, excluirId] : [rda],
    )
    if (rows.length > 0) return { campo: 'rda', valor: rda }
  }

  if (item !== null && item !== undefined && item !== '') {
    const [rows] = await db.query(
      excluirId
        ? 'SELECT id_personal FROM t_personal WHERE item = ? AND id_personal <> ? LIMIT 1'
        : 'SELECT id_personal FROM t_personal WHERE item = ? LIMIT 1',
      excluirId ? [Number(item), excluirId] : [Number(item)],
    )
    if (rows.length > 0) return { campo: 'item', valor: item }
  }

  return null
}

Personal.create = async (data) => {
  const [result] = await db.query(
    `INSERT INTO t_personal (
      id_cargo, servicio, ci, rda, nombres, apellido_paterno, apellido_materno,
      celular, especialidad, formacion, categoria, anos_servicio,
      asignatura_grado, item, carga_horaria, estado_laboral
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.id_cargo,
      data.servicio,
      data.ci,
      data.rda,
      data.nombres,
      data.apellido_paterno,
      data.apellido_materno || null,
      data.celular || null,
      data.especialidad || null,
      data.formacion || 'Maestro Normalista',
      data.categoria || '0',
      data.anos_servicio ?? 0,
      data.asignatura_grado || null,
      data.item ?? null,
      data.carga_horaria ?? null,
      data.estado_laboral || 'Activo',
    ],
  )
  return Personal.getById(result.insertId)
}

Personal.update = async (idPersonal, data) => {
  const [result] = await db.query(
    `UPDATE t_personal SET
      id_cargo = ?,
      servicio = ?,
      ci = ?,
      rda = ?,
      nombres = ?,
      apellido_paterno = ?,
      apellido_materno = ?,
      celular = ?,
      especialidad = ?,
      formacion = ?,
      categoria = ?,
      anos_servicio = ?,
      asignatura_grado = ?,
      item = ?,
      carga_horaria = ?,
      estado_laboral = ?
    WHERE id_personal = ?`,
    [
      data.id_cargo,
      data.servicio,
      data.ci,
      data.rda,
      data.nombres,
      data.apellido_paterno,
      data.apellido_materno || null,
      data.celular || null,
      data.especialidad || null,
      data.formacion || 'Maestro Normalista',
      data.categoria || '0',
      data.anos_servicio ?? 0,
      data.asignatura_grado || null,
      data.item ?? null,
      data.carga_horaria ?? null,
      data.estado_laboral || 'Activo',
      idPersonal,
    ],
  )
  if (result.affectedRows === 0) return null
  return Personal.getById(idPersonal)
}

Personal.updateEstado = async (idPersonal, estadoLaboral) => {
  const [result] = await db.query(
    'UPDATE t_personal SET estado_laboral = ? WHERE id_personal = ?',
    [estadoLaboral, idPersonal],
  )
  if (result.affectedRows === 0) return null
  return Personal.getById(idPersonal)
}

Personal.darBajaLogica = async (idPersonal) => {
  const conn = await db.getConnection()
  try {
    await conn.beginTransaction()

    const [persRes] = await conn.query(
      "UPDATE t_personal SET estado_laboral = 'Baja Lógica' WHERE id_personal = ?",
      [idPersonal],
    )
    if (persRes.affectedRows === 0) {
      await conn.rollback()
      return null
    }

    await conn.query(
      "UPDATE t_asignacion_horario SET estado = 'Inactivo' WHERE id_personal = ?",
      [idPersonal],
    )

    const [userRes] = await conn.query(
      "UPDATE t_usuario SET estado = 'Inactivo' WHERE id_personal = ?",
      [idPersonal],
    )

    await conn.commit()
    const actualizado = await Personal.getById(idPersonal)
    return {
      modo: 'baja_logica',
      usuariosInactivados: userRes.affectedRows,
      personal: actualizado,
    }
  } catch (err) {
    await conn.rollback()
    throw err
  } finally {
    conn.release()
  }
}

module.exports = Personal
