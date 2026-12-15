const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const jwt = require('jsonwebtoken')

process.env.NODE_ENV = 'test'

const app = require('../app')
const db = require('../src/config/db')
const mailService = require('../src/services/mail.service')
const otpContingencia = require('../src/services/otpContingencia.service')

let server
let baseUrl
let adminToken = ''
let directoraToken = ''
let secretariaToken = ''
let docenteToken = ''

// Fechas de prueba dedicadas en 2026 (Lunes 2026-03-02, Domingo 2026-03-01, Martes 2026-03-03, Miércoles 2026-03-04)
const FECHA_LUNES = '2026-03-02'
const FECHA_DOMINGO = '2026-03-01'
const FECHA_VIRTUAL = '2026-03-03'
const FECHA_ACTIVIDAD = '2026-03-04'

async function loginAs(username, password = 'admin123') {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  const body = await res.json()
  assert.equal(res.status, 200, `Login fallido para ${username}: ${JSON.stringify(body)}`)
  return body.token
}

async function marcar(token, payload) {
  const res = await fetch(`${baseUrl}/api/asistencias/marcar`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  })
  const body = await res.json()
  return { status: res.status, body }
}

test.before(async () => {
  // Limpiar posibles remanentes de ejecuciones previas en la fecha de prueba
  await db.query('DELETE FROM t_asistencia WHERE fecha IN (?, ?, ?, ?)', [
    FECHA_LUNES,
    FECHA_DOMINGO,
    FECHA_VIRTUAL,
    FECHA_ACTIVIDAD,
  ])
  await db.query('DELETE FROM t_dia_excepcional WHERE fecha IN (?, ?, ?, ?)', [
    FECHA_LUNES,
    FECHA_DOMINGO,
    FECHA_VIRTUAL,
    FECHA_ACTIVIDAD,
  ])

  server = http.createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  baseUrl = `http://127.0.0.1:${port}`

  adminToken = await loginAs('admin@sanjines1.edu.bo')
  directoraToken = jwt.sign({ id_usuario: 1 }, process.env.JWT_SECRET, { expiresIn: '5m' })
  secretariaToken = await loginAs('secretaria@sanjines1.edu.bo')
  docenteToken = await loginAs('docente@sanjines1.edu.bo')
})

test.after(async () => {
  await db.query('DELETE FROM t_asistencia WHERE fecha IN (?, ?, ?, ?)', [
    FECHA_LUNES,
    FECHA_DOMINGO,
    FECHA_VIRTUAL,
    FECHA_ACTIVIDAD,
  ])
  await db.query('DELETE FROM t_dia_excepcional WHERE fecha IN (?, ?, ?, ?)', [
    FECHA_LUNES,
    FECHA_DOMINGO,
    FECHA_VIRTUAL,
    FECHA_ACTIVIDAD,
  ])
  await new Promise((resolve) => server.close(resolve))
  await db.end()
})

test('Fase 5: RBAC bloquea marcacion remota de Docente (403) y valida fechas invalidas (400)', async () => {
  const resDoc = await marcar(docenteToken, {
    id_personal: 2,
    fecha: FECHA_LUNES,
    hora: '08:00',
  })
  assert.equal(resDoc.status, 403)

  const resBadDate = await marcar(secretariaToken, {
    id_personal: 1,
    fecha: '2026-02-30',
    hora: '08:00',
  })
  assert.equal(resBadDate.status, 400)
})

test('Fase 5: Motor kiosco evalua los 7 escenarios normativos y preserva fecha YYYY-MM-DD exacta', async () => {
  // 1. Sin horario laboral (Domingo) -> 422 Rechazado
  const sinHorario = await marcar(secretariaToken, {
    id_personal: 1,
    fecha: FECHA_DOMINGO,
    hora: '08:00',
  })
  assert.equal(sinHorario.status, 422)
  assert.equal(sinHorario.body.esRechazado, true)
  assert.equal(sinHorario.body.tipoMarca, 'Rechazado')

  // 2. Marcacion anticipada (07:20 en horario 08:00, ventana abre 07:30) -> 422 Anticipado
  const anticipado = await marcar(secretariaToken, {
    id_personal: 1,
    fecha: FECHA_LUNES,
    hora: '07:20',
  })
  assert.equal(anticipado.status, 422)
  assert.equal(anticipado.body.tipoMarca, 'Anticipado')

  // 3. Salida sin entrada previa (12:25 sin entrada) -> 422 Salida Sin Entrada
  const sinEntrada = await marcar(secretariaToken, {
    id_personal: 1,
    fecha: FECHA_LUNES,
    hora: '12:25',
  })
  assert.equal(sinEntrada.status, 422)
  assert.equal(sinEntrada.body.tipoMarca, 'Salida Sin Entrada')

  // 4. Entrada Puntual (07:55, id_personal = 1) -> 201 Puntual, 0 min atraso
  const puntual = await marcar(secretariaToken, {
    id_personal: 1,
    fecha: FECHA_LUNES,
    hora: '07:55',
  })
  assert.equal(puntual.status, 201)
  assert.equal(puntual.body.ok, true)
  assert.equal(puntual.body.asistencia.fecha, FECHA_LUNES)
  assert.equal(puntual.body.asistencia.tipo_marca, 'Entrada')
  assert.equal(puntual.body.asistencia.estado_asistencia, 'Puntual')
  assert.equal(puntual.body.asistencia.minutos_atraso, 0)

  // 5. Entrada dentro de tolerancia (08:04, +4 min dentro del limite de 5 min) -> 201 Puntual, 0 min atraso
  const dentroTolerancia = await marcar(secretariaToken, {
    id_personal: 2,
    fecha: FECHA_LUNES,
    hora: '08:04',
  })
  assert.equal(dentroTolerancia.status, 201)
  assert.equal(dentroTolerancia.body.asistencia.estado_asistencia, 'Puntual')
  assert.equal(dentroTolerancia.body.asistencia.minutos_atraso, 0)
  assert.match(dentroTolerancia.body.asistencia.observaciones, /dentro de tolerancia/i)

  // 6a. Entrada 6 min tarde (08:06, id_personal = 3) -> 201 Atraso de 1 min (6 - 5 de tolerancia)
  const atraso1Min = await marcar(secretariaToken, {
    id_personal: 3,
    fecha: FECHA_LUNES,
    hora: '08:06',
  })
  assert.equal(atraso1Min.status, 201)
  assert.equal(atraso1Min.body.asistencia.estado_asistencia, 'Atraso')
  assert.equal(atraso1Min.body.asistencia.minutos_atraso, 1)

  // 6b. Entrada 15 min tarde (08:15, id_personal = 4) -> 201 Atraso de 10 min (15 - 5 de tolerancia)
  const atraso10Min = await marcar(secretariaToken, {
    id_personal: 4,
    fecha: FECHA_LUNES,
    hora: '08:15',
  })
  assert.equal(atraso10Min.status, 201)
  assert.equal(atraso10Min.body.asistencia.estado_asistencia, 'Atraso')
  assert.equal(atraso10Min.body.asistencia.minutos_atraso, 10)

  // 7. Entrada duplicada dentro de ventana de ingreso (08:20, id_personal = 1) -> 409
  const duplicada = await marcar(secretariaToken, {
    id_personal: 1,
    fecha: FECHA_LUNES,
    hora: '08:20',
  })
  assert.equal(duplicada.status, 409)
  assert.equal(duplicada.body.tipoMarca, 'Entrada Duplicada')

  // 8. Bloqueo durante horario de clases/recreo (10:15, id_personal = 1) -> 422 Bloqueo Horario
  const bloqueo = await marcar(secretariaToken, {
    id_personal: 1,
    fecha: FECHA_LUNES,
    hora: '10:15',
  })
  assert.equal(bloqueo.status, 422)
  assert.equal(bloqueo.body.tipoMarca, 'Bloqueo Horario')

  // 9. Salida valida (12:35 en horario salida 12:30, id_personal = 1) -> 201 Salida Puntual
  const salida = await marcar(secretariaToken, {
    id_personal: 1,
    fecha: FECHA_LUNES,
    hora: '12:35',
  })
  assert.equal(salida.status, 201)
  assert.equal(salida.body.asistencia.tipo_marca, 'Salida')
  assert.equal(salida.body.asistencia.estado_asistencia, 'Puntual')
  assert.equal(salida.body.asistencia.minutos_atraso, 0)

  // 10. Jornada completada (intento extra a las 12:45, id_personal = 1) -> 409 Completado
  const completada = await marcar(secretariaToken, {
    id_personal: 1,
    fecha: FECHA_LUNES,
    hora: '12:45',
  })
  assert.equal(completada.status, 409)
  assert.equal(completada.body.tipoMarca, 'Completado')
})

test('Fase 5: GET /api/asistencias, /consolidadas y /metricas cumplen RBAC y calculos reales', async () => {
  // Admin ve las 5 marcaciones de la fecha de prueba (4 entradas + 1 salida)
  const resAll = await fetch(`${baseUrl}/api/asistencias?fecha=${FECHA_LUNES}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const bodyAll = await resAll.json()
  assert.equal(resAll.status, 200)
  assert.equal(bodyAll.data.length, 5)
  assert.equal(bodyAll.data[0].fecha, FECHA_LUNES)

  // Consolidadas agrupa en 4 filas (id 1 con entrada+salida, id 2, 3 y 4 con entrada)
  const resCons = await fetch(`${baseUrl}/api/asistencias/consolidadas?fecha=${FECHA_LUNES}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const bodyCons = await resCons.json()
  assert.equal(resCons.status, 200)
  assert.equal(bodyCons.data.length, 4)
  const fila1 = bodyCons.data.find((j) => j.id_personal === 1)
  assert.ok(fila1?.entrada && fila1?.salida)

  // Metricas reflejan 2 puntuales (07:55 y 08:04 dentro de tolerancia), 2 atrasos (08:06 -> 1m y 08:15 -> 10m), 1 salida
  const resMet = await fetch(`${baseUrl}/api/asistencias/metricas?fecha=${FECHA_LUNES}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const bodyMet = await resMet.json()
  assert.equal(resMet.status, 200)
  assert.equal(bodyMet.data.totalJornadas, 4)
  assert.equal(bodyMet.data.totalPuntuales, 2)
  assert.equal(bodyMet.data.totalTolerancia, 0)
  assert.equal(bodyMet.data.totalAtrasos, 2)
  assert.equal(bodyMet.data.totalSalidas, 1)

  // RBAC Docente (id_personal = 2): solo ve su propia marcacion y recibe 403 al pedir id_personal = 1
  const resDocOwn = await fetch(`${baseUrl}/api/asistencias?fecha=${FECHA_LUNES}`, {
    headers: { Authorization: `Bearer ${docenteToken}` },
  })
  const bodyDocOwn = await resDocOwn.json()
  assert.equal(resDocOwn.status, 200)
  assert.equal(bodyDocOwn.data.length, 1)
  assert.equal(bodyDocOwn.data[0].id_personal, 2)

  const resDocOther = await fetch(
    `${baseUrl}/api/asistencias?fecha=${FECHA_LUNES}&id_personal=1`,
    {
      headers: { Authorization: `Bearer ${docenteToken}` },
    },
  )
  assert.equal(resDocOther.status, 403)
})

test('Fase 8 Etapa 7: GET /api/asistencias/resumen-inicio entrega resumen institucional, dia no habil y RBAC Docente', async () => {
  // 1. Sin autenticacion -> 401
  const resSinToken = await fetch(`${baseUrl}/api/asistencias/resumen-inicio`)
  assert.equal(resSinToken.status, 401)

  // 2. Administrador en fecha laboral con 4 entradas registradas (2 puntuales, 2 atrasos, 1 salida)
  const resAdmin = await fetch(`${baseUrl}/api/asistencias/resumen-inicio?fecha=${FECHA_LUNES}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const bodyAdmin = await resAdmin.json()
  assert.equal(resAdmin.status, 200)
  assert.equal(bodyAdmin.ok, true)
  assert.equal(bodyAdmin.data.modo, 'institucional')
  assert.equal(bodyAdmin.data.fecha, FECHA_LUNES)
  assert.equal(bodyAdmin.data.resumenHoy.asistieronHoy, 4)
  assert.equal(bodyAdmin.data.resumenHoy.puntualesHoy, 2)
  assert.equal(bodyAdmin.data.resumenHoy.atrasosHoy, 2)
  assert.equal(bodyAdmin.data.resumenHoy.salidasHoy, 1)
  assert.equal(bodyAdmin.data.serieUltimosDias.length, 5)
  assert.ok(Array.isArray(bodyAdmin.data.listasOperativas.pendientesPorMarcar))
  assert.ok(Array.isArray(bodyAdmin.data.listasOperativas.enLicenciaHoy))
  assert.ok(Array.isArray(bodyAdmin.data.listasOperativas.justificacionesPendientes))
  assert.ok(bodyAdmin.data.plantel.totalVigentes > 0)

  // 3. Domingo (dia no habil) -> esDiaHabil false y faltanMarcarHoy 0
  const resDom = await fetch(`${baseUrl}/api/asistencias/resumen-inicio?fecha=${FECHA_DOMINGO}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const bodyDom = await resDom.json()
  assert.equal(resDom.status, 200)
  assert.equal(bodyDom.data.esDiaHabil, false)
  assert.equal(bodyDom.data.resumenHoy.faltanMarcarHoy, 0)

  // 4. Docente -> modo docente con solo datos propios (sin listas de terceros)
  const resDoc = await fetch(`${baseUrl}/api/asistencias/resumen-inicio?fecha=${FECHA_LUNES}`, {
    headers: { Authorization: `Bearer ${docenteToken}` },
  })
  const bodyDoc = await resDoc.json()
  assert.equal(resDoc.status, 200)
  assert.equal(bodyDoc.data.modo, 'docente')
  assert.equal(bodyDoc.data.miJornadaHoy.estadoHoy, 'Puntual')
  assert.equal(bodyDoc.data.listasOperativas, undefined)
  assert.ok(bodyDoc.data.miResumenMes)
  assert.ok(bodyDoc.data.misJustificaciones)
})

test('Contingencia OTP: generacion hibrida, envio por correo sin exposicion, marcacion unica y auditoria Advertencia', async () => {
  otpContingencia.limpiarTodo()
  const correosEnviados = []
  mailService.setTransporterFactory(() => ({
    async sendMail(opts) {
      correosEnviados.push(opts)
      return { messageId: 'mock-otp-msg-1' }
    },
  }))

  try {
    // 1. Docente (id_personal = 2) genera su codigo de 6 digitos (tambien se envia por correo via SMTP mock)
    const resGen = await fetch(`${baseUrl}/api/asistencias/contingencia/generar`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${docenteToken}` },
    })
    const bodyGen = await resGen.json()
    assert.equal(resGen.status, 201)
    assert.equal(bodyGen.ok, true)
    assert.match(bodyGen.data.codigo, /^\d{6}$/)
    assert.equal(bodyGen.data.correo_enviado, true)
    assert.equal(correosEnviados.length, 1)
    assert.match(correosEnviados[0].text, new RegExp(bodyGen.data.codigo.slice(0, 3)))

    // 2. RBAC: Docente NO puede validar/marcar ni solicitar envio desde Kiosco (403)
    const resDocMarcar = await fetch(`${baseUrl}/api/asistencias/contingencia/marcar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${docenteToken}`,
      },
      body: JSON.stringify({ codigo: bodyGen.data.codigo, fecha: FECHA_LUNES, hora: '12:35' }),
    })
    assert.equal(resDocMarcar.status, 403)

    const resDocSolicitar = await fetch(`${baseUrl}/api/asistencias/contingencia/solicitar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${docenteToken}`,
      },
      body: JSON.stringify({ id_personal: 2 }),
    })
    assert.equal(resDocSolicitar.status, 403)

    // 3. Secretaria valida el codigo del docente (id_personal = 2 ya tenia Entrada en FECHA_LUNES -> registra Salida)
    const resOtpMark = await fetch(`${baseUrl}/api/asistencias/contingencia/marcar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secretariaToken}`,
      },
      body: JSON.stringify({ codigo: bodyGen.data.codigo, fecha: FECHA_LUNES, hora: '12:35' }),
    })
    const bodyOtpMark = await resOtpMark.json()
    assert.equal(resOtpMark.status, 201)
    assert.equal(bodyOtpMark.ok, true)
    assert.equal(bodyOtpMark.asistencia.id_personal, 2)
    assert.equal(bodyOtpMark.asistencia.tipo_marca, 'Salida')
    assert.match(bodyOtpMark.asistencia.observaciones, /Contingencia OTP sin lector/i)

    // 4. Reutilizar el mismo codigo falla inmediatamente (un solo uso -> 400)
    const resReuso = await fetch(`${baseUrl}/api/asistencias/contingencia/marcar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secretariaToken}`,
      },
      body: JSON.stringify({ codigo: bodyGen.data.codigo, fecha: FECHA_LUNES, hora: '12:40' }),
    })
    assert.equal(resReuso.status, 400)

    // 5. Verificar registro en t_auditoria con accion MARK_OUT_OTP y severidad Advertencia
    const [audRows] = await db.query(
      `SELECT accion, nivel_severidad, descripcion
       FROM t_auditoria
       WHERE accion = 'MARK_OUT_OTP'
       ORDER BY id_auditoria DESC
       LIMIT 1`,
    )
    assert.equal(audRows.length, 1)
    assert.equal(audRows[0].nivel_severidad, 'Advertencia')

    // 6. Via B: Secretaria solicita envio por correo para id_personal = 3 (NO expone el PIN en JSON)
    otpContingencia.limpiarTodo()
    const resSol = await fetch(`${baseUrl}/api/asistencias/contingencia/solicitar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secretariaToken}`,
      },
      body: JSON.stringify({ id_personal: 3 }),
    })
    const bodySol = await resSol.json()
    assert.equal(resSol.status, 200)
    assert.equal(bodySol.ok, true)
    assert.equal(bodySol.data.codigo, undefined)
    assert.equal(correosEnviados.length, 2)

    // Extraer el codigo del correo enviado y marcar Salida para id_personal = 3
    const matchPin = correosEnviados[1].text.match(/(\d{3})\s+(\d{3})/)
    assert.ok(matchPin, 'El correo debe incluir el PIN de 6 digitos')
    const pinCorreo = `${matchPin[1]}${matchPin[2]}`

    const resMarkEmail = await fetch(`${baseUrl}/api/asistencias/contingencia/marcar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secretariaToken}`,
      },
      body: JSON.stringify({ codigo: pinCorreo, fecha: FECHA_LUNES, hora: '12:36' }),
    })
    const bodyMarkEmail = await resMarkEmail.json()
    assert.equal(resMarkEmail.status, 201)
    assert.equal(bodyMarkEmail.asistencia.id_personal, 3)
    assert.equal(bodyMarkEmail.asistencia.tipo_marca, 'Salida')
  } finally {
    mailService.setTransporterFactory(null)
    otpContingencia.limpiarTodo()
  }
})

test('Dias excepcionales: Jornada Virtual con codigo opcional por correo y Actividad/Feriado sin descuento en planilla', async () => {
  const Reporte = require('../src/models/Reporte')
  const correosEnviados = []
  mailService.setTransporterFactory(() => ({
    async sendMail(opts) {
      correosEnviados.push(opts)
      return { messageId: 'mock-virtual-day-1' }
    },
  }))

  try {
    // 1. Sin jornada virtual activa, Docente no puede marcar virtualmente (403)
    const resBloq = await fetch(`${baseUrl}/api/asistencias/virtual/marcar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${docenteToken}`,
      },
      body: JSON.stringify({ fecha: FECHA_VIRTUAL, hora: '08:03' }),
    })
    assert.equal(resBloq.status, 403)

    // 2. RBAC: Docente y Secretaria NO pueden activar dias excepcionales (403)
    for (const tokenNoAutorizado of [docenteToken, secretariaToken]) {
      const resRbac = await fetch(`${baseUrl}/api/asistencias/dias-excepcionales/activar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tokenNoAutorizado}`,
        },
        body: JSON.stringify({
          fecha: FECHA_VIRTUAL,
          tipo: 'Virtual',
          motivo: 'Bloqueo de transporte urbano',
        }),
      })
      assert.equal(resRbac.status, 403)
    }

    // 3. Directora habilita Jornada Virtual con codigo de 6 caracteres y envio a correos activos
    const resAct = await fetch(`${baseUrl}/api/asistencias/dias-excepcionales/activar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${directoraToken}`,
      },
      body: JSON.stringify({
        fecha: FECHA_VIRTUAL,
        tipo: 'Virtual',
        motivo: 'Bloqueo de transporte urbano - Circular DDE Oruro',
        requiere_codigo: true,
        enviar_correo: true,
      }),
    })
    const bodyAct = await resAct.json()
    assert.equal(resAct.status, 201)
    assert.equal(bodyAct.ok, true)
    assert.match(bodyAct.data.codigo_acceso, /^[A-Z0-9]{6}$/)
    assert.equal(bodyAct.notificacion_correo.enviado, true)
    assert.ok(bodyAct.notificacion_correo.total_destinatarios >= 4)
    assert.equal(correosEnviados.length, 1)
    assert.ok(Array.isArray(correosEnviados[0].bcc))
    assert.ok(correosEnviados[0].bcc.includes('docente@sanjines1.edu.bo'))

    const codigoDia = bodyAct.data.codigo_acceso

    // 4. Resumen de Inicio para Docente NO expone el codigo_acceso, pero indica requiere_codigo: true
    const resResumenDoc = await fetch(
      `${baseUrl}/api/asistencias/resumen-inicio?fecha=${FECHA_VIRTUAL}`,
      { headers: { Authorization: `Bearer ${docenteToken}` } },
    )
    const bodyResumenDoc = await resResumenDoc.json()
    assert.equal(resResumenDoc.status, 200)
    assert.equal(bodyResumenDoc.data.diaExcepcionalHoy.tipo, 'Virtual')
    assert.equal(bodyResumenDoc.data.diaExcepcionalHoy.requiere_codigo, true)
    assert.equal(bodyResumenDoc.data.diaExcepcionalHoy.codigo_acceso, undefined)

    // 5. Codigo incorrecto es rechazado (400)
    const resBadCode = await fetch(`${baseUrl}/api/asistencias/virtual/marcar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${docenteToken}`,
      },
      body: JSON.stringify({ fecha: FECHA_VIRTUAL, hora: '08:03', codigo_acceso: 'XXXXXX' }),
    })
    assert.equal(resBadCode.status, 400)

    // 6. Codigo correcto registra Entrada virtual normal (201) + auditoria MARK_IN_VIRTUAL Advertencia
    const resMarkVirt = await fetch(`${baseUrl}/api/asistencias/virtual/marcar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${docenteToken}`,
      },
      body: JSON.stringify({ fecha: FECHA_VIRTUAL, hora: '08:03', codigo_acceso: codigoDia }),
    })
    const bodyMarkVirt = await resMarkVirt.json()
    assert.equal(resMarkVirt.status, 201)
    assert.equal(bodyMarkVirt.ok, true)
    assert.equal(bodyMarkVirt.asistencia.id_personal, 2)
    assert.equal(bodyMarkVirt.asistencia.tipo_marca, 'Entrada')
    assert.equal(bodyMarkVirt.asistencia.estado_asistencia, 'Puntual')
    assert.match(bodyMarkVirt.asistencia.observaciones, /Modalidad Virtual/i)

    const [audVirt] = await db.query(
      `SELECT accion, nivel_severidad
       FROM t_auditoria
       WHERE accion = 'MARK_IN_VIRTUAL'
       ORDER BY id_auditoria DESC
       LIMIT 1`,
    )
    assert.equal(audVirt.length, 1)
    assert.equal(audVirt[0].nivel_severidad, 'Advertencia')

    // 7. Entrada duplicada en modalidad virtual se bloquea igual que presencial (409)
    const resDupVirt = await fetch(`${baseUrl}/api/asistencias/virtual/marcar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${docenteToken}`,
      },
      body: JSON.stringify({ fecha: FECHA_VIRTUAL, hora: '08:05', codigo_acceso: codigoDia }),
    })
    assert.equal(resDupVirt.status, 409)

    // 8. Actividad / Desfile escolar en FECHA_ACTIVIDAD: cero faltas, cero pendientes y estado claro en Extracto
    const resActDesfile = await fetch(`${baseUrl}/api/asistencias/dias-excepcionales/activar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${directoraToken}`,
      },
      body: JSON.stringify({
        fecha: FECHA_ACTIVIDAD,
        tipo: 'Actividad',
        motivo: 'Desfile cívico escolar de la unidad educativa',
        enviar_correo: false,
      }),
    })
    assert.equal(resActDesfile.status, 201)

    const resInicioDesfile = await fetch(
      `${baseUrl}/api/asistencias/resumen-inicio?fecha=${FECHA_ACTIVIDAD}`,
      { headers: { Authorization: `Bearer ${directoraToken}` } },
    )
    const bodyInicioDesfile = await resInicioDesfile.json()
    assert.equal(resInicioDesfile.status, 200)
    assert.equal(bodyInicioDesfile.data.esDiaHabil, false)
    assert.equal(bodyInicioDesfile.data.resumenHoy.faltanMarcarHoy, 0)
    assert.equal(bodyInicioDesfile.data.diaExcepcionalHoy.tipo, 'Actividad')

    const extractoMarzo = await Reporte.obtenerExtractoPersonal({
      idPersonal: 2,
      gestion: 2026,
      mes: 3,
    })
    const diaDesfile = extractoMarzo.registros.find((r) => r.fecha === FECHA_ACTIVIDAD)
    assert.ok(diaDesfile)
    assert.equal(diaDesfile.estado, 'Actividad / Desfile')
    assert.equal(diaDesfile.tieneHorarioProgramado, false)

    const diaVirtualExt = extractoMarzo.registros.find((r) => r.fecha === FECHA_VIRTUAL)
    assert.ok(diaVirtualExt)
    assert.equal(diaVirtualExt.estado, 'Puntual')

    // 9. Desactivar Jornada Virtual restablece el bloqueo presencial (403)
    const resDesact = await fetch(`${baseUrl}/api/asistencias/dias-excepcionales/desactivar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${directoraToken}`,
      },
      body: JSON.stringify({ fecha: FECHA_VIRTUAL }),
    })
    assert.equal(resDesact.status, 200)

    const resPostDesact = await fetch(`${baseUrl}/api/asistencias/virtual/marcar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${docenteToken}`,
      },
      body: JSON.stringify({ fecha: FECHA_VIRTUAL, hora: '12:35', codigo_acceso: codigoDia }),
    })
    assert.equal(resPostDesact.status, 403)
  } finally {
    mailService.setTransporterFactory(null)
    await db.query('DELETE FROM t_asistencia WHERE fecha IN (?, ?)', [
      FECHA_VIRTUAL,
      FECHA_ACTIVIDAD,
    ])
    await db.query('DELETE FROM t_dia_excepcional WHERE fecha IN (?, ?)', [
      FECHA_VIRTUAL,
      FECHA_ACTIVIDAD,
    ])
  }
})
