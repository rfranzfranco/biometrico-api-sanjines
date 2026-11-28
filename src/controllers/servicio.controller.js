const ServicioEducativo = require('../models/ServicioEducativo')

const ServicioController = {}

ServicioController.getAll = async (req, res, next) => {
  try {
    const servicios = await ServicioEducativo.getAll()
    return res.status(200).json({ ok: true, data: servicios })
  } catch (err) {
    return next(err)
  }
}

module.exports = ServicioController
