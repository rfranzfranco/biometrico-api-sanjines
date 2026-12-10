// Controlador de programación semanal de horarios y asignación masiva atómica sobre franjas deduplicadas.
const Horario = require('../models/Horario')
const Turno = require('../models/Turno')
const Personal = require('../models/Personal')
const Auditoria = require('../models/Auditoria')
const { AppError } = require('../middlewares/error.middleware')

const HorarioController = {}

const MAPA_DIAS = {
  lunes: 'Lunes',
  martes: 'Martes',
  miercoles: 'Miércoles',
  miércoles: 'Miércoles',
  jueves: 'Jueves',
  viernes: 'Viernes',
  sabado: 'Sábado',
  sábado: 'Sábado',
}

const REGEX_HORA = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/

function parsePositiveInt(val) {
  const n = Number(val)
  return Number.isInteger(n) && n > 0 ? n : null
}

function parseGestion(raw) {
  if (raw === undefined || raw === null || raw === '') return 2026
  const g = Number(raw)
  if (!Number.isInteger(g) || g < 2020 || g > 2100) {
    throw new AppError('La gestión escolar debe ser un año válido entre 2020 y 2100.', 400)
  }
  return g
}

function parseMinutos(hhmm) {
  const m = REGEX_HORA.exec(String(hhmm || '').trim())
  if (!m) return null
  return Number(m[1]) * 60 + Number(m[2])
}

async function validarYNormalizarDias(diasRaw) {
  if (!Array.isArray(diasRaw) || diasRaw.length === 0) {
    throw new AppError('Debe enviar un arreglo "dias" con al menos un día de programación.', 400)
  }

  const turnos = await Turno.getAll()
  const mapaTurnos = new Map(turnos.map((t) => [t.id_turno, t]))
  const turnoDefecto = turnos[0]
  const diasVistos = new Set()
  const resultado = []

  for (const item of diasRaw) {
    const rawDia = String(item?.diaSemana ?? item?.dia_semana ?? '').trim().toLowerCase()
    const diaSemana = MAPA_DIAS[rawDia]
    if (!diaSemana) {
      throw new AppError(
        `Día de la semana inválido: "${item?.diaSemana ?? item?.dia_semana ?? ''}". Valores permitidos: Lunes a Sábado.`,
        400,
      )
    }

    if (diasVistos.has(diaSemana)) {
      throw new AppError(`El día "${diaSemana}" está duplicado en la programación enviada.`, 400)
    }
    diasVistos.add(diaSemana)

    const esLaboral = Boolean(item?.esLaboral ?? item?.es_laboral)
    if (!esLaboral) {
      resultado.push({ diaSemana, esLaboral: false })
      continue
    }

    const idTurnoRaw = item?.idTurno ?? item?.id_turno ?? turnoDefecto?.id_turno
    const idTurno = parsePositiveInt(idTurnoRaw)
    const turno = idTurno ? mapaTurnos.get(idTurno) : null
    if (!turno) {
      throw new AppError(`El turno indicado para ${diaSemana} no existe en el catálogo.`, 400)
    }

    const horaEntradaRaw = String(item?.horaEntrada ?? item?.hora_entrada ?? '').trim()
    const horaSalidaRaw = String(item?.horaSalida ?? item?.hora_salida ?? '').trim()
    const minEntrada = parseMinutos(horaEntradaRaw)
    const minSalida = parseMinutos(horaSalidaRaw)

    if (minEntrada === null || minSalida === null) {
      throw new AppError(
        `Formato de hora inválido para ${diaSemana}. Utilice el formato HH:MM (ej. 08:00).`,
        400,
      )
    }

    if (minSalida <= minEntrada) {
      throw new AppError(
        `Incongruencia en ${diaSemana}: la hora de salida (${horaSalidaRaw}) debe ser posterior a la hora de entrada (${horaEntradaRaw}).`,
        400,
      )
    }

    const nombreTurnoLow = turno.nombre_turno.toLowerCase()
    if (nombreTurnoLow === 'mañana') {
      if (minEntrada > 12 * 60 || minSalida > 13 * 60) {
        throw new AppError(
          `Incongruencia en ${diaSemana}: el turno Mañana admite entradas hasta las 12:00 y salidas hasta las 13:00.`,
          400,
        )
      }
    } else if (nombreTurnoLow === 'tarde') {
      if (minEntrada < 12 * 60 + 30) {
        throw new AppError(
          `Incongruencia en ${diaSemana}: el turno Tarde admite entradas a partir de las 12:30.`,
          400,
        )
      }
    }

    resultado.push({
      diaSemana,
      esLaboral: true,
      idTurno: turno.id_turno,
      horaEntrada: horaEntradaRaw.slice(0, 5),
      horaSalida: horaSalidaRaw.slice(0, 5),
    })
  }

  return resultado
}

HorarioController.getNomina = async (req, res, next) => {
  try {
    const gestion = parseGestion(req.query.gestion)
    const { q = '', estado = 'Todos' } = req.query

    const nomina = await Horario.getNomina({ gestion, q, estado })
    const totalAsignados = nomina.filter((p) => p.tieneHorario).length

    return res.status(200).json({
      ok: true,
      gestion,
      resumen: {
        totalPersonal: nomina.length,
        totalAsignados,
        totalPendientes: nomina.length - totalAsignados,
      },
      data: nomina,
    })
  } catch (err) {
    return next(err)
  }
}

HorarioController.getPorPersonal = async (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id)
    if (!id) {
      throw new AppError('El identificador de personal debe ser un entero positivo.', 400)
    }

    const gestion = parseGestion(req.query.gestion)

    // Un docente solo puede consultar su propio horario semanal
    if (req.user.nombre_rol === 'Docente' && Number(req.user.id_personal) !== id) {
      throw new AppError('No tiene permisos para consultar el horario de otro funcionario.', 403)
    }

    const persona = await Personal.getById(id)
    if (!persona) {
      throw new AppError('Funcionario no encontrado en la nómina.', 404)
    }

    const programacion = await Horario.getProgramacionPorPersonal(id, gestion)
    return res.status(200).json({
      ok: true,
      gestion,
      id_personal: id,
      data: programacion,
    })
  } catch (err) {
    return next(err)
  }
}

HorarioController.guardarPersonal = async (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id)
    if (!id) {
      throw new AppError('El identificador de personal debe ser un entero positivo.', 400)
    }

    const gestion = parseGestion(req.body?.gestion)
    const persona = await Personal.getById(id)
    if (!persona) {
      throw new AppError('Funcionario no encontrado en la nómina.', 404)
    }
    if (persona.estado_laboral === 'Baja Lógica') {
      throw new AppError(
        'No se puede asignar horario a un funcionario que se encuentra en Baja Lógica.',
        400,
      )
    }

    const diasNormalizados = await validarYNormalizarDias(req.body?.dias)
    const { totalAsignados } = await Horario.guardarProgramacionPersonal(
      id,
      diasNormalizados,
      gestion,
    )

    const programacionActualizada = await Horario.getProgramacionPorPersonal(id, gestion)

    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Horarios y Turnos',
      accion: 'UPDATE',
      descripcion: `Actualización de horario semanal gestión ${gestion} para ${persona.nombres} ${persona.apellido_paterno} (ID Personal: ${id}, días laborales: ${totalAsignados}).`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: 'Info',
    })

    return res.status(200).json({
      ok: true,
      message: 'Programación semanal guardada correctamente.',
      gestion,
      id_personal: id,
      totalAsignados,
      data: programacionActualizada,
    })
  } catch (err) {
    return next(err)
  }
}

HorarioController.asignarMasivo = async (req, res, next) => {
  try {
    const gestion = parseGestion(req.body?.gestion)
    const diasNormalizados = await validarYNormalizarDias(req.body?.dias)

    let idsPersonal = null
    if (req.body?.ids_personal !== undefined) {
      if (!Array.isArray(req.body.ids_personal) || req.body.ids_personal.length === 0) {
        throw new AppError(
          'Si envía "ids_personal", debe contener al menos un identificador válido.',
          400,
        )
      }
      idsPersonal = req.body.ids_personal.map((v) => {
        const parsed = parsePositiveInt(v)
        if (!parsed) {
          throw new AppError('Todos los valores de "ids_personal" deben ser enteros positivos.', 400)
        }
        return parsed
      })
    }

    const { totalAfectados, totalDiasLaborales } = await Horario.asignarMasivo(
      diasNormalizados,
      gestion,
      idsPersonal,
    )

    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Horarios y Turnos',
      accion: 'BULK_ASSIGN',
      descripcion: `Asignación masiva de horarios gestión ${gestion} aplicada a ${totalAfectados} funcionario(s) (${totalDiasLaborales} día(s) laboral(es) por semana).`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: 'Advertencia',
    })

    return res.status(200).json({
      ok: true,
      message: `Asignación masiva aplicada correctamente a ${totalAfectados} funcionario(s).`,
      gestion,
      totalAfectados,
      totalDiasLaborales,
    })
  } catch (err) {
    return next(err)
  }
}

module.exports = HorarioController
