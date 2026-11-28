const db = require('../config/db')

const ServicioEducativo = {}

ServicioEducativo.getAll = async () => {
  const [rows] = await db.query(
    'SELECT codigo_servicio, nivel, descripcion FROM t_servicio_educativo ORDER BY codigo_servicio ASC',
  )
  return rows
}

module.exports = ServicioEducativo
