const express = require('express')
const router = express.Router()
const PersonalController = require('../controllers/personal.controller')
const HuellaController = require('../controllers/huella.controller')
const huellaRoutes = require('./huella.route')
const { verificarToken, requerirRoles } = require('../middlewares/auth.middleware')

router.get(
  '/',
  verificarToken,
  requerirRoles('Administrador', 'Directora', 'Secretaria'),
  PersonalController.getAll,
)
// Endpoint protegido para cotejo biométrico 1:N (anti-duplicidad al enrolar y verificación en Kiosco)
router.get(
  '/huellas/cotejo',
  verificarToken,
  requerirRoles('Administrador', 'Secretaria', 'Directora'),
  HuellaController.listarPlantillasParaCotejo,
)
router.get('/:id', verificarToken, PersonalController.getById)
router.post(
  '/',
  verificarToken,
  requerirRoles('Administrador', 'Secretaria'),
  PersonalController.create,
)
router.put(
  '/:id',
  verificarToken,
  requerirRoles('Administrador', 'Secretaria'),
  PersonalController.update,
)
router.patch(
  '/:id/estado',
  verificarToken,
  requerirRoles('Administrador', 'Secretaria'),
  PersonalController.updateEstado,
)
router.delete(
  '/:id',
  verificarToken,
  requerirRoles('Administrador', 'Secretaria'),
  PersonalController.remove,
)

// Subrecurso de enrolamiento biometrico por funcionario (/api/personal/:id/huellas)
router.use('/:id/huellas', huellaRoutes)

module.exports = router
