// Gestión segura de adjuntos de justificaciones: límite de tamaño configurable, MIME y firma binaria.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const multer = require('multer')
const { AppError } = require('./error.middleware')

const UPLOAD_DIR = path.resolve(__dirname, '../../uploads/justificaciones')
fs.mkdirSync(UPLOAD_DIR, { recursive: true })

const MIME_A_EXTENSION = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
}

const EXTENSION_A_MIME = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
}

const storage = multer.diskStorage({
  destination(_req, _file, cb) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true })
    cb(null, UPLOAD_DIR)
  },
  filename(_req, file, cb) {
    const ext = MIME_A_EXTENSION[file.mimetype]
    if (!ext) {
      return cb(new AppError('Solo se permiten archivos PDF, JPG, PNG o WEBP.', 400))
    }
    return cb(null, `${crypto.randomUUID()}${ext}`)
  },
})

function fileFilter(_req, file, cb) {
  if (!MIME_A_EXTENSION[file.mimetype]) {
    return cb(
      new AppError(
        'Formato de archivo no permitido. Adjunte un comprobante PDF, JPG, PNG o WEBP.',
        400,
      ),
    )
  }
  return cb(null, true)
}

const rawMaxMb = Number(process.env.MAX_UPLOAD_MB)
const MAX_UPLOAD_MB =
  Number.isFinite(rawMaxMb) && rawMaxMb >= 1 && rawMaxMb <= 20 ? rawMaxMb : 5
const MAX_FILE_SIZE_BYTES = Math.round(MAX_UPLOAD_MB * 1024 * 1024)

const uploadJustificacion = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 1,
  },
})

function subirArchivoJustificacion(req, res, next) {
  uploadJustificacion.single('archivo')(req, res, (err) => {
    if (!err) return next()
    if (err.name === 'MulterError') {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(
          new AppError(
            `El archivo adjunto excede el tamaño máximo permitido de ${MAX_UPLOAD_MB} MB.`,
            413,
            { code: 'FILE_TOO_LARGE', cause: err },
          ),
        )
      }
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        return next(
          new AppError(
            'Solo se permite adjuntar un único archivo de respaldo por solicitud.',
            400,
            { code: 'INVALID_UPLOAD', cause: err },
          ),
        )
      }
      return next(
        new AppError('Error al procesar el archivo adjunto.', 400, {
          code: 'UPLOAD_ERROR',
          cause: err,
        }),
      )
    }
    return next(err)
  })
}

/**
 * Valida la firma binaria real (magic bytes) del archivo subido para impedir
 * archivos falsificados con extension o cabecera Content-Type alterada.
 */
function verificarFirmaBinaria(filePath, mimetype) {
  const fd = fs.openSync(filePath, 'r')
  try {
    const buf = Buffer.alloc(12)
    const bytesRead = fs.readSync(fd, buf, 0, 12, 0)
    if (bytesRead < 4) return false

    if (mimetype === 'application/pdf') {
      return buf.subarray(0, 5).toString('ascii') === '%PDF-'
    }
    if (mimetype === 'image/jpeg') {
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
    }
    if (mimetype === 'image/png') {
      return (
        bytesRead >= 8 &&
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47 &&
        buf[4] === 0x0d &&
        buf[5] === 0x0a &&
        buf[6] === 0x1a &&
        buf[7] === 0x0a
      )
    }
    if (mimetype === 'image/webp') {
      return (
        bytesRead >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      )
    }
    return false
  } finally {
    fs.closeSync(fd)
  }
}

function eliminarArchivoSeguro(filePath) {
  if (!filePath) return
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath)
    }
  } catch {
    // Ignorar error de limpieza secundaria
  }
}

function resolverRutaAdjunto(nombreArchivo) {
  if (!nombreArchivo) return null
  const base = path.basename(String(nombreArchivo))
  if (!base || base !== String(nombreArchivo)) return null
  const rutaCompleta = path.resolve(UPLOAD_DIR, base)
  if (!rutaCompleta.startsWith(UPLOAD_DIR + path.sep)) return null
  return rutaCompleta
}

module.exports = {
  UPLOAD_DIR,
  MAX_UPLOAD_MB,
  MAX_FILE_SIZE_BYTES,
  EXTENSION_A_MIME,
  uploadJustificacion,
  subirArchivoJustificacion,
  verificarFirmaBinaria,
  eliminarArchivoSeguro,
  resolverRutaAdjunto,
}
