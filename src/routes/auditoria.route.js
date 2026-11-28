const express = require('express')
const router = express.Router()
const AuditoriaController = require('../controllers/auditoria.controller')
const { verificarToken, requerirRoles } = require('../middlewares/auth.middleware')

// Bitacora inmutable: solo lectura para Administrador y Directora
router.get(
  '/',
  verificarToken,
  requerirRoles('Administrador', 'Directora'),
  AuditoriaController.getAll,
)
router.get(
  '/resumen',
  verificarToken,
  requerirRoles('Administrador', 'Directora'),
  AuditoriaController.getResumen,
)

module.exports = router
