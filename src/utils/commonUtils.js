// Utilidades compartidas de validación de identificadores, zona horaria Bolivia y formato de hora/iniciales.
const { AppError } = require('../middlewares/error.middleware')

const REGEX_FECHA_ISO = /^(\d{4})-(\d{2})-(\d{2})$/

function parsePositiveInt(val) {
  const n = Number(val)
  return Number.isInteger(n) && n > 0 ? n : null
}

function obtenerFechaHoyBolivia() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/La_Paz',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

function validarFechaISO(fechaStr, campo = 'fecha') {
  const m = REGEX_FECHA_ISO.exec(String(fechaStr || '').trim())
  if (!m) {
    throw new AppError(`Formato inválido en "${campo}". Use YYYY-MM-DD (ej. 2026-03-02).`, 400)
  }
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  const probe = new Date(Date.UTC(year, month - 1, day, 12, 0, 0))
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    throw new AppError(`La fecha "${fechaStr}" no existe en el calendario.`, 400)
  }
  return `${m[1]}-${m[2]}-${m[3]}`
}

function formatearHoraCorta(valor, valorDefecto = '') {
  if (!valor) return valorDefecto
  const str = String(valor).trim()
  const partes = str.split(':')
  if (partes.length >= 2) {
    return `${partes[0].padStart(2, '0')}:${partes[1].padStart(2, '0')}`
  }
  return str
}

function obtenerIniciales(nombres, apellidoPaterno, valorDefecto = 'FS') {
  const n = String(nombres || '').trim().charAt(0).toUpperCase()
  const a = String(apellidoPaterno || '').trim().charAt(0).toUpperCase()
  return `${n}${a}` || valorDefecto
}

module.exports = {
  parsePositiveInt,
  obtenerFechaHoyBolivia,
  validarFechaISO,
  formatearHoraCorta,
  obtenerIniciales,
}
