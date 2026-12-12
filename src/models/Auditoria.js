// Modelo append-only de t_auditoria: normaliza IP cliente, registra eventos y resume actividad por módulo/severidad.
const db = require('../config/db')

const Auditoria = {}

Auditoria.obtenerIpCliente = (req) => {
  const forwarded = req.get?.('x-forwarded-for')
  if (forwarded) {
    return String(forwarded).split(',')[0].trim().slice(0, 60)
  }
  const ip = req.ip || req.socket?.remoteAddress || '127.0.0.1'
  return String(ip).replace(/^::ffff:/, '').slice(0, 60)
}

Auditoria.registrarEvento = async ({
  id_usuario,
  modulo,
  accion,
  descripcion,
  ip_origen = '127.0.0.1',
  nivel_severidad = 'Info',
}) => {
  const [result] = await db.query(
    `INSERT INTO t_auditoria (id_usuario, modulo, accion, descripcion, ip_origen, nivel_severidad)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id_usuario, modulo, accion, descripcion, ip_origen, nivel_severidad],
  )
  return result.insertId
}

Auditoria.getAll = async ({
  modulo = '',
  severidad = '',
  accion = '',
  q = '',
  desde = '',
  hasta = '',
  limit = 200,
} = {}) => {
  const condiciones = []
  const params = []

  if (modulo && modulo !== 'Todos') {
    condiciones.push('a.modulo = ?')
    params.push(modulo.trim())
  }

  if (severidad && severidad !== 'Todos') {
    condiciones.push('a.nivel_severidad = ?')
    params.push(severidad.trim())
  }

  if (accion && accion !== 'Todos') {
    condiciones.push('a.accion = ?')
    params.push(accion.trim())
  }

  if (desde && /^\d{4}-\d{2}-\d{2}$/.test(desde.trim())) {
    condiciones.push('DATE(a.fecha_hora) >= ?')
    params.push(desde.trim())
  }

  if (hasta && /^\d{4}-\d{2}-\d{2}$/.test(hasta.trim())) {
    condiciones.push('DATE(a.fecha_hora) <= ?')
    params.push(hasta.trim())
  }

  if (q && q.trim()) {
    const like = `%${q.trim()}%`
    condiciones.push(
      `(u.nombre_usuario LIKE ?
        OR CONCAT_WS(' ', p.nombres, p.apellido_paterno, p.apellido_materno) LIKE ?
        OR a.modulo LIKE ?
        OR a.accion LIKE ?
        OR a.descripcion LIKE ?
        OR a.ip_origen LIKE ?)`,
    )
    params.push(like, like, like, like, like, like)
  }

  const limiteSeguro = Math.min(Math.max(Number(limit) || 200, 1), 1000)
  const whereClause = condiciones.length > 0 ? `WHERE ${condiciones.join(' AND ')}` : ''

  const [rows] = await db.query(
    `SELECT
       a.id_auditoria,
       a.id_usuario,
       DATE_FORMAT(a.fecha_hora, '%Y-%m-%d %H:%i:%s') AS fecha_hora,
       u.nombre_usuario AS usuario,
       CONCAT_WS(' ', p.nombres, p.apellido_paterno, p.apellido_materno) AS nombre_responsable,
       r.nombre_rol AS rol,
       a.modulo,
       a.accion,
       a.descripcion,
       COALESCE(a.ip_origen, '127.0.0.1') AS ip_origen,
       a.nivel_severidad
     FROM t_auditoria a
     INNER JOIN t_usuario u ON a.id_usuario = u.id_usuario
     INNER JOIN t_personal p ON u.id_personal = p.id_personal
     INNER JOIN t_rol r ON u.id_rol = r.id_rol
     ${whereClause}
     ORDER BY a.fecha_hora DESC, a.id_auditoria DESC
     LIMIT ?`,
    [...params, limiteSeguro],
  )

  return rows.map((row) => ({
    id_auditoria: Number(row.id_auditoria),
    id_usuario: Number(row.id_usuario),
    fecha_hora: row.fecha_hora,
    usuario: row.usuario,
    nombre_responsable: row.nombre_responsable,
    rol: row.rol,
    modulo: row.modulo,
    accion: row.accion,
    descripcion: row.descripcion,
    ip_origen: row.ip_origen,
    nivel_severidad: row.nivel_severidad,
  }))
}

Auditoria.getResumen = async () => {
  const [[totales]] = await db.query(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN nivel_severidad = 'Info' THEN 1 ELSE 0 END) AS info,
      SUM(CASE WHEN nivel_severidad = 'Advertencia' THEN 1 ELSE 0 END) AS advertencia,
      SUM(CASE WHEN nivel_severidad = 'Crítico' THEN 1 ELSE 0 END) AS critico,
      SUM(CASE WHEN modulo = 'Autenticación' THEN 1 ELSE 0 END) AS accesos
    FROM t_auditoria
  `)
  const [modulos] = await db.query(
    'SELECT DISTINCT modulo FROM t_auditoria ORDER BY modulo ASC',
  )

  return {
    total: Number(totales?.total || 0),
    info: Number(totales?.info || 0),
    advertencia: Number(totales?.advertencia || 0),
    critico: Number(totales?.critico || 0),
    accesos: Number(totales?.accesos || 0),
    modulos: modulos.map((m) => m.modulo),
  }
}

module.exports = Auditoria
