const crypto = require('node:crypto')

const MAYUS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const MINUS = 'abcdefghijkmnopqrstuvwxyz'
const DIGITOS = '23456789'
const ALFABETO = MAYUS + MINUS + DIGITOS

/**
 * Genera una contraseña temporal legible y criptográficamente aleatoria (crypto.randomInt).
 * Garantiza al menos una mayúscula, una minúscula y un dígito sin caracteres ambiguos (0/O, 1/l/I).
 */
function generarClaveTemporal(longitud = 10) {
  const largo = Math.max(8, Number(longitud) || 10)
  const chars = [
    MAYUS[crypto.randomInt(MAYUS.length)],
    MINUS[crypto.randomInt(MINUS.length)],
    DIGITOS[crypto.randomInt(DIGITOS.length)],
  ]

  while (chars.length < largo) {
    chars.push(ALFABETO[crypto.randomInt(ALFABETO.length)])
  }

  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }

  return chars.join('')
}

/**
 * Valida la política institucional para contraseñas definitivas:
 * mínimo 8 caracteres, al menos una mayúscula, una minúscula y un dígito.
 */
function validarPoliticaContrasena(clave) {
  const valor = String(clave || '')
  if (valor.length < 8) {
    return {
      valida: false,
      error: 'La nueva contraseña debe tener al menos 8 caracteres.',
    }
  }
  if (!/[A-Z]/.test(valor) || !/[a-z]/.test(valor) || !/\d/.test(valor)) {
    return {
      valida: false,
      error: 'La nueva contraseña debe incluir al menos una letra mayúscula, una minúscula y un número.',
    }
  }
  return { valida: true, error: null }
}

module.exports = {
  generarClaveTemporal,
  validarPoliticaContrasena,
}
