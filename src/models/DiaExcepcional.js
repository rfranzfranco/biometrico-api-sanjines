// Modelo de días excepcionales: jornada virtual, feriados, actividades/desfiles y suspensiones sin descuento.
const db = require('../config/db')

const DiaExcepcional = {}

const TIPOS_VALIDOS = new Set(['Virtual', 'Feriado', 'Actividad', 'Suspension'])

const ETIQUETAS_TIPO = {
  Virtual: 'Jornada Virtual',
  Feriado: 'Feriado',
  Actividad: 'Actividad / Desfile',
  Suspension: 'Suspensión Total',
}

DiaExcepcional.TIPOS_VALIDOS = TIPOS_VALIDOS
DiaExcepcional.ETIQUETAS_TIPO = ETIQUETAS_TIPO

DiaExcepcional.esExentoDeMarcacion = (tipo) =>
  tipo === 'Feriado' || tipo === 'Actividad' || tipo === 'Suspension'

const BASE_SELECT = `
  SELECT
    de.id_dia_excepcional,
    DATE_FORMAT(de.fecha, '%Y-%m-%d') AS fecha,
    de.tipo,
    de.motivo,
    de.codigo_acceso,
    de.estado,
    de.id_usuario_autoriza,
    DATE_FORMAT(de.fecha_autorizacion, '%Y-%m-%d %H:%i:%s') AS fecha_autorizacion,
    de.id_usuario_cierre,
    DATE_FORMAT(de.fecha_cierre, '%Y-%m-%d %H:%i:%s') AS fecha_cierre,
    ua.nombre_usuario AS autoriza_correo,
    CONCAT_WS(' ', pa.nombres, pa.apellido_paterno, pa.apellido_materno) AS autoriza_nombre
  FROM t_dia_excepcional de
  INNER JOIN t_usuario ua ON de.id_usuario_autoriza = ua.id_usuario
  LEFT JOIN t_personal pa ON ua.id_personal = pa.id_personal
`

DiaExcepcional.formatearFila = (row) => {
  if (!row) return null
  return {
    id_dia_excepcional: Number(row.id_dia_excepcional),
    fecha: String(row.fecha),
    tipo: row.tipo,
    etiqueta_tipo: ETIQUETAS_TIPO[row.tipo] || row.tipo,
    es_virtual: row.tipo === 'Virtual',
    es_exento: DiaExcepcional.esExentoDeMarcacion(row.tipo),
    motivo: row.motivo || '',
    codigo_acceso: row.codigo_acceso || null,
    requiere_codigo: Boolean(row.codigo_acceso),
    estado: row.estado,
    activa: row.estado === 'Activa',
    id_usuario_autoriza: Number(row.id_usuario_autoriza),
    autorizado_por: (row.autoriza_nombre || '').trim() || row.autoriza_correo || '',
    fecha_autorizacion: row.fecha_autorizacion || '',
    id_usuario_cierre: row.id_usuario_cierre !== null ? Number(row.id_usuario_cierre) : null,
    fecha_cierre: row.fecha_cierre || '',
  }
}

DiaExcepcional.serializarPublico = (item, { incluirCodigo = false } = {}) => {
  if (!item) return null
  const copia = { ...item }
  if (!incluirCodigo) {
    delete copia.codigo_acceso
  }
  return copia
}

DiaExcepcional.getByFecha = async (fechaISO) => {
  const [rows] = await db.query(`${BASE_SELECT} WHERE de.fecha = ? LIMIT 1`, [fechaISO])
  return DiaExcepcional.formatearFila(rows[0])
}

DiaExcepcional.getActivaPorFecha = async (fechaISO) => {
  const [rows] = await db.query(
    `${BASE_SELECT} WHERE de.fecha = ? AND de.estado = 'Activa' LIMIT 1`,
    [fechaISO],
  )
  return DiaExcepcional.formatearFila(rows[0])
}

DiaExcepcional.getActivasEnRango = async (desdeISO, hastaISO) => {
  const [rows] = await db.query(
    `${BASE_SELECT}
     WHERE de.estado = 'Activa'
       AND de.fecha BETWEEN ? AND ?
     ORDER BY de.fecha ASC`,
    [desdeISO, hastaISO],
  )
  const mapa = new Map()
  for (const r of rows) {
    const f = DiaExcepcional.formatearFila(r)
    mapa.set(f.fecha, f)
  }
  return mapa
}

DiaExcepcional.listarRecientes = async (limit = 12) => {
  const limiteSeguro = Math.min(Math.max(Number(limit) || 12, 1), 50)
  const [rows] = await db.query(
    `${BASE_SELECT}
     ORDER BY de.fecha DESC, de.id_dia_excepcional DESC
     LIMIT ?`,
    [limiteSeguro],
  )
  return rows.map(DiaExcepcional.formatearFila)
}

DiaExcepcional.activar = async ({
  fecha,
  tipo,
  motivo,
  codigoAcceso = null,
  idUsuarioAutoriza,
}) => {
  const codigoFinal = tipo === 'Virtual' && codigoAcceso ? String(codigoAcceso).trim().toUpperCase() : null
  await db.query(
    `INSERT INTO t_dia_excepcional
       (fecha, tipo, motivo, codigo_acceso, estado, id_usuario_autoriza, fecha_autorizacion, id_usuario_cierre, fecha_cierre)
     VALUES (?, ?, ?, ?, 'Activa', ?, NOW(), NULL, NULL)
     ON DUPLICATE KEY UPDATE
       tipo = VALUES(tipo),
       motivo = VALUES(motivo),
       codigo_acceso = VALUES(codigo_acceso),
       estado = 'Activa',
       id_usuario_autoriza = VALUES(id_usuario_autoriza),
       fecha_autorizacion = NOW(),
       id_usuario_cierre = NULL,
       fecha_cierre = NULL`,
    [fecha, tipo, motivo, codigoFinal, idUsuarioAutoriza],
  )
  return DiaExcepcional.getByFecha(fecha)
}

DiaExcepcional.desactivar = async ({ fecha, idUsuarioCierre }) => {
  const [result] = await db.query(
    `UPDATE t_dia_excepcional
     SET estado = 'Desactivada',
         id_usuario_cierre = ?,
         fecha_cierre = NOW()
     WHERE fecha = ? AND estado = 'Activa'`,
    [idUsuarioCierre, fecha],
  )
  if (result.affectedRows === 0) return null
  return DiaExcepcional.getByFecha(fecha)
}

module.exports = DiaExcepcional
