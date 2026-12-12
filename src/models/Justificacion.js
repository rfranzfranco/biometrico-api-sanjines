const db = require('../config/db')

const Justificacion = {}

const DIAS_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']

const BASE_JUSTIFICACION_SELECT = `
  SELECT
    j.id_justificacion,
    j.id_personal,
    j.id_tipo_justificacion,
    j.fecha_solicitud,
    j.fecha_inicio,
    j.fecha_fin,
    (DATEDIFF(j.fecha_fin, j.fecha_inicio) + 1) AS dias_solicitados,
    j.motivo,
    j.estado_aprobacion,
    j.documento_adjunto,
    j.id_usuario_dictamen,
    DATE_FORMAT(j.fecha_dictamen, '%Y-%m-%d %H:%i:%s') AS fecha_dictamen,
    j.observacion_dictamen,
    tj.codigo AS tipo_codigo,
    tj.nombre_tipo,
    tj.descripcion AS tipo_descripcion,
    tj.dias_sugeridos,
    tj.requiere_adjunto,
    tj.tipo_documento_requerido,
    p.ci,
    p.rda,
    p.nombres,
    p.apellido_paterno,
    p.apellido_materno,
    p.estado_laboral,
    c.id_cargo,
    c.nombre_cargo,
    c.tipo_personal,
    s.nivel,
    ud.nombre_usuario AS dictaminador_username,
    CONCAT_WS(' ', pd.nombres, pd.apellido_paterno, pd.apellido_materno) AS dictaminador_nombre
  FROM t_justificacion j
  INNER JOIN t_tipo_justificacion tj ON j.id_tipo_justificacion = tj.id_tipo_justificacion
  INNER JOIN t_personal p ON j.id_personal = p.id_personal
  INNER JOIN t_cargo c ON p.id_cargo = c.id_cargo
  INNER JOIN t_servicio_educativo s ON p.servicio = s.codigo_servicio
  LEFT JOIN t_usuario ud ON j.id_usuario_dictamen = ud.id_usuario
  LEFT JOIN t_personal pd ON ud.id_personal = pd.id_personal
`

function obtenerFechaHoyBolivia() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/La_Paz',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

function enumerarFechasRango(fechaInicio, fechaFin) {
  const fechas = []
  const [y1, m1, d1] = fechaInicio.split('-').map(Number)
  const [y2, m2, d2] = fechaFin.split('-').map(Number)
  const actual = new Date(Date.UTC(y1, m1 - 1, d1, 12, 0, 0))
  const limite = new Date(Date.UTC(y2, m2 - 1, d2, 12, 0, 0))

  while (actual <= limite) {
    const yy = actual.getUTCFullYear()
    const mm = String(actual.getUTCMonth() + 1).padStart(2, '0')
    const dd = String(actual.getUTCDate()).padStart(2, '0')
    fechas.push({
      fechaISO: `${yy}-${mm}-${dd}`,
      diaSemana: DIAS_SEMANA[actual.getUTCDay()],
      gestion: yy,
    })
    actual.setUTCDate(actual.getUTCDate() + 1)
  }
  return fechas
}

Justificacion.formatearFila = (row) => {
  if (!row) return null
  const hoy = obtenerFechaHoyBolivia()
  const nombreCompleto = [row.nombres, row.apellido_paterno, row.apellido_materno]
    .filter(Boolean)
    .join(' ')
    .trim()
  const fechaInicio = String(row.fecha_inicio)
  const fechaFin = String(row.fecha_fin)
  const estado = row.estado_aprobacion
  const tieneAdjunto = Boolean(row.documento_adjunto)

  return {
    id_justificacion: Number(row.id_justificacion),
    id_personal: Number(row.id_personal),
    id_tipo_justificacion: Number(row.id_tipo_justificacion),
    id_tipo_licencia: Number(row.id_tipo_justificacion),
    fecha_solicitud: String(row.fecha_solicitud),
    fecha_inicio: fechaInicio,
    fecha_fin: fechaFin,
    dias_solicitados: Number(row.dias_solicitados || 1),
    motivo: row.motivo,
    documento_adjunto: row.documento_adjunto || '',
    tiene_adjunto: tieneAdjunto,
    url_adjunto: tieneAdjunto ? `/api/justificaciones/${row.id_justificacion}/adjunto` : null,
    tipo_documento: row.tipo_documento_requerido || '',
    estado_aprobacion: estado,
    estado,
    estaVigenteHoy: estado === 'Aprobada' && fechaInicio <= hoy && hoy <= fechaFin,
    id_usuario_dictamen: row.id_usuario_dictamen !== null ? Number(row.id_usuario_dictamen) : null,
    dictaminado_por: (row.dictaminador_nombre || '').trim() || row.dictaminador_username || '',
    fecha_dictamen: row.fecha_dictamen || '',
    observacion_dictamen: row.observacion_dictamen || '',
    tipo_licencia: {
      id_tipo_justificacion: Number(row.id_tipo_justificacion),
      id_tipo_licencia: Number(row.id_tipo_justificacion),
      codigo: row.tipo_codigo,
      nombre_tipo: row.nombre_tipo,
      nombre: row.nombre_tipo,
      descripcion: row.tipo_descripcion || '',
      dias_sugeridos: row.dias_sugeridos !== null ? Number(row.dias_sugeridos) : null,
      requiere_adjunto: Boolean(row.requiere_adjunto),
      tipoDocumentoRequerido: row.tipo_documento_requerido || '',
    },
    funcionario: {
      id_personal: Number(row.id_personal),
      nombreCompleto,
      iniciales: `${String(row.nombres || '').trim().charAt(0)}${String(row.apellido_paterno || '').trim().charAt(0)}`.toUpperCase() || 'FS',
      nombres: row.nombres,
      apellido_paterno: row.apellido_paterno,
      apellido_materno: row.apellido_materno || '',
      ci: row.ci,
      rda: row.rda,
      nivel: row.nivel,
      estado_laboral: row.estado_laboral,
      nombreCargo: row.nombre_cargo,
      cargo: {
        id_cargo: Number(row.id_cargo),
        nombre_cargo: row.nombre_cargo,
        tipo_personal: row.tipo_personal,
      },
    },
  }
}

Justificacion.getAll = async ({
  estado = '',
  id_tipo = null,
  id_personal = null,
  q = '',
} = {}) => {
  const condiciones = []
  const params = []

  if (estado && estado !== 'Todos') {
    condiciones.push('LOWER(j.estado_aprobacion) = LOWER(?)')
    params.push(estado)
  }

  if (id_tipo) {
    condiciones.push('j.id_tipo_justificacion = ?')
    params.push(id_tipo)
  }

  if (id_personal) {
    condiciones.push('j.id_personal = ?')
    params.push(id_personal)
  }

  if (q && q.trim()) {
    const like = `%${q.trim()}%`
    condiciones.push(
      `(CONCAT_WS(' ', p.nombres, p.apellido_paterno, p.apellido_materno) LIKE ?
        OR p.ci LIKE ?
        OR c.nombre_cargo LIKE ?
        OR tj.nombre_tipo LIKE ?
        OR j.motivo LIKE ?)`,
    )
    params.push(like, like, like, like, like)
  }

  const whereClause = condiciones.length > 0 ? `WHERE ${condiciones.join(' AND ')}` : ''

  const [rows] = await db.query(
    `${BASE_JUSTIFICACION_SELECT}
     ${whereClause}
     ORDER BY
       CASE WHEN j.estado_aprobacion = 'Pendiente' THEN 0 ELSE 1 END ASC,
       j.fecha_solicitud DESC,
       j.id_justificacion DESC`,
    params,
  )

  return rows.map(Justificacion.formatearFila)
}

Justificacion.getById = async (idJustificacion) => {
  const [rows] = await db.query(
    `${BASE_JUSTIFICACION_SELECT} WHERE j.id_justificacion = ? LIMIT 1`,
    [idJustificacion],
  )
  return Justificacion.formatearFila(rows[0])
}

Justificacion.create = async ({
  id_personal,
  id_tipo_justificacion,
  fecha_solicitud,
  fecha_inicio,
  fecha_fin,
  motivo,
  documento_adjunto = null,
}) => {
  const [result] = await db.query(
    `INSERT INTO t_justificacion
       (id_personal, id_tipo_justificacion, fecha_solicitud, fecha_inicio, fecha_fin, motivo, estado_aprobacion, documento_adjunto)
     VALUES (?, ?, ?, ?, ?, ?, 'Pendiente', ?)`,
    [
      id_personal,
      id_tipo_justificacion,
      fecha_solicitud,
      fecha_inicio,
      fecha_fin,
      motivo,
      documento_adjunto || null,
    ],
  )
  return Justificacion.getById(result.insertId)
}

/**
 * Emite dictamen directivo (Aprobada/Rechazada) dentro de una transaccion ACID.
 * Si se aprueba: actualiza o inserta t_asistencia en 'Justificado' para los dias habiles
 * programados del rango y sincroniza t_personal.estado_laboral si la licencia esta vigente hoy.
 */
Justificacion.dictaminar = async (
  idJustificacion,
  { decision, observacion, idUsuarioDictamen },
) => {
  const conn = await db.getConnection()
  try {
    await conn.beginTransaction()

    const [rows] = await conn.query(
      `SELECT
         j.id_justificacion,
         j.id_personal,
         j.fecha_inicio,
         j.fecha_fin,
         j.estado_aprobacion,
         j.motivo,
         tj.nombre_tipo
       FROM t_justificacion j
       INNER JOIN t_tipo_justificacion tj ON j.id_tipo_justificacion = tj.id_tipo_justificacion
       WHERE j.id_justificacion = ?
       FOR UPDATE`,
      [idJustificacion],
    )

    if (rows.length === 0) {
      await conn.rollback()
      return { encontrado: false }
    }

    const sol = rows[0]
    if (sol.estado_aprobacion !== 'Pendiente') {
      await conn.rollback()
      return { encontrado: true, conflictoEstado: sol.estado_aprobacion }
    }

    await conn.query(
      `UPDATE t_justificacion
       SET estado_aprobacion = ?,
           id_usuario_dictamen = ?,
           fecha_dictamen = NOW(),
           observacion_dictamen = ?
       WHERE id_justificacion = ?`,
      [decision, idUsuarioDictamen, observacion, idJustificacion],
    )

    let diasJustificadosEnAsistencia = 0
    let estadoLaboralActualizado = false

    if (decision === 'Aprobada') {
      const fechaInicio = String(sol.fecha_inicio)
      const fechaFin = String(sol.fecha_fin)
      const diasRango = enumerarFechasRango(fechaInicio, fechaFin)
      const obsAsistencia = `Justificado (${sol.nombre_tipo}): ${sol.motivo}`

      // Precarga horarios activos y entradas existentes en 2 consultas para evitar bucle N+1 en rangos largos.
      const gestiones = [...new Set(diasRango.map((d) => d.gestion))]
      const horariosMap = new Map()
      const asistenciasMap = new Map()

      if (gestiones.length > 0) {
        const [horariosRows] = await conn.query(
          `SELECT h.id_horario, h.dia_semana, h.vigencia_gestion, h.hora_entrada
           FROM t_asignacion_horario ah
           INNER JOIN t_horario h ON ah.id_horario = h.id_horario
           WHERE ah.id_personal = ?
             AND ah.estado = 'Activo'
             AND h.vigencia_gestion IN (?)
           ORDER BY ah.id_asignacion DESC`,
          [sol.id_personal, gestiones],
        )
        for (const h of horariosRows) {
          const clave = `${Number(h.vigencia_gestion)}:${h.dia_semana}`
          if (!horariosMap.has(clave)) {
            horariosMap.set(clave, h)
          }
        }

        const [asistenciasRows] = await conn.query(
          `SELECT id_asistencia, DATE_FORMAT(fecha, '%Y-%m-%d') AS fecha
           FROM t_asistencia
           WHERE id_personal = ?
             AND fecha BETWEEN ? AND ?
             AND tipo_marca = 'Entrada'`,
          [sol.id_personal, fechaInicio, fechaFin],
        )
        for (const a of asistenciasRows) {
          if (!asistenciasMap.has(a.fecha)) {
            asistenciasMap.set(a.fecha, a.id_asistencia)
          }
        }
      }

      const idsActualizar = []
      const filasInsertar = []

      for (const dia of diasRango) {
        const horarioDia = horariosMap.get(`${dia.gestion}:${dia.diaSemana}`)
        if (!horarioDia) continue

        const idAsistenciaExistente = asistenciasMap.get(dia.fechaISO)
        if (idAsistenciaExistente) {
          idsActualizar.push(idAsistenciaExistente)
        } else {
          filasInsertar.push([
            sol.id_personal,
            horarioDia.id_horario,
            idJustificacion,
            dia.fechaISO,
            horarioDia.hora_entrada,
            'Entrada',
            0,
            'Justificado',
            obsAsistencia,
          ])
        }
        diasJustificadosEnAsistencia += 1
      }

      if (idsActualizar.length > 0) {
        await conn.query(
          `UPDATE t_asistencia
           SET estado_asistencia = 'Justificado',
               id_justificacion = ?,
               minutos_atraso = 0,
               observaciones = ?
           WHERE id_asistencia IN (?)`,
          [idJustificacion, obsAsistencia, idsActualizar],
        )
      }

      if (filasInsertar.length > 0) {
        await conn.query(
          `INSERT INTO t_asistencia
             (id_personal, id_horario, id_justificacion, fecha, hora_marcada, tipo_marca, minutos_atraso, estado_asistencia, observaciones)
           VALUES ?`,
          [filasInsertar],
        )
      }

      // Si el periodo aprobado incluye la fecha actual en Bolivia, marcar en Licencia
      const hoy = obtenerFechaHoyBolivia()
      if (fechaInicio <= hoy && hoy <= fechaFin) {
        const [updPers] = await conn.query(
          `UPDATE t_personal
           SET estado_laboral = 'Licencia'
           WHERE id_personal = ? AND estado_laboral = 'Activo'`,
          [sol.id_personal],
        )
        estadoLaboralActualizado = updPers.affectedRows > 0
      }
    }

    await conn.commit()
    const actualizado = await Justificacion.getById(idJustificacion)
    return {
      encontrado: true,
      conflictoEstado: null,
      data: actualizado,
      diasJustificadosEnAsistencia,
      estadoLaboralActualizado,
    }
  } catch (err) {
    await conn.rollback()
    throw err
  } finally {
    conn.release()
  }
}

Justificacion.cancelar = async (idJustificacion) => {
  const [result] = await db.query(
    `UPDATE t_justificacion
     SET estado_aprobacion = 'Cancelada'
     WHERE id_justificacion = ? AND estado_aprobacion = 'Pendiente'`,
    [idJustificacion],
  )
  if (result.affectedRows === 0) return null
  return Justificacion.getById(idJustificacion)
}

/**
 * Sincroniza t_personal.estado_laboral segun las licencias aprobadas vigentes en la fecha actual
 * de Bolivia (sin tocar funcionarios en 'Baja Lógica').
 */
Justificacion.sincronizarEstadosLaborales = async (fechaReferencia = null) => {
  const hoy = fechaReferencia || obtenerFechaHoyBolivia()
  const conn = await db.getConnection()
  try {
    await conn.beginTransaction()

    // 1. Activos con licencia aprobada vigente hoy -> Licencia
    const [resLic] = await conn.query(
      `UPDATE t_personal p
       SET p.estado_laboral = 'Licencia'
       WHERE p.estado_laboral = 'Activo'
         AND EXISTS (
           SELECT 1
           FROM t_justificacion j
           WHERE j.id_personal = p.id_personal
             AND j.estado_aprobacion = 'Aprobada'
             AND j.fecha_inicio <= ?
             AND ? <= j.fecha_fin
         )`,
      [hoy, hoy],
    )

    // 2. En Licencia sin licencia aprobada vigente hoy -> Activo
    const [resAct] = await conn.query(
      `UPDATE t_personal p
       SET p.estado_laboral = 'Activo'
       WHERE p.estado_laboral = 'Licencia'
         AND NOT EXISTS (
           SELECT 1
           FROM t_justificacion j
           WHERE j.id_personal = p.id_personal
             AND j.estado_aprobacion = 'Aprobada'
             AND j.fecha_inicio <= ?
             AND ? <= j.fecha_fin
         )`,
      [hoy, hoy],
    )

    await conn.commit()
    return {
      fecha: hoy,
      enLicenciaActualizados: resLic.affectedRows,
      restauradosAActivo: resAct.affectedRows,
      totalModificados: resLic.affectedRows + resAct.affectedRows,
    }
  } catch (err) {
    await conn.rollback()
    throw err
  } finally {
    conn.release()
  }
}

module.exports = Justificacion
