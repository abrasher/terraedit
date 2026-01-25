import path from 'node:path'

export function getBackendPath(params: {
  isDev: boolean
  mainDir: string
  resourcesPath: string
  platform: NodeJS.Platform
}): string {
  if (params.isDev) {
    return path.join(
      params.mainDir,
      '../../rust-backend/target/debug',
      params.platform === 'win32' ? 'rust-backend.exe' : 'rust-backend'
    )
  }

  return path.join(params.resourcesPath, 'rust-backend')
}

export async function assertDevBackendBinaryExists(params: {
  isDev: boolean
  backendPath: string
  fsAccess: (path: string) => Promise<void>
}): Promise<void> {
  if (!params.isDev) return
  await params.fsAccess(params.backendPath)
}
