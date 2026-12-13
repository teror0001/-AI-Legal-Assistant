// Оркестратор разработки: поднимает backend (:8000) и frontend (:5173) одной
// командой `npm run dev` из корня. Ctrl+C останавливает оба сервиса (включая
// дерево дочерних процессов — tsx watch, vite).

import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const isWin = process.platform === 'win32'

const services = [
  { name: 'backend', cwd: path.join(root, 'backend'), color: '\x1b[36m' },
  { name: 'frontend', cwd: path.join(root, 'frontend'), color: '\x1b[35m' },
]

const children = []

function stopAll() {
  for (const child of children) {
    if (child.killed) continue
    try {
      if (isWin) {
        // taskkill с /T убивает всё дерево: npm -> node -> tsx/vite.
        spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
      } else {
        child.kill('SIGINT')
      }
    } catch {
      /* уже завершён */
    }
  }
}

function die(code) {
  stopAll()
  // Даём процессам мгновение на завершение, затем выходим.
  setTimeout(() => process.exit(code), 300)
}

// Пробрасываем аргументы CLI (например, --host / --port для preview):
// актуальны только для фронтенда (vite), бэкенд всегда на своём порту.
const extraArgs = process.argv.slice(2)

for (const svc of services) {
  const args = ['run', 'dev']
  if (svc.name === 'frontend' && extraArgs.length > 0) args.push('--', ...extraArgs)
  const child = spawn('npm', args, {
    cwd: svc.cwd,
    stdio: 'inherit',
    shell: isWin,
  })
  children.push(child)
  child.on('exit', (code, signal) => {
    if (code !== 0 && signal !== 'SIGINT' && signal !== 'SIGTERM') {
      console.error(`\x1b[31m[${svc.name}] завершился с кодом ${code} — останавливаю всё\x1b[0m`)
      die(code ?? 1)
    }
  })
}

process.on('SIGINT', () => die(0))
process.on('SIGTERM', () => die(0))

console.log('\x1b[32mAI Legal Assistant\x1b[0m — backend: http://127.0.0.1:8000, frontend: http://localhost:5173')
console.log('Ctrl+C — остановить оба сервиса\n')
