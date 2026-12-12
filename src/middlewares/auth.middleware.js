// Middleware de autenticación JWT Bearer, verificación de cuenta activa en MySQL y control RBAC.
const jwt = require('jsonwebtoken')
const db = require('../config/db')
const { AppError } = require('./error.middleware')

const RUTAS_EXENTAS_CAMBIO_CLAVE = new Set([
  '/api/auth/cambiar-password',
  '/api/auth/me',
  '/api/auth/logout',
])

async function verificarToken(req, res, next) {
  try {
    const authHeader = req.get('Authorization') || ''
    const [scheme, token] = authHeader.split(' ')

    if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) {
      throw new AppError('Autenticación requerida. Proporcione un token Bearer válido.', 401, {
        code: 'AUTH_REQUIRED',
      })
    }

    const secret = process.env.JWT_SECRET
    if (!secret) {
      throw new AppError('Configuración de seguridad JWT incompleta en el servidor.', 500)
    }

    let payload
    try {
      payload = jwt.verify(token, secret)
    } catch (err) {
      const msg =
        err.name === 'TokenExpiredError'
          ? 'Su sesión ha expirado. Vuelva a iniciar sesión.'
          : 'Token de autenticación inválido.'
      throw new AppError(msg, 401, { code: 'INVALID_TOKEN', cause: err })
    }

    // Verificar estado vigente de la cuenta en MySQL (impide uso de tokens tras suspension)
    const [rows] = await db.query(
      `SELECT u.id_usuario, u.id_personal, u.id_rol, u.nombre_usuario, u.estado,
              u.debe_cambiar_contrasena, r.nombre_rol
       FROM t_usuario u
       INNER JOIN t_rol r ON u.id_rol = r.id_rol
       WHERE u.id_usuario = ?
       LIMIT 1`,
      [payload.id_usuario],
    )

    if (rows.length === 0) {
      throw new AppError('La cuenta asociada a esta sesión ya no existe.', 401, {
        code: 'ACCOUNT_NOT_FOUND',
      })
    }

    const cuenta = rows[0]
    if (String(cuenta.estado || '').toLowerCase() !== 'activo') {
      throw new AppError(
        'Su cuenta institucional se encuentra suspendida o inactiva. Contacte al Administrador.',
        403,
        { code: 'ACCOUNT_INACTIVE' },
      )
    }

    const debeCambiarContrasena = Boolean(cuenta.debe_cambiar_contrasena)

    req.user = {
      id_usuario: cuenta.id_usuario,
      id_personal: cuenta.id_personal,
      id_rol: cuenta.id_rol,
      nombre_rol: cuenta.nombre_rol,
      nombre_usuario: cuenta.nombre_usuario,
      estado: cuenta.estado,
      debe_cambiar_contrasena: debeCambiarContrasena,
    }

    // Rutas mínimas permitidas mientras el usuario tiene cambio de clave temporal pendiente.
    const rutaLimpia = String(req.originalUrl || '').split('?')[0].replace(/\/+$/, '')
    if (debeCambiarContrasena && !RUTAS_EXENTAS_CAMBIO_CLAVE.has(rutaLimpia)) {
      throw new AppError(
        'Debe cambiar su contraseña temporal antes de continuar utilizando el sistema.',
        403,
        { code: 'PASSWORD_CHANGE_REQUIRED' },
      )
    }

    return next()
  } catch (err) {
    return next(err)
  }
}

function requerirRoles(...rolesPermitidos) {
  const permitidos = rolesPermitidos.map((r) => String(r).toLowerCase())

  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError('Autenticación requerida.', 401, { code: 'AUTH_REQUIRED' }))
    }

    const rolActual = String(req.user.nombre_rol || '').toLowerCase()
    if (!permitidos.includes(rolActual)) {
      return next(
        new AppError(
          `Acceso denegado. El rol "${req.user.nombre_rol}" no tiene autorización para esta operación.`,
          403,
          { code: 'FORBIDDEN_ROLE' },
        ),
      )
    }

    return next()
  }
}

module.exports = {
  verificarToken,
  requerirRoles,
}
