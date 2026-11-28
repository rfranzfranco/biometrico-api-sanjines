const express = require('express')
const router = express.Router()
const UsuarioController = require('../controllers/usuario.controller')
const { verificarToken, requerirRoles } = require('../middlewares/auth.middleware')

// Segun matriz RBAC: Directora tiene acceso solo lectura; Administrador tiene control total
router.get(
  '/',
  verificarToken,
  requerirRoles('Administrador', 'Directora'),
  UsuarioController.getAll,
)
router.get(
  '/:id',
  verificarToken,
  requerirRoles('Administrador', 'Directora'),
  UsuarioController.getById,
)
router.post('/', verificarToken, requerirRoles('Administrador'), UsuarioController.create)
router.put('/:id', verificarToken, requerirRoles('Administrador'), UsuarioController.update)
router.patch(
  '/:id/estado',
  verificarToken,
  requerirRoles('Administrador'),
  UsuarioController.updateEstado,
)
router.patch(
  '/:id/password',
  verificarToken,
  requerirRoles('Administrador'),
  UsuarioController.resetPassword,
)
router.delete('/:id', verificarToken, requerirRoles('Administrador'), UsuarioController.remove)

module.exports = router
