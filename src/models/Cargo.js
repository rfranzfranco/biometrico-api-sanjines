const db = require('../config/db')

const Cargo = {}

Cargo.getAll = async () => {
  const [rows] = await db.query(
    'SELECT id_cargo, codigo_cargo, nombre_cargo, tipo_personal FROM t_cargo ORDER BY id_cargo ASC',
  )
  return rows
}

Cargo.getById = async (idCargo) => {
  const [rows] = await db.query(
    'SELECT id_cargo, codigo_cargo, nombre_cargo, tipo_personal FROM t_cargo WHERE id_cargo = ? LIMIT 1',
    [idCargo],
  )
  return rows[0] || null
}

module.exports = Cargo
