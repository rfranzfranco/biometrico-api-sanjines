const express = require('express')
const router = express.Router()
const CargoController = require('../controllers/cargo.controller')
const { verificarToken } = require('../middlewares/auth.middleware')

router.get('/', verificarToken, CargoController.getAll)
router.get('/:id', verificarToken, CargoController.getById)

module.exports = router
