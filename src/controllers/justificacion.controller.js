// Controlador de justificaciones y licencias: adjuntos verificados, dictamen exclusivo de Directora y sincronización laboral.
const fs = require('node:fs')
const path = require('node:path')
const Justificacion = require('../models/Justificacion')
const TipoJustificacion = require('../models/TipoJustificacion')
const Personal = require('../models/Personal')
const Auditoria = require('../models/Auditoria')
const { AppError } = require('../middlewares/error.middleware')
const {
  EXTENSION_A_MIME,
  verificarFirmaBinaria,
  eliminarArchivoSeguro,
  resolverRutaAdjunto,
} = require('../middlewares/upload.middleware')

const JustificacionController = {}

const REGEX_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/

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

function validarFechaISO(fechaStr, campo) {
  const m = REGEX_FECHA.exec(String(fechaStr || '').trim())
  if (!m) {
    throw new AppError(`Formato inválido en "${campo}". Use YYYY-MM-DD.`, 400)
  }
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const probe = new Date(Date.UTC(y, mo - 1, d, 12, 0, 0))
  if (
    probe.getUTCFullYear() !== y ||
    probe.getUTCMonth() !== mo - 1 ||
    probe.getUTCDate() !== d
  ) {
    throw new AppError(`La fecha "${fechaStr}" no existe en el calendario.`, 400)
  }
  return `${m[1]}-${m[2]}-${m[3]}`
}

function calcularDiasInclusivos(fechaInicio, fechaFin) {
  const [y1, m1, d1] = fechaInicio.split('-').map(Number)
  const [y2, m2, d2] = fechaFin.split('-').map(Number)
  const t1 = Date.UTC(y1, m1 - 1, d1)
  const t2 = Date.UTC(y2, m2 - 1, d2)
  return Math.floor((t2 - t1) / (1000 * 60 * 60 * 24)) + 1
}

JustificacionController.getAll = async (req, res, next) => {
  try {
    let idPersonal = null
    if (req.query.id_personal !== undefined && req.query.id_personal !== '') {
      idPersonal = parsePositiveInt(req.query.id_personal)
      if (!idPersonal) {
        throw new AppError('El parámetro id_personal debe ser un entero positivo.', 400)
      }
    }

    if (req.user.nombre_rol === 'Docente') {
      if (idPersonal && idPersonal !== Number(req.user.id_personal)) {
        throw new AppError(
          'No tiene permisos para consultar solicitudes de justificación de otro funcionario.',
          403,
        )
      }
      idPersonal = Number(req.user.id_personal)
    }

    let idTipo = null
    if (req.query.id_tipo !== undefined && req.query.id_tipo !== '' && req.query.id_tipo !== 'Todos') {
      idTipo = parsePositiveInt(req.query.id_tipo)
      if (!idTipo) {
        throw new AppError('El parámetro id_tipo debe ser un entero positivo.', 400)
      }
    }

    const data = await Justificacion.getAll({
      estado: String(req.query.estado || '').trim(),
      id_tipo: idTipo,
      id_personal: idPersonal,
      q: String(req.query.q || '').trim(),
    })

    return res.status(200).json({ ok: true, data })
  } catch (err) {
    return next(err)
  }
}

JustificacionController.getById = async (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id)
    if (!id) {
      throw new AppError('El identificador de justificación debe ser un entero positivo.', 400)
    }

    const item = await Justificacion.getById(id)
    if (!item) {
      throw new AppError('Solicitud de justificación no encontrada.', 404)
    }

    if (
      req.user.nombre_rol === 'Docente' &&
      Number(item.id_personal) !== Number(req.user.id_personal)
    ) {
      throw new AppError('No tiene permisos para ver esta solicitud de justificación.', 403)
    }

    return res.status(200).json({ ok: true, data: item })
  } catch (err) {
    return next(err)
  }
}

JustificacionController.descargarAdjunto = async (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id)
    if (!id) {
      throw new AppError('El identificador de justificación debe ser un entero positivo.', 400)
    }

    const item = await Justificacion.getById(id)
    if (!item) {
      throw new AppError('Solicitud de justificación no encontrada.', 404)
    }

    if (
      req.user.nombre_rol === 'Docente' &&
      Number(item.id_personal) !== Number(req.user.id_personal)
    ) {
      throw new AppError('No tiene permisos para descargar este comprobante adjunto.', 403)
    }

    if (!item.documento_adjunto) {
      throw new AppError('Esta solicitud no cuenta con documento adjunto registrado.', 404)
    }

    const rutaArchivo = resolverRutaAdjunto(item.documento_adjunto)
    if (!rutaArchivo || !fs.existsSync(rutaArchivo)) {
      throw new AppError('El archivo probatorio físico no fue encontrado en el servidor.', 404)
    }

    const ext = path.extname(rutaArchivo).toLowerCase()
    const contentType = EXTENSION_A_MIME[ext] || 'application/octet-stream'
    const disposicion = req.query.download === '1' ? 'attachment' : 'inline'

    res.setHeader('Content-Type', contentType)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader(
      'Content-Disposition',
      `${disposicion}; filename="justificacion_${item.id_justificacion}${ext}"`,
    )

    return res.sendFile(rutaArchivo)
  } catch (err) {
    return next(err)
  }
}

JustificacionController.create = async (req, res, next) => {
  const archivoSubido = req.file || null
  try {
    // 1. Verificar tamano no vacio y firma binaria (magic bytes) si se adjunto un archivo
    if (archivoSubido) {
      if (!archivoSubido.size || archivoSubido.size <= 0) {
        throw new AppError(
          'El archivo adjunto está vacío (0 bytes). Seleccione un comprobante válido.',
          400,
          { code: 'EMPTY_FILE' },
        )
      }
      const firmaValida = verificarFirmaBinaria(archivoSubido.path, archivoSubido.mimetype)
      if (!firmaValida) {
        throw new AppError(
          'El archivo adjunto no corresponde a un documento PDF o imagen válida.',
          400,
        )
      }
    }

    // 2. Resolver id_personal segun RBAC
    let idPersonal
    if (req.user.nombre_rol === 'Docente') {
      const solicitado = req.body?.id_personal ? parsePositiveInt(req.body.id_personal) : null
      if (solicitado && solicitado !== Number(req.user.id_personal)) {
        throw new AppError(
          'Un docente solo puede registrar solicitudes de justificación a su propio nombre.',
          403,
        )
      }
      idPersonal = Number(req.user.id_personal)
    } else {
      idPersonal = parsePositiveInt(req.body?.id_personal)
      if (!idPersonal) {
        throw new AppError('Debe indicar el identificador del funcionario solicitante.', 400)
      }
    }

    const persona = await Personal.getById(idPersonal)
    if (!persona) {
      throw new AppError('El funcionario solicitante no existe en la nómina.', 404)
    }
    if (persona.estado_laboral === 'Baja Lógica') {
      throw new AppError(
        'No se puede registrar una justificación para un funcionario en Baja Lógica.',
        400,
      )
    }

    // 3. Validar tipo de justificacion y obligatoriedad de adjunto
    const idTipo = parsePositiveInt(
      req.body?.id_tipo_justificacion ?? req.body?.id_tipo_licencia,
    )
    if (!idTipo) {
      throw new AppError('Debe seleccionar un tipo de justificación válido.', 400)
    }

    const tipo = await TipoJustificacion.getById(idTipo)
    if (!tipo) {
      throw new AppError('El tipo de justificación seleccionado no existe en el catálogo.', 400)
    }

    if (tipo.requiere_adjunto && !archivoSubido) {
      throw new AppError(
        `El tipo "${tipo.nombre_tipo}" requiere adjuntar respaldo físico obligatorio (${tipo.tipo_documento_requerido || 'PDF o imagen'}).`,
        400,
      )
    }

    // 4. Validar rango de fechas y motivo
    const fechaInicio = validarFechaISO(req.body?.fecha_inicio, 'fecha_inicio')
    const fechaFin = req.body?.fecha_fin
      ? validarFechaISO(req.body.fecha_fin, 'fecha_fin')
      : fechaInicio

    if (fechaFin < fechaInicio) {
      throw new AppError('La fecha de finalización no puede ser anterior a la fecha de inicio.', 400)
    }

    const dias = calcularDiasInclusivos(fechaInicio, fechaFin)
    if (dias > 180) {
      throw new AppError('El rango solicitado no puede exceder los 180 días calendario.', 400)
    }

    const motivo = String(req.body?.motivo || '').trim()
    if (motivo.length < 10 || motivo.length > 255) {
      throw new AppError('El motivo debe tener entre 10 y 255 caracteres explicativos.', 400)
    }

    const fechaSolicitud = req.body?.fecha_solicitud
      ? validarFechaISO(req.body.fecha_solicitud, 'fecha_solicitud')
      : obtenerFechaHoyBolivia()

    const creada = await Justificacion.create({
      id_personal: idPersonal,
      id_tipo_justificacion: idTipo,
      fecha_solicitud: fechaSolicitud,
      fecha_inicio: fechaInicio,
      fecha_fin: fechaFin,
      motivo,
      documento_adjunto: archivoSubido ? archivoSubido.filename : null,
    })

    const nombreSolicitante =
      creada?.funcionario?.nombreCompleto ||
      [persona.nombres, persona.apellido_paterno, persona.apellido_materno]
        .filter(Boolean)
        .join(' ')
        .trim()

    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Justificaciones y Licencias',
      accion: 'INSERT',
      descripcion: `Solicitud de ${tipo.nombre_tipo} (ID: ${creada.id_justificacion}) registrada para ${nombreSolicitante} del ${fechaInicio} al ${fechaFin} (${dias} día(s)).`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: 'Info',
    })

    return res.status(201).json({
      ok: true,
      message: 'Solicitud de justificación registrada en estado Pendiente.',
      data: creada,
    })
  } catch (err) {
    // Limpiar archivo temporal subido si fallo cualquier validacion o insercion
    if (archivoSubido) {
      eliminarArchivoSeguro(archivoSubido.path)
    }
    return next(err)
  }
}

JustificacionController.dictaminar = async (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id)
    if (!id) {
      throw new AppError('El identificador de justificación debe ser un entero positivo.', 400)
    }

    const decision = String(
      req.body?.decision ?? req.body?.estado ?? req.body?.estado_aprobacion ?? '',
    ).trim()
    if (decision !== 'Aprobada' && decision !== 'Rechazada') {
      throw new AppError('La decisión directiva debe ser "Aprobada" o "Rechazada".', 400)
    }

    const obsRaw = String(req.body?.observacion ?? req.body?.observacion_dictamen ?? '').trim()
    if (decision === 'Rechazada' && obsRaw.length < 5) {
      throw new AppError(
        'Debe fundamentar el motivo del rechazo institucional (mínimo 5 caracteres).',
        400,
      )
    }
    if (obsRaw.length > 255) {
      throw new AppError('La observación del dictamen no puede superar los 255 caracteres.', 400)
    }

    const observacionFinal =
      obsRaw || (decision === 'Aprobada' ? 'Licencia autorizada por Dirección Institucional.' : '')

    const resultado = await Justificacion.dictaminar(id, {
      decision,
      observacion: observacionFinal,
      idUsuarioDictamen: req.user.id_usuario,
    })

    if (!resultado.encontrado) {
      throw new AppError('No se encontró la solicitud de justificación especificada.', 404)
    }

    if (resultado.conflictoEstado) {
      throw new AppError(
        `La solicitud ya fue procesada previamente (estado actual: ${resultado.conflictoEstado}).`,
        409,
        { code: 'ALREADY_RESOLVED' },
      )
    }

    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Justificaciones y Licencias',
      accion: decision === 'Aprobada' ? 'APPROVE' : 'REJECT',
      descripcion: `Dictamen '${decision}' emitido para la justificación ID ${id} (${resultado.data.funcionario.nombreCompleto}, ${resultado.data.fecha_inicio} a ${resultado.data.fecha_fin}). Asistencias justificadas: ${resultado.diasJustificadosEnAsistencia}.`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: 'Advertencia',
    })

    return res.status(200).json({
      ok: true,
      message: `Solicitud ${decision.toLowerCase()} correctamente.`,
      diasJustificadosEnAsistencia: resultado.diasJustificadosEnAsistencia,
      estadoLaboralActualizado: resultado.estadoLaboralActualizado,
      data: resultado.data,
    })
  } catch (err) {
    return next(err)
  }
}

JustificacionController.cancelar = async (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id)
    if (!id) {
      throw new AppError('El identificador de justificación debe ser un entero positivo.', 400)
    }

    const existente = await Justificacion.getById(id)
    if (!existente) {
      throw new AppError('No se encontró la solicitud de justificación.', 404)
    }

    if (
      req.user.nombre_rol === 'Docente' &&
      Number(existente.id_personal) !== Number(req.user.id_personal)
    ) {
      throw new AppError('No tiene permisos para cancelar la solicitud de otro funcionario.', 403)
    }

    if (existente.estado_aprobacion !== 'Pendiente') {
      throw new AppError(
        `Solo se pueden cancelar solicitudes en estado Pendiente (estado actual: ${existente.estado_aprobacion}).`,
        409,
      )
    }

    const cancelada = await Justificacion.cancelar(id)

    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Justificaciones y Licencias',
      accion: 'CANCEL',
      descripcion: `Solicitud de justificación ID ${id} (${existente.funcionario.nombreCompleto}) cancelada por '${req.user.nombre_usuario}'.`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: 'Info',
    })

    return res.status(200).json({
      ok: true,
      message: 'Solicitud cancelada correctamente.',
      data: cancelada,
    })
  } catch (err) {
    return next(err)
  }
}

JustificacionController.sincronizar = async (req, res, next) => {
  try {
    const fechaRef = req.body?.fecha ? validarFechaISO(req.body.fecha, 'fecha') : null
    const resultado = await Justificacion.sincronizarEstadosLaborales(fechaRef)

    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Justificaciones y Licencias',
      accion: 'SYNC_STATES',
      descripcion: `Sincronización de estados laborales para ${resultado.fecha}: ${resultado.enLicenciaActualizados} pasado(s) a Licencia y ${resultado.restauradosAActivo} restaurado(s) a Activo.`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: 'Info',
    })

    return res.status(200).json({
      ok: true,
      message: 'Estados laborales sincronizados correctamente.',
      data: resultado,
    })
  } catch (err) {
    return next(err)
  }
}

module.exports = JustificacionController
