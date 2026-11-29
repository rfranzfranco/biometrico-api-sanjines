const { spawn } = require('child_process')
const path = require('path')

const rootDir = path.resolve(__dirname, '..')
const isWin = process.platform === 'win32'

function lanzarProceso(nombre, comando, args) {
  const child = spawn(comando, args, {
    cwd: rootDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: isWin,
  })

  const prefijar = (stream, destino) => {
    let buffer = ''
    stream.on('data', (chunk) => {
      buffer += chunk.toString()
      const lineas = buffer.split(/\r?\n/)
      buffer = lineas.pop() || ''
      for (const linea of lineas) {
        if (linea.trim()) destino.write(`[${nombre}] ${linea}\n`)
      }
    })
    stream.on('end', () => {
      if (buffer.trim()) destino.write(`[${nombre}] ${buffer}\n`)
    })
  }

  prefijar(child.stdout, process.stdout)
  prefijar(child.stderr, process.stderr)

  child.on('exit', (code) => {
    console.log(`[${nombre}] finalizado (código ${code ?? 0})`)
  })

  return child
}

console.log('Iniciando BioCheck API (puerto 3001) + Agente DigitalPersona U.are.U 4500 (puerto 4150)...')
const apiProc = lanzarProceso('API', 'npm', ['run', 'dev'])
const bridgeProc = lanzarProceso('BRIDGE', 'npm', ['run', 'bridge'])

function cerrarTodo() {
  for (const proc of [apiProc, bridgeProc]) {
    if (proc && !proc.killed) {
      try {
        proc.kill('SIGTERM')
      } catch {
        // Ignorar
      }
    }
  }
  process.exit(0)
}

process.on('SIGINT', cerrarTodo)
process.on('SIGTERM', cerrarTodo)
