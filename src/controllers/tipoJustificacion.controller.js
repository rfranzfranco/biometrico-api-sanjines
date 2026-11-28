const TipoJustificacion = require('../models/TipoJustificacion')

const TipoJustificacionController = {}

TipoJustificacionController.getAll = async (req, res, next) => {
  try {
    const tipos = await TipoJustificacion.getAll()
    return res.status(200).json({ ok: true, data: tipos })
  } catch (err) {
    return next(err)
  }
}

module.exports = TipoJustificacionController
