const db = require('../config/db')

const Horario = {}

const DIAS_BASE_SEMANA = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes']

function formatearHoraCorta(valorTime) {
  if (!valorTime) return '08:00'
  const str = String(valorTime).trim()
  const partes = str.split(':')
  if (partes.length >= 2) {
    return `${partes[0].padStart(2, '0')}:${partes[1].padStart(2, '0')}`
  }
  return str
}

function formatearHoraSql(valorTime) {
  const corta = formatearHoraCorta(valorTime)
  return `${corta}:00`
}

function obtenerIniciales(nombres, apellidoPaterno) {
  const n = String(nombres || '').trim().charAt(0).toUpperCase()
  const a = String(apellidoPaterno || '').trim().charAt(0).toUpperCase()
  return `${n}${a}` || 'P'
}

/**
 * Busca una franja horaria existente o la crea respetando uq_horario_franja
 * para garantizar cero duplicados en t_horario.
 */
async function obtenerOCrearFranja(conn, { idTurno, diaSemana, horaEntrada, horaSalida, gestion }) {
  const entradaSql = formatearHoraSql(horaEntrada)
  const salidaSql = formatearHoraSql(horaSalida)

  const [existentes] = await conn.query(
    `SELECT id_horario
     FROM t_horario
     WHERE id_turno = ?
       AND dia_semana = ?
       AND hora_entrada = ?
       AND hora_salida = ?
       AND vigencia_gestion = ?
     LIMIT 1`,
    [idTurno, diaSemana, entradaSql, salidaSql, gestion],
  )

  if (existentes.length > 0) {
    return Number(existentes[0].id_horario)
  }

  try {
    const [inserted] = await conn.query(
      `INSERT INTO t_horario (id_turno, dia_semana, hora_entrada, hora_salida, vigencia_gestion)
       VALUES (?, ?, ?, ?, ?)`,
      [idTurno, diaSemana, entradaSql, salidaSql, gestion],
    )
    return Number(inserted.insertId)
  } catch (err) {
    if (err?.code === 'ER_DUP_ENTRY') {
      const [retry] = await conn.query(
        `SELECT id_horario
         FROM t_horario
         WHERE id_turno = ?
           AND dia_semana = ?
           AND hora_entrada = ?
           AND hora_salida = ?
           AND vigencia_gestion = ?
         LIMIT 1`,
        [idTurno, diaSemana, entradaSql, salidaSql, gestion],
      )
      if (retry.length > 0) return Number(retry[0].id_horario)
    }
    throw err
  }
}

/**
 * Reactiva una asignacion previa del mismo (id_personal, id_horario) o inserta una nueva.
 * Nunca elimina fisicamente filas historicas.
 */
async function asignarFranjaAPersonal(conn, idPersonal, idHorario) {
  const [previas] = await conn.query(
    `SELECT id_asignacion
     FROM t_asignacion_horario
     WHERE id_personal = ? AND id_horario = ?
     ORDER BY id_asignacion DESC
     LIMIT 1`,
    [idPersonal, idHorario],
  )

  if (previas.length > 0) {
    await conn.query(
      `UPDATE t_asignacion_horario
       SET estado = 'Activo', fecha_asignacion = NOW()
       WHERE id_asignacion = ?`,
      [previas[0].id_asignacion],
    )
    return Number(previas[0].id_asignacion)
  }

  const [inserted] = await conn.query(
    `INSERT INTO t_asignacion_horario (id_personal, id_horario, estado)
     VALUES (?, ?, 'Activo')`,
    [idPersonal, idHorario],
  )
  return Number(inserted.insertId)
}

Horario.getNomina = async ({ gestion = 2026, q = '', estado = 'Todos' } = {}) => {
  const [rows] = await db.query(
    `SELECT
       p.id_personal,
       p.nombres,
       p.apellido_paterno,
       p.apellido_materno,
       p.ci,
       p.rda,
       p.item,
       p.carga_horaria,
       p.especialidad,
       p.estado_laboral,
       c.nombre_cargo,
       c.tipo_personal,
       s.nivel,
       COUNT(DISTINCT CASE
         WHEN ah.estado = 'Activo' AND h.vigencia_gestion = ? THEN h.dia_semana
         ELSE NULL
       END) AS total_dias_laborales
     FROM t_personal p
     INNER JOIN t_cargo c ON p.id_cargo = c.id_cargo
     INNER JOIN t_servicio_educativo s ON p.servicio = s.codigo_servicio
     LEFT JOIN t_asignacion_horario ah ON ah.id_personal = p.id_personal AND ah.estado = 'Activo'
     LEFT JOIN t_horario h ON ah.id_horario = h.id_horario AND h.vigencia_gestion = ?
     WHERE p.estado_laboral <> 'Baja Lógica'
     GROUP BY
       p.id_personal, p.nombres, p.apellido_paterno, p.apellido_materno,
       p.ci, p.rda, p.item, p.carga_horaria, p.especialidad, p.estado_laboral,
       c.nombre_cargo, c.tipo_personal, s.nivel
     ORDER BY total_dias_laborales DESC, p.id_personal ASC`,
    [gestion, gestion],
  )

  let lista = rows.map((row) => {
    const totalDiasLaborales = Number(row.total_dias_laborales || 0)
    const tieneHorario = totalDiasLaborales > 0
    const nombreCompleto = [row.nombres, row.apellido_paterno, row.apellido_materno]
      .filter(Boolean)
      .join(' ')
      .trim()

    return {
      id_personal: Number(row.id_personal),
      nombreCompleto,
      iniciales: obtenerIniciales(row.nombres, row.apellido_paterno),
      cargo: row.nombre_cargo,
      tipo: row.tipo_personal === 'Administrativo' ? 'Administrativo' : 'Docente',
      ci: row.ci,
      rda: row.rda,
      item: row.item !== null ? Number(row.item) : null,
      carga_horaria: row.carga_horaria !== null ? Number(row.carga_horaria) : null,
      nivel: row.nivel,
      especialidad: row.especialidad || '',
      estado_laboral: row.estado_laboral,
      tieneHorario,
      totalDiasLaborales,
      estadoHorarioTexto: tieneHorario ? 'Asignado' : 'Pendiente',
    }
  })

  if (q && q.trim()) {
    const term = q.trim().toLowerCase()
    lista = lista.filter(
      (item) =>
        item.nombreCompleto.toLowerCase().includes(term) ||
        item.cargo.toLowerCase().includes(term) ||
        item.ci.toLowerCase().includes(term) ||
        item.rda.toLowerCase().includes(term),
    )
  }

  const estNorm = String(estado || 'Todos').trim().toLowerCase()
  if (estNorm === 'asignados' || estNorm === 'asignado') {
    lista = lista.filter((item) => item.tieneHorario)
  } else if (estNorm === 'pendientes' || estNorm === 'pendiente') {
    lista = lista.filter((item) => !item.tieneHorario)
  }

  return lista
}

Horario.getProgramacionPorPersonal = async (idPersonal, gestion = 2026) => {
  const [turnos] = await db.query(
    'SELECT id_turno, nombre_turno, tolerancia_minutos FROM t_turno ORDER BY id_turno ASC',
  )
  const turnoDefecto = turnos[0] || {
    id_turno: 1,
    nombre_turno: 'Mañana',
    tolerancia_minutos: 5,
  }

  const [rows] = await db.query(
    `SELECT
       ah.id_asignacion,
       ah.id_personal,
       ah.id_horario,
       h.id_turno,
       h.dia_semana,
       h.hora_entrada,
       h.hora_salida,
       h.vigencia_gestion,
       t.nombre_turno,
       t.tolerancia_minutos
     FROM t_asignacion_horario ah
     INNER JOIN t_horario h ON ah.id_horario = h.id_horario
     INNER JOIN t_turno t ON h.id_turno = t.id_turno
     WHERE ah.id_personal = ?
       AND h.vigencia_gestion = ?
       AND ah.estado = 'Activo'
     ORDER BY ah.id_asignacion ASC`,
    [idPersonal, gestion],
  )

  const porDia = new Map()
  for (const row of rows) {
    porDia.set(row.dia_semana, row)
  }

  const diasAIncluir = [...DIAS_BASE_SEMANA]
  if (porDia.has('Sábado')) {
    diasAIncluir.push('Sábado')
  }

  return diasAIncluir.map((dia) => {
    const asig = porDia.get(dia)
    if (asig) {
      return {
        diaSemana: dia,
        esLaboral: true,
        horaEntrada: formatearHoraCorta(asig.hora_entrada),
        horaSalida: formatearHoraCorta(asig.hora_salida),
        idTurno: Number(asig.id_turno),
        nombreTurno: asig.nombre_turno,
        toleranciaMinutos: Number(asig.tolerancia_minutos),
        idAsignacion: Number(asig.id_asignacion),
        idHorario: Number(asig.id_horario),
      }
    }

    return {
      diaSemana: dia,
      esLaboral: false,
      horaEntrada: '08:00',
      horaSalida: '12:30',
      idTurno: Number(turnoDefecto.id_turno),
      nombreTurno: turnoDefecto.nombre_turno,
      toleranciaMinutos: Number(turnoDefecto.tolerancia_minutos),
      idAsignacion: null,
      idHorario: null,
    }
  })
}

Horario.guardarProgramacionPersonal = async (idPersonal, diasNormalizados, gestion = 2026) => {
  const conn = await db.getConnection()
  try {
    await conn.beginTransaction()

    // Baja logica de asignaciones activas previas de la gestion (sin borrado fisico)
    await conn.query(
      `UPDATE t_asignacion_horario ah
       INNER JOIN t_horario h ON ah.id_horario = h.id_horario
       SET ah.estado = 'Inactivo'
       WHERE ah.id_personal = ?
         AND h.vigencia_gestion = ?
         AND ah.estado = 'Activo'`,
      [idPersonal, gestion],
    )

    let totalAsignados = 0
    for (const dia of diasNormalizados) {
      if (!dia.esLaboral) continue

      const idHorario = await obtenerOCrearFranja(conn, {
        idTurno: dia.idTurno,
        diaSemana: dia.diaSemana,
        horaEntrada: dia.horaEntrada,
        horaSalida: dia.horaSalida,
        gestion,
      })

      await asignarFranjaAPersonal(conn, idPersonal, idHorario)
      totalAsignados += 1
    }

    await conn.commit()
    return { totalAsignados }
  } catch (err) {
    await conn.rollback()
    throw err
  } finally {
    conn.release()
  }
}

Horario.asignarMasivo = async (diasNormalizados, gestion = 2026, idsPersonal = null) => {
  const conn = await db.getConnection()
  try {
    await conn.beginTransaction()

    let idsObjetivo = []
    if (Array.isArray(idsPersonal) && idsPersonal.length > 0) {
      const [rows] = await conn.query(
        `SELECT id_personal
         FROM t_personal
         WHERE id_personal IN (?) AND estado_laboral <> 'Baja Lógica'
         ORDER BY id_personal ASC`,
        [idsPersonal],
      )
      idsObjetivo = rows.map((r) => Number(r.id_personal))
    } else {
      const [rows] = await conn.query(
        `SELECT id_personal
         FROM t_personal
         WHERE estado_laboral <> 'Baja Lógica'
         ORDER BY id_personal ASC`,
      )
      idsObjetivo = rows.map((r) => Number(r.id_personal))
    }

    if (idsObjetivo.length === 0) {
      await conn.commit()
      return { totalAfectados: 0, totalDiasLaborales: 0, idsObjetivo: [] }
    }

    // 1. Resolver o crear una sola vez cada franja canonica en t_horario (0 duplicados)
    const franjasIds = []
    for (const dia of diasNormalizados) {
      if (!dia.esLaboral) continue
      const idHorario = await obtenerOCrearFranja(conn, {
        idTurno: dia.idTurno,
        diaSemana: dia.diaSemana,
        horaEntrada: dia.horaEntrada,
        horaSalida: dia.horaSalida,
        gestion,
      })
      franjasIds.push(idHorario)
    }

    // 2. Inactivar logicamente asignaciones previas de la gestion para el grupo objetivo
    await conn.query(
      `UPDATE t_asignacion_horario ah
       INNER JOIN t_horario h ON ah.id_horario = h.id_horario
       SET ah.estado = 'Inactivo'
       WHERE ah.id_personal IN (?)
         AND h.vigencia_gestion = ?
         AND ah.estado = 'Activo'`,
      [idsObjetivo, gestion],
    )

    // 3. Asignar o reactivar las franjas canonicas a cada funcionario
    for (const idPersonal of idsObjetivo) {
      for (const idHorario of franjasIds) {
        await asignarFranjaAPersonal(conn, idPersonal, idHorario)
      }
    }

    await conn.commit()
    return {
      totalAfectados: idsObjetivo.length,
      totalDiasLaborales: franjasIds.length,
      idsObjetivo,
    }
  } catch (err) {
    await conn.rollback()
    throw err
  } finally {
    conn.release()
  }
}

module.exports = Horario
