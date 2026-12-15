// Servicio SMTP institucional con nodemailer y respaldo no bloqueante ante ausencia o fallo de envío.
const os = require('node:os')
const nodemailer = require('nodemailer')

let customTransporterFactory = null

// Escapa contenido dinámico antes de interpolarlo en el correo HTML institucional.
function escapeHtml(texto) {
  return String(texto ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// Detecta la IPv4 LAN activa de la máquina (evita adaptadores virtuales cuando hay Wi-Fi o Ethernet).
function detectarIpLanLocal() {
  const interfaces = os.networkInterfaces()
  const candidatas = []
  const regexVirtual = /vethernet|wsl|docker|virtualbox|vmware|hyper-v|loopback|tailscale|zerotier/i

  for (const [nombre, direcciones] of Object.entries(interfaces)) {
    for (const dir of direcciones || []) {
      if (dir.family === 'IPv4' && !dir.internal) {
        candidatas.push({
          address: dir.address,
          esVirtual: regexVirtual.test(nombre),
        })
      }
    }
  }

  const fisica = candidatas.find((c) => !c.esVirtual)
  return (fisica || candidatas[0])?.address || null
}

function obtenerUrlPublica() {
  const raw = String(process.env.APP_PUBLIC_URL || 'http://localhost:5173')
    .trim()
    .replace(/\/+$/, '')

  const esLocalOAuto =
    !raw ||
    raw.toLowerCase() === 'auto' ||
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(raw)

  if (esLocalOAuto && process.env.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'test') {
    const ipLan = detectarIpLanLocal()
    if (ipLan) {
      const puertoMatch = raw.match(/:(\d+)$/)
      const puerto = puertoMatch ? puertoMatch[1] : '5173'
      return `http://${ipLan}:${puerto}`
    }
  }

  return raw && raw.toLowerCase() !== 'auto' ? raw : 'http://localhost:5173'
}

function construirEnlaceLogin(correo) {
  const email = String(correo || '').trim().toLowerCase()
  return `${obtenerUrlPublica()}/login?email=${encodeURIComponent(email)}`
}

function estaConfigurado() {
  if (customTransporterFactory) return true
  // Evita envíos SMTP reales durante la suite automatizada salvo transporte mock inyectado.
  if (process.env.NODE_ENV === 'test') return false
  return Boolean(
    String(process.env.SMTP_HOST || '').trim() &&
      String(process.env.SMTP_USER || '').trim() &&
      String(process.env.SMTP_PASS || '').trim(),
  )
}

function crearTransporte() {
  if (customTransporterFactory) {
    return customTransporterFactory()
  }
  const port = Number(process.env.SMTP_PORT || 587)
  const secure =
    String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || port === 465

  return nodemailer.createTransport({
    host: String(process.env.SMTP_HOST).trim(),
    port: Number.isFinite(port) && port > 0 ? port : 587,
    secure,
    auth: {
      user: String(process.env.SMTP_USER).trim(),
      pass: String(process.env.SMTP_PASS).trim(),
    },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
  })
}

async function enviarCredencialesCuenta({
  destinatario,
  nombreFuncionario = 'Funcionario',
  rol = 'Docente',
  claveTemporal,
  tipo = 'creacion',
}) {
  const correo = String(destinatario || '').trim().toLowerCase()
  const enlaceLogin = construirEnlaceLogin(correo)

  if (!estaConfigurado()) {
    return {
      enviado: false,
      motivo: 'NOT_CONFIGURED',
      detalle:
        'Comparta estas credenciales con el funcionario para su ingreso al sistema. Por seguridad, esta información se muestra una sola vez.',
      enlace_login: enlaceLogin,
    }
  }

  const esReset = tipo === 'restablecimiento'
  const subject = esReset
    ? 'BioCheck Sanjinés: Contraseña temporal restablecida'
    : 'BioCheck Sanjinés: Credenciales de acceso institucional'
  const titulo = esReset
    ? 'Restablecimiento de contraseña'
    : 'Bienvenido(a) a BioCheck Sanjinés'
  const intro = esReset
    ? 'La administración ha restablecido su contraseña temporal de acceso al sistema.'
    : 'Se ha habilitado su cuenta institucional para el sistema de control de asistencia biométrica.'

  const from =
    String(process.env.SMTP_FROM || '').trim() ||
    'BioCheck Sanjinés <no-reply@sanjines1.edu.bo>'

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#0f172a;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="background:#1e3a8a;color:#ffffff;padding:20px 24px;">
        <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;opacity:0.85;">
          U.E. José Ignacio de Sanjinés 1 · Código SIE 81230110
        </div>
        <h2 style="margin:6px 0 0;font-size:20px;">${titulo}</h2>
      </div>
      <div style="padding:24px;background:#ffffff;font-size:14px;line-height:1.6;">
        <p style="margin-top:0;">Estimado(a) <strong>${escapeHtml(nombreFuncionario)}</strong>,</p>
        <p>${intro}</p>
        <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:14px 16px;margin:16px 0;">
          <div><strong>Correo de acceso:</strong> ${escapeHtml(correo)}</div>
          <div><strong>Rol institucional:</strong> ${escapeHtml(rol)}</div>
          <div><strong>Contraseña temporal:</strong> <code style="font-size:15px;font-weight:700;color:#1e3a8a;">${escapeHtml(claveTemporal)}</code></div>
        </div>
        <p style="margin:20px 0;">
          <a href="${escapeHtml(enlaceLogin)}" style="display:inline-block;background:#1e3a8a;color:#ffffff;text-decoration:none;font-weight:700;padding:11px 20px;border-radius:8px;">
            Ingresar a BioCheck Sanjinés
          </a>
        </p>
        <p style="font-size:12px;color:#475569;margin-bottom:0;">
          Si el botón no abre directamente, copie este enlace en su navegador:<br />
          <span>${escapeHtml(enlaceLogin)}</span>
        </p>
      </div>
    </div>
  `.trim()

  const text = [
    `U.E. José Ignacio de Sanjinés 1 (SIE 81230110): ${titulo}`,
    `Estimado(a) ${nombreFuncionario},`,
    intro,
    `Correo de acceso: ${correo}`,
    `Rol institucional: ${rol}`,
    `Contraseña temporal: ${claveTemporal}`,
    `Enlace directo: ${enlaceLogin}`,
  ].join('\n')

  try {
    const transporter = crearTransporte()
    const info = await transporter.sendMail({
      from,
      to: correo,
      subject,
      text,
      html,
    })

    return {
      enviado: true,
      motivo: null,
      detalle: null,
      messageId: info?.messageId || null,
      enlace_login: enlaceLogin,
    }
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.error('[SMTP] Error enviando credenciales:', err?.message || 'Error desconocido')
    }
    return {
      enviado: false,
      motivo: 'SMTP_ERROR',
      detalle:
        'No se pudo entregar el correo en este momento. Comparta estas credenciales con el funcionario de forma segura (se muestran una sola vez).',
      enlace_login: enlaceLogin,
    }
  }
}

async function enviarCodigoContingencia({
  destinatario,
  nombreFuncionario = 'Funcionario',
  codigo,
  vigenciaMinutos = 3,
}) {
  const correo = String(destinatario || '').trim().toLowerCase()
  const codigoFormateado = String(codigo || '').replace(/^(\d{3})(\d{3})$/, '$1 $2')

  if (!estaConfigurado()) {
    return {
      enviado: false,
      motivo: 'NOT_CONFIGURED',
      detalle: 'Servicio SMTP no configurado. Utilice el código visible en su Portal Docente.',
    }
  }

  const from =
    String(process.env.SMTP_FROM || '').trim() ||
    'BioCheck Sanjinés <no-reply@sanjines1.edu.bo>'
  const subject = `BioCheck Sanjinés: Código de marcación (${codigoFormateado})`

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:540px;margin:0 auto;color:#0f172a;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="background:#1e3a8a;color:#ffffff;padding:18px 24px;">
        <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;opacity:0.85;">
          U.E. José Ignacio de Sanjinés 1 · Código SIE 81230110
        </div>
        <h2 style="margin:6px 0 0;font-size:19px;">Código de Contingencia Biométrica</h2>
      </div>
      <div style="padding:24px;background:#ffffff;font-size:14px;line-height:1.6;">
        <p style="margin-top:0;">Estimado(a) <strong>${escapeHtml(nombreFuncionario)}</strong>,</p>
        <p>Presente este código de un solo uso en la Terminal de Marcación de Secretaría o Dirección:</p>
        <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;padding:18px;margin:18px 0;text-align:center;">
          <div style="font-family:Consolas,Menlo,monospace;font-size:32px;font-weight:800;letter-spacing:0.22em;color:#1e3a8a;">
            ${escapeHtml(codigoFormateado)}
          </div>
          <div style="font-size:12px;color:#475569;margin-top:8px;">
            Válido por <strong>${Number(vigenciaMinutos)} minutos</strong> · Uso presencial único
          </div>
        </div>
        <p style="font-size:12px;color:#475569;margin-bottom:0;">
          Si usted no solicitó este código de contingencia, ignore este mensaje e informe a Dirección.
        </p>
      </div>
    </div>
  `.trim()

  const text = [
    'U.E. José Ignacio de Sanjinés 1 (SIE 81230110): Código de Contingencia Biométrica',
    `Estimado(a) ${nombreFuncionario},`,
    `Su código de un solo uso es: ${codigoFormateado}`,
    `Vigencia: ${Number(vigenciaMinutos)} minutos. Dictar presencialmente en Secretaría o Dirección.`,
  ].join('\n')

  try {
    const transporter = crearTransporte()
    const info = await transporter.sendMail({
      from,
      to: correo,
      subject,
      text,
      html,
    })

    return {
      enviado: true,
      motivo: null,
      detalle: null,
      messageId: info?.messageId || null,
    }
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.error('[SMTP] Error enviando código OTP:', err?.message || 'Error desconocido')
    }
    return {
      enviado: false,
      motivo: 'SMTP_ERROR',
      detalle: 'No se pudo entregar el correo en este momento.',
    }
  }
}

async function enviarAvisoDiaExcepcional({
  destinatarios = [],
  fecha,
  tipo,
  etiquetaTipo,
  motivo,
  codigoAcceso = null,
}) {
  const correos = [...new Set((destinatarios || []).map((c) => String(c || '').trim().toLowerCase()).filter((c) => c.includes('@')))]
  if (correos.length === 0) {
    return {
      enviado: false,
      total_destinatarios: 0,
      motivo: 'NO_RECIPIENTS',
      detalle: 'No existen cuentas de usuario activas con correo registrado.',
    }
  }

  if (!estaConfigurado()) {
    return {
      enviado: false,
      total_destinatarios: correos.length,
      motivo: 'NOT_CONFIGURED',
      detalle: 'Servicio SMTP no configurado. Comparta el aviso manualmente por WhatsApp.',
    }
  }

  const esVirtual = tipo === 'Virtual'
  const enlacePortal = obtenerUrlPublica()
  const codigoFormateado = codigoAcceso
    ? String(codigoAcceso).trim().toUpperCase().replace(/^(.{3})(.{3})$/, '$1 $2')
    : ''
  const from =
    String(process.env.SMTP_FROM || '').trim() ||
    'BioCheck Sanjinés <no-reply@sanjines1.edu.bo>'
  const toInstitucional = String(process.env.SMTP_USER || '').trim() || correos[0]

  const subject = esVirtual
    ? codigoFormateado
      ? `BioCheck Sanjinés: Jornada Virtual ${fecha} (Código: ${codigoFormateado})`
      : `BioCheck Sanjinés: Jornada Virtual habilitada (${fecha})`
    : `BioCheck Sanjinés: ${etiquetaTipo} (${fecha}) sin descuento de asistencia`

  const bloqueCodigoHtml =
    esVirtual && codigoFormateado
      ? `
        <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;padding:18px;margin:18px 0;text-align:center;">
          <div style="font-size:12px;color:#475569;text-transform:uppercase;letter-spacing:0.06em;">
            Código de acceso para marcación virtual
          </div>
          <div style="font-family:Consolas,Menlo,monospace;font-size:30px;font-weight:800;letter-spacing:0.2em;color:#1e3a8a;margin-top:6px;">
            ${escapeHtml(codigoFormateado)}
          </div>
          <div style="font-size:12px;color:#475569;margin-top:6px;">
            Válido únicamente para el día <strong>${escapeHtml(fecha)}</strong> en horario reglamentario.
          </div>
        </div>`
      : ''

  const instruccionHtml = esVirtual
    ? `<p>Registre su <strong>Entrada</strong> y <strong>Salida</strong> normalmente desde su Portal en BioCheck Sanjinés respetando el horario oficial de su turno.</p>
       <p style="margin:18px 0;">
         <a href="${escapeHtml(enlacePortal)}" style="display:inline-block;background:#1e3a8a;color:#ffffff;text-decoration:none;font-weight:700;padding:11px 20px;border-radius:8px;">
           Abrir BioCheck Sanjinés
         </a>
       </p>`
    : `<p>Esta fecha queda registrada como <strong>${escapeHtml(etiquetaTipo)}</strong> y <strong>no requiere marcación biométrica ni genera descuento</strong> en la planilla mensual.</p>`

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#0f172a;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="background:#1e3a8a;color:#ffffff;padding:18px 24px;">
        <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;opacity:0.85;">
          U.E. José Ignacio de Sanjinés 1 · Código SIE 81230110
        </div>
        <h2 style="margin:6px 0 0;font-size:19px;">${escapeHtml(etiquetaTipo)} · ${escapeHtml(fecha)}</h2>
      </div>
      <div style="padding:24px;background:#ffffff;font-size:14px;line-height:1.6;">
        <p style="margin-top:0;">Comunicado institucional para el plantel docente y administrativo:</p>
        <div style="background:#f8fafc;border-left:4px solid #1e3a8a;padding:12px 14px;border-radius:6px;margin:14px 0;">
          <strong>Motivo / Disposición:</strong> ${escapeHtml(motivo)}
        </div>
        ${bloqueCodigoHtml}
        ${instruccionHtml}
      </div>
    </div>
  `.trim()

  const lineasTexto = [
    `U.E. José Ignacio de Sanjinés 1 (SIE 81230110): ${etiquetaTipo} (${fecha})`,
    `Motivo: ${motivo}`,
  ]
  if (esVirtual && codigoFormateado) {
    lineasTexto.push(`Código de marcación virtual: ${codigoFormateado}`)
  }
  if (esVirtual) {
    lineasTexto.push(`Registre su Entrada y Salida en: ${enlacePortal}`)
  } else {
    lineasTexto.push('Fecha exenta de marcación biométrica (sin descuento en planilla).')
  }

  try {
    const transporter = crearTransporte()
    const info = await transporter.sendMail({
      from,
      to: toInstitucional,
      bcc: correos,
      subject,
      text: lineasTexto.join('\n'),
      html,
    })

    return {
      enviado: true,
      total_destinatarios: correos.length,
      motivo: null,
      detalle: null,
      messageId: info?.messageId || null,
    }
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.error('[SMTP] Error enviando aviso de día excepcional:', err?.message || 'Error desconocido')
    }
    return {
      enviado: false,
      total_destinatarios: correos.length,
      motivo: 'SMTP_ERROR',
      detalle: 'No se pudo enviar el correo masivo en este momento. Comparta el aviso por WhatsApp.',
    }
  }
}

function setTransporterFactory(factory) {
  customTransporterFactory = typeof factory === 'function' ? factory : null
}

module.exports = {
  construirEnlaceLogin,
  estaConfigurado,
  enviarCredencialesCuenta,
  enviarCodigoContingencia,
  enviarAvisoDiaExcepcional,
  setTransporterFactory,
}
