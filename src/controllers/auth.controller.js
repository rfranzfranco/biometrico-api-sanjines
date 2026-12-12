// Controlador de sesión JWT: inicio/cierre de sesión, perfil activo y cambio definitivo de contraseña.
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const Auth = require('../models/Auth')
const Auditoria = require('../models/Auditoria')
const { validarPoliticaContrasena } = require('../utils/passwordUtils')
const { AppError } = require('../middlewares/error.middleware')

const AuthController = {}

function firmarToken(usuario) {
  return jwt.sign(
    {
      id_usuario: usuario.id_usuario,
      id_personal: usuario.id_personal,
      id_rol: usuario.id_rol,
      nombre_rol: usuario.rol.nombre_rol,
      nombre_usuario: usuario.nombre_usuario,
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '30m' },
  )
}

async function validarContrasena(passwordPlano, row) {
  const hash = String(row.contrasena || '')
  if (!hash.startsWith('$2a$') && !hash.startsWith('$2b$') && !hash.startsWith('$2y$')) {
    return false
  }
  return bcrypt.compare(passwordPlano, hash)
}

AuthController.login = async (req, res, next) => {
  try {
    const username = String(
      req.body?.email || req.body?.correo || req.body?.username || req.body?.nombre_usuario || '',
    )
      .trim()
      .toLowerCase()
    const password = String(req.body?.password || req.body?.contrasena || req.body?.clave || '').trim()

    if (!username || !password) {
      throw new AppError('Ingrese su correo electrónico y contraseña.', 400, {
        code: 'MISSING_CREDENTIALS',
      })
    }

    // Respuesta 401 genérica en usuario o clave inválida para evitar enumeración de cuentas.
    const row = await Auth.buscarPorUsername(username)
    if (!row) {
      throw new AppError('Correo electrónico o contraseña incorrectos.', 401, {
        code: 'INVALID_CREDENTIALS',
      })
    }

    const valida = await validarContrasena(password, row)
    if (!valida) {
      throw new AppError('Correo electrónico o contraseña incorrectos.', 401, {
        code: 'INVALID_CREDENTIALS',
      })
    }

    const ipOrigen = Auditoria.obtenerIpCliente(req)

    if (String(row.estado || '').toLowerCase() !== 'activo') {
      await Auditoria.registrarEvento({
        id_usuario: row.id_usuario,
        modulo: 'Autenticación',
        accion: 'LOGIN_BLOQUEADO',
        descripcion: `Intento de acceso rechazado para la cuenta '${row.nombre_usuario}' (estado: ${row.estado}).`,
        ip_origen: ipOrigen,
        nivel_severidad: 'Advertencia',
      })
      throw new AppError(
        'Su cuenta institucional se encuentra suspendida o inactiva. Contacte al Administrador.',
        403,
        { code: 'ACCOUNT_INACTIVE' },
      )
    }

    await Auth.actualizarUltimoAcceso(row.id_usuario)
    await Auditoria.registrarEvento({
      id_usuario: row.id_usuario,
      modulo: 'Autenticación',
      accion: 'LOGIN',
      descripcion: `Inicio de sesión exitoso del usuario '${row.nombre_usuario}' (${row.nombre_rol}).`,
      ip_origen: ipOrigen,
      nivel_severidad: 'Info',
    })

    const actualizado = await Auth.buscarPorIdUsuario(row.id_usuario)
    const usuario = Auth.formatearUsuarioRespuesta(actualizado)
    const token = firmarToken(usuario)

    return res.status(200).json({
      ok: true,
      token,
      usuario,
    })
  } catch (err) {
    return next(err)
  }
}

AuthController.me = async (req, res, next) => {
  try {
    const row = await Auth.buscarPorIdUsuario(req.user.id_usuario)
    if (!row) {
      throw new AppError('No se encontró la cuenta del usuario autenticado.', 404)
    }

    return res.status(200).json({
      ok: true,
      usuario: Auth.formatearUsuarioRespuesta(row),
    })
  } catch (err) {
    return next(err)
  }
}

AuthController.logout = async (req, res, next) => {
  try {
    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Autenticación',
      accion: 'LOGOUT',
      descripcion: `Cierre de sesión del usuario '${req.user.nombre_usuario}' (${req.user.nombre_rol}).`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: 'Info',
    })

    // Limpia cookies y almacenamiento del cliente al cerrar sesión en terminales compartidas.
    res.setHeader('Clear-Site-Data', '"cookies", "storage", "cache"')
    return res.status(200).json({
      ok: true,
      message: 'Sesión cerrada correctamente.',
    })
  } catch (err) {
    return next(err)
  }
}

AuthController.actualizarPerfil = async (req, res, next) => {
  try {
    const celular = String(req.body?.celular ?? '').trim()
    if (celular.length > 15) {
      throw new AppError('El número de celular no puede superar los 15 caracteres.', 400)
    }

    await Auth.actualizarCelularPersonal(req.user.id_personal, celular)
    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Perfil de Seguridad',
      accion: 'UPDATE',
      descripcion: `Actualización de teléfono de contacto del usuario '${req.user.nombre_usuario}' a '${celular || 'sin dato'}'.`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: 'Info',
    })

    const row = await Auth.buscarPorIdUsuario(req.user.id_usuario)
    return res.status(200).json({
      ok: true,
      message: 'Perfil actualizado correctamente.',
      usuario: Auth.formatearUsuarioRespuesta(row),
    })
  } catch (err) {
    return next(err)
  }
}

AuthController.cambiarPassword = async (req, res, next) => {
  try {
    const claveActual = String(req.body?.clave_actual || '').trim()
    const claveNueva = String(req.body?.clave_nueva || '').trim()

    if (!claveActual || !claveNueva) {
      throw new AppError('Ingrese su contraseña actual y la nueva contraseña.', 400)
    }

    const row = await Auth.buscarPorIdUsuario(req.user.id_usuario)
    if (!row) {
      throw new AppError('No se encontró la cuenta del usuario autenticado.', 404)
    }

    const actualValida = await validarContrasena(claveActual, row)
    if (!actualValida) {
      throw new AppError('La contraseña actual es incorrecta.', 401, {
        code: 'INVALID_CURRENT_PASSWORD',
      })
    }

    const politica = validarPoliticaContrasena(claveNueva)
    if (!politica.valida) {
      throw new AppError(politica.error, 400, { code: 'WEAK_PASSWORD' })
    }

    const esMismaClave = await validarContrasena(claveNueva, row)
    if (esMismaClave) {
      throw new AppError('La nueva contraseña debe ser distinta a la contraseña actual.', 400, {
        code: 'PASSWORD_REUSE_FORBIDDEN',
      })
    }

    const nuevoHash = await bcrypt.hash(claveNueva, 10)
    await Auth.actualizarContrasenaDefinitiva(row.id_usuario, nuevoHash)

    await Auditoria.registrarEvento({
      id_usuario: row.id_usuario,
      modulo: 'Autenticación',
      accion: 'PASSWORD_CHANGE',
      descripcion: `Cambio de contraseña completado para la cuenta '${row.nombre_usuario}'.`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: 'Info',
    })

    const actualizado = await Auth.buscarPorIdUsuario(row.id_usuario)
    const usuario = Auth.formatearUsuarioRespuesta(actualizado)
    const token = firmarToken(usuario)

    return res.status(200).json({
      ok: true,
      message: 'Contraseña actualizada correctamente.',
      token,
      usuario,
    })
  } catch (err) {
    return next(err)
  }
}

module.exports = AuthController
