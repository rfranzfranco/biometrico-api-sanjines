// Controlador de huellas dactilares: máximo 3 dedos por funcionario y cotejo 1:N sin exponer plantillas en listados.
const Huella = require('../models/Huella')
const Personal = require('../models/Personal')
const Auditoria = require('../models/Auditoria')
const { AppError } = require('../middlewares/error.middleware')

const HuellaController = {}

const NOMBRES_DEDO = {
  0: 'Meñique Derecho',
  1: 'Anular Derecho',
  2: 'Medio Derecho',
  3: 'Índice Derecho',
  4: 'Pulgar Derecho',
  5: 'Pulgar Izquierdo',
  6: 'Índice Izquierdo',
  7: 'Medio Izquierdo',
  8: 'Anular Izquierdo',
  9: 'Meñique Izquierdo',
}

function parseId(val) {
  const n = Number(val)
  return Number.isInteger(n) && n > 0 ? n : null
}

HuellaController.listarPorPersonal = async (req, res, next) => {
  try {
    const idPersonal = parseId(req.params.id)
    if (!idPersonal) {
      throw new AppError('Identificador de funcionario inválido.', 400)
    }

    const persona = await Personal.getById(idPersonal)
    if (!persona) {
      throw new AppError('Funcionario no encontrado.', 404)
    }

    const huellas = await Huella.getByPersonal(idPersonal)
    return res.status(200).json({
      ok: true,
      total: huellas.length,
      data: huellas,
    })
  } catch (err) {
    return next(err)
  }
}

HuellaController.guardarHuella = async (req, res, next) => {
  try {
    const idPersonal = parseId(req.params.id)
    if (!idPersonal) {
      throw new AppError('Identificador de funcionario inválido.', 400)
    }

    const numeroDedo = Number(req.body?.numero_dedo)
    if (!Number.isInteger(numeroDedo) || numeroDedo < 0 || numeroDedo > 9) {
      throw new AppError('El número de dedo debe estar comprendido entre 0 y 9.', 400)
    }

    const calidadMuestra =
      req.body?.calidad_muestra !== undefined ? Number(req.body.calidad_muestra) : 100
    if (!Number.isInteger(calidadMuestra) || calidadMuestra < 0 || calidadMuestra > 100) {
      throw new AppError('La calidad de muestra debe ser un entero entre 0 y 100.', 400)
    }

    const persona = await Personal.getById(idPersonal)
    if (!persona) {
      throw new AppError('Funcionario no encontrado.', 404)
    }

    if (String(persona.estado_laboral || '').toLowerCase().includes('baja')) {
      throw new AppError(
        'No se puede enrolar huellas biométricas a un funcionario en estado de Baja Lógica.',
        409,
        { code: 'PERSONAL_INACTIVE' },
      )
    }

    const yaRegistrado = await Huella.findByPersonalAndDedo(idPersonal, numeroDedo)
    const totalActual = await Huella.countByPersonal(idPersonal)

    if (!yaRegistrado && totalActual >= 3) {
      throw new AppError(
        'El funcionario ya tiene registradas 3 huellas (límite máximo permitido). Elimine una para registrar un nuevo dedo.',
        400,
        { code: 'MAX_FINGERPRINTS_REACHED' },
      )
    }

    let plantillaBuffer
    if (typeof req.body?.plantilla_fmd === 'string' && req.body.plantilla_fmd.trim().length > 0) {
      plantillaBuffer = Buffer.from(req.body.plantilla_fmd.trim(), 'base64')
    } else {
      plantillaBuffer = Buffer.from(
        `FMD_SANJINES_${idPersonal}_D${numeroDedo}_${Date.now()}`,
        'utf8',
      )
    }

    const { renovada, huella, total } = await Huella.upsert({
      idPersonal,
      numeroDedo,
      plantillaBuffer,
      calidadMuestra,
    })

    const nombreDedo = NOMBRES_DEDO[numeroDedo] || `Dedo ${numeroDedo}`
    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Gestión de Personal',
      accion: renovada ? 'UPDATE' : 'INSERT',
      descripcion: `${renovada ? 'Renovación' : 'Enrolamiento'} de huella biométrica (${nombreDedo}) para ${persona.nombres} ${persona.apellido_paterno} (ID: ${idPersonal}).`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: 'Info',
    })

    return res.status(renovada ? 200 : 201).json({
      ok: true,
      renovada,
      total,
      message: renovada
        ? 'Huella biométrica renovada correctamente.'
        : 'Huella biométrica enrolada correctamente.',
      data: huella,
    })
  } catch (err) {
    return next(err)
  }
}

HuellaController.eliminarHuella = async (req, res, next) => {
  try {
    const idPersonal = parseId(req.params.id)
    const numeroDedo = Number(req.params.dedo)

    if (!idPersonal) {
      throw new AppError('Identificador de funcionario inválido.', 400)
    }
    if (!Number.isInteger(numeroDedo) || numeroDedo < 0 || numeroDedo > 9) {
      throw new AppError('El número de dedo debe estar comprendido entre 0 y 9.', 400)
    }

    const persona = await Personal.getById(idPersonal)
    if (!persona) {
      throw new AppError('Funcionario no encontrado.', 404)
    }

    const { deleted, total } = await Huella.removeByDedo(idPersonal, numeroDedo)
    if (!deleted) {
      throw new AppError('No existe una huella registrada para ese dedo en el funcionario.', 404)
    }

    const nombreDedo = NOMBRES_DEDO[numeroDedo] || `Dedo ${numeroDedo}`
    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Gestión de Personal',
      accion: 'DELETE',
      descripcion: `Eliminación de huella biométrica (${nombreDedo}) de ${persona.nombres} ${persona.apellido_paterno} (ID: ${idPersonal}).`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: 'Advertencia',
    })

    return res.status(200).json({
      ok: true,
      total,
      message: 'Huella biométrica eliminada correctamente.',
    })
  } catch (err) {
    return next(err)
  }
}

HuellaController.listarPlantillasParaCotejo = async (req, res, next) => {
  try {
    const soloActivos = String(req.query.solo_activos || '').toLowerCase() === 'true'
    const plantillas = await Huella.getAllParaCotejo({ soloActivos })
    return res.status(200).json({
      ok: true,
      total: plantillas.length,
      data: plantillas,
    })
  } catch (err) {
    return next(err)
  }
}

module.exports = HuellaController
