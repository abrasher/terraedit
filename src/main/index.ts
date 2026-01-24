import { app, shell, BrowserWindow, ipcMain, dialog, Menu } from 'electron'
import { join } from 'path'
import { spawn, ChildProcess } from 'child_process'
import { promises as fs } from 'fs'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { logger } from './logger'
import { assertDevBackendBinaryExists, getBackendPath } from './backendBinary'

const isDev = is.dev

// Enable remote debugging in development mode
if (isDev) {
  app.commandLine.appendSwitch('remote-debugging-port', '9222')
}

const TEST_DTM_PATH = join(__dirname, '../../test-fixtures/sample-project/tile.tif')
const isTestMode =
  process.argv.includes('--test-mode') || process.env.TERRAEDIT_TEST_MODE === 'true'

logger.info('Main process initialized', { isDev, isTestMode, TEST_DTM_PATH })

let backendProcess: ChildProcess | null = null
let backendUrlTarget: string | null = null
let backendURL: string | null = null
let backendProbeAbortController: AbortController | null = null

function beginProbingBackendUntilReady(): void {
  if (!backendUrlTarget) return

  backendProbeAbortController?.abort()
  backendProbeAbortController = new AbortController()
  const { signal } = backendProbeAbortController
  const target = backendUrlTarget

  backendURL = null

  let loggedWaiting = false
  const loop = async (): Promise<void> => {
    while (!signal.aborted) {
      try {
        const resp = await fetch(`${target}/api/health`, { signal })
        if (resp.ok) {
          backendURL = target
          logger.info('Backend is ready', { backendURL })
          return
        }
      } catch (error) {
        if (!loggedWaiting) {
          logger.info('Waiting on tile server...', { target })
          loggedWaiting = true
        }
        logger.debug('Backend not ready yet', { error })
      }

      await new Promise((r) => setTimeout(r, 250))
    }
  }

  void loop()
}

async function startBackend(): Promise<void> {
  const isDev = is.dev

  const backendPath = getBackendPath({
    isDev,
    mainDir: __dirname,
    resourcesPath: process.resourcesPath,
    platform: process.platform,
  })

  // In development we expect the backend to have been built by the developer.
  // Fail fast with a clear message rather than spawning a missing binary.
  try {
    await assertDevBackendBinaryExists({ isDev, backendPath, fsAccess: fs.access })
  } catch {
    if (!isDev) throw new Error('Backend binary missing in production build')

    const message = [
      'Rust backend binary not found.',
      '',
      'Build it first in a separate terminal:',
      '  cd rust-backend && cargo build',
      '',
      'Or continuously rebuild on changes:',
      '  cd rust-backend && cargo watch -x build',
      '',
      `Expected path: ${backendPath}`,
    ].join('\n')

    logger.error(message)
    dialog.showErrorBox('Backend Not Built', message)
    app.quit()
    return
  }

  logger.info('Starting backend', { backendPath, isDev })

  backendProcess = spawn(backendPath, [], {
    cwd: app.getAppPath(),
    env: {
      ...process.env,
      PORT: '0', // Let the OS pick a port
      // Pass through projects root if set (for E2E tests)
      ...(process.env.TERRAEDIT_PROJECTS_ROOT && {
        TERRAEDIT_PROJECTS_ROOT: process.env.TERRAEDIT_PROJECTS_ROOT,
      }),
    },
  })

  backendProcess.stdout?.on('data', (data) => {
    const output = data.toString()
    // Parse log level from backend output format: "[LEVEL] message"
    const lines = output.trim().split('\n')
    for (const line of lines) {
      const levelMatch = line.match(/^\[(ERROR|WARN|INFO|DEBUG|TRACE)\]\s*(.*)$/)
      if (levelMatch) {
        const [, level, message] = levelMatch
        const logMethod = logger[level.toLowerCase() as keyof typeof logger]
        if (typeof logMethod === 'function') {
          logMethod.call(logger, 'Backend', { message: message.trim() })
        }
      } else {
        // Fallback for non-log output (like PORT=12345)
        logger.debug('Backend STDOUT', { output: line })
      }

      // Match "Rust backend listening on http://127.0.0.1:PORT" or "PORT=PORT"
      const urlMatch = line.match(/Rust backend listening on (http:\/\/[^\s]+)/)
      if (urlMatch) {
        backendUrlTarget = urlMatch[1]
        logger.info('Backend URL detected', { backendUrlTarget })
        beginProbingBackendUntilReady()
      } else {
        const portMatch = line.match(/PORT=(\d+)/)
        if (portMatch) {
          backendUrlTarget = `http://127.0.0.1:${portMatch[1]}`
          logger.info('Backend URL constructed from port', { backendUrlTarget })
          beginProbingBackendUntilReady()
        }
      }
    }
  })

  backendProcess.stderr?.on('data', (data) => {
    logger.error('Backend STDERR', { output: data.toString().trim() })
  })

  backendProcess.on('error', (error) => {
    logger.error('Backend failed to start', { error: error.message, stack: error.stack })
    if (!isDev) {
      dialog.showErrorBox('Backend Error', 'Failed to start terrain editor backend')
    }
  })

  backendProcess.on('exit', (code) => {
    logger.info('Backend exited', { code })
    if (code !== 0 && isDev && backendProcess) {
      logger.info('Respawning backend in development mode')
      setTimeout(() => {
        void startBackend()
      }, 1000)
    } else if (code !== 0 && !isDev) {
      dialog.showErrorBox(
        'Backend Crash',
        'The terrain editor backend has crashed. Please restart the application.'
      )
    }
    backendProcess = null
    backendUrlTarget = null
    backendURL = null
  })
}

async function stopBackend(): Promise<void> {
  // Only try to shut down a managed backend. If you're running the backend
  // separately in development, we should not stop it on app quit.
  if (backendProcess && backendUrlTarget) {
    try {
      logger.info('Requesting backend shutdown')
      await fetch(`${backendUrlTarget}/api/shutdown`, { method: 'POST' })
    } catch (error) {
      logger.error('Failed to shutdown backend via API', { error })
    }
  }

  if (backendProcess) {
    await new Promise((resolve) => {
      backendProcess!.once('exit', resolve)
      setTimeout(() => {
        if (backendProcess) {
          logger.warn('Force killing backend')
          backendProcess.kill('SIGKILL')
        }
        resolve(null)
      }, 2000)
    })
  }

  backendProcess = null
  backendUrlTarget = null
  backendURL = null
}

function waitForBackend(timeout = 10000): Promise<string> {
  return new Promise((resolve, reject) => {
    const startTime = Date.now()

    const check = (): void => {
      if (backendURL) {
        resolve(backendURL)
      } else if (Date.now() - startTime > timeout) {
        reject(new Error('Backend startup timeout'))
      } else {
        setTimeout(check, 100)
      }
    }

    check()
  })
}

function createWindow(): void {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 900,
    height: 670,
    show: false,
    title: 'TerraEdit',
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true, // Security: Enable sandbox for renderer process
      contextIsolation: true, // Security: Isolate renderer context (default, but explicit)
      nodeIntegration: false, // Security: Disable Node.js in renderer (default, but explicit)
      webSecurity: true, // Security: Enable web security (default, but explicit)
    },
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    void shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function createMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'File',
      submenu: [
        {
          label: 'New Project...',
          accelerator: 'CmdOrCtrl+N',
          click: async () => {
            const focusedWindow = BrowserWindow.getFocusedWindow()
            if (focusedWindow) {
              focusedWindow.webContents.send('menu-action', 'new-project')
            }
          },
        },
        {
          label: 'Open Project...',
          accelerator: 'CmdOrCtrl+O',
          click: async () => {
            const focusedWindow = BrowserWindow.getFocusedWindow()
            if (focusedWindow) {
              focusedWindow.webContents.send('menu-action', 'open-project')
            }
          },
        },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        {
          label: 'Undo',
          accelerator: 'CmdOrCtrl+Z',
          click: async () => {
            const focusedWindow = BrowserWindow.getFocusedWindow()
            if (focusedWindow) {
              focusedWindow.webContents.send('menu-action', 'undo')
            }
          },
        },
        {
          label: 'Redo',
          accelerator: process.platform === 'darwin' ? 'Cmd+Shift+Z' : 'Ctrl+Y',
          click: async () => {
            const focusedWindow = BrowserWindow.getFocusedWindow()
            if (focusedWindow) {
              focusedWindow.webContents.send('menu-action', 'redo')
            }
          },
        },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Toggle Hillshade',
          accelerator: 'CmdOrCtrl+H',
          click: async () => {
            const focusedWindow = BrowserWindow.getFocusedWindow()
            if (focusedWindow) {
              focusedWindow.webContents.send('menu-action', 'toggle-hillshade')
            }
          },
        },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
  ]

  const menu = Menu.buildFromTemplate(template)
  Menu.setApplicationMenu(menu)
}

/**
 * Wraps an IPC handler with centralized error handling and logging.
 * Returns a consistent ApiResponse structure.
 */
function safeIpcHandler<T>(
  handlerName: string,
  handler: (...args: any[]) => Promise<T>
): (...args: any[]) => Promise<T | { success: false; error: string }> {
  return async (...args: any[]) => {
    try {
      const result = await handler(...args)
      logger.debug(`IPC handler success: ${handlerName}`)
      return result
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error)
      logger.error(`IPC handler error: ${handlerName}`, {
        error: errorMessage,
        stack: error instanceof Error ? error.stack : undefined,
      })
      // Return consistent error structure
      return {
        success: false,
        error: errorMessage,
      }
    }
  }
}

function setupIpcHandlers(): void {
  ipcMain.handle('get_backend_url', () => backendURL)

  // Frontend logging via IPC
  ipcMain.handle('log', (_event, level: string, message: string, meta?: object) => {
    const logMethod = logger[level as keyof typeof logger]
    if (typeof logMethod === 'function') {
      logMethod.call(logger, `[Renderer] ${message}`, meta || {})
    }
  })

  ipcMain.handle(
    'api/cog/convert',
    safeIpcHandler('api/cog/convert', async (_event, { inputPath, projectName }) => {
      if (!backendURL) throw new Error('Backend not available')
      const response = await fetch(`${backendURL}/api/dtm/convert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: inputPath, project_name: projectName }),
      })
      if (!response.ok) throw new Error(await response.text())
      const data = await response.json()
      return { success: true, ...data }
    })
  )

  ipcMain.handle('api/dtm/metadata', async (_event, { path }) => {
    if (!backendURL) throw new Error('Backend not available')
    const response = await fetch(`${backendURL}/api/dtm/metadata?path=${encodeURIComponent(path)}`)
    if (!response.ok) throw new Error(await response.text())
    return response.json()
  })

  ipcMain.handle('api/projects/list', async () => {
    if (!backendURL) throw new Error('Backend not available')
    const response = await fetch(`${backendURL}/api/projects/list`)
    if (!response.ok) throw new Error(await response.text())
    return response.json()
  })

  ipcMain.handle('api/projects/create', async (_event, { name, dtmPath }) => {
    if (!backendURL) throw new Error('Backend not available')
    const response = await fetch(`${backendURL}/api/projects/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, dtm_path: dtmPath }),
    })
    if (!response.ok) throw new Error(await response.text())
    return response.json()
  })

  ipcMain.handle('api/projects/open', async (_event, { projectId }) => {
    if (!backendURL) throw new Error('Backend not available')
    const response = await fetch(`${backendURL}/api/projects/open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project_id: projectId }),
    })
    if (!response.ok) throw new Error(await response.text())
    return response.json()
  })

  ipcMain.handle(
    'api/projects/update',
    async (_event, { projectId, colorRampLocked, lockedElevationRange }) => {
      if (!backendURL) throw new Error('Backend not available')
      const response = await fetch(`${backendURL}/api/projects/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project_id: projectId,
          color_ramp_locked: colorRampLocked,
          locked_elevation_range: lockedElevationRange,
        }),
      })
      if (!response.ok) throw new Error(await response.text())
      return response.json()
    }
  )

  // Edit API endpoints (all operate on active project - no project_id needed)
  // Per edit-persistence spec, all endpoints return EditsSnapshot

  ipcMain.handle('edits/snapshot', async () => {
    if (!backendURL) throw new Error('Backend not available')
    const response = await fetch(`${backendURL}/api/edits/snapshot`)
    if (!response.ok) throw new Error(await response.text())
    return response.json()
  })

  ipcMain.handle('edits/upsert', async (_event, { feature, layer_name }) => {
    if (!backendURL) throw new Error('Backend not available')
    const response = await fetch(`${backendURL}/api/edits/upsert`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ feature, layer_name }),
    })
    if (!response.ok) throw new Error(await response.text())
    return response.json()
  })

  ipcMain.handle('edits/remove', async (_event, { edit_id }) => {
    if (!backendURL) throw new Error('Backend not available')
    const response = await fetch(`${backendURL}/api/edits/remove`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ edit_id }),
    })
    if (!response.ok) throw new Error(await response.text())
    return response.json()
  })

  ipcMain.handle('edits/clear', async () => {
    if (!backendURL) throw new Error('Backend not available')
    const response = await fetch(`${backendURL}/api/edits/clear`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    if (!response.ok) throw new Error(await response.text())
    return response.json()
  })

  ipcMain.handle('edits/set_layer_order', async (_event, { layer_ids }) => {
    if (!backendURL) throw new Error('Backend not available')
    const response = await fetch(`${backendURL}/api/edits/set_layer_order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ layer_ids }),
    })
    if (!response.ok) throw new Error(await response.text())
    return response.json()
  })

  ipcMain.handle('edits/rename_layer', async (_event, { edit_id, name }) => {
    if (!backendURL) throw new Error('Backend not available')
    const response = await fetch(`${backendURL}/api/edits/rename_layer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ edit_id, name }),
    })
    if (!response.ok) throw new Error(await response.text())
    return response.json()
  })

  ipcMain.handle('show-open-dialog', async (_event, options) => {
    logger.debug('show-open-dialog called', { isTestMode, options })

    if (isTestMode && options.properties?.includes('openFile')) {
      logger.info('TEST MODE: Returning mock DTM path', { TEST_DTM_PATH })
      return TEST_DTM_PATH
    }

    const result = await dialog.showOpenDialog({
      ...options,
      properties: ['openFile'],
    })

    if (!result.canceled && result.filePaths.length > 0) {
      return result.filePaths[0]
    }

    return null
  })

  ipcMain.handle('show-save-dialog', async (_event, options) => {
    const result = await dialog.showSaveDialog(options)

    if (!result.canceled && result.filePath) {
      return result.filePath
    }

    return null
  })

  ipcMain.handle('show-open-directory', async (_event, options) => {
    const result = await dialog.showOpenDialog({
      ...options,
      properties: ['openDirectory'],
    })

    if (!result.canceled && result.filePaths.length > 0) {
      return result.filePaths[0]
    }

    return null
  })

  // Test-mode IPC handlers (only registered when running in test mode)
  if (isTestMode) {
    logger.info('Test Mode: Registering test-specific IPC handlers')

    // Load a pre-built test project from fixtures
    ipcMain.handle('test:load-project', async (_event, fixtureName) => {
      try {
        logger.info('Test: Loading test project', { fixtureName })
        const fixturesDir = join(__dirname, '../../test-fixtures')
        const fixtureDir = join(fixturesDir, fixtureName)

        // Copy fixture to user data directory
        const userDataPath = app.getPath('userData')
        const testProjectsDir = join(userDataPath, 'test-projects')
        await fs.mkdir(testProjectsDir, { recursive: true })

        const destDir = join(testProjectsDir, fixtureName)

        // Remove existing if present
        try {
          await fs.rm(destDir, { recursive: true, force: true })
        } catch {
          // Ignore if doesn't exist
        }

        // Copy fixture directory
        await fs.cp(fixtureDir, destDir, { recursive: true })

        logger.info('Test: Test project loaded', { destDir })
        return { success: true, path: destDir }
      } catch (error) {
        logger.error('Test: Failed to load test project', { error })
        throw error
      }
    })

    // Kill the backend process (for testing error handling)
    ipcMain.handle('test:kill-backend', async () => {
      logger.info('Test: Killing backend process')
      if (backendProcess) {
        backendProcess.kill('SIGKILL')
        backendProcess = null
        backendURL = null
        return { success: true }
      }
      return { success: false, error: 'No backend process running' }
    })

    // Mock slow response (for testing timeouts)
    ipcMain.handle('test:mock-slow-response', async (_event, { endpoint, delayMs }) => {
      logger.info('Test: Mocking slow response', { endpoint, delayMs })
      // This would require backend support - for now just log
      // In a real implementation, you'd send this to the backend
      return { success: true, note: 'Backend mock not implemented yet' }
    })
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
void app.whenReady().then(async () => {
  createMenu()
  electronApp.setAppUserModelId('com.terraedit')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  setupIpcHandlers()

  // IPC test
  ipcMain.on('ping', () => logger.debug('pong'))

  createWindow()

  if (is.dev) {
    void startBackend()
  } else {
    try {
      await startBackend()
      await waitForBackend()
    } catch (error) {
      logger.error('Failed to start backend', { error })
      dialog.showErrorBox('Initialization Error', 'Failed to start the backend server.')
      app.quit()
    }
  }

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', async (event) => {
  if (backendProcess) {
    event.preventDefault()
    await stopBackend()
    app.quit()
  }
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
