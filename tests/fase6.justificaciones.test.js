const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

process.env.NODE_ENV = 'test'

const app = require('../app')
const db = require('../src/config/db')
const { UPLOAD_DIR, MAX_FILE_SIZE_BYTES } = require('../src/middlewares/upload.middleware')

let server
let baseUrl
let adminToken = ''
let secretariaToken = ''
let directoraToken = ''
let docenteToken = ''

const idsCreados = []
const archivosCreados = []

// Fechas habiles de prueba en 2026 (Lunes 2026-04-06 y Martes 2026-04-07)
const FECHA_INI = '2026-04-06'
const FECHA_FIN = '2026-04-07'
const PDF_MINIMO = Buffer.from(
  '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n',
  'utf8',
)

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
  // Limpiar registros de prueba y archivos fisicos generados
  if (idsCreados.length > 0) {
    await db.query('DELETE FROM t_asistencia WHERE id_justificacion IN (?)', [idsCreados])
    await db.query('DELETE FROM t_justificacion WHERE id_justificacion IN (?)', [idsCreados])
  }
  await db.query('DELETE FROM t_asistencia WHERE fecha IN (?, ?) AND id_personal = 2', [
    FECHA_INI,
    FECHA_FIN,
  ])
  for (const fname of archivosCreados) {
    const p = path.join(UPLOAD_DIR, fname)
    if (fs.existsSync(p)) fs.unlinkSync(p)
  }
  await new Promise((resolve) => server.close(resolve))
  await db.end()
})

test('Fase 6: GET /api/tipos-justificacion devuelve los 5 tipos oficiales', async () => {
  const res = await fetch(`${baseUrl}/api/tipos-justificacion`, {
    headers: { Authorization: `Bearer ${docenteToken}` },
  })
  const body = await res.json()
  assert.equal(res.status, 200)
  assert.equal(body.ok, true)
  assert.equal(body.data.length, 5)
  assert.equal(body.data[0].codigo, 'MED')
  assert.equal(body.data[0].requiere_adjunto, true)
  assert.equal(body.data[3].codigo, 'PER')
  assert.equal(body.data[3].requiere_adjunto, false)
})

test('Fase 6: POST /api/justificaciones valida adjunto obligatorio, rechaza MIME/magic bytes falsos y guarda PDF real', async () => {
  // 1. Licencia Medica (id=1) requiere adjunto -> 400 si falta archivo
  const fdSinArchivo = new FormData()
  fdSinArchivo.append('id_tipo_justificacion', '1')
  fdSinArchivo.append('fecha_inicio', FECHA_INI)
  fdSinArchivo.append('fecha_fin', FECHA_FIN)
  fdSinArchivo.append('motivo', 'Atencion medica de consulta externa en la Caja Nacional de Salud.')

  const resSin = await fetch(`${baseUrl}/api/justificaciones`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${docenteToken}` },
    body: fdSinArchivo,
  })
  assert.equal(resSin.status, 400)

  // 2. Archivo con MIME invalido (text/plain) -> 400
  const fdTxt = new FormData()
  fdTxt.append('id_tipo_justificacion', '1')
  fdTxt.append('fecha_inicio', FECHA_INI)
  fdTxt.append('fecha_fin', FECHA_FIN)
  fdTxt.append('motivo', 'Intento con archivo de texto plano no permitido.')
  fdTxt.append('archivo', new Blob(['texto invalido'], { type: 'text/plain' }), 'malicioso.txt')

  const resTxt = await fetch(`${baseUrl}/api/justificaciones`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${docenteToken}` },
    body: fdTxt,
  })
  assert.equal(resTxt.status, 400)

  // 3. Archivo falsificado (Content-Type PDF pero contenido binario falso) -> 400 y sin archivo huerfano
  const archivosAntes = fs.readdirSync(UPLOAD_DIR).length
  const fdFakePdf = new FormData()
  fdFakePdf.append('id_tipo_justificacion', '1')
  fdFakePdf.append('fecha_inicio', FECHA_INI)
  fdFakePdf.append('fecha_fin', FECHA_FIN)
  fdFakePdf.append('motivo', 'Intento con PDF falso para validar firma binaria.')
  fdFakePdf.append('archivo', new Blob(['MZ_NOT_A_PDF_FILE'], { type: 'application/pdf' }), 'falso.pdf')

  const resFake = await fetch(`${baseUrl}/api/justificaciones`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${docenteToken}` },
    body: fdFakePdf,
  })
  assert.equal(resFake.status, 400)
  assert.equal(fs.readdirSync(UPLOAD_DIR).length, archivosAntes)

  // 3b. Archivo vacio (0 bytes) -> 400 EMPTY_FILE y sin archivo huerfano
  const fdVacio = new FormData()
  fdVacio.append('id_tipo_justificacion', '1')
  fdVacio.append('fecha_inicio', FECHA_INI)
  fdVacio.append('fecha_fin', FECHA_FIN)
  fdVacio.append('motivo', 'Intento con archivo PDF vacio de cero bytes.')
  fdVacio.append('archivo', new Blob([], { type: 'application/pdf' }), 'vacio.pdf')

  const resVacio = await fetch(`${baseUrl}/api/justificaciones`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${docenteToken}` },
    body: fdVacio,
  })
  const bodyVacio = await resVacio.json()
  assert.equal(resVacio.status, 400)
  assert.equal(bodyVacio.code, 'EMPTY_FILE')
  assert.equal(fs.readdirSync(UPLOAD_DIR).length, archivosAntes)

  // 3c. Archivo que excede el limite maximo (> 5 MB) -> 413 FILE_TOO_LARGE y sin archivo huerfano
  const bufferExcedido = Buffer.concat([PDF_MINIMO, Buffer.alloc(MAX_FILE_SIZE_BYTES + 1024, 0x20)])
  const fdGrande = new FormData()
  fdGrande.append('id_tipo_justificacion', '1')
  fdGrande.append('fecha_inicio', FECHA_INI)
  fdGrande.append('fecha_fin', FECHA_FIN)
  fdGrande.append('motivo', 'Intento con archivo que excede el limite maximo permitido.')
  fdGrande.append('archivo', new Blob([bufferExcedido], { type: 'application/pdf' }), 'pesado.pdf')

  const resGrande = await fetch(`${baseUrl}/api/justificaciones`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${docenteToken}` },
    body: fdGrande,
  })
  const bodyGrande = await resGrande.json()
  assert.equal(resGrande.status, 413)
  assert.equal(bodyGrande.code, 'FILE_TOO_LARGE')
  assert.equal(fs.readdirSync(UPLOAD_DIR).length, archivosAntes)

  // 4. Subida real de PDF valido por Docente (id_personal = 2) -> 201
  const fdValido = new FormData()
  fdValido.append('id_tipo_justificacion', '1')
  fdValido.append('fecha_inicio', FECHA_INI)
  fdValido.append('fecha_fin', FECHA_FIN)
  fdValido.append('motivo', 'Reposo medico certificado por la Caja Nacional de Salud por 2 dias.')
  fdValido.append('archivo', new Blob([PDF_MINIMO], { type: 'application/pdf' }), 'certificado_cns.pdf')

  const resOk = await fetch(`${baseUrl}/api/justificaciones`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${docenteToken}` },
    body: fdValido,
  })
  const bodyOk = await resOk.json()
  assert.equal(resOk.status, 201)
  assert.equal(bodyOk.ok, true)
  assert.equal(bodyOk.data.id_personal, 2)
  assert.equal(bodyOk.data.dias_solicitados, 2)
  assert.equal(bodyOk.data.estado_aprobacion, 'Pendiente')
  assert.match(bodyOk.data.documento_adjunto, /\.pdf$/)
  assert.equal(fs.existsSync(path.join(UPLOAD_DIR, bodyOk.data.documento_adjunto)), true)

  idsCreados.push(bodyOk.data.id_justificacion)
  archivosCreados.push(bodyOk.data.documento_adjunto)

  // 5. Descarga autenticada con X-Content-Type-Options: nosniff (y 401 sin token)
  const resNoAuth = await fetch(`${baseUrl}/api/justificaciones/${bodyOk.data.id_justificacion}/adjunto`)
  assert.equal(resNoAuth.status, 401)

  const resDown = await fetch(`${baseUrl}/api/justificaciones/${bodyOk.data.id_justificacion}/adjunto`, {
    headers: { Authorization: `Bearer ${directoraToken}` },
  })
  assert.equal(resDown.status, 200)
  assert.equal(resDown.headers.get('content-type'), 'application/pdf')
  assert.equal(resDown.headers.get('x-content-type-options'), 'nosniff')
  const bytes = Buffer.from(await resDown.arrayBuffer())
  assert.equal(bytes.subarray(0, 5).toString('ascii'), '%PDF-')
})

test('Fase 6: Dictamen exclusivo de Directora actualiza t_asistencia en transaccion, cancelar y sincronizar', async () => {
  const idAprobar = idsCreados[0]
  assert.ok(idAprobar, 'Debe existir la justificacion creada en el test anterior')

  // 1. Secretaria y Admin NO pueden dictaminar -> 403
  const resSec = await fetch(`${baseUrl}/api/justificaciones/${idAprobar}/dictamen`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secretariaToken}` },
    body: JSON.stringify({ decision: 'Aprobada' }),
  })
  assert.equal(resSec.status, 403)

  const resAdm = await fetch(`${baseUrl}/api/justificaciones/${idAprobar}/dictamen`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ decision: 'Aprobada' }),
  })
  assert.equal(resAdm.status, 403)

  // Pre-cargar un atraso en FECHA_INI para ejercitar tanto UPDATE masivo como INSERT masivo en el dictamen
  await db.query(
    `INSERT INTO t_asistencia
       (id_personal, id_horario, fecha, hora_marcada, tipo_marca, minutos_atraso, estado_asistencia, observaciones)
     SELECT 2, ah.id_horario, ?, '08:17:00', 'Entrada', 12, 'Atraso', 'Atraso previo de prueba'
     FROM t_asignacion_horario ah
     INNER JOIN t_horario h ON ah.id_horario = h.id_horario
     WHERE ah.id_personal = 2 AND ah.estado = 'Activo' AND h.dia_semana = 'Lunes' AND h.vigencia_gestion = 2026
     ORDER BY ah.id_asignacion DESC LIMIT 1`,
    [FECHA_INI],
  )

  // 2. Directora aprueba la licencia de 2 dias habiles -> 200 y deja ambas fechas en 'Justificado' (UPDATE + INSERT)
  const resDir = await fetch(`${baseUrl}/api/justificaciones/${idAprobar}/dictamen`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${directoraToken}` },
    body: JSON.stringify({
      decision: 'Aprobada',
      observacion: 'Certificado medico CNS verificado por Direccion.',
    }),
  })
  const bodyDir = await resDir.json()
  assert.equal(resDir.status, 200)
  assert.equal(bodyDir.data.estado_aprobacion, 'Aprobada')
  assert.equal(bodyDir.diasJustificadosEnAsistencia, 2)
  assert.ok(bodyDir.data.dictaminado_por)

  // Comprobar en t_asistencia que ambas fechas quedaron en 'Justificado' con id_justificacion
  const [asistRows] = await db.query(
    `SELECT fecha, estado_asistencia, id_justificacion, minutos_atraso
     FROM t_asistencia
     WHERE id_justificacion = ?
     ORDER BY fecha ASC`,
    [idAprobar],
  )
  assert.equal(asistRows.length, 2)
  assert.equal(asistRows[0].fecha, FECHA_INI)
  assert.equal(asistRows[1].fecha, FECHA_FIN)
  assert.equal(asistRows[0].estado_asistencia, 'Justificado')
  assert.equal(Number(asistRows[0].minutos_atraso), 0)

  // 3. Re-dictaminar o cancelar una solicitud ya aprobada -> 409
  const resReDict = await fetch(`${baseUrl}/api/justificaciones/${idAprobar}/dictamen`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${directoraToken}` },
    body: JSON.stringify({ decision: 'Rechazada', observacion: 'Intento duplicado' }),
  })
  assert.equal(resReDict.status, 409)

  const resCancelApproved = await fetch(`${baseUrl}/api/justificaciones/${idAprobar}/cancelar`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${docenteToken}` },
  })
  assert.equal(resCancelApproved.status, 409)

  // 4. Crear Permiso Particular (id=4, requiere_adjunto=0 -> sin archivo) y cancelarlo en estado Pendiente
  const fdPermiso = new FormData()
  fdPermiso.append('id_personal', '3')
  fdPermiso.append('id_tipo_justificacion', '4')
  fdPermiso.append('fecha_inicio', '2026-04-13')
  fdPermiso.append('fecha_fin', '2026-04-13')
  fdPermiso.append('motivo', 'Tramite personal bancario programado con aviso previo en secretaria.')

  const resPerm = await fetch(`${baseUrl}/api/justificaciones`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${secretariaToken}` },
    body: fdPermiso,
  })
  const bodyPerm = await resPerm.json()
  assert.equal(resPerm.status, 201)
  assert.equal(bodyPerm.data.tiene_adjunto, false)
  idsCreados.push(bodyPerm.data.id_justificacion)

  // Docente (id_personal=2) NO puede cancelar solicitud de id_personal=3 -> 403
  const resDocCancelOther = await fetch(
    `${baseUrl}/api/justificaciones/${bodyPerm.data.id_justificacion}/cancelar`,
    {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${docenteToken}` },
    },
  )
  assert.equal(resDocCancelOther.status, 403)

  // Secretaria si puede cancelar la solicitud pendiente -> 200 Cancelada
  const resCancelOk = await fetch(
    `${baseUrl}/api/justificaciones/${bodyPerm.data.id_justificacion}/cancelar`,
    {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${secretariaToken}` },
    },
  )
  const bodyCancelOk = await resCancelOk.json()
  assert.equal(resCancelOk.status, 200)
  assert.equal(bodyCancelOk.data.estado_aprobacion, 'Cancelada')

  // 5. Sincronizar estados laborales -> 200
  const resSync = await fetch(`${baseUrl}/api/justificaciones/sincronizar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({}),
  })
  const bodySync = await resSync.json()
  assert.equal(resSync.status, 200)
  assert.equal(bodySync.ok, true)
})
