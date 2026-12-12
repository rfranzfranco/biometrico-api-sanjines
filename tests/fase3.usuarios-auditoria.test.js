const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')

process.env.NODE_ENV = 'test'

const app = require('../app')
const db = require('../src/config/db')
const mailService = require('../src/services/mail.service')
const Auditoria = require('../src/models/Auditoria')
const { generarClaveTemporal, validarPoliticaContrasena } = require('../src/utils/passwordUtils')

let server
let baseUrl
let adminToken = ''
let directoraToken = ''
let secretariaToken = ''
let docenteToken = ''
let tempPersonalId = null
let createdUserId = null

async function loginAs(username, password = 'admin123') {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  const body = await res.json()
  return { status: res.status, body }
}

test.before(async () => {
  server = http.createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  baseUrl = `http://127.0.0.1:${port}`

  adminToken = (await loginAs('admin@sanjines1.edu.bo')).body.token
  directoraToken = (await loginAs('directora@sanjines1.edu.bo')).body.token
  secretariaToken = (await loginAs('secretaria@sanjines1.edu.bo')).body.token
  docenteToken = (await loginAs('docente@sanjines1.edu.bo')).body.token

  // Crear un funcionario temporal para aislar las pruebas 1:1 de t_usuario
  const suffix = String(Date.now()).slice(-6)
  const resPers = await fetch(`${baseUrl}/api/personal`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      nombres: 'Temp',
      apellido_paterno: 'UsuarioTest',
      ci: `77${suffix}`,
      rda: `66${suffix}`,
      id_cargo: 2,
      nivel: 'Primario',
      carga_horaria: 88,
    }),
  })
  assert.equal(resPers.status, 201)
  tempPersonalId = (await resPers.json()).data.id_personal
})

test.after(async () => {
  if (createdUserId) {
    await db.query('DELETE FROM t_auditoria WHERE id_usuario = ?', [createdUserId])
    await db.query('DELETE FROM t_usuario WHERE id_usuario = ?', [createdUserId])
  }
  if (tempPersonalId) {
    await db.query('DELETE FROM t_personal WHERE id_personal = ?', [tempPersonalId])
  }
  await new Promise((resolve) => server.close(resolve))
  await db.end()
})

test('Fase 3: GET /api/usuarios respeta RBAC (Admin/Directora OK, Secretaria/Docente 403) y oculta secretos', async () => {
  const resSec = await fetch(`${baseUrl}/api/usuarios`, {
    headers: { Authorization: `Bearer ${secretariaToken}` },
  })
  assert.equal(resSec.status, 403)

  const resDoc = await fetch(`${baseUrl}/api/usuarios`, {
    headers: { Authorization: `Bearer ${docenteToken}` },
  })
  assert.equal(resDoc.status, 403)

  const resDir = await fetch(`${baseUrl}/api/usuarios`, {
    headers: { Authorization: `Bearer ${directoraToken}` },
  })
  const bodyDir = await resDir.json()
  assert.equal(resDir.status, 200)
  assert.ok(bodyDir.data.length >= 4)
  assert.equal('contrasena' in bodyDir.data[0], false)
  assert.equal('salt' in bodyDir.data[0], false)
})

test('Fase 3: CRUD Usuarios, 1:1 conflicto 409, reseteo de clave, suspension inmediata y baja logica obligatoria', async () => {
  const username = `qa.user.${String(Date.now()).slice(-5)}@sanjines1.edu.bo`

  // Rechaza formato de correo invalido (400)
  const resInvalidEmail = await fetch(`${baseUrl}/api/usuarios`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      id_personal: tempPersonalId,
      id_rol: 4,
      nombre_usuario: 'usuario_sin_arroba',
      clave: 'Password123',
    }),
  })
  assert.equal(resInvalidEmail.status, 400)

  // Directora no puede crear cuentas (solo lectura)
  const resDirPost = await fetch(`${baseUrl}/api/usuarios`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${directoraToken}`,
    },
    body: JSON.stringify({
      id_personal: tempPersonalId,
      id_rol: 4,
      nombre_usuario: username,
      clave: 'Password123',
    }),
  })
  assert.equal(resDirPost.status, 403)

  // Admin crea cuenta por correo con hash bcryptjs y respaldo sin bloqueo cuando SMTP no esta configurado
  const resCreate = await fetch(`${baseUrl}/api/usuarios`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      id_personal: tempPersonalId,
      id_rol: 4,
      nombre_usuario: username,
      clave: 'Password123',
    }),
  })
  const bodyCreate = await resCreate.json()
  assert.equal(resCreate.status, 201)
  assert.equal(bodyCreate.data.nombre_usuario, username)
  assert.equal(bodyCreate.data.rol.nombre_rol, 'Docente')
  assert.equal(bodyCreate.data.debe_cambiar_contrasena, true)
  assert.equal(bodyCreate.notificacion_correo.enviado, false)
  assert.equal(bodyCreate.respaldo_credenciales.correo, username)
  assert.equal(bodyCreate.respaldo_credenciales.clave_temporal, 'Password123')
  assert.ok(bodyCreate.respaldo_credenciales.enlace_login.includes(`/login?email=${encodeURIComponent(username)}`))
  createdUserId = bodyCreate.data.id_usuario

  // Conflicto 1:1 (mismo id_personal devuelve 409)
  const resDupPersonal = await fetch(`${baseUrl}/api/usuarios`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      id_personal: tempPersonalId,
      id_rol: 4,
      nombre_usuario: `dup.${username}`,
      clave: 'Password123',
    }),
  })
  assert.equal(resDupPersonal.status, 409)

  // Login con clave inicial funciona
  const loginInicial = await loginAs(username, 'Password123')
  assert.equal(loginInicial.status, 200)
  const userToken = loginInicial.body.token

  // Restablecer clave y verificar login con nueva clave + respaldo sin bloqueo
  const resReset = await fetch(`${baseUrl}/api/usuarios/${createdUserId}/password`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ nueva_clave: 'NuevaClave456' }),
  })
  const bodyReset = await resReset.json()
  assert.equal(resReset.status, 200)
  assert.equal(bodyReset.notificacion_correo.enviado, false)
  assert.equal(bodyReset.respaldo_credenciales.clave_temporal, 'NuevaClave456')

  const loginVieja = await loginAs(username, 'Password123')
  assert.equal(loginVieja.status, 401)
  const loginNueva = await loginAs(username, 'NuevaClave456')
  assert.equal(loginNueva.status, 200)

  // Suspender cuenta revoca inmediatamente tanto el JWT existente como el login (403)
  const resSusp = await fetch(`${baseUrl}/api/usuarios/${createdUserId}/estado`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ estado: 'Suspendido' }),
  })
  assert.equal(resSusp.status, 200)

  const resMeRevoked = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${userToken}` },
  })
  assert.equal(resMeRevoked.status, 403)

  const loginSusp = await loginAs(username, 'NuevaClave456')
  assert.equal(loginSusp.status, 403)

  // Proteccion anti auto-baja del propio Admin (id_usuario = 3)
  const resSelfDel = await fetch(`${baseUrl}/api/usuarios/3`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(resSelfDel.status, 400)

  // Baja logica obligatoria: nunca elimina fisicamente de t_usuario
  const resBaja = await fetch(`${baseUrl}/api/usuarios/${createdUserId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const bodyBaja = await resBaja.json()
  assert.equal(resBaja.status, 200)
  assert.equal(bodyBaja.modo, 'baja_logica')
  assert.equal(bodyBaja.data.estado, 'Inactivo')

  // Confirmar que el usuario sigue persistido en MySQL como 'Inactivo'
  const resCheck = await fetch(`${baseUrl}/api/usuarios/${createdUserId}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const bodyCheck = await resCheck.json()
  assert.equal(resCheck.status, 200)
  assert.equal(bodyCheck.data.estado, 'Inactivo')

  // Intentar volver a dar de baja logica devuelve 409 Conflict
  const resDupBaja = await fetch(`${baseUrl}/api/usuarios/${createdUserId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(resDupBaja.status, 409)

  // Reactivar cuenta mientras el funcionario esta Activo devuelve 200 y restaura acceso
  const resReactivar = await fetch(`${baseUrl}/api/usuarios/${createdUserId}/estado`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ estado: 'Activo' }),
  })
  const bodyReactivar = await resReactivar.json()
  assert.equal(resReactivar.status, 200)
  assert.equal(bodyReactivar.data.estado, 'Activo')
})

test('Fase 3: GET /api/auditoria y /resumen respetan RBAC y devuelven eventos con responsable y rol (3FN JOIN)', async () => {
  const resSec = await fetch(`${baseUrl}/api/auditoria`, {
    headers: { Authorization: `Bearer ${secretariaToken}` },
  })
  assert.equal(resSec.status, 403)

  const resDoc = await fetch(`${baseUrl}/api/auditoria`, {
    headers: { Authorization: `Bearer ${docenteToken}` },
  })
  assert.equal(resDoc.status, 403)

  const resAud = await fetch(`${baseUrl}/api/auditoria?modulo=Seguridad%20y%20Usuarios&limit=20`, {
    headers: { Authorization: `Bearer ${directoraToken}` },
  })
  const bodyAud = await resAud.json()
  assert.equal(resAud.status, 200)
  assert.equal(bodyAud.ok, true)
  assert.ok(bodyAud.data.length > 0)
  assert.ok(bodyAud.data[0].usuario)
  assert.ok(bodyAud.data[0].nombre_responsable)
  assert.ok(bodyAud.data[0].rol)

  const resResumen = await fetch(`${baseUrl}/api/auditoria/resumen`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const bodyResumen = await resResumen.json()
  assert.equal(resResumen.status, 200)
  assert.ok(bodyResumen.data.total > 0)
  assert.equal(typeof bodyResumen.data.accesos, 'number')
  assert.ok(Array.isArray(bodyResumen.data.modulos))
})

test('Etapa 9.3: mail.service envia correo institucional con enlace directo y aplica fallback ante error SMTP', async () => {
  let payloadEnviado = null
  mailService.setTransporterFactory(() => ({
    async sendMail(opts) {
      payloadEnviado = opts
      return { messageId: 'msg-test-001' }
    },
  }))

  try {
    const ok = await mailService.enviarCredencialesCuenta({
      destinatario: 'prueba@sanjines1.edu.bo',
      nombreFuncionario: 'Juana <Perez>',
      rol: 'Docente',
      claveTemporal: 'ClaveTemp99',
      tipo: 'creacion',
    })
    assert.equal(ok.enviado, true)
    assert.equal(ok.messageId, 'msg-test-001')
    assert.equal(payloadEnviado.to, 'prueba@sanjines1.edu.bo')
    assert.ok(payloadEnviado.html.includes('/login?email=prueba%40sanjines1.edu.bo'))
    assert.ok(payloadEnviado.html.includes('ClaveTemp99'))
    assert.ok(payloadEnviado.html.includes('Juana &lt;Perez&gt;'))

    // Fallo de transporte SMTP no debe lanzar excepcion (fallback sin bloqueo)
    mailService.setTransporterFactory(() => ({
      async sendMail() {
        throw new Error('ECONNREFUSED')
      },
    }))
    const fallback = await mailService.enviarCredencialesCuenta({
      destinatario: 'prueba@sanjines1.edu.bo',
      nombreFuncionario: 'Juana Perez',
      rol: 'Docente',
      claveTemporal: 'ClaveTemp99',
      tipo: 'restablecimiento',
    })
    assert.equal(fallback.enviado, false)
    assert.equal(fallback.motivo, 'SMTP_ERROR')
    assert.ok(fallback.enlace_login.includes('/login?email=prueba%40sanjines1.edu.bo'))
  } finally {
    mailService.setTransporterFactory(null)
  }
})

test('Etapa 9.4: clave temporal criptografica, bloqueo 403 PASSWORD_CHANGE_REQUIRED y cambio obligatorio', async () => {
  // 1. Verificar generador criptografico y politica de contrasenas
  const claveGen = generarClaveTemporal()
  assert.ok(claveGen.length >= 10)
  assert.equal(validarPoliticaContrasena(claveGen).valida, true)
  assert.equal(validarPoliticaContrasena('corta1A').valida, false)
  assert.equal(validarPoliticaContrasena('sinmayuscula1').valida, false)
  assert.equal(validarPoliticaContrasena('SINNUMEROabc').valida, false)

  // 2. Restablecer clave de la cuenta temporal sin enviar nueva_clave -> genera clave criptografica OTP
  const resResetAuto = await fetch(`${baseUrl}/api/usuarios/${createdUserId}/password`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({}),
  })
  const bodyResetAuto = await resResetAuto.json()
  assert.equal(resResetAuto.status, 200)
  const claveTemporal = bodyResetAuto.respaldo_credenciales?.clave_temporal
  const correoCuenta = bodyResetAuto.respaldo_credenciales?.correo
  assert.ok(claveTemporal && claveTemporal.length >= 10)
  assert.equal(validarPoliticaContrasena(claveTemporal).valida, true)

  // 3. Login con clave temporal devuelve debe_cambiar_contrasena = true
  const loginOtp = await loginAs(correoCuenta, claveTemporal)
  assert.equal(loginOtp.status, 200)
  assert.equal(loginOtp.body.usuario.debe_cambiar_contrasena, true)
  const tokenOtp = loginOtp.body.token

  // 4. Rutas protegidas bloqueadas con 403 PASSWORD_CHANGE_REQUIRED; /api/auth/me sigue permitido
  const resBloqueada = await fetch(`${baseUrl}/api/tipos-justificacion`, {
    headers: { Authorization: `Bearer ${tokenOtp}` },
  })
  const bodyBloqueada = await resBloqueada.json()
  assert.equal(resBloqueada.status, 403)
  assert.equal(bodyBloqueada.code, 'PASSWORD_CHANGE_REQUIRED')

  const resMe = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${tokenOtp}` },
  })
  assert.equal(resMe.status, 200)

  // 5. Rechaza clave actual incorrecta (401), clave debil (400) y reutilizacion de la temporal (400)
  const resMalActual = await fetch(`${baseUrl}/api/auth/cambiar-password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenOtp}`,
    },
    body: JSON.stringify({ clave_actual: 'Incorrecta99', clave_nueva: 'Definitiva2026' }),
  })
  assert.equal(resMalActual.status, 401)

  const resDebil = await fetch(`${baseUrl}/api/auth/cambiar-password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenOtp}`,
    },
    body: JSON.stringify({ clave_actual: claveTemporal, clave_nueva: 'debil123' }),
  })
  assert.equal(resDebil.status, 400)

  const resReuso = await fetch(`${baseUrl}/api/auth/cambiar-password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenOtp}`,
    },
    body: JSON.stringify({ clave_actual: claveTemporal, clave_nueva: claveTemporal }),
  })
  assert.equal(resReuso.status, 400)

  // 6. Cambio exitoso fija debe_cambiar_contrasena = false, fecha_cambio_contrasena y entrega nuevo JWT
  const resCambioOk = await fetch(`${baseUrl}/api/auth/cambiar-password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenOtp}`,
    },
    body: JSON.stringify({ clave_actual: claveTemporal, clave_nueva: 'Sanjines2026' }),
  })
  const bodyCambioOk = await resCambioOk.json()
  assert.equal(resCambioOk.status, 200)
  assert.ok(bodyCambioOk.token)
  assert.equal(bodyCambioOk.usuario.debe_cambiar_contrasena, false)
  assert.ok(bodyCambioOk.usuario.fecha_cambio_contrasena)

  // 7. Ahora las rutas protegidas funcionan, la clave temporal dejo de servir y existe evento PASSWORD_CHANGE
  const resDesbloqueada = await fetch(`${baseUrl}/api/tipos-justificacion`, {
    headers: { Authorization: `Bearer ${bodyCambioOk.token}` },
  })
  assert.equal(resDesbloqueada.status, 200)

  const loginVieja = await loginAs(correoCuenta, claveTemporal)
  assert.equal(loginVieja.status, 401)

  const [audRows] = await db.query(
    `SELECT accion FROM t_auditoria WHERE id_usuario = ? AND accion = 'PASSWORD_CHANGE' LIMIT 1`,
    [createdUserId],
  )
  assert.equal(audRows.length, 1)
})

test('Paquete A: Auditoria.obtenerIpCliente ignora X-Forwarded-For sin trust proxy y normaliza ::ffff:', () => {
  const reqFalsificado = {
    ip: '::ffff:192.168.1.45',
    get: (h) => (h.toLowerCase() === 'x-forwarded-for' ? '1.2.3.4, 5.6.7.8' : undefined),
    socket: { remoteAddress: '10.0.0.1' },
  }
  assert.equal(Auditoria.obtenerIpCliente(reqFalsificado), '192.168.1.45')
  assert.equal(Auditoria.obtenerIpCliente({ socket: { remoteAddress: '::ffff:127.0.0.1' } }), '127.0.0.1')
})
