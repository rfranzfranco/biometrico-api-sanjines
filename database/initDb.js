const fs = require('node:fs')
const path = require('node:path')
const mysql = require('mysql2/promise')
require('dotenv').config({ path: path.join(__dirname, '..', '.env') })

async function runSqlFile(connection, filePath) {
  const sql = fs.readFileSync(filePath, 'utf8')
  await connection.query(sql)
}

async function initDatabase() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    port: Number(process.env.DB_PORT || 3306),
    multipleStatements: true,
    charset: 'utf8mb4',
  })

  try {
    const schemaPath = path.join(__dirname, 'schema_sanjines_3fn.sql')
    const seedPath = path.join(__dirname, 'seed_sanjines.sql')

    console.log('1/2 Ejecutando esquema 3FN:', path.basename(schemaPath))
    await runSqlFile(connection, schemaPath)

    console.log('2/2 Cargando semillas institucionales UTF-8:', path.basename(seedPath))
    await runSqlFile(connection, seedPath)

    const dbName = process.env.DB_NAME || 'bd_biocheck_web_sanjines'
    const [summary] = await connection.query(`
      SELECT
        (SELECT COUNT(*) FROM \`${dbName}\`.t_servicio_educativo) AS servicios,
        (SELECT COUNT(*) FROM \`${dbName}\`.t_cargo) AS cargos,
        (SELECT COUNT(*) FROM \`${dbName}\`.t_rol) AS roles,
        (SELECT COUNT(*) FROM \`${dbName}\`.t_personal) AS personal,
        (SELECT COUNT(*) FROM \`${dbName}\`.t_usuario) AS usuarios,
        (SELECT COUNT(*) FROM \`${dbName}\`.t_horario) AS horarios,
        (SELECT COUNT(*) FROM \`${dbName}\`.t_asignacion_horario) AS asignaciones,
        (SELECT COUNT(*) FROM \`${dbName}\`.t_tipo_justificacion) AS tipos_justificacion
    `)

    console.log(`Base de datos ${dbName} inicializada correctamente:`)
    console.table(summary)
  } finally {
    await connection.end()
  }
}

initDatabase().catch((err) => {
  console.error('Error al inicializar la base de datos:', err.message)
  process.exit(1)
})
