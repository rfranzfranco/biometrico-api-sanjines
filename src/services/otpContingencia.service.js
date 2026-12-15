// Almacén temporal en memoria para códigos OTP de contingencia biométrica (SHA-256, 3 min, 1 solo uso).
const crypto = require('node:crypto')
const { AppError } = require('../middlewares/error.middleware')

const TTL_MS = 3 * 60 * 1000
const COOLDOWN_MS = 30 * 1000
const MAX_INTENTOS_FALLIDOS = 5
const VENTANA_RATE_LIMIT_MS = 60 * 1000

const codigosPorPersonal = new Map()
const intentosPorClave = new Map()

function hashearCodigo(codigo) {
  return crypto.createHash('sha256').update(String(codigo)).digest()
}

function purgarExpirados(ahora = Date.now()) {
  for (const [idPersonal, registro] of codigosPorPersonal.entries()) {
    if (registro.expiraEnMs <= ahora) {
      codigosPorPersonal.delete(idPersonal)
    }
  }
}

function registrarIntentoFallido(clave, ahora = Date.now()) {
  const prev = (intentosPorClave.get(clave) || []).filter(
    (ts) => ahora - ts < VENTANA_RATE_LIMIT_MS,
  )
  prev.push(ahora)
  intentosPorClave.set(clave, prev)
}

function verificarRateLimit(clave, ahora = Date.now()) {
  const recientes = (intentosPorClave.get(clave) || []).filter(
    (ts) => ahora - ts < VENTANA_RATE_LIMIT_MS,
  )
  if (recientes.length === 0) {
    intentosPorClave.delete(clave)
    return
  }
  intentosPorClave.set(clave, recientes)
  if (recientes.length >= MAX_INTENTOS_FALLIDOS) {
    throw new AppError(
      'Demasiados intentos con códigos inválidos. Espere 1 minuto antes de volver a intentar.',
      429,
      { code: 'OTP_RATE_LIMITED' },
    )
  }
}

function generarCodigo({ id_personal, id_usuario, correo, nombre }) {
  const idPersonal = Number(id_personal)
  const ahora = Date.now()
  purgarExpirados(ahora)

  const existente = codigosPorPersonal.get(idPersonal)
  if (existente && ahora - existente.emitidoEnMs < COOLDOWN_MS) {
    const restantes = Math.ceil((COOLDOWN_MS - (ahora - existente.emitidoEnMs)) / 1000)
    throw new AppError(
      `Ya generaste un código recientemente. Espera ${restantes} segundo(s) para solicitar uno nuevo.`,
      429,
      { code: 'OTP_COOLDOWN', retryAfter: restantes },
    )
  }

  let codigo = ''
  let hashBuffer = null
  let colision = true

  while (colision) {
    codigo = String(crypto.randomInt(100000, 1000000))
    hashBuffer = hashearCodigo(codigo)
    colision = false
    for (const [otroId, reg] of codigosPorPersonal.entries()) {
      if (otroId !== idPersonal && crypto.timingSafeEqual(reg.hashBuffer, hashBuffer)) {
        colision = true
        break
      }
    }
  }

  const expiraEnMs = ahora + TTL_MS
  codigosPorPersonal.set(idPersonal, {
    hashBuffer,
    id_personal: idPersonal,
    id_usuario: Number(id_usuario) || null,
    correo: String(correo || '').trim().toLowerCase(),
    nombre: String(nombre || '').trim(),
    emitidoEnMs: ahora,
    expiraEnMs,
  })

  return {
    codigo,
    expiraEnMs,
    expiraEnISO: new Date(expiraEnMs).toISOString(),
    vigenciaSegundos: Math.floor(TTL_MS / 1000),
  }
}

function validarCodigo(codigoRaw, claveRateLimit = 'global') {
  const ahora = Date.now()
  const clave = String(claveRateLimit || 'global')
  verificarRateLimit(clave, ahora)

  const limpio = String(codigoRaw ?? '').replace(/\s+/g, '').trim()
  if (!/^\d{6}$/.test(limpio)) {
    registrarIntentoFallido(clave, ahora)
    throw new AppError('Ingrese un código de contingencia válido de 6 dígitos numéricos.', 400, {
      code: 'OTP_FORMAT_INVALID',
    })
  }

  purgarExpirados(ahora)
  const candidatoHash = hashearCodigo(limpio)
  let encontrado = null

  for (const registro of codigosPorPersonal.values()) {
    if (crypto.timingSafeEqual(registro.hashBuffer, candidatoHash)) {
      encontrado = registro
    }
  }

  if (!encontrado) {
    registrarIntentoFallido(clave, ahora)
    throw new AppError(
      'Código de contingencia inválido o expirado. Solicite un nuevo código al funcionario.',
      400,
      { code: 'OTP_INVALID_OR_EXPIRED' },
    )
  }

  intentosPorClave.delete(clave)
  return {
    id_personal: encontrado.id_personal,
    id_usuario: encontrado.id_usuario,
    correo: encontrado.correo,
    nombre: encontrado.nombre,
    expiraEnMs: encontrado.expiraEnMs,
  }
}

function consumirCodigo(idPersonal) {
  codigosPorPersonal.delete(Number(idPersonal))
}

function limpiarTodo() {
  codigosPorPersonal.clear()
  intentosPorClave.clear()
}

module.exports = {
  TTL_MS,
  COOLDOWN_MS,
  generarCodigo,
  validarCodigo,
  consumirCodigo,
  limpiarTodo,
}
