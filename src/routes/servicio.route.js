const express = require('express')
const router = express.Router()
const ServicioController = require('../controllers/servicio.controller')
const { verificarToken } = require('../middlewares/auth.middleware')

router.get('/', verificarToken, ServicioController.getAll)

module.exports = router
