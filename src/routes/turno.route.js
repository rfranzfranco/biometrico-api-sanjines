const express = require('express')
const router = express.Router()
const TurnoController = require('../controllers/turno.controller')
const { verificarToken, requerirRoles } = require('../middlewares/auth.middleware')

router.get('/', verificarToken, TurnoController.getAll)
router.put('/:id', verificarToken, requerirRoles('Administrador'), TurnoController.update)

module.exports = router
