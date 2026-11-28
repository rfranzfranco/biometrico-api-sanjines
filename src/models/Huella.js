const db = require('../config/db')

const Huella = {}

// Selecciona solo metadatos (nunca expone el binario plantilla_fmd en listados)
Huella.getByPersonal = async (idPersonal) => {
  const [rows] = await db.query(
    `SELECT
       id_huella,
       id_personal,
       numero_dedo,
       calidad_muestra,
       DATE_FORMAT(fecha_registro, '%Y-%m-%d %H:%i:%s') AS fecha_registro
     FROM t_huella_biometrica
     WHERE id_personal = ?
     ORDER BY numero_dedo ASC`,
    [idPersonal],
  )
  return rows.map((r) => ({
    id_huella: Number(r.id_huella),
    id_personal: Number(r.id_personal),
    numero_dedo: Number(r.numero_dedo),
    calidad_muestra: Number(r.calidad_muestra),
    fecha_registro: r.fecha_registro,
  }))
}

Huella.countByPersonal = async (idPersonal) => {
  const [[row]] = await db.query(
    'SELECT COUNT(*) AS total FROM t_huella_biometrica WHERE id_personal = ?',
    [idPersonal],
  )
  return Number(row?.total || 0)
}

Huella.findByPersonalAndDedo = async (idPersonal, numeroDedo) => {
  const [rows] = await db.query(
    `SELECT id_huella, id_personal, numero_dedo, calidad_muestra,
            DATE_FORMAT(fecha_registro, '%Y-%m-%d %H:%i:%s') AS fecha_registro
     FROM t_huella_biometrica
     WHERE id_personal = ? AND numero_dedo = ?
     LIMIT 1`,
    [idPersonal, numeroDedo],
  )
  return rows[0] || null
}

Huella.upsert = async ({ idPersonal, numeroDedo, plantillaBuffer, calidadMuestra = 100 }) => {
  const existente = await Huella.findByPersonalAndDedo(idPersonal, numeroDedo)

  if (existente) {
    await db.query(
      `UPDATE t_huella_biometrica
       SET plantilla_fmd = ?, calidad_muestra = ?, fecha_registro = NOW()
       WHERE id_personal = ? AND numero_dedo = ?`,
      [plantillaBuffer, calidadMuestra, idPersonal, numeroDedo],
    )
    const actualizada = await Huella.findByPersonalAndDedo(idPersonal, numeroDedo)
    const total = await Huella.countByPersonal(idPersonal)
    return { renovada: true, huella: actualizada, total }
  }

  await db.query(
    `INSERT INTO t_huella_biometrica (id_personal, numero_dedo, plantilla_fmd, calidad_muestra)
     VALUES (?, ?, ?, ?)`,
    [idPersonal, numeroDedo, plantillaBuffer, calidadMuestra],
  )
  const creada = await Huella.findByPersonalAndDedo(idPersonal, numeroDedo)
  const total = await Huella.countByPersonal(idPersonal)
  return { renovada: false, huella: creada, total }
}

Huella.removeByDedo = async (idPersonal, numeroDedo) => {
  const [result] = await db.query(
    'DELETE FROM t_huella_biometrica WHERE id_personal = ? AND numero_dedo = ?',
    [idPersonal, numeroDedo],
  )
  const total = await Huella.countByPersonal(idPersonal)
  return { deleted: result.affectedRows > 0, total }
}

module.exports = Huella
