// Clases y manejadores globales de errores HTTP (AppError, límites de subida Multer y errores MySQL).
class AppError extends Error {
  constructor(message, statusCode = 500, options = {}) {
    super(message, options.cause ? { cause: options.cause } : undefined)
    this.name = 'AppError'
    this.statusCode = statusCode
    this.code = options.code || null
  }
}

function notFoundHandler(req, res) {
  return res.status(404).json({
    ok: false,
    error: `Ruta no encontrada: ${req.method} ${req.originalUrl}`,
  })
}

function errorHandler(err, req, res, _next) {
  // Registrar detalle interno y cadena de causa en servidor sin filtrarlo al cliente
  if (process.env.NODE_ENV !== 'test') {
    console.error('[API Error]', {
      method: req.method,
      path: req.originalUrl,
      code: err.code || err.name,
      message: err.message,
      cause: err.cause ? err.cause.message : undefined,
    })
  }

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      ok: false,
      error: err.message,
      ...(err.code ? { code: err.code } : {}),
    })
  }

  // Errores de JSON malformado en el cuerpo de la peticion
  if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400)) {
    return res.status(400).json({
      ok: false,
      error: 'El cuerpo JSON enviado tiene un formato inválido.',
    })
  }

  // Errores de subida de archivos con Multer (manejo único centralizado)
  if (err.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') {
      const maxMb = Number(process.env.MAX_UPLOAD_MB) || 5
      return res.status(413).json({
        ok: false,
        code: 'FILE_TOO_LARGE',
        error: `El archivo adjunto excede el tamaño máximo permitido de ${maxMb} MB.`,
      })
    }
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_UPLOAD',
        error: 'Solo se permite adjuntar un único archivo de respaldo por solicitud.',
      })
    }
    return res.status(400).json({
      ok: false,
      code: 'UPLOAD_ERROR',
      error: 'Error al procesar el archivo adjunto.',
    })
  }

  // Mapeo de codigos frecuentes de MySQL 8
  if (err.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({
      ok: false,
      error: 'Ya existe un registro con los mismos datos únicos en la base de datos.',
    })
  }

  if (err.code === 'ER_NO_REFERENCED_ROW_2' || err.code === 'ER_BAD_NULL_ERROR') {
    return res.status(400).json({
      ok: false,
      error: 'Los datos enviados incumplen una referencia o campo obligatorio.',
    })
  }

  if (err.code === 'ER_ROW_IS_REFERENCED_2') {
    return res.status(409).json({
      ok: false,
      error: 'No se puede eliminar el registro porque tiene historial vinculado en el sistema.',
    })
  }

  if (err.code === 'ER_CHECK_CONSTRAINT_VIOLATED') {
    return res.status(400).json({
      ok: false,
      error: 'Uno de los valores enviados está fuera del rango o dominio permitido.',
    })
  }

  if (err.code === 'ECONNREFUSED' || err.code === 'ER_ACCESS_DENIED_ERROR' || err.code === 'ER_BAD_DB_ERROR') {
    return res.status(503).json({
      ok: false,
      error: 'Servicio de base de datos no disponible temporalmente.',
    })
  }

  return res.status(500).json({
    ok: false,
    error: 'Error interno del servidor.',
  })
}

module.exports = {
  AppError,
  notFoundHandler,
  errorHandler,
}
