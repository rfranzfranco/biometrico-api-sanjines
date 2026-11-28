const express = require('express')
const router = express.Router()
const RolController = require('../controllers/rol.controller')
const { verificarToken, requerirRoles } = require('../middlewares/auth.middleware')

router.get('/', verificarToken, requerirRoles('Administrador', 'Directora'), RolController.getAll)

module.exports = router
