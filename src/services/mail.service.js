// Servicio SMTP institucional con nodemailer y respaldo no bloqueante ante ausencia o fallo de envío.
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

function obtenerUrlPublica() {
  return String(process.env.APP_PUBLIC_URL || 'http://localhost:5173')
    .trim()
    .replace(/\/+$/, '')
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
    ? 'BioCheck Sanjinés — Contraseña temporal restablecida'
    : 'BioCheck Sanjinés — Credenciales de acceso institucional'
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
    `U.E. José Ignacio de Sanjinés 1 (SIE 81230110) — ${titulo}`,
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

function setTransporterFactory(factory) {
  customTransporterFactory = typeof factory === 'function' ? factory : null
}

module.exports = {
  construirEnlaceLogin,
  estaConfigurado,
  enviarCredencialesCuenta,
  setTransporterFactory,
}
