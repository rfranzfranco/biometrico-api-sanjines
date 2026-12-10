const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')

process.env.NODE_ENV = 'test'

const app = require('../app')
const db = require('../src/config/db')

let server
let baseUrl
let adminToken = ''
let directoraToken = ''
let docenteToken = ''
let createdPersonalId = null

async function loginAs(username) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: 'admin123' }),
  })
  const body = await res.json()
  assert.equal(res.status, 200)
  return body.token
}

test.before(async () => {
  server = http.createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  baseUrl = `http://127.0.0.1:${port}`

  adminToken = await loginAs('admin@sanjines1.edu.bo')
  directoraToken = await loginAs('directora@sanjines1.edu.bo')
  docenteToken = await loginAs('docente@sanjines1.edu.bo')
})

test.after(async () => {
  if (createdPersonalId) {
    await db.query('DELETE FROM t_personal WHERE id_personal = ?', [createdPersonalId])
  }
  await new Promise((resolve) => server.close(resolve))
  await db.end()
})

test('Fase 2: GET /api/personal lista 35 funcionarios con JOIN de cargo y nivel 3FN, y respeta RBAC', async () => {
  const resDoc = await fetch(`${baseUrl}/api/personal`, {
    headers: { Authorization: `Bearer ${docenteToken}` },
  })
  assert.equal(resDoc.status, 403)

  const resDir = await fetch(`${baseUrl}/api/personal`, {
    headers: { Authorization: `Bearer ${directoraToken}` },
  })
  const bodyDir = await resDir.json()
  assert.equal(resDir.status, 200)
  assert.ok(bodyDir.data.length >= 35)

  const inicial = bodyDir.data.find((p) => p.servicio === '40111')
  assert.ok(inicial)
  assert.equal(inicial.nivel, 'Inicial')
  assert.ok(inicial.cargo.nombre_cargo)
})

test('Fase 2: CRUD completo de Personal (crear, conflicto 409 CI/RDA, editar, cambiar estado y baja)', async () => {
  const suffix = String(Date.now()).slice(-6)
  const payload = {
    nombres: 'Lucia Prueba',
    apellido_paterno: 'Quispe',
    apellido_materno: 'Mamani',
    ci: `99${suffix}`,
    rda: `88${suffix}`,
    celular: '71112233',
    id_cargo: 2,
    nivel: 'Inicial',
    especialidad: 'ED. INICIAL',
    formacion: 'Maestro Normalista',
    categoria: '2da',
    anos_servicio: 6,
    asignatura_grado: 'MAEI Prueba',
    item: Number(`9${suffix}`),
    carga_horaria: 88,
  }

  // Directora no puede crear (solo lectura)
  const resDirPost = await fetch(`${baseUrl}/api/personal`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${directoraToken}`,
    },
    body: JSON.stringify(payload),
  })
  assert.equal(resDirPost.status, 403)

  // Admin crea funcionario y resuelve servicio 3FN ('Inicial' -> '40111')
  const resCreate = await fetch(`${baseUrl}/api/personal`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify(payload),
  })
  const bodyCreate = await resCreate.json()
  assert.equal(resCreate.status, 201)
  assert.equal(bodyCreate.data.servicio, '40111')
  assert.equal(bodyCreate.data.nivel, 'Inicial')
  createdPersonalId = bodyCreate.data.id_personal

  // Duplicado de CI devuelve 409 Conflict
  const resDup = await fetch(`${baseUrl}/api/personal`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ ...payload, rda: `77${suffix}`, item: null }),
  })
  assert.equal(resDup.status, 409)

  // Actualizar nivel a Primario actualiza FK servicio a 40112
  const resUpdate = await fetch(`${baseUrl}/api/personal/${createdPersonalId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ ...payload, nivel: 'Primario', celular: '72223344' }),
  })
  const bodyUpdate = await resUpdate.json()
  assert.equal(resUpdate.status, 200)
  assert.equal(bodyUpdate.data.servicio, '40112')
  assert.equal(bodyUpdate.data.nivel, 'Primario')
  assert.equal(bodyUpdate.data.celular, '72223344')

  // Cambiar estado laboral
  const resEstado = await fetch(`${baseUrl}/api/personal/${createdPersonalId}/estado`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ estado_laboral: 'Licencia' }),
  })
  const bodyEstado = await resEstado.json()
  assert.equal(resEstado.status, 200)
  assert.equal(bodyEstado.data.estado_laboral, 'Licencia')
})

test('Fase 2: Huellas biometricas (limite 3 dedos, renovacion, ocultamiento de BLOB y eliminacion)', async () => {
  assert.ok(createdPersonalId)

  // Directora no tiene acceso al enrolamiento de huellas (PRD)
  const resDirHuella = await fetch(`${baseUrl}/api/personal/${createdPersonalId}/huellas`, {
    headers: { Authorization: `Bearer ${directoraToken}` },
  })
  assert.equal(resDirHuella.status, 403)

  // Enrolar 3 dedos validos (1, 2, 3)
  for (const dedo of [1, 2, 3]) {
    const res = await fetch(`${baseUrl}/api/personal/${createdPersonalId}/huellas`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ numero_dedo: dedo, calidad_muestra: 98 }),
    })
    assert.equal(res.status, 201)
  }

  // Renovar dedo ya registrado (2) devuelve 200 sin exceder limite
  const resRenew = await fetch(`${baseUrl}/api/personal/${createdPersonalId}/huellas`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ numero_dedo: 2, calidad_muestra: 100 }),
  })
  const bodyRenew = await resRenew.json()
  assert.equal(resRenew.status, 200)
  assert.equal(bodyRenew.renovada, true)
  assert.equal(bodyRenew.total, 3)

  // Intentar registrar un 4to dedo devuelve 400
  const resFourth = await fetch(`${baseUrl}/api/personal/${createdPersonalId}/huellas`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ numero_dedo: 4 }),
  })
  assert.equal(resFourth.status, 400)

  // Listar huellas nunca devuelve plantilla_fmd binaria
  const resList = await fetch(`${baseUrl}/api/personal/${createdPersonalId}/huellas`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const bodyList = await resList.json()
  assert.equal(resList.status, 200)
  assert.equal(bodyList.total, 3)
  assert.equal('plantilla_fmd' in bodyList.data[0], false)

  // Endpoint protegido de cotejo 1:N devuelve plantillas en Base64 para Admin y bloquea a Docente
  const resCotejoDoc = await fetch(`${baseUrl}/api/personal/huellas/cotejo`, {
    headers: { Authorization: `Bearer ${docenteToken}` },
  })
  assert.equal(resCotejoDoc.status, 403)

  const resCotejoAdm = await fetch(`${baseUrl}/api/personal/huellas/cotejo`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const bodyCotejoAdm = await resCotejoAdm.json()
  assert.equal(resCotejoAdm.status, 200)
  assert.ok(bodyCotejoAdm.data.some((h) => h.id_personal === createdPersonalId && h.plantilla_base64))

  // Eliminar dedo 3 reduce el conteo a 2
  const resDel = await fetch(`${baseUrl}/api/personal/${createdPersonalId}/huellas/3`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const bodyDel = await resDel.json()
  assert.equal(resDel.status, 200)
  assert.equal(bodyDel.total, 2)

  // Cambiar temporalmente a cargo Administrativo fuerza carga_horaria = null
  const resAdminCargo = await fetch(`${baseUrl}/api/personal/${createdPersonalId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ id_cargo: 7, carga_horaria: 88 }),
  })
  const bodyAdminCargo = await resAdminCargo.json()
  assert.equal(resAdminCargo.status, 200)
  assert.equal(bodyAdminCargo.data.carga_horaria, null)

  // Baja logica obligatoria: nunca elimina fisicamente el registro de t_personal
  const resDelPers = await fetch(`${baseUrl}/api/personal/${createdPersonalId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const bodyDelPers = await resDelPers.json()
  assert.equal(resDelPers.status, 200)
  assert.equal(bodyDelPers.modo, 'baja_logica')
  assert.equal(bodyDelPers.data.estado_laboral, 'Baja Lógica')

  // Intentar volver a dar de baja logica devuelve 409 Conflict
  const resDupBaja = await fetch(`${baseUrl}/api/personal/${createdPersonalId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(resDupBaja.status, 409)

  // No permite enrolar huellas a un funcionario en Baja Logica (409)
  const resEnrollBaja = await fetch(`${baseUrl}/api/personal/${createdPersonalId}/huellas`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ numero_dedo: 5, calidad_muestra: 98 }),
  })
  assert.equal(resEnrollBaja.status, 409)

  // Confirmar que el funcionario sigue persistido en MySQL con estado 'Baja Lógica'
  const resStillThere = await fetch(`${baseUrl}/api/personal/${createdPersonalId}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const bodyStillThere = await resStillThere.json()
  assert.equal(resStillThere.status, 200)
  assert.equal(bodyStillThere.data.estado_laboral, 'Baja Lógica')
})
