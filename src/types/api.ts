/**
 * Shared IPC type definitions for the main/preload boundary.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export type MenuAction =
  | 'new-project'
  | 'open-project'
  | 'undo'
  | 'redo'
  | 'toggle-hillshade'
  | 'show-layers-panel'
  | 'show-terrain-panel'
  | 'show-debug-panel'
  | 'reset-layout'

export interface RuntimeVersions {
  electron?: string
  chrome?: string
  node?: string
}

export interface OpenDialogOptions {
  title?: string
  defaultPath?: string
  buttonLabel?: string
  filters?: Array<{
    name: string
    extensions: string[]
  }>
  properties?: Array<'openFile' | 'openDirectory' | 'multiSelections' | 'showHiddenFiles'>
}

export interface SaveDialogOptions {
  title?: string
  defaultPath?: string
  buttonLabel?: string
  filters?: Array<{
    name: string
    extensions: string[]
  }>
}

// Test API types (only available in TEST_MODE)
export interface LoadTestProjectResponse {
  success: boolean
  path: string
}

export interface KillBackendResponse {
  success: boolean
  error?: string
}

export interface MockSlowResponseInput {
  endpoint: string
  delayMs: number
}

export interface MockSlowResponseResponse {
  success: boolean
  note?: string
}

export interface TerraEditAPI {
  getBackendUrl: () => Promise<string | null>
  showOpenDialog: (options: OpenDialogOptions) => Promise<string | null>
  showSaveDialog: (options: SaveDialogOptions) => Promise<string | null>
  showOpenDirectory: (options: OpenDialogOptions) => Promise<string | null>
  openProjectsFolder: () => Promise<string>
  log: (level: LogLevel, message: string, meta?: Record<string, unknown>) => Promise<void>
  getRuntimeVersions: () => RuntimeVersions
  onMenuAction: (listener: (action: MenuAction) => void) => () => void
}

export interface TestAPI {
  loadTestProject: (fixtureName: string) => Promise<LoadTestProjectResponse>
  killBackend: () => Promise<KillBackendResponse>
  mockSlowResponse: (input: MockSlowResponseInput) => Promise<MockSlowResponseResponse>
}

export type IpcHandlers = {
  get_backend_url: () => string | null
  log: (level: LogLevel, message: string, meta?: Record<string, unknown>) => void
  'show-open-dialog': (options: OpenDialogOptions) => string | null
  'show-save-dialog': (options: SaveDialogOptions) => string | null
  'show-open-directory': (options: OpenDialogOptions) => string | null
  'open-projects-folder': () => string
  'test:load-project': (fixtureName: string) => LoadTestProjectResponse
  'test:kill-backend': () => KillBackendResponse
  'test:mock-slow-response': (input: MockSlowResponseInput) => MockSlowResponseResponse
}
