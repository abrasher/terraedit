import { contextBridge, ipcRenderer } from 'electron'
import type { IpcRendererEvent } from 'electron'
import type { IpcHandlers, MenuAction, RuntimeVersions, TerraEditAPI, TestAPI } from '../types/api'

/**
 * Typed IPC emitter for preload context.
 * Simple wrapper around ipcRenderer with type safety.
 */
class IpcEmitter<T extends Record<string, (...args: any[]) => any>> {
  invoke<K extends keyof T>(
    channel: K,
    ...args: Parameters<T[K]>
  ): Promise<Awaited<ReturnType<T[K]>>> {
    return ipcRenderer.invoke(channel as string, ...args) as Promise<Awaited<ReturnType<T[K]>>>
  }
}

const ipc = new IpcEmitter<IpcHandlers>()

// Custom APIs for renderer (Electron-only operations)
const api: TerraEditAPI = {
  getBackendUrl: () => ipc.invoke('get_backend_url'),
  showOpenDialog: (options) => ipc.invoke('show-open-dialog', options),
  showSaveDialog: (options) => ipc.invoke('show-save-dialog', options),
  showOpenDirectory: (options) => ipc.invoke('show-open-directory', options),
  openProjectsFolder: () => ipc.invoke('open-projects-folder'),
  log: (level, message, meta) => ipc.invoke('log', level, message, meta),
  getRuntimeVersions: (): RuntimeVersions => ({
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  }),
  onMenuAction: (listener) => {
    const handler = (_event: IpcRendererEvent, action: MenuAction) => {
      listener(action)
    }
    ipcRenderer.on('menu-action', handler)
    return () => ipcRenderer.removeListener('menu-action', handler)
  },
}

// Test-mode APIs (only available when TERRAEDIT_TEST_MODE environment variable is explicitly 'true')
const testAPI: TestAPI | undefined =
  process.env.TERRAEDIT_TEST_MODE === 'true'
    ? {
        loadTestProject: (fixtureName) => ipc.invoke('test:load-project', fixtureName),
        killBackend: () => ipc.invoke('test:kill-backend'),
        mockSlowResponse: (input) => ipc.invoke('test:mock-slow-response', input),
      }
    : undefined

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('api', api)
    if (testAPI) {
      contextBridge.exposeInMainWorld('testAPI', testAPI)
    }
  } catch (error) {
    console.error(error)
  }
} else {
  // Fallback for non-isolated context (types are properly defined in index.d.ts)
  const target = window as unknown as Window & {
    api: TerraEditAPI
    testAPI?: TestAPI
  }
  target.api = api
  if (testAPI) {
    target.testAPI = testAPI
  }
}
