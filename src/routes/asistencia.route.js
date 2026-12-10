const express = require('express')
const router = express.Router()
const AsistenciaController = require('../controllers/asistencia.controller')
const { verificarToken, requerirRoles } = require('../middlewares/auth.middleware')

router.get('/', verificarToken, AsistenciaController.getAll)
router.get('/consolidadas', verificarToken, AsistenciaController.getConsolidadas)
router.get('/metricas', verificarToken, AsistenciaController.getMetricas)
router.get('/resumen-inicio', verificarToken, AsistenciaController.getResumenInicio)

router.post(
  '/marcar',
  verificarToken,
  requerirRoles('Administrador', 'Secretaria', 'Directora'),
  AsistenciaController.marcar,
)

module.exports = router
