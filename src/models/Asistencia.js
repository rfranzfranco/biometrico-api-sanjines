const db = require('../config/db')

const Asistencia = {}

const BASE_ASISTENCIA_SELECT = `
  SELECT
    a.id_asistencia,
    a.id_personal,
    a.id_horario,
    a.id_justificacion,
    a.fecha,
    a.hora_marcada,
    a.tipo_marca,
    a.minutos_atraso,
    a.estado_asistencia,
    a.observaciones,
    p.ci,
    p.rda,
    p.nombres,
    p.apellido_paterno,
    p.apellido_materno,
    p.especialidad,
    p.item,
    c.nombre_cargo,
    c.tipo_personal,
    s.nivel,
    h.hora_entrada AS hora_entrada_oficial,
    h.hora_salida AS hora_salida_oficial,
    t.nombre_turno
  FROM t_asistencia a
  INNER JOIN t_personal p ON a.id_personal = p.id_personal
  INNER JOIN t_cargo c ON p.id_cargo = c.id_cargo
  INNER JOIN t_servicio_educativo s ON p.servicio = s.codigo_servicio
  LEFT JOIN t_horario h ON a.id_horario = h.id_horario
  LEFT JOIN t_turno t ON h.id_turno = t.id_turno
`

function formatearHoraCorta(valor) {
  if (!valor) return ''
  const str = String(valor).trim()
  const partes = str.split(':')
  if (partes.length >= 2) {
    return `${partes[0].padStart(2, '0')}:${partes[1].padStart(2, '0')}`
  }
  return str
}

function obtenerIniciales(nombres, apellidoPaterno) {
  const n = String(nombres || '').trim().charAt(0).toUpperCase()
  const a = String(apellidoPaterno || '').trim().charAt(0).toUpperCase()
  return `${n}${a}` || 'FS'
}

Asistencia.formatearFila = (row) => {
  if (!row) return null
  const nombreCompleto = [row.nombres, row.apellido_paterno, row.apellido_materno]
    .filter(Boolean)
    .join(' ')
    .trim()

  return {
    id_asistencia: Number(row.id_asistencia),
    id_personal: Number(row.id_personal),
    id_horario: row.id_horario !== null ? Number(row.id_horario) : null,
    id_justificacion: row.id_justificacion !== null ? Number(row.id_justificacion) : null,
    fecha: String(row.fecha),
    hora_marcada: String(row.hora_marcada),
    horaFormateada: formatearHoraCorta(row.hora_marcada),
    tipo_marca: row.tipo_marca,
    minutos_atraso: Number(row.minutos_atraso || 0),
    estado_asistencia: row.estado_asistencia,
    observaciones: row.observaciones || '',
    nombre_funcionario: nombreCompleto,
    iniciales: obtenerIniciales(row.nombres, row.apellido_paterno),
    ci: row.ci,
    rda: row.rda,
    cargo: row.nombre_cargo,
    tipo_personal: row.tipo_personal,
    nivel: row.nivel,
    especialidad: row.especialidad || '',
    item: row.item !== null ? Number(row.item) : null,
    hora_entrada_oficial: row.hora_entrada_oficial ? formatearHoraCorta(row.hora_entrada_oficial) : null,
    hora_salida_oficial: row.hora_salida_oficial ? formatearHoraCorta(row.hora_salida_oficial) : null,
    nombre_turno: row.nombre_turno || null,
  }
}

Asistencia.getAll = async ({
  fecha = '',
  desde = '',
  hasta = '',
  id_personal = null,
  estado = '',
  tipo_marca = '',
  limit = 500,
} = {}) => {
  const condiciones = []
  const params = []

  if (fecha) {
    condiciones.push('a.fecha = ?')
    params.push(fecha)
  } else {
    if (desde) {
      condiciones.push('a.fecha >= ?')
      params.push(desde)
    }
    if (hasta) {
      condiciones.push('a.fecha <= ?')
      params.push(hasta)
    }
  }

  if (id_personal) {
    condiciones.push('a.id_personal = ?')
    params.push(id_personal)
  }

  if (estado && estado !== 'Todos') {
    condiciones.push('LOWER(a.estado_asistencia) = LOWER(?)')
    params.push(estado)
  }

  if (tipo_marca && tipo_marca !== 'Todos') {
    condiciones.push('LOWER(a.tipo_marca) = LOWER(?)')
    params.push(tipo_marca)
  }

  const whereClause = condiciones.length > 0 ? `WHERE ${condiciones.join(' AND ')}` : ''
  const limiteSeguro = Math.min(Math.max(Number(limit) || 500, 1), 2000)

  const [rows] = await db.query(
    `${BASE_ASISTENCIA_SELECT}
     ${whereClause}
     ORDER BY a.fecha DESC, a.hora_marcada DESC, a.id_asistencia DESC
     LIMIT ?`,
    [...params, limiteSeguro],
  )

  return rows.map(Asistencia.formatearFila)
}

Asistencia.getById = async (idAsistencia) => {
  const [rows] = await db.query(`${BASE_ASISTENCIA_SELECT} WHERE a.id_asistencia = ? LIMIT 1`, [
    idAsistencia,
  ])
  return Asistencia.formatearFila(rows[0])
}

Asistencia.getHorarioDiaPersonal = async (idPersonal, diaSemana, gestion) => {
  const [rows] = await db.query(
    `SELECT
       h.id_horario,
       h.id_turno,
       h.dia_semana,
       h.hora_entrada,
       h.hora_salida,
       h.vigencia_gestion,
       t.nombre_turno,
       COALESCE(t.tolerancia_minutos, 5) AS tolerancia_minutos
     FROM t_asignacion_horario ah
     INNER JOIN t_horario h ON ah.id_horario = h.id_horario
     INNER JOIN t_turno t ON h.id_turno = t.id_turno
     WHERE ah.id_personal = ?
       AND ah.estado = 'Activo'
       AND h.dia_semana = ?
       AND h.vigencia_gestion = ?
     ORDER BY ah.id_asignacion DESC
     LIMIT 1`,
    [idPersonal, diaSemana, gestion],
  )

  if (!rows[0]) return null
  return {
    id_horario: Number(rows[0].id_horario),
    id_turno: Number(rows[0].id_turno),
    dia_semana: rows[0].dia_semana,
    hora_entrada: formatearHoraCorta(rows[0].hora_entrada),
    hora_salida: formatearHoraCorta(rows[0].hora_salida),
    vigencia_gestion: Number(rows[0].vigencia_gestion),
    nombre_turno: rows[0].nombre_turno,
    tolerancia_minutos: Number(rows[0].tolerancia_minutos),
  }
}

Asistencia.getMarcasDiaPersonal = async (idPersonal, fechaISO) => {
  const [rows] = await db.query(
    `${BASE_ASISTENCIA_SELECT}
     WHERE a.id_personal = ? AND a.fecha = ?
     ORDER BY a.hora_marcada ASC, a.id_asistencia ASC`,
    [idPersonal, fechaISO],
  )
  return rows.map(Asistencia.formatearFila)
}

Asistencia.create = async ({
  id_personal,
  id_horario,
  fecha,
  hora_marcada,
  tipo_marca,
  minutos_atraso,
  estado_asistencia,
  observaciones,
}) => {
  const [result] = await db.query(
    `INSERT INTO t_asistencia
       (id_personal, id_horario, fecha, hora_marcada, tipo_marca, minutos_atraso, estado_asistencia, observaciones)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id_personal,
      id_horario || null,
      fecha,
      hora_marcada,
      tipo_marca,
      minutos_atraso,
      estado_asistencia,
      observaciones || null,
    ],
  )
  return Asistencia.getById(result.insertId)
}

Asistencia.contarProgramadosDia = async (diaSemana, gestion, idPersonal = null) => {
  const params = [diaSemana, gestion]
  let filtroPersonal = ''
  if (idPersonal) {
    filtroPersonal = 'AND ah.id_personal = ?'
    params.push(idPersonal)
  }

  const [rows] = await db.query(
    `SELECT COUNT(DISTINCT ah.id_personal) AS total
     FROM t_asignacion_horario ah
     INNER JOIN t_horario h ON ah.id_horario = h.id_horario
     INNER JOIN t_personal p ON ah.id_personal = p.id_personal
     WHERE ah.estado = 'Activo'
       AND p.estado_laboral <> 'Baja Lógica'
       AND h.dia_semana = ?
       AND h.vigencia_gestion = ?
       ${filtroPersonal}`,
    params,
  )
  return Number(rows[0]?.total || 0)
}

Asistencia.getProgramadosDia = async (diaSemana, gestion) => {
  const [rows] = await db.query(
    `SELECT
       p.id_personal,
       p.nombres,
       p.apellido_paterno,
       p.apellido_materno,
       p.ci,
       p.especialidad,
       p.estado_laboral,
       c.nombre_cargo,
       c.tipo_personal,
       MIN(h.hora_entrada) AS hora_entrada,
       MAX(h.hora_salida) AS hora_salida,
       (SELECT COUNT(*) FROM t_huella_biometrica hb WHERE hb.id_personal = p.id_personal) AS cantidad_huellas
     FROM t_asignacion_horario ah
     INNER JOIN t_horario h ON ah.id_horario = h.id_horario
     INNER JOIN t_personal p ON ah.id_personal = p.id_personal
     INNER JOIN t_cargo c ON p.id_cargo = c.id_cargo
     WHERE ah.estado = 'Activo'
       AND p.estado_laboral <> 'Baja Lógica'
       AND h.dia_semana = ?
       AND h.vigencia_gestion = ?
     GROUP BY
       p.id_personal, p.nombres, p.apellido_paterno, p.apellido_materno,
       p.ci, p.especialidad, p.estado_laboral, c.nombre_cargo, c.tipo_personal
     ORDER BY hora_entrada ASC, p.apellido_paterno ASC, p.nombres ASC`,
    [diaSemana, gestion],
  )

  return rows.map((row) => {
    const nombreCompleto = [row.nombres, row.apellido_paterno, row.apellido_materno]
      .filter(Boolean)
      .join(' ')
      .trim()
    const cantidadHuellas = Number(row.cantidad_huellas || 0)
    return {
      id_personal: Number(row.id_personal),
      nombreCompleto,
      iniciales: obtenerIniciales(row.nombres, row.apellido_paterno),
      ci: row.ci || '',
      cargo: row.nombre_cargo || 'Personal',
      tipo_personal: row.tipo_personal || 'Docente',
      especialidad: row.especialidad || '',
      estado_laboral: row.estado_laboral || 'Activo',
      hora_entrada_oficial: formatearHoraCorta(row.hora_entrada),
      hora_salida_oficial: formatearHoraCorta(row.hora_salida),
      cantidad_huellas: cantidadHuellas,
      tiene_huella: cantidadHuellas > 0,
    }
  })
}

Asistencia.getResumenPlantel = async (gestion) => {
  const [rows] = await db.query(
    `SELECT
       COUNT(*) AS total_vigentes,
       SUM(CASE WHEN p.estado_laboral = 'Activo' THEN 1 ELSE 0 END) AS total_activos,
       SUM(CASE WHEN p.estado_laboral = 'Licencia' THEN 1 ELSE 0 END) AS total_en_licencia,
       SUM(CASE WHEN COALESCE(hb.cnt, 0) > 0 THEN 1 ELSE 0 END) AS con_huella,
       SUM(CASE WHEN COALESCE(hb.cnt, 0) = 0 THEN 1 ELSE 0 END) AS sin_huella,
       SUM(CASE WHEN COALESCE(hr.cnt, 0) > 0 THEN 1 ELSE 0 END) AS con_horario,
       SUM(CASE WHEN COALESCE(hr.cnt, 0) = 0 THEN 1 ELSE 0 END) AS sin_horario
     FROM t_personal p
     LEFT JOIN (
       SELECT id_personal, COUNT(*) AS cnt
       FROM t_huella_biometrica
       GROUP BY id_personal
     ) hb ON hb.id_personal = p.id_personal
     LEFT JOIN (
       SELECT ah.id_personal, COUNT(DISTINCT h.dia_semana) AS cnt
       FROM t_asignacion_horario ah
       INNER JOIN t_horario h ON ah.id_horario = h.id_horario
       WHERE ah.estado = 'Activo' AND h.vigencia_gestion = ?
       GROUP BY ah.id_personal
     ) hr ON hr.id_personal = p.id_personal
     WHERE p.estado_laboral <> 'Baja Lógica'`,
    [gestion],
  )

  const r = rows[0] || {}
  return {
    totalVigentes: Number(r.total_vigentes || 0),
    totalActivos: Number(r.total_activos || 0),
    totalEnLicencia: Number(r.total_en_licencia || 0),
    conHuella: Number(r.con_huella || 0),
    sinHuella: Number(r.sin_huella || 0),
    conHorario: Number(r.con_horario || 0),
    sinHorario: Number(r.sin_horario || 0),
  }
}

Asistencia.getLicenciasVigentesFecha = async (fechaISO) => {
  const [rows] = await db.query(
    `SELECT
       j.id_justificacion,
       j.id_personal,
       j.fecha_inicio,
       j.fecha_fin,
       (DATEDIFF(j.fecha_fin, j.fecha_inicio) + 1) AS dias_solicitados,
       j.motivo,
       tj.nombre_tipo,
       tj.codigo AS tipo_codigo,
       p.nombres,
       p.apellido_paterno,
       p.apellido_materno,
       p.ci,
       c.nombre_cargo
     FROM t_justificacion j
     INNER JOIN t_tipo_justificacion tj ON j.id_tipo_justificacion = tj.id_tipo_justificacion
     INNER JOIN t_personal p ON j.id_personal = p.id_personal
     INNER JOIN t_cargo c ON p.id_cargo = c.id_cargo
     WHERE j.estado_aprobacion IN ('Aprobada', 'Aprobado')
       AND j.fecha_inicio <= ?
       AND ? <= j.fecha_fin
       AND p.estado_laboral <> 'Baja Lógica'
     ORDER BY j.fecha_inicio ASC, p.apellido_paterno ASC`,
    [fechaISO, fechaISO],
  )

  return rows.map((row) => ({
    id_justificacion: Number(row.id_justificacion),
    id_personal: Number(row.id_personal),
    nombreCompleto: [row.nombres, row.apellido_paterno, row.apellido_materno]
      .filter(Boolean)
      .join(' ')
      .trim(),
    iniciales: obtenerIniciales(row.nombres, row.apellido_paterno),
    ci: row.ci || '',
    cargo: row.nombre_cargo || 'Personal',
    tipo_licencia: row.nombre_tipo || 'Licencia',
    tipo_codigo: row.tipo_codigo || '',
    fecha_inicio: String(row.fecha_inicio),
    fecha_fin: String(row.fecha_fin),
    dias_solicitados: Number(row.dias_solicitados || 1),
    motivo: row.motivo || '',
  }))
}

Asistencia.getResumenJustificaciones = async (anio, mes, idPersonal = null) => {
  const mesStr = String(mes).padStart(2, '0')
  const prefijoMes = `${anio}-${mesStr}-%`
  const filtroPers = idPersonal ? 'AND j.id_personal = ?' : ''
  const paramsConteo = idPersonal ? [prefijoMes, prefijoMes, idPersonal] : [prefijoMes, prefijoMes]

  const [conteos] = await db.query(
    `SELECT
       COUNT(*) AS total_historico,
       SUM(CASE WHEN j.estado_aprobacion = 'Pendiente' THEN 1 ELSE 0 END) AS pendientes,
       SUM(CASE WHEN j.estado_aprobacion IN ('Aprobada', 'Aprobado') THEN 1 ELSE 0 END) AS aprobadas_total,
       SUM(CASE WHEN j.estado_aprobacion IN ('Rechazada', 'Rechazado') THEN 1 ELSE 0 END) AS rechazadas_total,
       SUM(CASE WHEN j.fecha_solicitud LIKE ? THEN 1 ELSE 0 END) AS solicitadas_mes,
       SUM(CASE WHEN j.fecha_solicitud LIKE ? AND j.estado_aprobacion IN ('Rechazada', 'Rechazado') THEN 1 ELSE 0 END) AS rechazadas_mes
     FROM t_justificacion j
     WHERE 1 = 1 ${filtroPers}`,
    paramsConteo,
  )

  const c = conteos[0] || {}
  const whereLista = idPersonal
    ? 'WHERE j.id_personal = ?'
    : "WHERE j.estado_aprobacion = 'Pendiente'"
  const paramsLista = idPersonal ? [idPersonal] : []

  const [recientesRows] = await db.query(
    `SELECT
       j.id_justificacion,
       j.id_personal,
       j.fecha_solicitud,
       j.fecha_inicio,
       j.fecha_fin,
       (DATEDIFF(j.fecha_fin, j.fecha_inicio) + 1) AS dias_solicitados,
       j.motivo,
       j.estado_aprobacion,
       tj.nombre_tipo,
       tj.codigo AS tipo_codigo,
       p.nombres,
       p.apellido_paterno,
       p.apellido_materno,
       c.nombre_cargo
     FROM t_justificacion j
     INNER JOIN t_tipo_justificacion tj ON j.id_tipo_justificacion = tj.id_tipo_justificacion
     INNER JOIN t_personal p ON j.id_personal = p.id_personal
     INNER JOIN t_cargo c ON p.id_cargo = c.id_cargo
     ${whereLista}
     ORDER BY j.fecha_solicitud DESC, j.id_justificacion DESC
     LIMIT 6`,
    paramsLista,
  )

  const lista = recientesRows.map((row) => ({
    id_justificacion: Number(row.id_justificacion),
    id_personal: Number(row.id_personal),
    nombreCompleto: [row.nombres, row.apellido_paterno, row.apellido_materno]
      .filter(Boolean)
      .join(' ')
      .trim(),
    iniciales: obtenerIniciales(row.nombres, row.apellido_paterno),
    cargo: row.nombre_cargo || 'Personal',
    tipo_licencia: row.nombre_tipo || 'Licencia',
    tipo_codigo: row.tipo_codigo || '',
    fecha_solicitud: String(row.fecha_solicitud),
    fecha_inicio: String(row.fecha_inicio),
    fecha_fin: String(row.fecha_fin),
    dias_solicitados: Number(row.dias_solicitados || 1),
    estado: row.estado_aprobacion,
    motivo: row.motivo || '',
  }))

  return {
    total: Number(c.total_historico || 0),
    pendientes: Number(c.pendientes || 0),
    aprobadas: Number(c.aprobadas_total || 0),
    rechazadas: Number(c.rechazadas_total || 0),
    solicitadasMes: Number(c.solicitadas_mes || 0),
    rechazadasMes: Number(c.rechazadas_mes || 0),
    lista,
  }
}

Asistencia.getSerieUltimosDiasHabiles = async (fechasHabiles, gestion) => {
  if (!Array.isArray(fechasHabiles) || fechasHabiles.length === 0) return []

  const fechaDesde = fechasHabiles[0].fechaISO
  const fechaHasta = fechasHabiles[fechasHabiles.length - 1].fechaISO

  const [[progRows], [marcasRows], [licRows]] = await Promise.all([
    db.query(
      `SELECT h.dia_semana, COUNT(DISTINCT ah.id_personal) AS total
       FROM t_asignacion_horario ah
       INNER JOIN t_horario h ON ah.id_horario = h.id_horario
       INNER JOIN t_personal p ON ah.id_personal = p.id_personal
       WHERE ah.estado = 'Activo'
         AND p.estado_laboral <> 'Baja Lógica'
         AND h.vigencia_gestion = ?
       GROUP BY h.dia_semana`,
      [gestion],
    ),
    db.query(
      `SELECT a.fecha, a.id_personal, a.estado_asistencia
       FROM t_asistencia a
       WHERE a.tipo_marca = 'Entrada'
         AND a.fecha BETWEEN ? AND ?`,
      [fechaDesde, fechaHasta],
    ),
    db.query(
      `SELECT j.id_personal, j.fecha_inicio, j.fecha_fin
       FROM t_justificacion j
       INNER JOIN t_personal p ON j.id_personal = p.id_personal
       WHERE j.estado_aprobacion IN ('Aprobada', 'Aprobado')
         AND p.estado_laboral <> 'Baja Lógica'
         AND j.fecha_fin >= ?
         AND j.fecha_inicio <= ?`,
      [fechaDesde, fechaHasta],
    ),
  ])

  const progPorDia = new Map(progRows.map((r) => [r.dia_semana, Number(r.total || 0)]))

  return fechasHabiles.map((d) => {
    const programados = progPorDia.get(d.diaSemana) || 0
    const puntualesSet = new Set()
    const atrasosSet = new Set()
    const licenciasSet = new Set()

    for (const lic of licRows) {
      if (String(lic.fecha_inicio) <= d.fechaISO && d.fechaISO <= String(lic.fecha_fin)) {
        licenciasSet.add(Number(lic.id_personal))
      }
    }

    for (const m of marcasRows) {
      if (String(m.fecha) !== d.fechaISO) continue
      const idP = Number(m.id_personal)
      if (m.estado_asistencia === 'Justificado') {
        licenciasSet.add(idP)
      } else if (m.estado_asistencia === 'Atraso') {
        atrasosSet.add(idP)
      } else if (m.estado_asistencia === 'Puntual' || m.estado_asistencia === 'Tolerancia') {
        puntualesSet.add(idP)
      }
    }

    // Evitar doble conteo si un funcionario tiene marca y licencia en la misma fecha
    for (const idP of puntualesSet) licenciasSet.delete(idP)
    for (const idP of atrasosSet) {
      puntualesSet.delete(idP)
      licenciasSet.delete(idP)
    }

    const puntuales = puntualesSet.size
    const atrasos = atrasosSet.size
    const licencias = licenciasSet.size
    const sinRegistro = Math.max(0, programados - puntuales - atrasos - licencias)

    return {
      fecha: d.fechaISO,
      diaSemana: d.diaSemana,
      etiqueta: d.etiqueta,
      programados,
      puntuales,
      atrasos,
      licencias,
      sinRegistro,
    }
  })
}

module.exports = Asistencia
