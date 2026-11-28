const db = require('../config/db')

const TipoJustificacion = {}

function formatearFila(row) {
  if (!row) return null
  return {
    id_tipo_justificacion: Number(row.id_tipo_justificacion),
    id_tipo_licencia: Number(row.id_tipo_justificacion),
    codigo: row.codigo,
    nombre_tipo: row.nombre_tipo,
    nombre: row.nombre_tipo,
    descripcion: row.descripcion || '',
    dias_sugeridos: row.dias_sugeridos !== null ? Number(row.dias_sugeridos) : null,
    requiere_adjunto: Boolean(row.requiere_adjunto),
    tipo_documento_requerido: row.tipo_documento_requerido || '',
  }
}

TipoJustificacion.getAll = async () => {
  const [rows] = await db.query(
    `SELECT
       id_tipo_justificacion,
       codigo,
       nombre_tipo,
       descripcion,
       dias_sugeridos,
       requiere_adjunto,
       tipo_documento_requerido
     FROM t_tipo_justificacion
     ORDER BY id_tipo_justificacion ASC`,
  )
  return rows.map(formatearFila)
}

TipoJustificacion.getById = async (idTipo) => {
  const [rows] = await db.query(
    `SELECT
       id_tipo_justificacion,
       codigo,
       nombre_tipo,
       descripcion,
       dias_sugeridos,
       requiere_adjunto,
       tipo_documento_requerido
     FROM t_tipo_justificacion
     WHERE id_tipo_justificacion = ?
     LIMIT 1`,
    [idTipo],
  )
  return formatearFila(rows[0])
}

module.exports = TipoJustificacion
