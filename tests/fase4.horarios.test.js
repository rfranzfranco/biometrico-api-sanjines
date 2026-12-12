const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')

process.env.NODE_ENV = 'test'

const app = require('../app')
const db = require('../src/config/db')

let server
let baseUrl
let adminToken = ''
let secretariaToken = ''
let directoraToken = ''
let docenteToken = ''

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

test.before(async () => {
  server = http.createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  baseUrl = `http://127.0.0.1:${port}`

  adminToken = await loginAs('admin@sanjines1.edu.bo')
  secretariaToken = await loginAs('secretaria@sanjines1.edu.bo')
  directoraToken = await loginAs('directora@sanjines1.edu.bo')
  docenteToken = await loginAs('docente@sanjines1.edu.bo')
})

test.after(async () => {
  await new Promise((resolve) => server.close(resolve))
  await db.end()
})

test('Fase 4: PUT /api/turnos/:id restringido a Administrador, valida rango 0..60 y restaura valor', async () => {
  // Secretaria y Docente reciben 403
  const resSec = await fetch(`${baseUrl}/api/turnos/1`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secretariaToken}` },
    body: JSON.stringify({ tolerancia_minutos: 10 }),
  })
  assert.equal(resSec.status, 403)

  // Valor negativo rechazado con 400
  const resNeg = await fetch(`${baseUrl}/api/turnos/1`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ tolerancia_minutos: -2 }),
  })
  assert.equal(resNeg.status, 400)

  // Obtener valor original del turno 1
  const resBefore = await fetch(`${baseUrl}/api/turnos`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const turnosBefore = (await resBefore.json()).data
  const turno1 = turnosBefore.find((t) => t.id_turno === 1)
  assert.ok(turno1)

  // Actualizar tolerancia a 8 min y restaurar
  try {
    const resUpd = await fetch(`${baseUrl}/api/turnos/1`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ tolerancia_minutos: 8 }),
    })
    const bodyUpd = await resUpd.json()
    assert.equal(resUpd.status, 200)
    assert.equal(bodyUpd.data.tolerancia_minutos, 8)
  } finally {
    const resRestore = await fetch(`${baseUrl}/api/turnos/1`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ tolerancia_minutos: turno1.tolerancia_minutos }),
    })
    assert.equal(resRestore.status, 200)
  }
})

test('Fase 4: GET /api/horarios/nomina y /personal/:id cumplen RBAC y formato semanal', async () => {
  // Docente NO puede consultar la nomina completa de horarios
  const resDocNom = await fetch(`${baseUrl}/api/horarios/nomina?gestion=2026`, {
    headers: { Authorization: `Bearer ${docenteToken}` },
  })
  assert.equal(resDocNom.status, 403)

  // Directora SI puede consultar la nomina
  const resDirNom = await fetch(`${baseUrl}/api/horarios/nomina?gestion=2026`, {
    headers: { Authorization: `Bearer ${directoraToken}` },
  })
  const bodyNom = await resDirNom.json()
  assert.equal(resDirNom.status, 200)
  assert.equal(bodyNom.ok, true)
  assert.ok(bodyNom.data.length >= 35)
  assert.ok(bodyNom.resumen.totalAsignados >= 1)

  // Docente (id_personal = 2) puede ver su propio horario pero NO el de otro funcionario (id = 1)
  const resDocSelf = await fetch(`${baseUrl}/api/horarios/personal/2?gestion=2026`, {
    headers: { Authorization: `Bearer ${docenteToken}` },
  })
  const bodySelf = await resDocSelf.json()
  assert.equal(resDocSelf.status, 200)
  assert.equal(bodySelf.data.length, 5)
  assert.equal(bodySelf.data[0].diaSemana, 'Lunes')

  const resDocOther = await fetch(`${baseUrl}/api/horarios/personal/1?gestion=2026`, {
    headers: { Authorization: `Bearer ${docenteToken}` },
  })
  assert.equal(resDocOther.status, 403)
})

test('Fase 4: PUT /api/horarios/personal/:id valida incongruencias, guarda sin duplicar t_horario e inactiva logicamente', async () => {
  const idPersonal = 3 // Rosmery Flores

  // 1. Directora solo lectura -> 403 al intentar editar
  const resDirEdit = await fetch(`${baseUrl}/api/horarios/personal/${idPersonal}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${directoraToken}` },
    body: JSON.stringify({
      gestion: 2026,
      dias: [{ diaSemana: 'Lunes', esLaboral: true, horaEntrada: '08:00', horaSalida: '12:30', idTurno: 1 }],
    }),
  })
  assert.equal(resDirEdit.status, 403)

  // 2. Validacion 400: hora_salida <= hora_entrada
  const resBadHours = await fetch(`${baseUrl}/api/horarios/personal/${idPersonal}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secretariaToken}` },
    body: JSON.stringify({
      gestion: 2026,
      dias: [{ diaSemana: 'Lunes', esLaboral: true, horaEntrada: '12:30', horaSalida: '08:00', idTurno: 1 }],
    }),
  })
  assert.equal(resBadHours.status, 400)

  // 3. Validacion 400: incongruencia con Turno Manana (salida > 13:00)
  const resBadTurno = await fetch(`${baseUrl}/api/horarios/personal/${idPersonal}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secretariaToken}` },
    body: JSON.stringify({
      gestion: 2026,
      dias: [{ diaSemana: 'Lunes', esLaboral: true, horaEntrada: '08:00', horaSalida: '14:30', idTurno: 1 }],
    }),
  })
  assert.equal(resBadTurno.status, 400)

  // Guardar copia de la programacion original para restaurar al finalizar
  const resOrig = await fetch(`${baseUrl}/api/horarios/personal/${idPersonal}?gestion=2026`, {
    headers: { Authorization: `Bearer ${secretariaToken}` },
  })
  const diasOriginales = (await resOrig.json()).data

  const diasPrueba = [
    { diaSemana: 'Lunes', esLaboral: true, horaEntrada: '08:00', horaSalida: '12:30', idTurno: 1 },
    { diaSemana: 'Martes', esLaboral: true, horaEntrada: '08:00', horaSalida: '12:30', idTurno: 1 },
    { diaSemana: 'Miércoles', esLaboral: false },
    { diaSemana: 'Jueves', esLaboral: true, horaEntrada: '08:00', horaSalida: '12:30', idTurno: 1 },
    { diaSemana: 'Viernes', esLaboral: false },
  ]

  try {
    const [[{ totalAntes }]] = await db.query('SELECT COUNT(*) AS totalAntes FROM t_horario')

    // Primer guardado (usa franjas ya existentes 08:00-12:30 -> 0 filas nuevas en t_horario)
    const resSave1 = await fetch(`${baseUrl}/api/horarios/personal/${idPersonal}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secretariaToken}` },
      body: JSON.stringify({ gestion: 2026, dias: diasPrueba }),
    })
    const bodySave1 = await resSave1.json()
    assert.equal(resSave1.status, 200)
    assert.equal(bodySave1.totalAsignados, 3)

    // Verificar baja logica (Miercoles y Viernes quedaron en estado 'Inactivo', no borrados)
    const [inactivas] = await db.query(
      `SELECT COUNT(*) AS cnt
       FROM t_asignacion_horario ah
       INNER JOIN t_horario h ON ah.id_horario = h.id_horario
       WHERE ah.id_personal = ? AND h.vigencia_gestion = 2026 AND ah.estado = 'Inactivo'`,
      [idPersonal],
    )
    assert.ok(Number(inactivas[0].cnt) >= 2, 'Los dias desmarcados deben pasar a Inactivo')

    // Segundo guardado identico (idempotente: cero filas duplicadas en t_horario)
    const resSave2 = await fetch(`${baseUrl}/api/horarios/personal/${idPersonal}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secretariaToken}` },
      body: JSON.stringify({ gestion: 2026, dias: diasPrueba }),
    })
    assert.equal(resSave2.status, 200)

    const [[{ totalDespues }]] = await db.query('SELECT COUNT(*) AS totalDespues FROM t_horario')
    assert.equal(Number(totalDespues), Number(totalAntes))
  } finally {
    const resRestore = await fetch(`${baseUrl}/api/horarios/personal/${idPersonal}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secretariaToken}` },
      body: JSON.stringify({ gestion: 2026, dias: diasOriginales }),
    })
    assert.equal(resRestore.status, 200)
  }
})

test('Fase 4: POST /api/horarios/masivo aplica esquema atomico sin duplicar t_horario y restaura', async () => {
  const idsGrupo = [4, 5]

  const originales = new Map()
  for (const id of idsGrupo) {
    const res = await fetch(`${baseUrl}/api/horarios/personal/${id}?gestion=2026`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    originales.set(id, (await res.json()).data)
  }

  const [[{ totalAntes }]] = await db.query('SELECT COUNT(*) AS totalAntes FROM t_horario')

  const esquemaMasivo = [
    { diaSemana: 'Lunes', esLaboral: true, horaEntrada: '08:00', horaSalida: '12:30', idTurno: 1 },
    { diaSemana: 'Martes', esLaboral: true, horaEntrada: '08:00', horaSalida: '12:30', idTurno: 1 },
    { diaSemana: 'Miércoles', esLaboral: true, horaEntrada: '08:00', horaSalida: '12:30', idTurno: 1 },
    { diaSemana: 'Jueves', esLaboral: true, horaEntrada: '08:00', horaSalida: '12:30', idTurno: 1 },
    { diaSemana: 'Viernes', esLaboral: false },
  ]

  try {
    const resMasivo = await fetch(`${baseUrl}/api/horarios/masivo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ gestion: 2026, ids_personal: idsGrupo, dias: esquemaMasivo }),
    })
    const bodyMasivo = await resMasivo.json()
    assert.equal(resMasivo.status, 200)
    assert.equal(bodyMasivo.totalAfectados, 2)
    assert.equal(bodyMasivo.totalDiasLaborales, 4)

    const [[{ totalDespues }]] = await db.query('SELECT COUNT(*) AS totalDespues FROM t_horario')
    assert.equal(Number(totalDespues), Number(totalAntes))

    // Comprobar que ambos funcionarios ahora tienen 4 dias laborales activos
    for (const id of idsGrupo) {
      const resCheck = await fetch(`${baseUrl}/api/horarios/personal/${id}?gestion=2026`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
      const dias = (await resCheck.json()).data
      const laborales = dias.filter((d) => d.esLaboral)
      assert.equal(laborales.length, 4)
    }
  } finally {
    for (const [id, diasOrig] of originales.entries()) {
      await fetch(`${baseUrl}/api/horarios/personal/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ gestion: 2026, dias: diasOrig }),
      })
    }
  }
})
