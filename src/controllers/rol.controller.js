const Rol = require('../models/Rol')

const RolController = {}

RolController.getAll = async (req, res, next) => {
  try {
    const roles = await Rol.getAll()
    return res.status(200).json({ ok: true, data: roles })
  } catch (err) {
    return next(err)
  }
}

module.exports = RolController
