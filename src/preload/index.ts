import { contextBridge, ipcRenderer } from 'electron'
import type { IpcRendererEvent } from 'electron'
import { electronAPI, exposeElectronAPI } from '@electron-toolkit/preload'
import type { MenuAction, RuntimeVersions, TerraEditAPI, TestAPI } from '../types/api'

// Expose window.electron for renderer process to use with @electron-toolkit/typed-ipc/renderer
exposeElectronAPI()

// In the preload script, use electronAPI directly (not window.electron which is for the renderer)
const { ipcRenderer: ipc } = electronAPI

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
  const target = globalThis as unknown as Window & {
    api: TerraEditAPI
    testAPI?: TestAPI
  }
  target.api = api
  if (testAPI) {
    target.testAPI = testAPI
  }
}
