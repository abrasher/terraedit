import { contextBridge, ipcRenderer, webFrame, webUtils } from 'electron'
import type {
  ConvertDTMInput,
  DTMMetadataInput,
  CreateProjectInput,
  OpenProjectInput,
  OpenDialogOptions,
  SaveDialogOptions,
  EditFeature,
  EditsSnapshot,
} from '../types/api'

// Electron API exposure (replaces @electron-toolkit/preload)
const electronAPI = {
  ipcRenderer: {
    send: (channel: string, ...args: unknown[]) => ipcRenderer.send(channel, ...args),
    invoke: (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args),
    on: (channel: string, listener: (...args: unknown[]) => void) =>
      ipcRenderer.on(channel, listener),
    once: (channel: string, listener: (...args: unknown[]) => void) =>
      ipcRenderer.once(channel, listener),
    removeAllListeners: (channel: string) => ipcRenderer.removeAllListeners(channel),
    removeListener: (channel: string, listener: (...args: unknown[]) => void) =>
      ipcRenderer.removeListener(channel, listener),
  },
  webFrame: {
    insertCSS: (css: string) => webFrame.insertCSS(css),
    setZoomFactor: (factor: number) => webFrame.setZoomFactor(factor),
    setZoomLevel: (level: number) => webFrame.setZoomLevel(level),
  },
  webUtils: {
    getPathForFile: (file: File) => webUtils.getPathForFile(file),
  },
  process: {
    platform: process.platform,
    versions: process.versions,
  },
}

// Custom APIs for renderer
const api = {
  getBackendUrl: () => ipcRenderer.invoke('get_backend_url'),
  convertDTMToCOG: (input: ConvertDTMInput) => ipcRenderer.invoke('api/cog/convert', input),
  getDTMMetadata: (input: DTMMetadataInput) => ipcRenderer.invoke('api/dtm/metadata', input),
  listProjects: () => ipcRenderer.invoke('api/projects/list'),
  createProject: (input: CreateProjectInput) => ipcRenderer.invoke('api/projects/create', input),
  openProject: (input: OpenProjectInput) => ipcRenderer.invoke('api/projects/open', input),
  updateProject: (input: {
    projectId: string
    colorRampLocked?: boolean
    lockedElevationRange?: [number, number] | null
  }) => ipcRenderer.invoke('api/projects/update', input),

  // Edit API - all operate on active project, all return EditsSnapshot
  getEditsSnapshot: (): Promise<EditsSnapshot> => ipcRenderer.invoke('edits/snapshot'),
  upsertEdit: (feature: EditFeature, layerName?: string): Promise<EditsSnapshot> =>
    ipcRenderer.invoke('edits/upsert', { feature, layer_name: layerName }),
  removeEdit: (editId: string): Promise<EditsSnapshot> =>
    ipcRenderer.invoke('edits/remove', { edit_id: editId }),
  setLayerOrder: (layerIds: string[]): Promise<EditsSnapshot> =>
    ipcRenderer.invoke('edits/set_layer_order', { layer_ids: layerIds }),
  renameLayer: (editId: string, name: string): Promise<EditsSnapshot> =>
    ipcRenderer.invoke('edits/rename_layer', { edit_id: editId, name }),
  clearEdits: (): Promise<EditsSnapshot> => ipcRenderer.invoke('edits/clear'),

  log: (level: string, message: string, meta?: object) =>
    ipcRenderer.invoke('log', level, message, meta),
}

const dialog = {
  showOpen: (options: OpenDialogOptions) => ipcRenderer.invoke('show-open-dialog', options),
  showSave: (options: SaveDialogOptions) => ipcRenderer.invoke('show-save-dialog', options),
  showOpenDirectory: (options: OpenDialogOptions) =>
    ipcRenderer.invoke('show-open-directory', options),
}

// Test-mode APIs (only available when TERRAEDIT_TEST_MODE environment variable is set)
const testAPI = process.env.TERRAEDIT_TEST_MODE
  ? {
      loadTestProject: (fixtureName: string) =>
        ipcRenderer.invoke('test:load-project', fixtureName),
      killBackend: () => ipcRenderer.invoke('test:kill-backend'),
      mockSlowResponse: (endpoint: string, delayMs: number) =>
        ipcRenderer.invoke('test:mock-slow-response', { endpoint, delayMs }),
    }
  : undefined

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', { ...electronAPI, dialog })
    contextBridge.exposeInMainWorld('api', api)
    if (testAPI) {
      contextBridge.exposeInMainWorld('testAPI', testAPI)
    }
  } catch (error) {
    console.error(error)
  }
} else {
  // Fallback for non-isolated context (types are properly defined in index.d.ts)
  ;(window as any).electron = { ...electronAPI, dialog }
  ;(window as any).api = api
  if (testAPI) {
    ;(window as any).testAPI = testAPI
  }
}
