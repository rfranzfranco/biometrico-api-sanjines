const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')

process.env.NODE_ENV = 'test'

const app = require('../app')
const db = require('../src/config/db')

let server
let baseUrl
let adminToken = ''
let docenteToken = ''

test.before(async () => {
  server = http.createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  baseUrl = `http://127.0.0.1:${port}`
})

test.after(async () => {
  await new Promise((resolve) => server.close(resolve))
  await db.end()
})

test('Fase 1: POST /api/auth/login rechaza credenciales vacias (400) e incorrectas (401)', async () => {
  const resEmpty = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: '', password: '' }),
  })
  assert.equal(resEmpty.status, 400)

  const resWrong = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin@sanjines1.edu.bo', password: 'clave_incorrecta' }),
  })
  const bodyWrong = await resWrong.json()
  assert.equal(resWrong.status, 401)
  assert.equal(bodyWrong.ok, false)
})

test('Fase 1: POST /api/auth/login autentica a admin y docente con JWT sin exponer contrasena ni salt', async () => {
  const resAdmin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin@sanjines1.edu.bo', password: 'admin123' }),
  })
  const bodyAdmin = await resAdmin.json()

  assert.equal(resAdmin.status, 200)
  assert.equal(bodyAdmin.ok, true)
  assert.ok(bodyAdmin.token)
  assert.equal(bodyAdmin.usuario.nombre_usuario, 'admin@sanjines1.edu.bo')
  assert.equal(bodyAdmin.usuario.debe_cambiar_contrasena, false)
  assert.equal(bodyAdmin.usuario.rol.nombre_rol, 'Administrador')
  assert.equal(bodyAdmin.usuario.personal.nivel, 'Primario')
  assert.equal('contrasena' in bodyAdmin.usuario, false)
  assert.equal('salt' in bodyAdmin.usuario, false)
  const payloadJwt = JSON.parse(Buffer.from(bodyAdmin.token.split('.')[1], 'base64url').toString('utf8'))
  assert.equal(payloadJwt.exp - payloadJwt.iat, 1800)
  adminToken = bodyAdmin.token

  const resDoc = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'docente@sanjines1.edu.bo', password: 'admin123' }),
  })
  const bodyDoc = await resDoc.json()
  assert.equal(resDoc.status, 200)
  assert.equal(bodyDoc.usuario.rol.nombre_rol, 'Docente')
  docenteToken = bodyDoc.token
})

test('Fase 1: GET /api/auth/me exige token (401) y retorna sesion hidratada con Bearer valido', async () => {
  const resNoAuth = await fetch(`${baseUrl}/api/auth/me`)
  assert.equal(resNoAuth.status, 401)

  const resOk = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const body = await resOk.json()
  assert.equal(resOk.status, 200)
  assert.equal(body.usuario.nombre_usuario, 'admin@sanjines1.edu.bo')
  assert.equal(body.usuario.personal.cargo.nombre_cargo, 'Regente')
})

test('Fase 1: PATCH /api/auth/perfil actualiza celular en MySQL y restaura valor original', async () => {
  const resBefore = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const originalCelular = (await resBefore.json()).usuario.celular

  const resPatch = await fetch(`${baseUrl}/api/auth/perfil`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ celular: '79990001' }),
  })
  const bodyPatch = await resPatch.json()
  assert.equal(resPatch.status, 200)
  assert.equal(bodyPatch.usuario.celular, '79990001')

  // Restaurar celular original para mantener semillas limpias
  const resRestore = await fetch(`${baseUrl}/api/auth/perfil`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ celular: originalCelular }),
  })
  assert.equal(resRestore.status, 200)
})

test('Fase 1: Catalogos Base (cargos, roles, servicios 3FN, turnos) y proteccion RBAC', async () => {
  const resCargos = await fetch(`${baseUrl}/api/cargos`, {
    headers: { Authorization: `Bearer ${docenteToken}` },
  })
  const cargosBody = await resCargos.json()
  assert.equal(resCargos.status, 200)
  assert.equal(cargosBody.data.length, 9)

  const resServicios = await fetch(`${baseUrl}/api/servicios`, {
    headers: { Authorization: `Bearer ${docenteToken}` },
  })
  const serviciosBody = await resServicios.json()
  assert.equal(resServicios.status, 200)
  assert.equal(serviciosBody.data.length, 3)
  assert.ok(serviciosBody.data.some((s) => s.codigo_servicio === '40111' && s.nivel === 'Inicial'))
  assert.ok(serviciosBody.data.some((s) => s.codigo_servicio === '40112' && s.nivel === 'Primario'))

  const resTurnos = await fetch(`${baseUrl}/api/turnos`, {
    headers: { Authorization: `Bearer ${docenteToken}` },
  })
  const turnosBody = await resTurnos.json()
  assert.equal(resTurnos.status, 200)
  assert.equal(turnosBody.data.length, 2)

  // RBAC: Docente NO puede listar /api/roles (403); Admin SI puede (200)
  const resRolesDenied = await fetch(`${baseUrl}/api/roles`, {
    headers: { Authorization: `Bearer ${docenteToken}` },
  })
  assert.equal(resRolesDenied.status, 403)

  const resRolesOk = await fetch(`${baseUrl}/api/roles`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const rolesBody = await resRolesOk.json()
  assert.equal(resRolesOk.status, 200)
  assert.equal(rolesBody.data.length, 4)
})

test('Fase 1: POST /api/auth/logout registra salida y envia Clear-Site-Data', async () => {
  const resLogout = await fetch(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const body = await resLogout.json()
  assert.equal(resLogout.status, 200)
  assert.equal(body.ok, true)
  assert.match(resLogout.headers.get('clear-site-data') || '', /cookies/)
})
