import { useEffect, useMemo, useState } from 'react'
import {
  createProject,
  dtmMetadata,
  dtmToCog,
  listProjects,
  openProject,
} from '@renderer/lib/api/generated'
import type { ProjectOpenResponse, ProjectSummary } from '@renderer/lib/api/generated/schemas'
import { Dialog } from './ui/dialog'

export function StartScreen({
  onCreateProject,
  onOpenProject,
}: {
  onCreateProject: (project: ProjectOpenResponse) => void
  onOpenProject: (project: ProjectOpenResponse) => void
}) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [pendingDTMPath, setPendingDTMPath] = useState<string | null>(null)
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [isListLoading, setIsListLoading] = useState(true)
  const [listError, setListError] = useState<string | null>(null)

  useEffect(() => {
    let isActive = true
    setIsListLoading(true)

    listProjects()
      .then((response) => {
        if (isActive) setProjects(response.data)
      })
      .catch((err) => {
        if (!isActive) return
        const message = err instanceof Error ? err.message : String(err)
        setListError(message)
      })
      .finally(() => {
        if (isActive) setIsListLoading(false)
      })

    return () => {
      isActive = false
    }
  }, [])

  const activeError = error ?? listError

  const stats = useMemo(() => {
    const latestUpdatedAt = projects.reduce(
      (latest, project) => Math.max(latest, project.updatedAt),
      0
    )
    const indexedProjects = projects.filter((project) => Boolean(project.cogPath)).length
    const epsgCount = new Set(projects.map((project) => project.epsg).filter(Boolean)).size

    return {
      projectCount: projects.length,
      indexedProjects,
      epsgCount,
      latestUpdatedAt,
    }
  }, [projects])

  async function handleCreateProject() {
    setError(null)

    try {
      const dtmPath = await window.api.showOpenDialog({
        title: 'Select DTM File',
        filters: [
          { name: 'GeoTIFF', extensions: ['tif', 'tiff'] },
          { name: 'All Files', extensions: ['*'] },
        ],
      })
      if (!dtmPath) return

      setPendingDTMPath(dtmPath)
      setIsDialogOpen(true)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setError(msg)
      setLoading(false)
    }
  }

  async function handleDialogConfirm(projectName: string) {
    setIsDialogOpen(false)
    setError(null)
    setLoading(true)

    try {
      if (!pendingDTMPath) {
        throw new Error('No DTM path selected')
      }

      await dtmMetadata({ path: pendingDTMPath })

      const projectResponse = await createProject({
        name: projectName,
        dtmPath: pendingDTMPath,
      })
      const project = projectResponse.data

      await dtmToCog({
        path: pendingDTMPath,
        projectName: project.project.name,
      })

      onCreateProject(project)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setError(msg)
    } finally {
      setLoading(false)
      setPendingDTMPath(null)
    }
  }

  function handleDialogCancel() {
    setIsDialogOpen(false)
    setPendingDTMPath(null)
  }

  async function handleOpenProject(project: ProjectSummary) {
    setError(null)
    setLoading(true)

    try {
      const opened = await openProject({ projectId: project.projectId })
      onOpenProject(opened.data)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setError(msg)
    } finally {
      setLoading(false)
    }
  }

  async function handleOpenProjectsFolder() {
    try {
      await window.api.openProjectsFolder()
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setError(msg)
    }
  }

  if (loading) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#f4f5f7]">
        <div className="flex flex-col items-center">
          <div className="mb-4 h-12 w-12 animate-spin rounded-full border-y-2 border-[#3d5a80]" />
          <div className="font-medium text-[#3d5a80]">Processing...</div>
        </div>
      </div>
    )
  }

  return (
    <div
      data-testid="start-screen"
      className="h-full w-full overflow-hidden bg-[#f4f5f7] text-[#1a1d24] selection:bg-[#3d5a80]/20"
    >
      <div className="flex h-full w-full flex-col md:flex-row">
        <aside className="flex shrink-0 flex-col border-b border-[#d4d8df] bg-[#f0f2f5] md:w-[220px] md:border-r md:border-b-0">
          <div className="px-5 pt-5 pb-4">
            <h1 className="text-[28px] font-medium tracking-tight text-[#1a1d24]">TerraEdit</h1>
            <p className="mt-1 text-[10px] tracking-[0.06em] text-[#9ca3af] uppercase">
              Digital Terrain Model Editor
            </p>
          </div>

          <div className="mx-5 h-px bg-[#e2e5ea]" />

          <div className="flex flex-col gap-2 px-5 py-4">
            <button
              data-testid="new-project-button"
              onClick={() => void handleCreateProject()}
              className="h-9 w-full cursor-pointer rounded-[4px] bg-[#3d5a80] px-3 text-left text-[13px] font-medium text-white transition-colors hover:bg-[#334d6e]"
            >
              New Project
            </button>
            <button
              data-testid="open-folder-button"
              onClick={() => void handleOpenProjectsFolder()}
              className="h-9 w-full cursor-pointer rounded-[4px] border border-[#d4d8df] bg-transparent px-3 text-left text-[13px] text-[#5c6370] transition-colors hover:border-[#3d5a80] hover:bg-white hover:text-[#3d5a80]"
            >
              Open Folder
            </button>
          </div>

          <div className="flex-1" />

          <div className="px-5 pb-5">
            <div className="mb-3 h-px bg-[#e2e5ea]" />
            <div className="flex flex-col gap-1.5 font-mono text-[11px] text-[#9ca3af]">
              <div className="flex items-baseline justify-between">
                <span>projects</span>
                <span className="font-medium text-[#5c6370]">{stats.projectCount}</span>
              </div>
              <div className="flex items-baseline justify-between">
                <span>indexed</span>
                <span className="font-medium text-[#5c6370]">{stats.indexedProjects}</span>
              </div>
              <div className="flex items-baseline justify-between">
                <span>epsg sets</span>
                <span className="font-medium text-[#5c6370]">{stats.epsgCount}</span>
              </div>
              <div className="mt-2 text-[#d4d8df]">v0.4.0</div>
            </div>
          </div>
        </aside>

        <main className="flex min-h-0 flex-1 flex-col bg-[#f4f5f7]">
          <header className="flex items-baseline justify-between border-b border-[#e2e5ea] px-6 py-4">
            <h2 className="text-[13px] font-medium tracking-[0.08em] text-[#5c6370] uppercase">
              Projects
            </h2>
            <span className="font-mono text-[11px] text-[#9ca3af]">
              Updated {formatTimeAgo(stats.latestUpdatedAt)}
            </span>
          </header>

          {activeError && (
            <div
              data-testid="error-banner"
              className="mx-6 mt-4 flex items-center rounded-[6px] border border-red-300 bg-red-50 px-4 py-3 text-[13px] text-red-700"
            >
              <svg
                className="mr-2 h-4 w-4 shrink-0"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
              {activeError}
            </div>
          )}

          <div data-testid="project-list" className="min-h-0 flex-1 overflow-y-auto">
            {isListLoading ? (
              <div
                data-testid="project-loading"
                className="mx-6 my-6 rounded-[6px] border border-[#d4d8df] bg-white px-6 py-10 text-center text-[13px] text-[#9ca3af] italic"
              >
                Loading projects...
              </div>
            ) : projects.length === 0 ? (
              <div
                data-testid="empty-state"
                className="mx-6 my-6 rounded-[6px] border border-[#d4d8df] bg-white px-6 py-10 text-center text-[13px] text-[#9ca3af] italic"
              >
                No projects found. Create your first terrain project to get started.
              </div>
            ) : (
              <ul className="divide-y divide-[#e2e5ea]">
                {projects.map((project) => (
                  <li key={project.projectId}>
                    <button
                      type="button"
                      data-testid="project-item"
                      data-project-id={project.projectId}
                      onClick={() => void handleOpenProject(project)}
                      className="group w-full cursor-pointer border-l-2 border-l-transparent px-6 py-4 text-left transition-colors hover:border-l-[#3d5a80] hover:bg-[#f0f2f5] focus-visible:border-l-[#3d5a80] focus-visible:bg-[#f8f9fb] focus-visible:outline-none"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <div
                            data-testid="project-name"
                            className="truncate text-[15px] font-medium tracking-[-0.01em] text-[#1a1d24] group-hover:text-[#3d5a80]"
                          >
                            {project.name}
                          </div>
                          <p className="mt-1 truncate text-[13px] text-[#5c6370]">
                            {project.cogPath
                              ? fileNameFromPath(project.cogPath)
                              : 'No COG path yet'}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-[#9ca3af]">
                            <span>
                              EPSG{' '}
                              <span className="font-medium text-[#5c6370]">
                                {project.epsg ?? '—'}
                              </span>
                            </span>
                            <span data-testid="project-created-date">
                              Updated{' '}
                              <span className="font-medium text-[#5c6370]">
                                {formatDate(project.updatedAt)}
                              </span>
                            </span>
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] text-[#9ca3af]">
                          {formatTimeAgo(project.updatedAt)}
                        </span>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </main>
      </div>

      <Dialog
        isOpen={isDialogOpen}
        title="Enter project name"
        defaultValue="My Terrain"
        placeholder="My Terrain"
        onConfirm={(projectName) => void handleDialogConfirm(projectName)}
        onCancel={handleDialogCancel}
      />
    </div>
  )
}

function fileNameFromPath(path: string): string {
  const name = path.split(/[/\\]/).pop()
  return name && name.length > 0 ? name : path
}

function formatDate(timestamp: number): string {
  if (!timestamp) return '—'
  return new Date(timestamp).toLocaleDateString()
}

function formatTimeAgo(timestamp: number): string {
  if (!timestamp) return '—'

  const seconds = Math.floor((Date.now() - timestamp) / 1000)
  if (seconds < 60) return 'just now'

  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`

  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`

  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`

  return formatDate(timestamp)
}
