import { spawn, spawnSync } from 'node:child_process'
import net from 'node:net'
import path from 'node:path'
import process from 'node:process'

function parseArgs(argv) {
  const args = { port: null, noWezterm: false }
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--no-wezterm') args.noWezterm = true
    else if (a === '--port') args.port = Number(argv[++i])
    else if (a?.startsWith('--port=')) args.port = Number(a.split('=')[1])
  }
  return args
}

async function pickPort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close((err) => (err ? reject(err) : resolve(port)))
    })
  })
}

function commandExists(cmd) {
  const res = spawnSync('bash', ['-lc', `command -v ${cmd} >/dev/null 2>&1`], {
    stdio: 'ignore',
  })
  return res.status === 0
}

function runInThisTerminal({ cmd, args, cwd, env }) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, env, stdio: 'inherit' })
    child.on('exit', (code) => resolve(code ?? 0))
    child.on('error', reject)
  })
}

function prefixedPipe(child, prefix) {
  const pipe = (stream, writer) => {
    if (!stream) return
    let buffered = ''
    stream.setEncoding('utf8')
    stream.on('data', (chunk) => {
      buffered += chunk
      const lines = buffered.split('\n')
      buffered = lines.pop() ?? ''
      for (const line of lines) writer.write(`${prefix}${line}\n`)
    })
    stream.on('end', () => {
      if (buffered) writer.write(`${prefix}${buffered}\n`)
    })
  }

  pipe(child.stdout, process.stdout)
  pipe(child.stderr, process.stderr)
}

async function runBothInOneTerminal({ port, env, rootDir }) {
  const backend = spawn('cargo', ['run'], {
    cwd: path.join(rootDir, 'rust-backend'),
    env,
    stdio: ['inherit', 'pipe', 'pipe'],
  })
  prefixedPipe(backend, '[rust] ')

  const electron = spawn('npm', ['run', 'dev'], {
    cwd: rootDir,
    env,
    stdio: ['inherit', 'pipe', 'pipe'],
  })
  prefixedPipe(electron, '[electron] ')

  const exitCode = await new Promise((resolve) => {
    electron.on('exit', (code) => resolve(code ?? 0))
  })

  backend.kill('SIGINT')
  return exitCode
}

async function main() {
  const { port: portArg, noWezterm } = parseArgs(process.argv)
  const rootDir = process.cwd()

  const port = portArg ?? (await pickPort())
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    console.error(`Invalid port: ${port}`)
    process.exit(1)
  }

  const env = { ...process.env, TERRAEDIT_BACKEND_PORT: String(port) }

  console.log(`[dev] Using TERRAEDIT_BACKEND_PORT=${port}`)
  console.log('[dev] Electron will attach to this port (no managed backend spawn).')

  const weztermOk = !noWezterm && commandExists('wezterm')
  if (!weztermOk) {
    const code = await runBothInOneTerminal({ port, env, rootDir })
    process.exit(code)
  }

  const backendShell = [
    `export TERRAEDIT_BACKEND_PORT=${port}`,
    `cd ${JSON.stringify(path.join(rootDir, 'rust-backend'))}`,
    'cargo run',
  ].join(' && ')

  const electronShell = [`export TERRAEDIT_BACKEND_PORT=${port}`, `cd ${JSON.stringify(rootDir)}`, 'npm run dev'].join(
    ' && '
  )

  if (process.env.WEZTERM_PANE) {
    const split = spawnSync(
      'wezterm',
      ['cli', 'split-pane', '--right', '--cwd', path.join(rootDir, 'rust-backend'), '--', 'zsh', '-lc', backendShell],
      { stdio: 'inherit' }
    )
    if (split.status !== 0) {
      console.error('[dev] Failed to split wezterm pane; falling back to single terminal.')
      const code = await runBothInOneTerminal({ port, env, rootDir })
      process.exit(code)
    }

    const code = await runInThisTerminal({ cmd: 'zsh', args: ['-lc', electronShell], cwd: rootDir, env })
    process.exit(code)
  }

  // Not running inside wezterm: open a new window and attempt a split.
  spawnSync('wezterm', ['start', '--cwd', rootDir, '--', 'zsh', '-lc', electronShell], {
    stdio: 'inherit',
  })
  spawnSync(
    'wezterm',
    ['cli', 'split-pane', '--right', '--cwd', path.join(rootDir, 'rust-backend'), '--', 'zsh', '-lc', backendShell],
    { stdio: 'inherit' }
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

