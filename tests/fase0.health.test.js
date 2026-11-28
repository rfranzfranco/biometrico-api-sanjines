const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')

process.env.NODE_ENV = 'test'

const app = require('../app')
const db = require('../src/config/db')

let server
let baseUrl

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

test('Fase 0: responde 404 JSON y cabeceras de seguridad en rutas inexistentes', async () => {
  const res = await fetch(`${baseUrl}/api/no-existe`, {
    headers: { Origin: 'http://localhost:5173' },
  })
  const body = await res.json()

  assert.equal(res.status, 404)
  assert.equal(body.ok, false)
  assert.match(body.error, /Ruta no encontrada/i)
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin')
  assert.equal(res.headers.get('access-control-allow-origin'), 'http://localhost:5173')
  assert.equal(res.headers.get('x-powered-by'), null)
})

test('Fase 0: rechaza origenes fuera de la lista CORS con 403', async () => {
  const res = await fetch(`${baseUrl}/api/no-existe`, {
    headers: { Origin: 'https://sitio-no-autorizado.example' },
  })
  const body = await res.json()

  assert.equal(res.status, 403)
  assert.equal(body.ok, false)
})

test('Fase 0: GET /api/health responde 200 si MySQL esta configurado o 503 controlado si faltan credenciales', async () => {
  const res = await fetch(`${baseUrl}/api/health`)
  const body = await res.json()

  assert.ok([200, 503].includes(res.status), `Estado inesperado: ${res.status}`)
  if (res.status === 200) {
    assert.equal(body.ok, true)
    assert.equal(body.dbStatus, 'connected')
    assert.equal(body.database, process.env.DB_NAME || 'bd_biocheck_web_sanjines')
  } else {
    assert.equal(body.ok, false)
    assert.match(body.error, /base de datos/i)
  }
})
