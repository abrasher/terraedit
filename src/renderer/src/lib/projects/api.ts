import type { Project, CreateProjectInput, CogMetadata } from './types'

// Window.api type is defined in src/preload/index.d.ts

export async function selectDTMFile(): Promise<string | null> {
  console.log('[selectDTMFile] FUNCTION ENTRY')
  console.log('[selectDTMFile] window.electron exists?', !!(window as any).electron)
  console.log('[selectDTMFile] window.electron.dialog exists?', !!(window as any).electron?.dialog)

  const dialogAPI = (window as any).electron?.dialog
  if (!dialogAPI) {
    throw new Error('electron.dialog API not available')
  }
  console.log('[selectDTMFile] Calling dialog.showOpen')
  const result = await dialogAPI.showOpen({
    title: 'Select DTM File',
    filters: [
      { name: 'GeoTIFF', extensions: ['tif', 'tiff'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  })
  console.log('[selectDTMFile] Result:', result, 'type:', typeof result)
  return result
}

export async function listProjects(): Promise<Project[]> {
  const resp = await window.api.listProjects()
  // Handle both the actual API response (has .projects) and mocked responses
  const list = (resp as any).projects ?? resp
  return (Array.isArray(list) ? list : []).map((p: any) => ({
    id: p.project_id,
    name: p.name,
    createdAt: new Date(p.created_at || p.updated_at).toISOString(),
    updatedAt: new Date(p.updated_at).toISOString(),
    dtmPath: p.source_dtm_path || '',
    cogPath: p.cog_path || '',
    metadata: null as any,
  }))
}

export async function createProject(input: CreateProjectInput): Promise<Project> {
  const resp = (await window.api.createProject(input)) as unknown as {
    project: {
      project_id: string
      name: string
      created_at: string
      updated_at: string
      source_dtm_path: string
      cog_path: string
      color_ramp_locked: boolean
      locked_elevation_range: [number, number] | null
    }
    cog_metadata: {
      path: string
      epsg: string
      bounds: [number, number, number, number]
      resolution: [number, number]
      size: [number, number]
      elevation_range: [number, number]
    }
  }

  // Transform backend metadata to frontend format
  const metadata: CogMetadata = {
    width: resp.cog_metadata.size[0],
    height: resp.cog_metadata.size[1],
    bounds: resp.cog_metadata.bounds,
    projection: resp.cog_metadata.epsg,
    tileSize: 256, // Default tile size for COG
    zoomLevels: [], // Will be populated if needed
    elevation_range: resp.cog_metadata.elevation_range,
  }

  return {
    id: resp.project.project_id,
    name: resp.project.name,
    createdAt: new Date(resp.project.created_at).toISOString(),
    updatedAt: new Date(resp.project.updated_at).toISOString(),
    dtmPath: resp.project.source_dtm_path,
    cogPath: resp.project.cog_path,
    metadata,
    colorRampLocked: resp.project.color_ramp_locked,
    lockedElevationRange: resp.project.locked_elevation_range,
  }
}

export async function openProject(projectId: string): Promise<Project> {
  const resp = (await window.api.openProject({ projectId })) as unknown as {
    project: {
      project_id: string
      name: string
      created_at: string
      updated_at: string
      source_dtm_path: string
      cog_path: string
      color_ramp_locked: boolean
      locked_elevation_range: [number, number] | null
    }
    cog_metadata: {
      path: string
      epsg: string
      bounds: [number, number, number, number]
      resolution: [number, number]
      size: [number, number]
      elevation_range: [number, number]
    }
  }

  // Transform backend metadata to frontend format
  const metadata: CogMetadata = {
    width: resp.cog_metadata.size[0],
    height: resp.cog_metadata.size[1],
    bounds: resp.cog_metadata.bounds,
    projection: resp.cog_metadata.epsg,
    tileSize: 256, // Default tile size for COG
    zoomLevels: [], // Will be populated if needed
    elevation_range: resp.cog_metadata.elevation_range,
  }

  return {
    id: resp.project.project_id,
    name: resp.project.name,
    createdAt: new Date(resp.project.created_at).toISOString(),
    updatedAt: new Date(resp.project.updated_at).toISOString(),
    dtmPath: resp.project.source_dtm_path,
    cogPath: resp.project.cog_path,
    metadata,
    colorRampLocked: resp.project.color_ramp_locked,
    lockedElevationRange: resp.project.locked_elevation_range,
  }
}

export async function getDTMMetadata(path: string): Promise<CogMetadata> {
  const resp = (await window.api.getDTMMetadata({ path })) as unknown as {
    path: string
    epsg: string
    bounds: [number, number, number, number]
    resolution: [number, number]
    size: [number, number]
    elevation_range: [number, number]
  }

  // Transform backend metadata to frontend format
  return {
    width: resp.size[0],
    height: resp.size[1],
    bounds: resp.bounds,
    projection: resp.epsg,
    tileSize: 256, // Default tile size for COG
    zoomLevels: [], // Will be populated if needed
    elevation_range: resp.elevation_range,
  }
}

export async function convertDTMToCOG(input: {
  inputPath: string
  projectName: string
}): Promise<{ success: boolean; cogPath: string }> {
  return (await window.api.convertDTMToCOG(input)) as { success: boolean; cogPath: string }
}

export async function updateProject(input: {
  projectId: string
  colorRampLocked?: boolean
  lockedElevationRange?: [number, number] | null
}): Promise<{ success: boolean }> {
  await window.api.updateProject(input)
  return { success: true }
}
