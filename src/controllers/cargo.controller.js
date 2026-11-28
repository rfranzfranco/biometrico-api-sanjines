const Cargo = require('../models/Cargo')
const { AppError } = require('../middlewares/error.middleware')

const CargoController = {}

CargoController.getAll = async (req, res, next) => {
  try {
    const cargos = await Cargo.getAll()
    return res.status(200).json({ ok: true, data: cargos })
  } catch (err) {
    return next(err)
  }
}

CargoController.getById = async (req, res, next) => {
  try {
    const id = Number(req.params.id)
    if (!Number.isInteger(id) || id <= 0) {
      throw new AppError('El identificador de cargo debe ser un entero positivo.', 400)
    }

    const cargo = await Cargo.getById(id)
    if (!cargo) {
      throw new AppError('Cargo institucional no encontrado.', 404)
    }

    return res.status(200).json({ ok: true, data: cargo })
  } catch (err) {
    return next(err)
  }
}

module.exports = CargoController
