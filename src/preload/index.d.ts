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
  ListEditsResponse,
  UpsertEditResponse,
  DeleteEditResponse,
  OpenDialogOptions,
  SaveDialogOptions,
  LoadTestProjectResponse,
  KillBackendResponse,
  MockSlowResponseInput,
  MockSlowResponseResponse,
  EditFeature,
} from '../types/api'

export interface TerraEditAPI {
  getBackendUrl: () => Promise<string>
  convertDTMToCOG: (input: ConvertDTMInput) => Promise<ConvertDTMResponse>
  getDTMMetadata: (input: DTMMetadataInput) => Promise<DTMMetadataResponse>
  listProjects: () => Promise<ProjectListResponse>
  createProject: (input: CreateProjectInput) => Promise<CreateProjectResponse>
  openProject: (input: OpenProjectInput) => Promise<OpenProjectResponse>
  listEdits: (projectId: string) => Promise<ListEditsResponse>
  upsertEdit: (projectId: string, edit: EditFeature) => Promise<UpsertEditResponse>
  deleteEdit: (projectId: string, editId: string) => Promise<DeleteEditResponse>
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
