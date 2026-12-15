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

router.post(
  '/contingencia/generar',
  verificarToken,
  AsistenciaController.generarCodigoContingencia,
)

router.post(
  '/contingencia/solicitar',
  verificarToken,
  requerirRoles('Administrador', 'Secretaria', 'Directora'),
  AsistenciaController.solicitarCodigoContingenciaPorCorreo,
)

router.post(
  '/contingencia/marcar',
  verificarToken,
  requerirRoles('Administrador', 'Secretaria', 'Directora'),
  AsistenciaController.marcarPorContingencia,
)

router.get('/dias-excepcionales', verificarToken, AsistenciaController.getDiasExcepcionales)

router.post(
  '/dias-excepcionales/activar',
  verificarToken,
  requerirRoles('Directora', 'Administrador'),
  AsistenciaController.activarDiaExcepcional,
)

router.post(
  '/dias-excepcionales/desactivar',
  verificarToken,
  requerirRoles('Directora', 'Administrador'),
  AsistenciaController.desactivarDiaExcepcional,
)

router.post('/virtual/marcar', verificarToken, AsistenciaController.marcarVirtual)

module.exports = router
