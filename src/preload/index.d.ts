import { ElectronAPI } from '@electron-toolkit/preload'
import type {
  ConvertDTMInput,
  ConvertDTMResponse,
  DTMMetadataInput,
  DTMMetadataResponse,
  ProjectListResponse,
  CreateProjectInput,
  CreateProjectResponse,
  OpenProjectInput,
  OpenProjectResponse,
  OpenDialogOptions,
  SaveDialogOptions,
  LoadTestProjectResponse,
  KillBackendResponse,
  MockSlowResponseInput,
  MockSlowResponseResponse,
  EditFeature,
  EditsSnapshot,
} from '../types/api'

export interface TerraEditAPI {
  getBackendUrl: () => Promise<string | null>
  convertDTMToCOG: (input: ConvertDTMInput) => Promise<ConvertDTMResponse>
  getDTMMetadata: (input: DTMMetadataInput) => Promise<DTMMetadataResponse>
  listProjects: () => Promise<ProjectListResponse>
  createProject: (input: CreateProjectInput) => Promise<CreateProjectResponse>
  openProject: (input: OpenProjectInput) => Promise<OpenProjectResponse>
  updateProject: (input: {
    projectId: string
    colorRampLocked?: boolean
    lockedElevationRange?: [number, number] | null
  }) => Promise<void>

  // Edit API - all operate on active project, all return EditsSnapshot
  getEditsSnapshot: () => Promise<EditsSnapshot>
  upsertEdit: (feature: EditFeature, layerName?: string) => Promise<EditsSnapshot>
  removeEdit: (editId: string) => Promise<EditsSnapshot>
  setLayerOrder: (layerIds: string[]) => Promise<EditsSnapshot>
  renameLayer: (editId: string, name: string) => Promise<EditsSnapshot>
  clearEdits: () => Promise<EditsSnapshot>

  log: (level: string, message: string, meta?: object) => Promise<void>
}

export interface TestAPI {
  loadTestProject: (fixtureName: string) => Promise<LoadTestProjectResponse>
  killBackend: () => Promise<KillBackendResponse>
  mockSlowResponse: (endpoint: string, delayMs: number) => Promise<MockSlowResponseResponse>
}

declare global {
  interface Window {
    electron: ElectronAPI & {
      dialog: {
        showOpen: (options: OpenDialogOptions) => Promise<string | null>
        showSave: (options: SaveDialogOptions) => Promise<string | null>
        showOpenDirectory: (options: OpenDialogOptions) => Promise<string | null>
      }
    }
    api: TerraEditAPI
    testAPI?: TestAPI
  }
}
