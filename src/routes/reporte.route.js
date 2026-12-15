const express = require('express')
const router = express.Router()
const ReporteController = require('../controllers/reporte.controller')
const { verificarToken, requerirRoles } = require('../middlewares/auth.middleware')

router.get(
  '/planilla',
  verificarToken,
  requerirRoles('Administrador', 'Directora', 'Secretaria'),
  ReporteController.getPlanilla,
)

router.get(
  '/planilla/excel',
  verificarToken,
  requerirRoles('Administrador', 'Directora', 'Secretaria'),
  ReporteController.exportarPlanillaExcel,
)

router.get(
  '/planilla/pdf',
  verificarToken,
  requerirRoles('Administrador', 'Directora', 'Secretaria'),
  ReporteController.exportarPlanillaPdf,
)

router.get(
  '/extracto/:idPersonal',
  verificarToken,
  requerirRoles('Administrador', 'Directora', 'Secretaria', 'Docente'),
  ReporteController.getExtracto,
)

router.get(
  '/semanal',
  verificarToken,
  requerirRoles('Administrador', 'Directora', 'Secretaria', 'Docente'),
  ReporteController.getSemanal,
)

module.exports = router
