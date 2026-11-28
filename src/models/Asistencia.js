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

module.exports = Asistencia
