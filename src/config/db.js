const mysql = require('mysql2/promise')
require('dotenv').config()

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'bd_biocheck_web_sanjines',
  port: Number(process.env.DB_PORT || 3306),
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  charset: 'utf8mb4',
  // Mantiene DATE y TIME como cadenas puras (YYYY-MM-DD, HH:mm:ss) evitando corrimiento UTC-4
  dateStrings: ['DATE', 'TIME'],
  timezone: '-04:00',
})

module.exports = pool
