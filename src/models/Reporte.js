const db = require('../config/db')
const DiaExcepcional = require('./DiaExcepcional')
const { obtenerFechaHoyBolivia, formatearHoraCorta } = require('../utils/commonUtils')

const Reporte = {}

const DIAS_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
const DIAS_CORTOS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
const NOMBRES_MES = [
  '',
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
]

const METADATOS_INSTITUCIONALES = {
  sie: '81230110',
  unidad_educativa: 'JOSE IGNACIO DE SANJINES 1',
  departamento: 'ORURO',
  provincia: 'CERCADO',
  seccion_municipal: 'PRIMERA',
  distrito: 'ORURO',
  localidad: 'ORURO',
  nucleo_red: '101',
  turno: 'MAÑANA',
  direccion: 'VELASCO GALVARRO RENJEL Y TOMAS FRIAS',
  telefono: '5276190',
  zona: 'SUDOESTE',
}

const ETIQUETAS_CORTAS_LICENCIA = {
  MED: 'Lic. Médica',
  COM: 'Comisión Of.',
  DUE: 'Duelo Fam.',
  PER: 'Permiso Part.',
  CAP: 'Capacitación',
}

function resumirObservacionPlanilla(justificaciones, inicioMes, finMes) {
  if (!Array.isArray(justificaciones) || justificaciones.length === 0) return ''

  const diasPorEtiqueta = new Map()
  for (const j of justificaciones) {
    const codigo = String(j.codigo || '').trim().toUpperCase()
    const etiqueta =
      ETIQUETAS_CORTAS_LICENCIA[codigo] ||
      String(j.nombre_tipo || 'Licencia').trim().slice(0, 14)

    const ini = j.inicio > inicioMes ? j.inicio : inicioMes
    const fin = j.fin < finMes ? j.fin : finMes
    const [y1, m1, d1] = ini.split('-').map(Number)
    const [y2, m2, d2] = fin.split('-').map(Number)
    let diasHabiles = 0
    const cur = new Date(Date.UTC(y1, m1 - 1, d1, 12, 0, 0))
    const lim = new Date(Date.UTC(y2, m2 - 1, d2, 12, 0, 0))
    while (cur <= lim) {
      const dow = cur.getUTCDay()
      if (dow >= 1 && dow <= 5) diasHabiles += 1
      cur.setUTCDate(cur.getUTCDate() + 1)
    }

    diasPorEtiqueta.set(etiqueta, (diasPorEtiqueta.get(etiqueta) || 0) + Math.max(1, diasHabiles))
  }

  return Array.from(diasPorEtiqueta.entries())
    .map(([etiqueta, dias]) => `${etiqueta} (${dias}d)`)
    .join('; ')
}

function abreviarFormacion(formacion) {
  const f = String(formacion || '').trim()
  switch (f) {
    case 'Maestro Normalista':
      return 'Maestro Norm.'
    case 'Técnico Medio':
      return 'Tec. Medio'
    case 'Licenciatura':
      return 'Licenciatura'
    case 'Bachiller':
      return 'Bachiller'
    default:
      return f || 'Maestro Norm.'
  }
}

function enumerarDiasMes(gestion, mes) {
  const diasEnMes = new Date(Date.UTC(gestion, mes, 0)).getUTCDate()
  const mesStr = String(mes).padStart(2, '0')
  const dias = []

  for (let d = 1; d <= diasEnMes; d += 1) {
    const diaStr = String(d).padStart(2, '0')
    const fechaISO = `${gestion}-${mesStr}-${diaStr}`
    const utcDay = new Date(Date.UTC(gestion, mes - 1, d, 12, 0, 0)).getUTCDay()
    dias.push({
      diaNumero: d,
      fechaISO,
      diaSemana: DIAS_SEMANA[utcDay],
      esFinDeSemana: utcDay === 0 || utcDay === 6,
    })
  }
  return dias
}

function enumerarSemanaLaboral(fechaRefISO) {
  const [y, m, d] = fechaRefISO.split('-').map(Number)
  const base = new Date(Date.UTC(y, m - 1, d, 12, 0, 0))
  const dow = base.getUTCDay()
  const deltaLunes = dow === 0 ? -6 : 1 - dow
  base.setUTCDate(base.getUTCDate() + deltaLunes)

  const dias = []
  for (let i = 0; i < 5; i += 1) {
    const cur = new Date(base.getTime())
    cur.setUTCDate(base.getUTCDate() + i)
    const yy = cur.getUTCFullYear()
    const mm = String(cur.getUTCMonth() + 1).padStart(2, '0')
    const dd = String(cur.getUTCDate()).padStart(2, '0')
    const curDow = cur.getUTCDay()
    dias.push({
      fechaISO: `${yy}-${mm}-${dd}`,
      diaSemana: DIAS_SEMANA[curDow],
      diaCorto: DIAS_CORTOS[curDow],
      etiqueta: `${DIAS_CORTOS[curDow]} ${dd}/${mm}`,
      gestion: yy,
    })
  }
  return dias
}

Reporte.METADATOS_INSTITUCIONALES = METADATOS_INSTITUCIONALES
Reporte.NOMBRES_MES = NOMBRES_MES
Reporte.obtenerFechaHoyBolivia = obtenerFechaHoyBolivia

Reporte.generarPlanillaMensual = async ({
  gestion,
  mes,
  tipo = 'Todos',
  descuentosParoPorPersonal = {},
  descuentosOtrosPorPersonal = {},
} = {}) => {
  const diasMes = enumerarDiasMes(gestion, mes)
  const inicioMes = diasMes[0].fechaISO
  const finMes = diasMes[diasMes.length - 1].fechaISO
  const hoyBolivia = obtenerFechaHoyBolivia()
  const diasExcepcionales = await DiaExcepcional.getActivasEnRango(inicioMes, finMes)
  const diasHabilesMes = diasMes.filter((d) => {
    if (d.esFinDeSemana) return false
    const diaEx = diasExcepcionales.get(d.fechaISO)
    return !(diaEx && DiaExcepcional.esExentoDeMarcacion(diaEx.tipo))
  }).length

  // Si es mes futuro no evalua faltas; si es mes en curso solo hasta hoy
  let fechaLimiteEvaluacion = null
  if (inicioMes <= hoyBolivia) {
    fechaLimiteEvaluacion = finMes > hoyBolivia ? hoyBolivia : finMes
  }

  // 1. Personal vigente (excluye unicamente Baja Logica; incluye Activo y Licencia)
  const paramsPer = []
  let filtroTipo = ''
  if (tipo && tipo !== 'Todos') {
    filtroTipo = 'AND LOWER(c.tipo_personal) = LOWER(?)'
    paramsPer.push(tipo)
  }

  const [personalRows] = await db.query(
    `SELECT
       p.id_personal,
       p.servicio,
       p.item,
       p.ci,
       p.rda,
       p.apellido_paterno,
       p.apellido_materno,
       p.nombres,
       COALESCE(c.codigo_cargo, '4064') AS codigo_cargo,
       c.nombre_cargo,
       c.tipo_personal,
       COALESCE(p.formacion, 'Maestro Normalista') AS formacion,
       COALESCE(p.categoria, '0') AS categoria,
       COALESCE(p.anos_servicio, 0) AS anos_servicio,
       COALESCE(p.especialidad, '') AS especialidad,
       s.nivel,
       COALESCE(p.asignatura_grado, '') AS asignatura_grado,
       p.carga_horaria,
       p.estado_laboral
     FROM t_personal p
     INNER JOIN t_cargo c ON p.id_cargo = c.id_cargo
     INNER JOIN t_servicio_educativo s ON p.servicio = s.codigo_servicio
     WHERE p.estado_laboral <> 'Baja Lógica'
       ${filtroTipo}
     ORDER BY p.id_personal ASC`,
    paramsPer,
  )

  if (personalRows.length === 0) {
    return {
      inicioMes,
      finMes,
      diasHabilesMes,
      items: [],
    }
  }

  // 2. Horarios activos de la gestion
  const [horariosRows] = await db.query(
    `SELECT ah.id_personal, h.dia_semana, h.hora_entrada, h.hora_salida
     FROM t_asignacion_horario ah
     INNER JOIN t_horario h ON ah.id_horario = h.id_horario
     WHERE ah.estado = 'Activo' AND h.vigencia_gestion = ?`,
    [gestion],
  )

  const horariosPorPersonal = new Map()
  for (const h of horariosRows) {
    const idPer = Number(h.id_personal)
    if (!horariosPorPersonal.has(idPer)) {
      horariosPorPersonal.set(idPer, new Map())
    }
    horariosPorPersonal.get(idPer).set(h.dia_semana, {
      hora_entrada: formatearHoraCorta(h.hora_entrada),
      hora_salida: formatearHoraCorta(h.hora_salida),
    })
  }

  // 3. Asistencias del mes
  const [marcasRows] = await db.query(
    `SELECT id_personal, fecha, hora_marcada, tipo_marca, minutos_atraso, estado_asistencia, observaciones
     FROM t_asistencia
     WHERE fecha BETWEEN ? AND ?`,
    [inicioMes, finMes],
  )

  const marcasPorPersonal = new Map()
  for (const m of marcasRows) {
    const idPer = Number(m.id_personal)
    const fecha = String(m.fecha)
    if (!marcasPorPersonal.has(idPer)) {
      marcasPorPersonal.set(idPer, new Map())
    }
    const porFecha = marcasPorPersonal.get(idPer)
    if (!porFecha.has(fecha)) {
      porFecha.set(fecha, [])
    }
    porFecha.get(fecha).push({
      hora_marcada: String(m.hora_marcada),
      tipo_marca: m.tipo_marca,
      minutos_atraso: Number(m.minutos_atraso || 0),
      estado_asistencia: m.estado_asistencia,
      observaciones: m.observaciones || '',
    })
  }

  // 4. Justificaciones aprobadas que intersectan el mes
  const [justRows] = await db.query(
    `SELECT j.id_personal, j.fecha_inicio, j.fecha_fin, j.motivo, tj.codigo, tj.nombre_tipo
     FROM t_justificacion j
     INNER JOIN t_tipo_justificacion tj ON j.id_tipo_justificacion = tj.id_tipo_justificacion
     WHERE j.estado_aprobacion IN ('Aprobada', 'Aprobado')
       AND j.fecha_fin >= ?
       AND j.fecha_inicio <= ?`,
    [inicioMes, finMes],
  )

  const justPorPersonal = new Map()
  for (const j of justRows) {
    const idPer = Number(j.id_personal)
    if (!justPorPersonal.has(idPer)) {
      justPorPersonal.set(idPer, [])
    }
    justPorPersonal.get(idPer).push({
      inicio: String(j.fecha_inicio),
      fin: String(j.fecha_fin),
      motivo: j.motivo || '',
      codigo: j.codigo || '',
      nombre_tipo: j.nombre_tipo || '',
    })
  }

  // 5. Consolidacion analitica de los 21 campos oficiales por funcionario
  const items = personalRows.map((p, idx) => {
    const idPer = Number(p.id_personal)
    const horarios = horariosPorPersonal.get(idPer) || null
    const marcasPorFecha = marcasPorPersonal.get(idPer) || null
    const justificaciones = justPorPersonal.get(idPer) || []

    let diasAsistidos = 0
    let puntuales = 0
    let atrasos = 0
    let minutosAtrasoTotal = 0
    let faltas = 0
    let diasJustificados = 0
    let diasProgramados = 0

    for (const d of diasMes) {
      const tieneHorario = Boolean(horarios && horarios.has(d.diaSemana))
      const marcasDia = marcasPorFecha ? marcasPorFecha.get(d.fechaISO) || null : null
      const tieneJustificacion = justificaciones.some(
        (j) => d.fechaISO >= j.inicio && d.fechaISO <= j.fin,
      )
      const diaEx = diasExcepcionales.get(d.fechaISO) || null
      const esDiaExento = Boolean(diaEx && DiaExcepcional.esExentoDeMarcacion(diaEx.tipo))

      if (esDiaExento && (!marcasDia || marcasDia.length === 0)) {
        // Feriado, actividad/desfile escolar o suspensión total: no exige marcación ni genera descuento
        continue
      }

      if (tieneHorario) {
        diasProgramados += 1
      }

      if (marcasDia && marcasDia.length > 0) {
        const esJust = marcasDia.some((m) => m.estado_asistencia === 'Justificado')
        const marcasAtraso = marcasDia.filter((m) => m.estado_asistencia === 'Atraso')
        const esPuntual = marcasDia.some(
          (m) => m.estado_asistencia === 'Puntual' || m.estado_asistencia === 'Tolerancia',
        )
        const esFalta = marcasDia.some((m) => m.estado_asistencia === 'Falta')

        if (esJust) {
          diasJustificados += 1
        } else if (marcasAtraso.length > 0) {
          diasAsistidos += 1
          atrasos += 1
          minutosAtrasoTotal += Math.max(...marcasAtraso.map((m) => m.minutos_atraso))
        } else if (esPuntual) {
          diasAsistidos += 1
          puntuales += 1
        } else if (esFalta) {
          faltas += 1
        }
      } else if (tieneJustificacion) {
        diasJustificados += 1
      } else if (tieneHorario && fechaLimiteEvaluacion && d.fechaISO <= fechaLimiteEvaluacion) {
        faltas += 1
      }
    }

    const totalDiasProgramados = diasProgramados > 0 ? diasProgramados : diasHabilesMes
    const diasTrabajados = diasAsistidos + diasJustificados
    const cargaHoraria = p.carga_horaria !== null ? Number(p.carga_horaria) : null

    let horasTrabajadas = null
    if (cargaHoraria !== null) {
      if (totalDiasProgramados <= 0) {
        horasTrabajadas = cargaHoraria
      } else {
        const factor = Math.min(1, diasTrabajados / totalDiasProgramados)
        horasTrabajadas = Math.round(cargaHoraria * factor)
      }
    }

    const porcentajeAsistencia =
      totalDiasProgramados > 0
        ? Math.min(100, Math.max(0, Number(((diasTrabajados / totalDiasProgramados) * 100).toFixed(1))))
        : 100

    const descuentoParo = Math.max(0, Number(descuentosParoPorPersonal[idPer] || 0))
    const descuentoOtros = Math.max(0, Number(descuentosOtrosPorPersonal[idPer] || 0))

    const observacionesReporte = resumirObservacionPlanilla(justificaciones, inicioMes, finMes)
    const nombreCompleto = [p.nombres, p.apellido_paterno, p.apellido_materno]
      .filter(Boolean)
      .join(' ')
      .trim()

    return {
      // Columnas oficiales 1 a 21 (Planilla_Asistencia_Mensual_Oficio.xlsx)
      numero_correlativo: idx + 1,
      id_personal: idPer,
      servicio: p.servicio || '40112',
      item: p.item !== null ? Number(p.item) : null,
      item_texto: p.item !== null ? String(p.item) : '-',
      ci: p.ci,
      apellido_paterno: p.apellido_paterno,
      apellido_materno: p.apellido_materno || '',
      nombres: p.nombres,
      cod_cargo: p.codigo_cargo,
      formacion: p.formacion,
      formacion_abreviada: abreviarFormacion(p.formacion),
      categoria: p.categoria,
      anos_servicio: Number(p.anos_servicio || 0),
      especialidad: p.especialidad || '',
      nivel: p.nivel,
      asignatura_grado: p.asignatura_grado || '',
      horas_pagadas: cargaHoraria,
      horas_trabajadas: horasTrabajadas,
      dias_trabajados: diasTrabajados,
      descuento_falta: faltas,
      descuento_paro: descuentoParo,
      descuento_otros: descuentoOtros,
      observaciones_reporte: observacionesReporte,

      // Campos analiticos complementarios para vistas web y resumenes
      nombre_completo: nombreCompleto,
      cargo: p.nombre_cargo,
      tipo_personal: p.tipo_personal,
      rda: p.rda,
      estado_laboral: p.estado_laboral,
      dias_habiles: totalDiasProgramados,
      dias_asistidos: diasAsistidos,
      puntuales,
      atrasos,
      minutos_atraso_total: minutosAtrasoTotal,
      licencias_autorizadas: diasJustificados,
      faltas_injustificadas: faltas,
      porcentaje_asistencia: porcentajeAsistencia,
      estado_cierre: faltas > 0 || minutosAtrasoTotal > 20 ? 'Observado' : 'Conforme',
    }
  })

  return {
    inicioMes,
    finMes,
    diasHabilesMes,
    items,
  }
}

Reporte.obtenerExtractoPersonal = async ({ idPersonal, gestion, mes }) => {
  const diasMes = enumerarDiasMes(gestion, mes)
  const inicioMes = diasMes[0].fechaISO
  const finMes = diasMes[diasMes.length - 1].fechaISO
  const hoyBolivia = obtenerFechaHoyBolivia()

  let fechaLimiteEvaluacion = null
  if (inicioMes <= hoyBolivia) {
    fechaLimiteEvaluacion = finMes > hoyBolivia ? hoyBolivia : finMes
  }

  const [horariosRows] = await db.query(
    `SELECT h.dia_semana, h.hora_entrada, h.hora_salida
     FROM t_asignacion_horario ah
     INNER JOIN t_horario h ON ah.id_horario = h.id_horario
     WHERE ah.id_personal = ?
       AND ah.estado = 'Activo'
       AND h.vigencia_gestion = ?`,
    [idPersonal, gestion],
  )
  const horariosSemana = new Map()
  for (const h of horariosRows) {
    horariosSemana.set(h.dia_semana, {
      hora_entrada: formatearHoraCorta(h.hora_entrada),
      hora_salida: formatearHoraCorta(h.hora_salida),
    })
  }

  const [marcasRows] = await db.query(
    `SELECT fecha, hora_marcada, tipo_marca, minutos_atraso, estado_asistencia, observaciones
     FROM t_asistencia
     WHERE id_personal = ? AND fecha BETWEEN ? AND ?
     ORDER BY fecha ASC, hora_marcada ASC`,
    [idPersonal, inicioMes, finMes],
  )
  const marcasPorFecha = new Map()
  for (const m of marcasRows) {
    const fecha = String(m.fecha)
    if (!marcasPorFecha.has(fecha)) marcasPorFecha.set(fecha, [])
    marcasPorFecha.get(fecha).push({
      hora_marcada: String(m.hora_marcada),
      tipo_marca: m.tipo_marca,
      minutos_atraso: Number(m.minutos_atraso || 0),
      estado_asistencia: m.estado_asistencia,
      observaciones: m.observaciones || '',
    })
  }

  const [justRows] = await db.query(
    `SELECT j.fecha_inicio, j.fecha_fin, j.motivo, tj.codigo, tj.nombre_tipo
     FROM t_justificacion j
     INNER JOIN t_tipo_justificacion tj ON j.id_tipo_justificacion = tj.id_tipo_justificacion
     WHERE j.id_personal = ?
       AND j.estado_aprobacion IN ('Aprobada', 'Aprobado')
       AND j.fecha_fin >= ?
       AND j.fecha_inicio <= ?`,
    [idPersonal, inicioMes, finMes],
  )

  const diasExcepcionales = await DiaExcepcional.getActivasEnRango(inicioMes, finMes)

  const registros = diasMes.map((d) => {
    const horProg = horariosSemana.get(d.diaSemana) || null
    const marcasDia = marcasPorFecha.get(d.fechaISO) || null
    const justAplicable = justRows.find(
      (j) => d.fechaISO >= String(j.fecha_inicio) && d.fechaISO <= String(j.fecha_fin),
    )
    const diaEx = diasExcepcionales.get(d.fechaISO) || null
    const esDiaExento = Boolean(diaEx && DiaExcepcional.esExentoDeMarcacion(diaEx.tipo))

    const horarioOficial = horProg
      ? `${horProg.hora_entrada} - ${horProg.hora_salida}`
      : d.esFinDeSemana
        ? 'Fin de semana'
        : 'Sin horario asignado'

    let horaEntrada = '-'
    let horaSalida = '-'
    let minutosAtraso = 0
    let estado = 'Sin Horario'
    let observacion = ''
    let tieneHorarioProgramado = Boolean(horProg)

    if (marcasDia && marcasDia.length > 0) {
      const marcaEnt = marcasDia.find((m) => m.tipo_marca === 'Entrada') || marcasDia[0]
      const marcaSal = marcasDia.find((m) => m.tipo_marca === 'Salida')
      horaEntrada = formatearHoraCorta(marcaEnt.hora_marcada)
      horaSalida = marcaSal ? formatearHoraCorta(marcaSal.hora_marcada) : '-'
      estado = marcaEnt.estado_asistencia
      minutosAtraso = estado === 'Atraso' ? marcaEnt.minutos_atraso : 0
      observacion = marcaEnt.observaciones
    } else if (esDiaExento) {
      estado = diaEx.etiqueta_tipo
      observacion = `${diaEx.etiqueta_tipo}: ${diaEx.motivo} (sin descuento)`
      tieneHorarioProgramado = false
    } else if (justAplicable) {
      estado = 'Justificado'
      observacion = `${justAplicable.nombre_tipo} (${justAplicable.codigo}): ${justAplicable.motivo}`
    } else if (horProg) {
      if (fechaLimiteEvaluacion && d.fechaISO <= fechaLimiteEvaluacion) {
        estado = 'Falta'
        observacion = 'Inasistencia no justificada'
      } else {
        estado = 'Pendiente'
        observacion = 'Jornada laboral futura'
      }
    } else {
      estado = d.esFinDeSemana ? 'Fin de Semana' : 'Sin Horario'
      observacion = d.esFinDeSemana ? 'Día no laborable' : 'Sin jornada asignada'
    }

    return {
      fecha: d.fechaISO,
      dia: d.diaSemana,
      diaSemana: d.diaSemana,
      tieneHorarioProgramado,
      horarioOficial,
      horaEntrada,
      horaSalida,
      minutosAtraso,
      estado,
      estadoEntrada: estado,
      observacion,
    }
  })

  const diasProgramados = registros.filter((r) => r.tieneHorarioProgramado).length
  const diasAsistidos = registros.filter(
    (r) => r.estado === 'Puntual' || r.estado === 'Tolerancia' || r.estado === 'Atraso',
  ).length
  const diasJustificados = registros.filter((r) => r.estado === 'Justificado').length
  const faltas = registros.filter((r) => r.estado === 'Falta').length
  const atrasos = registros.filter((r) => r.estado === 'Atraso').length
  const minutosAtrasoTotal = registros.reduce((acc, r) => acc + r.minutosAtraso, 0)
  const diasTrabajados = diasAsistidos + diasJustificados
  const porcentaje =
    diasProgramados > 0
      ? Math.min(100, Number(((diasTrabajados / diasProgramados) * 100).toFixed(1)))
      : 100

  return {
    diasProgramados,
    diasAsistidos,
    diasJustificados,
    diasTrabajados,
    faltas,
    atrasos,
    minutosAtraso: minutosAtrasoTotal,
    porcentaje,
    registros,
  }
}

Reporte.generarReporteSemanal = async ({
  fecha = null,
  tipo = 'Todos',
  idPersonal = null,
} = {}) => {
  const hoyBolivia = obtenerFechaHoyBolivia()
  const fechaRef = fecha || hoyBolivia
  const diasSemana = enumerarSemanaLaboral(fechaRef)
  const inicioSemana = diasSemana[0].fechaISO
  const finSemana = diasSemana[diasSemana.length - 1].fechaISO
  const gestiones = [...new Set(diasSemana.map((d) => d.gestion))]

  let fechaLimiteEvaluacion = null
  if (inicioSemana <= hoyBolivia) {
    fechaLimiteEvaluacion = finSemana > hoyBolivia ? hoyBolivia : finSemana
  }

  const paramsPer = []
  let filtrosPer = ''
  if (tipo && tipo !== 'Todos') {
    filtrosPer += ' AND LOWER(c.tipo_personal) = LOWER(?)'
    paramsPer.push(tipo)
  }
  if (idPersonal) {
    filtrosPer += ' AND p.id_personal = ?'
    paramsPer.push(idPersonal)
  }

  const [personalRows, diasExcepcionales] = await Promise.all([
    db
      .query(
        `SELECT
           p.id_personal,
           p.item,
           p.ci,
           p.rda,
           p.apellido_paterno,
           p.apellido_materno,
           p.nombres,
           COALESCE(c.codigo_cargo, '4064') AS codigo_cargo,
           c.nombre_cargo,
           c.tipo_personal,
           p.carga_horaria,
           p.estado_laboral
         FROM t_personal p
         INNER JOIN t_cargo c ON p.id_cargo = c.id_cargo
         WHERE p.estado_laboral <> 'Baja Lógica'
           ${filtrosPer}
         ORDER BY p.id_personal ASC`,
        paramsPer,
      )
      .then(([rows]) => rows),
    DiaExcepcional.getActivasEnRango(inicioSemana, finSemana),
  ])

  const diasEncabezado = diasSemana.map((d) => {
    const diaEx = diasExcepcionales.get(d.fechaISO) || null
    return {
      fechaISO: d.fechaISO,
      diaSemana: d.diaSemana,
      diaCorto: d.diaCorto,
      etiqueta: d.etiqueta,
      tipoExcepcional: diaEx ? diaEx.tipo : null,
      etiquetaExcepcional: diaEx ? diaEx.etiqueta_tipo : null,
      motivoExcepcional: diaEx ? diaEx.motivo : null,
    }
  })

  const diasHabilesSemana = diasSemana.filter((d) => {
    const diaEx = diasExcepcionales.get(d.fechaISO)
    return !(diaEx && DiaExcepcional.esExentoDeMarcacion(diaEx.tipo))
  }).length

  if (personalRows.length === 0) {
    return {
      fechaReferencia: fechaRef,
      inicioSemana,
      finSemana,
      diasHabilesSemana,
      dias: diasEncabezado,
      items: [],
    }
  }

  const filtroPersAsig = idPersonal ? 'AND ah.id_personal = ?' : ''
  const filtroPersMarca = idPersonal ? 'AND id_personal = ?' : ''
  const filtroPersJust = idPersonal ? 'AND j.id_personal = ?' : ''
  const placeholdersGest = gestiones.map(() => '?').join(', ')

  const [[horariosRows], [marcasRows], [justRows]] = await Promise.all([
    db.query(
      `SELECT ah.id_personal, h.dia_semana, h.vigencia_gestion, h.hora_entrada, h.hora_salida
       FROM t_asignacion_horario ah
       INNER JOIN t_horario h ON ah.id_horario = h.id_horario
       WHERE ah.estado = 'Activo'
         AND h.vigencia_gestion IN (${placeholdersGest})
         ${filtroPersAsig}`,
      idPersonal ? [...gestiones, idPersonal] : gestiones,
    ),
    db.query(
      `SELECT id_personal, DATE_FORMAT(fecha, '%Y-%m-%d') AS fecha, hora_marcada, tipo_marca, minutos_atraso, estado_asistencia, observaciones
       FROM t_asistencia
       WHERE fecha BETWEEN ? AND ?
         ${filtroPersMarca}
       ORDER BY fecha ASC, hora_marcada ASC`,
      idPersonal ? [inicioSemana, finSemana, idPersonal] : [inicioSemana, finSemana],
    ),
    db.query(
      `SELECT j.id_personal, DATE_FORMAT(j.fecha_inicio, '%Y-%m-%d') AS fecha_inicio, DATE_FORMAT(j.fecha_fin, '%Y-%m-%d') AS fecha_fin, j.motivo, tj.codigo, tj.nombre_tipo
       FROM t_justificacion j
       INNER JOIN t_tipo_justificacion tj ON j.id_tipo_justificacion = tj.id_tipo_justificacion
       WHERE j.estado_aprobacion IN ('Aprobada', 'Aprobado')
         AND j.fecha_fin >= ?
         AND j.fecha_inicio <= ?
         ${filtroPersJust}`,
      idPersonal ? [inicioSemana, finSemana, idPersonal] : [inicioSemana, finSemana],
    ),
  ])

  const horariosPorPersonal = new Map()
  for (const h of horariosRows) {
    const idPer = Number(h.id_personal)
    if (!horariosPorPersonal.has(idPer)) horariosPorPersonal.set(idPer, new Map())
    horariosPorPersonal.get(idPer).set(`${h.vigencia_gestion}:${h.dia_semana}`, {
      hora_entrada: formatearHoraCorta(h.hora_entrada),
      hora_salida: formatearHoraCorta(h.hora_salida),
    })
  }

  const marcasPorPersonal = new Map()
  for (const m of marcasRows) {
    const idPer = Number(m.id_personal)
    const f = String(m.fecha)
    if (!marcasPorPersonal.has(idPer)) marcasPorPersonal.set(idPer, new Map())
    const porFecha = marcasPorPersonal.get(idPer)
    if (!porFecha.has(f)) porFecha.set(f, [])
    porFecha.get(f).push({
      hora_marcada: String(m.hora_marcada),
      tipo_marca: m.tipo_marca,
      minutos_atraso: Number(m.minutos_atraso || 0),
      estado_asistencia: m.estado_asistencia,
      observaciones: m.observaciones || '',
    })
  }

  const justPorPersonal = new Map()
  for (const j of justRows) {
    const idPer = Number(j.id_personal)
    if (!justPorPersonal.has(idPer)) justPorPersonal.set(idPer, [])
    justPorPersonal.get(idPer).push({
      inicio: String(j.fecha_inicio),
      fin: String(j.fecha_fin),
      motivo: j.motivo || '',
      codigo: j.codigo || '',
      nombre_tipo: j.nombre_tipo || '',
    })
  }

  const items = personalRows.map((p, idx) => {
    const idPer = Number(p.id_personal)
    const horarios = horariosPorPersonal.get(idPer) || null
    const marcasPorFecha = marcasPorPersonal.get(idPer) || null
    const justificaciones = justPorPersonal.get(idPer) || []

    let diasProgramados = 0
    let diasAsistidos = 0
    let puntuales = 0
    let atrasos = 0
    let minutosAtrasoTotal = 0
    let diasJustificados = 0
    let faltas = 0

    const detalleDias = diasSemana.map((d) => {
      const horProg = horarios ? horarios.get(`${d.gestion}:${d.diaSemana}`) || null : null
      const marcasDia = marcasPorFecha ? marcasPorFecha.get(d.fechaISO) || null : null
      const justAplicable = justificaciones.find(
        (j) => d.fechaISO >= j.inicio && d.fechaISO <= j.fin,
      )
      const diaEx = diasExcepcionales.get(d.fechaISO) || null
      const esExento = Boolean(diaEx && DiaExcepcional.esExentoDeMarcacion(diaEx.tipo))

      let estado = 'Sin Horario'
      let horaEntrada = null
      let horaSalida = null
      let minutosAtraso = 0
      let esVirtual = false
      let codigoLicencia = ''
      let observacion = ''

      if (marcasDia && marcasDia.length > 0) {
        if (horProg) diasProgramados += 1
        const marcaEnt = marcasDia.find((m) => m.tipo_marca === 'Entrada') || marcasDia[0]
        const marcaSal = marcasDia.find((m) => m.tipo_marca === 'Salida')
        horaEntrada = formatearHoraCorta(marcaEnt.hora_marcada)
        horaSalida = marcaSal ? formatearHoraCorta(marcaSal.hora_marcada) : null
        estado = marcaEnt.estado_asistencia
        minutosAtraso = estado === 'Atraso' ? marcaEnt.minutos_atraso : 0
        esVirtual = marcasDia.some((m) =>
          String(m.observaciones || '').toLowerCase().includes('modalidad virtual'),
        )
        observacion = marcaEnt.observaciones || ''

        if (estado === 'Justificado') {
          diasJustificados += 1
          codigoLicencia = justAplicable?.codigo || 'LIC'
        } else if (estado === 'Atraso') {
          diasAsistidos += 1
          atrasos += 1
          minutosAtrasoTotal += minutosAtraso
        } else if (estado === 'Puntual' || estado === 'Tolerancia') {
          diasAsistidos += 1
          puntuales += 1
        } else if (estado === 'Falta') {
          faltas += 1
        }
      } else if (esExento) {
        estado = diaEx.etiqueta_tipo
        observacion = `${diaEx.etiqueta_tipo}: ${diaEx.motivo} (sin descuento)`
      } else if (justAplicable) {
        if (horProg) diasProgramados += 1
        diasJustificados += 1
        estado = 'Justificado'
        codigoLicencia = justAplicable.codigo || 'LIC'
        observacion = `${justAplicable.nombre_tipo} (${codigoLicencia}): ${justAplicable.motivo}`
      } else if (horProg) {
        diasProgramados += 1
        if (fechaLimiteEvaluacion && d.fechaISO <= fechaLimiteEvaluacion) {
          estado = 'Falta'
          faltas += 1
          observacion = 'Inasistencia no justificada'
        } else {
          estado = 'Pendiente'
          observacion = 'Jornada laboral futura'
        }
      } else {
        observacion = 'Sin jornada asignada'
      }

      return {
        fecha: d.fechaISO,
        diaCorto: d.diaCorto,
        diaSemana: d.diaSemana,
        estado,
        horaEntrada,
        horaSalida,
        minutosAtraso,
        esVirtual,
        codigoLicencia,
        observacion,
      }
    })

    const totalDiasProgramados = diasProgramados > 0 ? diasProgramados : diasHabilesSemana
    const diasTrabajados = diasAsistidos + diasJustificados
    const porcentajeAsistencia =
      totalDiasProgramados > 0
        ? Math.min(100, Math.max(0, Number(((diasTrabajados / totalDiasProgramados) * 100).toFixed(1))))
        : 100
    const nombreCompleto = [p.nombres, p.apellido_paterno, p.apellido_materno]
      .filter(Boolean)
      .join(' ')
      .trim()

    return {
      numero_correlativo: idx + 1,
      id_personal: idPer,
      item: p.item !== null ? Number(p.item) : null,
      ci: p.ci,
      rda: p.rda,
      nombres: p.nombres,
      apellido_paterno: p.apellido_paterno,
      apellido_materno: p.apellido_materno || '',
      nombre_completo: nombreCompleto,
      cod_cargo: p.codigo_cargo,
      cargo: p.nombre_cargo,
      tipo_personal: p.tipo_personal,
      carga_horaria: p.carga_horaria !== null ? Number(p.carga_horaria) : null,
      dias_habiles: totalDiasProgramados,
      dias_asistidos: diasAsistidos,
      dias_trabajados: diasTrabajados,
      puntuales,
      atrasos,
      minutos_atraso_total: minutosAtrasoTotal,
      licencias_autorizadas: diasJustificados,
      faltas_injustificadas: faltas,
      descuento_falta: faltas,
      porcentaje_asistencia: porcentajeAsistencia,
      estado_cierre: faltas > 0 || minutosAtrasoTotal > 20 ? 'Observado' : 'Conforme',
      dias: detalleDias,
    }
  })

  return {
    fechaReferencia: fechaRef,
    inicioSemana,
    finSemana,
    diasHabilesSemana,
    dias: diasEncabezado,
    items,
  }
}

module.exports = Reporte
