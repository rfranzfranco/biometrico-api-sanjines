const express = require('express')
const router = express.Router()
const HorarioController = require('../controllers/horario.controller')
const { verificarToken, requerirRoles } = require('../middlewares/auth.middleware')

router.get(
  '/nomina',
  verificarToken,
  requerirRoles('Administrador', 'Directora', 'Secretaria'),
  HorarioController.getNomina,
)

router.get(
  '/personal/:id',
  verificarToken,
  requerirRoles('Administrador', 'Directora', 'Secretaria', 'Docente'),
  HorarioController.getPorPersonal,
)

router.put(
  '/personal/:id',
  verificarToken,
  requerirRoles('Administrador', 'Secretaria'),
  HorarioController.guardarPersonal,
)

router.post(
  '/masivo',
  verificarToken,
  requerirRoles('Administrador', 'Secretaria'),
  HorarioController.asignarMasivo,
)

module.exports = router
