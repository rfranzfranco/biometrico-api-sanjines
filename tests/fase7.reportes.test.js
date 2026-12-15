const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const ExcelJS = require('exceljs')

process.env.NODE_ENV = 'test'

const app = require('../app')
const db = require('../src/config/db')

let server
let baseUrl
let adminToken = ''
let directoraToken = ''
let docenteToken = ''

// Mes de prueba dedicado: Mayo 2026 (2026-05-04 Lunes, 2026-05-05 Martes)
const MES_PRUEBA = 5
const GESTION_PRUEBA = 2026
const FECHA_1 = '2026-05-04'
const FECHA_2 = '2026-05-05'
let idJustPrueba = null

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
  // Limpiar posibles datos previos en las fechas de prueba
  await db.query('DELETE FROM t_asistencia WHERE fecha IN (?, ?)', [FECHA_1, FECHA_2])

  // Sembrar 1 marca puntual (id_personal=2, 2026-05-04) y 1 licencia aprobada (id_personal=2, 2026-05-05)
  await db.query(
    `INSERT INTO t_asistencia
       (id_personal, id_horario, fecha, hora_marcada, tipo_marca, minutos_atraso, estado_asistencia, observaciones)
     VALUES (2, 1, ?, '07:58:00', 'Entrada', 0, 'Puntual', 'Prueba planilla Fase 7')`,
    [FECHA_1],
  )
  const [resJust] = await db.query(
    `INSERT INTO t_justificacion
       (id_personal, id_tipo_justificacion, fecha_solicitud, fecha_inicio, fecha_fin, motivo, estado_aprobacion)
     VALUES (2, 4, ?, ?, ?, 'Permiso de prueba para planilla mensual de 21 columnas.', 'Aprobada')`,
    [FECHA_2, FECHA_2, FECHA_2],
  )
  idJustPrueba = resJust.insertId

  server = http.createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  baseUrl = `http://127.0.0.1:${port}`

  adminToken = await loginAs('admin@sanjines1.edu.bo')
  directoraToken = await loginAs('directora@sanjines1.edu.bo')
  docenteToken = await loginAs('docente@sanjines1.edu.bo')
})

test.after(async () => {
  await db.query('DELETE FROM t_asistencia WHERE fecha IN (?, ?)', [FECHA_1, FECHA_2])
  if (idJustPrueba) {
    await db.query('DELETE FROM t_justificacion WHERE id_justificacion = ?', [idJustPrueba])
  }
  await new Promise((resolve) => server.close(resolve))
  await db.end()
})

test('Fase 7: GET /api/reportes/planilla respeta RBAC y retorna los 21 campos oficiales con SIE 81230110', async () => {
  // Docente NO puede descargar la planilla general de toda la UE -> 403
  const resDoc = await fetch(
    `${baseUrl}/api/reportes/planilla?mes=${MES_PRUEBA}&gestion=${GESTION_PRUEBA}`,
    { headers: { Authorization: `Bearer ${docenteToken}` } },
  )
  assert.equal(resDoc.status, 403)

  // Mes invalido -> 400
  const resBad = await fetch(`${baseUrl}/api/reportes/planilla?mes=13&gestion=2026`, {
    headers: { Authorization: `Bearer ${directoraToken}` },
  })
  assert.equal(resBad.status, 400)

  // Directora obtiene la planilla completa de 21 columnas
  const res = await fetch(
    `${baseUrl}/api/reportes/planilla?mes=${MES_PRUEBA}&gestion=${GESTION_PRUEBA}&tipo=Todos`,
    { headers: { Authorization: `Bearer ${directoraToken}` } },
  )
  const body = await res.json()
  assert.equal(res.status, 200)
  assert.equal(body.ok, true)
  assert.equal(body.metadatos.sie, '81230110')
  assert.equal(body.metadatos.nombre_mes, 'Mayo')
  assert.ok(body.data.length >= 35)

  // Fila 1 (Directora, administrativa): horas_pagadas y horas_trabajadas deben ser null (NO 88)
  const filaDirectora = body.data.find((x) => x.id_personal === 1)
  assert.ok(filaDirectora)
  assert.equal(filaDirectora.servicio, '40112')
  assert.equal(filaDirectora.cod_cargo, '4020')
  assert.equal(filaDirectora.horas_pagadas, null)
  assert.equal(filaDirectora.horas_trabajadas, null)
  assert.equal(filaDirectora.descuento_paro, 0)
  assert.equal(filaDirectora.descuento_otros, 0)

  // Fila 2 (Docente con 1 marca puntual + 1 licencia aprobada en Mayo 2026)
  const filaDocente = body.data.find((x) => x.id_personal === 2)
  assert.ok(filaDocente)
  assert.equal(filaDocente.nivel, 'Primario')
  assert.equal(filaDocente.horas_pagadas, 88)
  assert.equal(filaDocente.dias_asistidos, 1)
  assert.equal(filaDocente.licencias_autorizadas, 1)
  assert.equal(filaDocente.dias_trabajados, 2)
  assert.match(filaDocente.observaciones_reporte, /Permiso Part\. \(1d\)/)

  // Fila 20 (Maria Cristina Requena Laime): confirmada en Primario (40112)
  const fila20 = body.data.find((x) => x.id_personal === 20)
  assert.ok(fila20)
  assert.equal(fila20.servicio, '40112')
  assert.equal(fila20.nivel, 'Primario')
})

test('Fase 7: GET /api/reportes/planilla/excel genera libro XLSX oficial de 21 columnas con SIE 81230110 y formulas SUM', async () => {
  const res = await fetch(
    `${baseUrl}/api/reportes/planilla/excel?mes=${MES_PRUEBA}&gestion=${GESTION_PRUEBA}`,
    { headers: { Authorization: `Bearer ${adminToken}` } },
  )
  assert.equal(res.status, 200)
  assert.match(
    res.headers.get('content-type') || '',
    /spreadsheetml\.sheet/,
  )
  assert.match(
    res.headers.get('content-disposition') || '',
    /Planilla_Asistencia_Mayo_2026_SIE_81230110\.xlsx/,
  )
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff')

  const buffer = Buffer.from(await res.arrayBuffer())
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buffer)

  const ws = wb.getWorksheet('Planilla Asistencia Mensual')
  assert.ok(ws, 'Debe existir la hoja Planilla Asistencia Mensual')
  assert.equal(String(ws.getCell('U4').value), '81230110')
  assert.equal(ws.getCell('A7').value, 'N.°')
  assert.equal(ws.getCell('N7').value, 'ASIGNATURA(S) QUE REGENTA /\nGRADO / PARALELO')
  assert.equal(ws.getCell('R7').value, 'DESCUENTOS')
  assert.equal(ws.getCell('R8').value, 'FALTA')
  assert.equal(ws.getCell('S8').value, 'PARO O\nHUELGA')
  assert.equal(ws.getCell('T8').value, 'OTROS')
  assert.equal(ws.getCell('U7').value, 'OBSERVACIONES')

  // Verificar fila de totales al final de la grilla
  const totRow = ws.lastRow.number
  assert.equal(ws.getCell(totRow, 14).value, 'TOTAL HORAS')
  assert.match(ws.getCell(totRow, 15).value.formula, /^SUM\(O9:O\d+\)$/)
  assert.match(ws.getCell(totRow, 16).value.formula, /^SUM\(P9:P\d+\)$/)
})

test('Fase 7: GET /api/reportes/planilla/pdf genera PDF Oficio oficial de 21 columnas con SIE 81230110', async () => {
  // Docente bloqueado -> 403
  const resDoc = await fetch(
    `${baseUrl}/api/reportes/planilla/pdf?mes=${MES_PRUEBA}&gestion=${GESTION_PRUEBA}`,
    { headers: { Authorization: `Bearer ${docenteToken}` } },
  )
  assert.equal(resDoc.status, 403)

  const res = await fetch(
    `${baseUrl}/api/reportes/planilla/pdf?mes=${MES_PRUEBA}&gestion=${GESTION_PRUEBA}&tipo=Todos`,
    { headers: { Authorization: `Bearer ${directoraToken}` } },
  )
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'application/pdf')
  assert.match(
    res.headers.get('content-disposition') || '',
    /Planilla_Asistencia_Mayo_2026_SIE_81230110\.pdf/,
  )
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff')

  const pdfBytes = Buffer.from(await res.arrayBuffer())
  assert.equal(pdfBytes.subarray(0, 5).toString('ascii'), '%PDF-')
  assert.ok(pdfBytes.length > 5000, 'El PDF oficial con membrete y logos debe superar 5 KB')
})

test('Fase 7: GET /api/reportes/extracto/:idPersonal cumple RBAC y cronologia diaria real', async () => {
  // Docente (id_personal = 2) NO puede ver extracto de id_personal = 1 -> 403
  const resOther = await fetch(
    `${baseUrl}/api/reportes/extracto/1?mes=${MES_PRUEBA}&gestion=${GESTION_PRUEBA}`,
    { headers: { Authorization: `Bearer ${docenteToken}` } },
  )
  assert.equal(resOther.status, 403)

  // Docente SI puede ver su propio extracto de Mayo 2026 (31 dias)
  const resSelf = await fetch(
    `${baseUrl}/api/reportes/extracto/2?mes=${MES_PRUEBA}&gestion=${GESTION_PRUEBA}`,
    { headers: { Authorization: `Bearer ${docenteToken}` } },
  )
  const bodySelf = await resSelf.json()
  assert.equal(resSelf.status, 200)
  assert.equal(bodySelf.ok, true)
  assert.equal(bodySelf.data.length, 31)
  assert.equal(bodySelf.resumen.diasAsistidos, 1)
  assert.equal(bodySelf.resumen.diasJustificados, 1)

  const dia1 = bodySelf.data.find((d) => d.fecha === FECHA_1)
  const dia2 = bodySelf.data.find((d) => d.fecha === FECHA_2)
  assert.equal(dia1.estado, 'Puntual')
  assert.equal(dia1.horaEntrada, '07:58')
  assert.equal(dia2.estado, 'Justificado')
})
