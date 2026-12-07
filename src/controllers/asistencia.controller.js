const Asistencia = require('../models/Asistencia')
const Personal = require('../models/Personal')
const Auditoria = require('../models/Auditoria')
const { AppError } = require('../middlewares/error.middleware')

const AsistenciaController = {}

const REGEX_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/
const REGEX_HORA = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/
const DIAS_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']

function parsePositiveInt(val) {
  const n = Number(val)
  return Number.isInteger(n) && n > 0 ? n : null
}

/**
 * Obtiene la fecha actual en zona horaria America/La_Paz (UTC-4) sin corrimiento UTC.
 */
function obtenerFechaHoyBolivia() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/La_Paz',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

/**
 * Obtiene la hora actual en zona horaria America/La_Paz (HH:MM:SS).
 */
function obtenerHoraAhoraBolivia() {
  const raw = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/La_Paz',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date())
  return raw.startsWith('24:') ? `00${raw.slice(2)}` : raw
}

function validarFechaISO(fechaStr, campo = 'fecha') {
  const m = REGEX_FECHA.exec(String(fechaStr || '').trim())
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

function normalizarHoraSql(horaStr) {
  const m = REGEX_HORA.exec(String(horaStr || '').trim())
  if (!m) {
    throw new AppError('Formato de hora inválido. Use HH:MM o HH:MM:SS (ej. 08:04).', 400)
  }
  const ss = m[3] || '00'
  return `${m[1]}:${m[2]}:${ss}`
}

function obtenerNombreDiaSemana(fechaISO) {
  const [y, m, d] = fechaISO.split('-').map(Number)
  const utcMidday = new Date(Date.UTC(y, m - 1, d, 12, 0, 0))
  return DIAS_SEMANA[utcMidday.getUTCDay()]
}

function horaAMinutos(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

function minutosAHora(totalMin) {
  const norm = ((totalMin % 1440) + 1440) % 1440
  const h = Math.floor(norm / 60)
  const m = norm % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

function evaluarReglasVentana({ horarioDia, diaSemana, marcasDia, horaSql }) {
  if (!horarioDia) {
    return {
      esValido: false,
      statusCode: 422,
      tipoMarca: 'Rechazado',
      motivoRechazo: `Acceso denegado: El funcionario no tiene programación laboral registrada para el día ${diaSemana}.`,
    }
  }

  const entradaExistente = marcasDia.find((m) => m.tipo_marca === 'Entrada')
  const salidaExistente = marcasDia.find((m) => m.tipo_marca === 'Salida')

  // Regla 1: Jornada completada (Entrada y Salida ya registradas)
  if (entradaExistente && salidaExistente) {
    return {
      esValido: false,
      statusCode: 409,
      tipoMarca: 'Completado',
      motivoRechazo: `Jornada completada: Ya registró su Entrada (${entradaExistente.horaFormateada}) y Salida (${salidaExistente.horaFormateada}) para esta fecha.`,
    }
  }

  const minActual = horaAMinutos(horaSql)
  const minEntradaOficial = horaAMinutos(horarioDia.hora_entrada)
  const minSalidaOficial = horaAMinutos(horarioDia.hora_salida)

  const ventanaEntradaInicio = minEntradaOficial - 30
  const ventanaEntradaFin = minEntradaOficial + 60
  const ventanaSalidaInicio = minSalidaOficial - 20
  const ventanaSalidaFin = minSalidaOficial + 60

  // Regla 2: Ya tiene Entrada registrada -> solo puede registrar Salida en ventana valida
  if (entradaExistente) {
    if (minActual <= ventanaEntradaFin) {
      return {
        esValido: false,
        statusCode: 409,
        tipoMarca: 'Entrada Duplicada',
        motivoRechazo: `Entrada ya registrada a las ${entradaExistente.horaFormateada} (${entradaExistente.estado_asistencia}). No se permite duplicar la marcación de entrada en la misma fecha.`,
      }
    }

    if (minActual < ventanaSalidaInicio) {
      return {
        esValido: false,
        statusCode: 422,
        tipoMarca: 'Bloqueo Horario',
        motivoRechazo: `Marcación bloqueada: El funcionario ya ingresó (${entradaExistente.horaFormateada}) y se encuentra en horario escolar o recreo. La salida se habilita a partir de las ${minutosAHora(ventanaSalidaInicio)}.`,
      }
    }

    if (minActual > ventanaSalidaFin) {
      return {
        esValido: false,
        statusCode: 422,
        tipoMarca: 'Fuera de Ventana',
        motivoRechazo: `Fuera del rango de salida permitido (habilitado de ${minutosAHora(ventanaSalidaInicio)} a ${minutosAHora(ventanaSalidaFin)}).`,
      }
    }

    return {
      esValido: true,
      tipoMarca: 'Salida',
      horarioDia,
    }
  }

  // Regla 3: Sin Entrada previa -> solo puede registrar Entrada en ventana [-30, +60] min
  if (minActual < ventanaEntradaInicio) {
    return {
      esValido: false,
      statusCode: 422,
      tipoMarca: 'Anticipado',
      motivoRechazo: `Marcación anticipada: La ventana de ingreso institucional se habilita a partir de las ${minutosAHora(ventanaEntradaInicio)} (hora oficial: ${horarioDia.hora_entrada}).`,
    }
  }

  if (minActual > ventanaEntradaFin) {
    if (minActual >= ventanaSalidaInicio) {
      return {
        esValido: false,
        statusCode: 422,
        tipoMarca: 'Salida Sin Entrada',
        motivoRechazo:
          'No cuenta con marcación de Entrada registrada para esta fecha. No puede registrar salida sin entrada previa.',
      }
    }

    return {
      esValido: false,
      statusCode: 422,
      tipoMarca: 'Fuera de Ventana',
      motivoRechazo: `Fuera del rango de ingreso permitido (habilitado de ${minutosAHora(ventanaEntradaInicio)} a ${minutosAHora(ventanaEntradaFin)}).`,
    }
  }

  return {
    esValido: true,
    tipoMarca: 'Entrada',
    horarioDia,
  }
}

AsistenciaController.getAll = async (req, res, next) => {
  try {
    const fecha = req.query.fecha ? validarFechaISO(req.query.fecha, 'fecha') : ''
    const desde = req.query.desde ? validarFechaISO(req.query.desde, 'desde') : ''
    const hasta = req.query.hasta ? validarFechaISO(req.query.hasta, 'hasta') : ''

    let idPersonal = null
    if (req.query.id_personal !== undefined && req.query.id_personal !== '') {
      idPersonal = parsePositiveInt(req.query.id_personal)
      if (!idPersonal) {
        throw new AppError('El parámetro id_personal debe ser un entero positivo.', 400)
      }
    }

    // Regla RBAC: Docente solo puede ver sus propias asistencias
    if (req.user.nombre_rol === 'Docente') {
      if (idPersonal && idPersonal !== Number(req.user.id_personal)) {
        throw new AppError('No tiene permisos para consultar asistencias de otro funcionario.', 403)
      }
      idPersonal = Number(req.user.id_personal)
    }

    const data = await Asistencia.getAll({
      fecha,
      desde,
      hasta,
      id_personal: idPersonal,
      estado: String(req.query.estado || '').trim(),
      tipo_marca: String(req.query.tipo_marca || '').trim(),
      limit: req.query.limit,
    })

    return res.status(200).json({ ok: true, data })
  } catch (err) {
    return next(err)
  }
}

AsistenciaController.getConsolidadas = async (req, res, next) => {
  try {
    const fecha = req.query.fecha
      ? validarFechaISO(req.query.fecha, 'fecha')
      : obtenerFechaHoyBolivia()
    const idPersonal =
      req.user.nombre_rol === 'Docente' ? Number(req.user.id_personal) : null

    const marcaciones = await Asistencia.getAll({ fecha, id_personal: idPersonal, limit: 1000 })
    const mapa = new Map()

    for (const m of marcaciones) {
      if (!mapa.has(m.id_personal)) {
        mapa.set(m.id_personal, {
          id_personal: m.id_personal,
          fecha: m.fecha,
          nombre_funcionario: m.nombre_funcionario,
          iniciales: m.iniciales,
          ci: m.ci,
          cargo: m.cargo,
          especialidad: m.especialidad,
          item: m.item,
          entrada: null,
          salida: null,
        })
      }
      const jornada = mapa.get(m.id_personal)
      if (m.tipo_marca === 'Entrada' && !jornada.entrada) {
        jornada.entrada = m
      } else if (m.tipo_marca === 'Salida' && !jornada.salida) {
        jornada.salida = m
      }
    }

    let lista = Array.from(mapa.values())
    const q = String(req.query.q || '').trim().toLowerCase()
    if (q) {
      lista = lista.filter(
        (j) =>
          j.nombre_funcionario.toLowerCase().includes(q) ||
          j.ci.toLowerCase().includes(q) ||
          j.cargo.toLowerCase().includes(q),
      )
    }

    const estado = String(req.query.estado || 'Todos').trim().toLowerCase()
    if (estado && estado !== 'todos') {
      lista = lista.filter((j) => {
        if (estado === 'salida') return Boolean(j.salida)
        return j.entrada?.estado_asistencia.toLowerCase() === estado
      })
    }

    return res.status(200).json({ ok: true, fecha, data: lista })
  } catch (err) {
    return next(err)
  }
}

AsistenciaController.getMetricas = async (req, res, next) => {
  try {
    const fecha = req.query.fecha
      ? validarFechaISO(req.query.fecha, 'fecha')
      : obtenerFechaHoyBolivia()
    const gestion = Number(fecha.slice(0, 4))
    const diaSemana = obtenerNombreDiaSemana(fecha)
    const idPersonal =
      req.user.nombre_rol === 'Docente' ? Number(req.user.id_personal) : null

    const [marcaciones, totalPersonalProgramado] = await Promise.all([
      Asistencia.getAll({ fecha, id_personal: idPersonal, limit: 1000 }),
      Asistencia.contarProgramadosDia(diaSemana, gestion, idPersonal),
    ])

    const entradas = marcaciones.filter((m) => m.tipo_marca === 'Entrada')
    const salidas = marcaciones.filter((m) => m.tipo_marca === 'Salida')

    const totalPuntuales = entradas.filter((m) => m.estado_asistencia === 'Puntual').length
    const totalTolerancia = entradas.filter((m) => m.estado_asistencia === 'Tolerancia').length
    const totalAtrasos = entradas.filter((m) => m.estado_asistencia === 'Atraso').length
    const totalJustificados = entradas.filter((m) => m.estado_asistencia === 'Justificado').length
    const totalFaltas = entradas.filter((m) => m.estado_asistencia === 'Falta').length
    const totalJornadas = entradas.length

    const porcentajePuntualidad =
      totalJornadas > 0
        ? Math.round(((totalPuntuales + totalTolerancia) / totalJornadas) * 100)
        : 0

    return res.status(200).json({
      ok: true,
      fecha,
      diaSemana,
      data: {
        totalJornadas,
        totalPuntuales,
        totalTolerancia,
        totalAtrasos,
        totalAtrasosYTolerancia: totalAtrasos + totalTolerancia,
        totalSalidas: salidas.length,
        totalJustificados,
        totalFaltas,
        totalPersonalProgramado,
        porcentajePuntualidad,
      },
    })
  } catch (err) {
    return next(err)
  }
}

AsistenciaController.marcar = async (req, res, next) => {
  try {
    const idPersonal = parsePositiveInt(req.body?.id_personal ?? req.body?.idPersonal)
    if (!idPersonal) {
      throw new AppError('Debe indicar un id_personal válido para registrar la marcación.', 400)
    }

    const fechaRaw = req.body?.fecha ?? req.body?.fechaISO
    const horaRaw = req.body?.hora ?? req.body?.hora_marcada ?? req.body?.horaStr

    const fechaISO = fechaRaw ? validarFechaISO(fechaRaw, 'fecha') : obtenerFechaHoyBolivia()
    const horaSql = horaRaw ? normalizarHoraSql(horaRaw) : obtenerHoraAhoraBolivia()
    const gestion = Number(fechaISO.slice(0, 4))
    const diaSemana = obtenerNombreDiaSemana(fechaISO)

    const funcionario = await Personal.getById(idPersonal)
    if (!funcionario) {
      throw new AppError('El funcionario seleccionado no existe en la nómina escolar.', 404)
    }
    const nombreFuncionario = [
      funcionario.nombres,
      funcionario.apellido_paterno,
      funcionario.apellido_materno,
    ]
      .filter(Boolean)
      .join(' ')
      .trim()
    const funcionarioDetalle = {
      ...funcionario,
      nombreCompleto: nombreFuncionario,
      nombreCargo: funcionario.nombre_cargo || 'Personal',
    }

    if (funcionario.estado_laboral === 'Baja Lógica') {
      return res.status(400).json({
        ok: false,
        esRechazado: true,
        tipoMarca: 'Baja Lógica',
        motivoRechazo:
          'El funcionario se encuentra en estado de Baja Lógica y no puede registrar marcaciones.',
        error:
          'El funcionario se encuentra en estado de Baja Lógica y no puede registrar marcaciones.',
        funcionario: funcionarioDetalle,
      })
    }

    const [horarioDia, marcasDia] = await Promise.all([
      Asistencia.getHorarioDiaPersonal(idPersonal, diaSemana, gestion),
      Asistencia.getMarcasDiaPersonal(idPersonal, fechaISO),
    ])

    const evaluacion = evaluarReglasVentana({
      horarioDia,
      diaSemana,
      marcasDia,
      horaSql,
    })

    if (!evaluacion.esValido) {
      return res.status(evaluacion.statusCode).json({
        ok: false,
        esRechazado: true,
        tipoMarca: evaluacion.tipoMarca,
        motivoRechazo: evaluacion.motivoRechazo,
        error: evaluacion.motivoRechazo,
        fecha: fechaISO,
        hora_evaluada: horaSql,
        funcionario: funcionarioDetalle,
      })
    }

    const { tipoMarca } = evaluacion
    const minMarcado = horaAMinutos(horaSql)
    let estadoAsistencia = 'Puntual'
    let minutosAtraso = 0
    let observaciones = ''

    if (tipoMarca === 'Entrada') {
      const minEntradaOficial = horaAMinutos(horarioDia.hora_entrada)
      const tolerancia = Number(horarioDia.tolerancia_minutos ?? 5)
      const limiteTolerancia = minEntradaOficial + tolerancia

      if (minMarcado <= minEntradaOficial) {
        estadoAsistencia = 'Puntual'
        minutosAtraso = 0
        observaciones = `Ingreso puntual reglamentario (${horarioDia.hora_entrada})`
      } else if (minMarcado <= limiteTolerancia) {
        const diffMin = minMarcado - minEntradaOficial
        estadoAsistencia = 'Puntual'
        minutosAtraso = 0
        observaciones = `Ingreso puntual dentro de tolerancia (+${diffMin} min, límite: ${tolerancia} min)`
      } else {
        estadoAsistencia = 'Atraso'
        minutosAtraso = minMarcado - limiteTolerancia
        observaciones = `Atraso de ${minutosAtraso} min (contado tras ${tolerancia} min de tolerancia reglamentaria)`
      }
    } else {
      estadoAsistencia = 'Puntual'
      minutosAtraso = 0
      const minSalidaOficial = horaAMinutos(horarioDia.hora_salida)
      if (minMarcado < minSalidaOficial) {
        const minAntes = minSalidaOficial - minMarcado
        observaciones = `Salida antes de hora oficial (${horarioDia.hora_salida}, ${minAntes} min antes)`
      } else {
        observaciones = `Salida regular de jornada escolar (${horarioDia.hora_salida})`
      }
    }

    const obsExtra = String(req.body?.observaciones || '').trim()
    if (obsExtra) {
      observaciones = `${observaciones} | ${obsExtra}`
    }

    const asistencia = await Asistencia.create({
      id_personal: idPersonal,
      id_horario: horarioDia.id_horario,
      fecha: fechaISO,
      hora_marcada: horaSql,
      tipo_marca: tipoMarca,
      minutos_atraso: minutosAtraso,
      estado_asistencia: estadoAsistencia,
      observaciones,
    })

    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Asistencia Biométrica',
      accion: tipoMarca === 'Entrada' ? 'MARK_IN' : 'MARK_OUT',
      descripcion: `Marcación de ${tipoMarca} (${estadoAsistencia}, ${minutosAtraso} min atraso) registrada para ${nombreFuncionario} (ID Personal: ${idPersonal}) el ${fechaISO} a las ${asistencia.horaFormateada}.`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: estadoAsistencia === 'Atraso' ? 'Advertencia' : 'Info',
    })

    return res.status(201).json({
      ok: true,
      esRechazado: false,
      message: `${tipoMarca} registrada correctamente (${estadoAsistencia}).`,
      data: asistencia,
      asistencia,
      funcionario: funcionarioDetalle,
    })
  } catch (err) {
    return next(err)
  }
}

module.exports = AsistenciaController
