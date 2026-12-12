// Controlador de solo lectura para la bitácora inmutable de auditoría y sus conteos agregados.
const Auditoria = require('../models/Auditoria')

const AuditoriaController = {}

AuditoriaController.getAll = async (req, res, next) => {
  try {
    const {
      modulo = '',
      severidad = '',
      accion = '',
      q = '',
      desde = '',
      hasta = '',
      limit = 200,
    } = req.query

    const eventos = await Auditoria.getAll({
      modulo,
      severidad,
      accion,
      q,
      desde,
      hasta,
      limit,
    })

    return res.status(200).json({
      ok: true,
      total: eventos.length,
      data: eventos,
    })
  } catch (err) {
    return next(err)
  }
}

AuditoriaController.getResumen = async (req, res, next) => {
  try {
    const resumen = await Auditoria.getResumen()
    return res.status(200).json({
      ok: true,
      data: resumen,
    })
  } catch (err) {
    return next(err)
  }
}

module.exports = AuditoriaController
