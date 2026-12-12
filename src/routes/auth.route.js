const express = require('express')
const router = express.Router()
const AuthController = require('../controllers/auth.controller')
const { verificarToken } = require('../middlewares/auth.middleware')

router.post('/login', AuthController.login)
router.get('/me', verificarToken, AuthController.me)
router.post('/logout', verificarToken, AuthController.logout)
router.patch('/perfil', verificarToken, AuthController.actualizarPerfil)
router.post('/cambiar-password', verificarToken, AuthController.cambiarPassword)

module.exports = router
