const express = require('express')
const router = express.Router()
const JustificacionController = require('../controllers/justificacion.controller')
const { verificarToken, requerirRoles } = require('../middlewares/auth.middleware')
const { uploadJustificacion } = require('../middlewares/upload.middleware')

router.get('/', verificarToken, JustificacionController.getAll)
router.get('/:id', verificarToken, JustificacionController.getById)
router.get('/:id/adjunto', verificarToken, JustificacionController.descargarAdjunto)

router.post(
  '/',
  verificarToken,
  requerirRoles('Administrador', 'Secretaria', 'Directora', 'Docente'),
  uploadJustificacion.single('archivo'),
  JustificacionController.create,
)

router.patch(
  '/:id/dictamen',
  verificarToken,
  requerirRoles('Directora'),
  JustificacionController.dictaminar,
)

router.patch(
  '/:id/cancelar',
  verificarToken,
  requerirRoles('Administrador', 'Secretaria', 'Directora', 'Docente'),
  JustificacionController.cancelar,
)

router.post(
  '/sincronizar',
  verificarToken,
  requerirRoles('Administrador', 'Directora', 'Secretaria'),
  JustificacionController.sincronizar,
)

module.exports = router
