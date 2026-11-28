# BioCheck Sanjinés API (Backend MRC)

API REST en **Node.js + Express 5 + MySQL 8** bajo arquitectura **MRC (Model, Route, Controller)** para el sistema institucional de control de asistencia biométrico de la Unidad Educativa José Ignacio de Sanjinés 1 (Oruro, Bolivia).

## Estructura del Proyecto

- `app.js`: Configuración de Express 5, CORS explícito, cabeceras de seguridad y montaje de rutas `/api/*`.
- `src/config/db.js`: Pool compartido `mysql2/promise` con `dateStrings: ['DATE', 'TIME']` y zona horaria `America/La_Paz` (`-04:00`).
- `src/middlewares/`: Manejo centralizado de errores HTTP, autenticación JWT/RBAC y subida de archivos (`multer`).
- `src/models/`: Consultas SQL parametrizadas (Capa M).
- `src/controllers/`: Reglas de negocio, validaciones y códigos HTTP (Capa C).
- `src/routes/`: Definición de endpoints REST (Capa R).
- `database/`: Esquema normalizado en 3FN (`schema_sanjines_3fn.sql`), semillas limpias UTF-8 (`seed_sanjines.sql`) y script de inicialización (`initDb.js`).
- `postman/`: Colección y entorno listos para importar en Postman.

## Configuración Inicial

1. Instalar dependencias:
   ```powershell
   npm install
   ```
2. Editar `.env` (a partir de `.env.example`) colocando tu contraseña real de MySQL en `DB_PASSWORD`.
3. Crear la base de datos `bd_biocheck_web_sanjines` y cargar las semillas limpias UTF-8:
   ```powershell
   npm run db:init
   ```
   También puedes importar manualmente `database/schema_sanjines_3fn.sql` y `database/seed_sanjines.sql` desde MySQL Workbench.
4. Arrancar el servidor en desarrollo:
   ```powershell
   npm run dev
   ```
5. Ejecutar pruebas automatizadas:
   ```powershell
   npm test
   ```

## Pruebas en Postman

1. En Postman, haz clic en **Import** e importa ambos archivos de la carpeta `postman/`:
   - `BioCheck_Sanjines.postman_collection.json`
   - `BioCheck_Local.postman_environment.json`
2. Selecciona el entorno **BioCheck Local (Express 3001)** en la esquina superior derecha.
3. Ejecuta las peticiones de la carpeta correspondiente a la fase activa (iniciando por `Fase 0 - Salud y Conexion MySQL`).
