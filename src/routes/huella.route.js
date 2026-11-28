const express = require('express')
const router = express.Router({ mergeParams: true })
const HuellaController = require('../controllers/huella.controller')
const { verificarToken, requerirRoles } = require('../middlewares/auth.middleware')

// Segun matriz RBAC del PRD, solo Administrador y Secretaria administran huellas
router.get(
  '/',
  verificarToken,
  requerirRoles('Administrador', 'Secretaria'),
  HuellaController.listarPorPersonal,
)
router.post(
  '/',
  verificarToken,
  requerirRoles('Administrador', 'Secretaria'),
  HuellaController.guardarHuella,
)
router.delete(
  '/:dedo',
  verificarToken,
  requerirRoles('Administrador', 'Secretaria'),
  HuellaController.eliminarHuella,
)

module.exports = router
