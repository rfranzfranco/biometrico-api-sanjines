const express = require('express')
const router = express.Router()
const TipoJustificacionController = require('../controllers/tipoJustificacion.controller')
const { verificarToken } = require('../middlewares/auth.middleware')

router.get('/', verificarToken, TipoJustificacionController.getAll)

module.exports = router
