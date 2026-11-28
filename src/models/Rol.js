const db = require('../config/db')

const Rol = {}

Rol.getAll = async () => {
  const [rows] = await db.query(
    'SELECT id_rol, nombre_rol, descripcion FROM t_rol ORDER BY id_rol ASC',
  )
  return rows
}

module.exports = Rol
