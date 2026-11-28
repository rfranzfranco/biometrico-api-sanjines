const Turno = require('../models/Turno')
const Auditoria = require('../models/Auditoria')
const { AppError } = require('../middlewares/error.middleware')

const TurnoController = {}

function parsePositiveInt(val) {
  const n = Number(val)
  return Number.isInteger(n) && n > 0 ? n : null
}

TurnoController.getAll = async (req, res, next) => {
  try {
    const turnos = await Turno.getAll()
    return res.status(200).json({ ok: true, data: turnos })
  } catch (err) {
    return next(err)
  }
}

TurnoController.update = async (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id)
    if (!id) {
      throw new AppError('El identificador de turno debe ser un entero positivo.', 400)
    }

    const existente = await Turno.getById(id)
    if (!existente) {
      throw new AppError('Turno institucional no encontrado.', 404)
    }

    const rawTol = req.body?.tolerancia_minutos
    if (rawTol === undefined || rawTol === null || rawTol === '') {
      throw new AppError('Debe indicar el valor de tolerancia_minutos.', 400)
    }

    const toleranciaMinutos = Number(rawTol)
    if (!Number.isInteger(toleranciaMinutos) || toleranciaMinutos < 0 || toleranciaMinutos > 60) {
      throw new AppError('La tolerancia debe ser un número entero entre 0 y 60 minutos.', 400)
    }

    let nombreTurno
    if (req.body?.nombre_turno !== undefined) {
      nombreTurno = String(req.body.nombre_turno).trim()
      if (!nombreTurno || nombreTurno.length > 20) {
        throw new AppError('El nombre del turno debe tener entre 1 y 20 caracteres.', 400)
      }
    }

    const actualizado = await Turno.update(id, {
      tolerancia_minutos: toleranciaMinutos,
      nombre_turno: nombreTurno,
    })

    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Horarios y Turnos',
      accion: 'UPDATE',
      descripcion: `Actualización del turno '${actualizado.nombre_turno}' (ID: ${id}): tolerancia modificada de ${existente.tolerancia_minutos} min a ${actualizado.tolerancia_minutos} min.`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: 'Advertencia',
    })

    return res.status(200).json({
      ok: true,
      message: 'Configuración del turno actualizada correctamente.',
      data: actualizado,
    })
  } catch (err) {
    return next(err)
  }
}

module.exports = TurnoController
