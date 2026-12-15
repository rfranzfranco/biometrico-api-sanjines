// Punto de entrada Express 5 de BioCheck Sanjinés (U.E. José Ignacio de Sanjinés 1, SIE 81230110).
// Registra cabeceras de seguridad, CORS explícito, rutas REST MRC y manejo centralizado de errores.
require('dotenv').config()
const express = require('express')
const cors = require('cors')
const db = require('./src/config/db')
const { AppError, notFoundHandler, errorHandler } = require('./src/middlewares/error.middleware')

const app = express()

// Lista explicita de origenes permitidos (evita comodin '*' con credenciales)
const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

// En desarrollo permite pruebas desde telefono en la misma red local privada (puerto Vite 5173)
const REGEX_ORIGEN_LAN_DEV =
  /^http:\/\/(192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}):5173$/

app.disable('x-powered-by')

// Cabeceras basicas de seguridad HTTP
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  next()
})

app.use(
  cors({
    origin(origin, callback) {
      // Permitir herramientas sin cabecera Origin (Postman, curl, pruebas locales)
      const esLanDev =
        process.env.NODE_ENV !== 'production' && origin && REGEX_ORIGEN_LAN_DEV.test(origin)
      if (!origin || allowedOrigins.includes(origin) || esLanDev) {
        return callback(null, true)
      }
      return callback(new AppError('Origen no autorizado por política CORS.', 403))
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }),
)

app.use(express.json({ limit: '2mb' }))
app.use(express.urlencoded({ extended: true }))

// Endpoint de verificacion de salud del servicio y conexion MySQL (Fase 0)
app.get('/api/health', async (req, res, next) => {
  try {
    const [rows] = await db.query('SELECT 1 AS status, DATABASE() AS database_name')
    return res.status(200).json({
      ok: true,
      service: 'biometrico-api-sanjines',
      database: rows[0]?.database_name || process.env.DB_NAME,
      dbStatus: 'connected',
      timestamp: new Date().toISOString(),
    })
  } catch (err) {
    return next(err)
  }
})

// Montaje progresivo de rutas MRC por fase:
// Fase 1: Auth JWT/RBAC y Catalogos Base
app.use('/api/auth', require('./src/routes/auth.route'))
app.use('/api/cargos', require('./src/routes/cargo.route'))
app.use('/api/roles', require('./src/routes/rol.route'))
app.use('/api/servicios', require('./src/routes/servicio.route'))
app.use('/api/turnos', require('./src/routes/turno.route'))

// Fase 2: Gestion de Personal y Huellas Biometricas
app.use('/api/personal', require('./src/routes/personal.route'))

// Fase 3: Gestion de Usuarios y Auditoria de Seguridad
app.use('/api/usuarios', require('./src/routes/usuario.route'))
app.use('/api/auditoria', require('./src/routes/auditoria.route'))

// Fase 4: Horarios y Turnos
app.use('/api/horarios', require('./src/routes/horario.route'))

// Fase 5: Asistencias y Terminal Kiosco
app.use('/api/asistencias', require('./src/routes/asistencia.route'))

// Fase 6: Justificaciones y Subida Real de Archivos
app.use('/api/tipos-justificacion', require('./src/routes/tipoJustificacion.route'))
app.use('/api/justificaciones', require('./src/routes/justificacion.route'))

// Fase 7: Reportes y Planilla Oficial de 21 Columnas
app.use('/api/reportes', require('./src/routes/reporte.route'))

app.use(notFoundHandler)
app.use(errorHandler)

const PORT = Number(process.env.PORT || 3001)

if (require.main === module) {
  app.listen(PORT, (err) => {
    if (err) {
      console.error(`No se pudo iniciar el servidor en el puerto ${PORT}:`, err.message)
      process.exit(1)
    }
    console.log(`BioCheck Sanjinés API lista en http://localhost:${PORT}`)
  })
}

module.exports = app
