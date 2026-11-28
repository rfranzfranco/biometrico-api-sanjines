const db = require('../config/db')

const Turno = {}

Turno.getAll = async () => {
  const [rows] = await db.query(
    'SELECT id_turno, nombre_turno, tolerancia_minutos FROM t_turno ORDER BY id_turno ASC',
  )
  return rows.map((row) => ({
    id_turno: Number(row.id_turno),
    nombre_turno: row.nombre_turno,
    tolerancia_minutos: Number(row.tolerancia_minutos),
  }))
}

Turno.getById = async (idTurno) => {
  const [rows] = await db.query(
    'SELECT id_turno, nombre_turno, tolerancia_minutos FROM t_turno WHERE id_turno = ? LIMIT 1',
    [idTurno],
  )
  if (!rows[0]) return null
  return {
    id_turno: Number(rows[0].id_turno),
    nombre_turno: rows[0].nombre_turno,
    tolerancia_minutos: Number(rows[0].tolerancia_minutos),
  }
}

Turno.update = async (idTurno, { tolerancia_minutos, nombre_turno }) => {
  const campos = ['tolerancia_minutos = ?']
  const params = [tolerancia_minutos]

  if (nombre_turno !== undefined) {
    campos.push('nombre_turno = ?')
    params.push(nombre_turno)
  }

  params.push(idTurno)
  const [result] = await db.query(
    `UPDATE t_turno SET ${campos.join(', ')} WHERE id_turno = ?`,
    params,
  )
  if (result.affectedRows === 0) return null
  return Turno.getById(idTurno)
}

module.exports = Turno
