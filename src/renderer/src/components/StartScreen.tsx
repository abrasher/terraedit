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
import type { Theme } from '@renderer/hooks/useTheme'
import { ThemeToggle } from './ThemeToggle'

export function StartScreen({
  theme = 'light',
  onToggleTheme,
  onCreateProject,
  onOpenProject,
}: {
  theme?: Theme
  onToggleTheme?: () => void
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
        if (!isActive) return
        if (response.status !== 200) {
          throw new Error(`Failed to list projects (status ${response.status})`)
        }
        setProjects(response.data)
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

      const metadataResponse = await dtmMetadata({ path: pendingDTMPath })
      if (metadataResponse.status !== 200) {
        throw new Error(`Failed to read DTM metadata (status ${metadataResponse.status})`)
      }

      const projectResponse = await createProject({
        name: projectName,
        dtmPath: pendingDTMPath,
      })
      if (projectResponse.status !== 200) {
        throw new Error(`Failed to create project (status ${projectResponse.status})`)
      }
      const project = projectResponse.data

      const cogResponse = await dtmToCog({
        path: pendingDTMPath,
        projectName: project.project.name,
      })
      if (cogResponse.status !== 200) {
        throw new Error(`Failed to convert DTM to COG (status ${cogResponse.status})`)
      }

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
      if (opened.status !== 200) {
        throw new Error(`Failed to open project (status ${opened.status})`)
      }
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
      <div className="bg-background flex h-full w-full items-center justify-center">
        <div className="flex flex-col items-center">
          <div className="border-primary mb-4 h-12 w-12 animate-spin rounded-full border-y-2" />
          <div className="text-primary font-medium">Processing...</div>
        </div>
      </div>
    )
  }

  return (
    <div
      data-testid="start-screen"
      className="bg-background text-foreground selection:bg-primary/20 h-full w-full overflow-hidden"
    >
      <div className="flex h-full w-full flex-col md:flex-row">
        <aside className="bg-sidebar border-sidebar-border flex shrink-0 flex-col border-b md:w-[220px] md:border-r md:border-b-0">
          <div className="px-5 pt-5 pb-4">
            <h1 className="text-foreground text-[28px] font-medium tracking-tight">TerraEdit</h1>
            <p className="text-muted-foreground mt-1 text-[10px] tracking-[0.06em] uppercase">
              Digital Terrain Model Editor
            </p>
          </div>

          <div className="bg-border mx-5 h-px" />

          <div className="flex flex-col gap-2 px-5 py-4">
            <button
              data-testid="new-project-button"
              onClick={() => void handleCreateProject()}
              className="bg-primary text-primary-foreground hover:bg-primary/85 h-9 w-full cursor-pointer rounded-[4px] px-3 text-left text-[13px] font-medium transition-colors"
            >
              New Project
            </button>
            <button
              data-testid="open-folder-button"
              onClick={() => void handleOpenProjectsFolder()}
              className="text-muted-foreground border-border hover:border-primary hover:bg-background/90 hover:text-primary h-9 w-full cursor-pointer rounded-[4px] border bg-transparent px-3 text-left text-[13px] transition-colors"
            >
              Open Folder
            </button>
          </div>

          <div className="px-5">
            <ThemeToggle
              theme={theme}
              onToggle={onToggleTheme ?? (() => undefined)}
              className="w-full justify-center"
              data-testid="theme-toggle"
            />
          </div>

          <div className="flex-1" />

          <div className="px-5 pb-5">
            <div className="bg-border mb-3 h-px" />
            <div className="text-muted-foreground flex flex-col gap-1.5 font-mono text-[11px]">
              <div className="flex items-baseline justify-between">
                <span>projects</span>
                <span className="text-foreground font-medium">{stats.projectCount}</span>
              </div>
              <div className="flex items-baseline justify-between">
                <span>indexed</span>
                <span className="text-foreground font-medium">{stats.indexedProjects}</span>
              </div>
              <div className="flex items-baseline justify-between">
                <span>epsg sets</span>
                <span className="text-foreground font-medium">{stats.epsgCount}</span>
              </div>
              <div className="text-muted-foreground/60 mt-2">v0.4.0</div>
            </div>
          </div>
        </aside>

        <main className="bg-background flex min-h-0 flex-1 flex-col">
          <header className="border-border flex items-baseline justify-between border-b px-6 py-4">
            <h2 className="text-muted-foreground text-[13px] font-medium tracking-[0.08em] uppercase">
              Projects
            </h2>
            <span className="text-muted-foreground font-mono text-[11px]">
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
                className="bg-card text-muted-foreground border-border mx-6 my-6 rounded-[6px] border px-6 py-10 text-center text-[13px] italic"
              >
                Loading projects...
              </div>
            ) : projects.length === 0 ? (
              <div
                data-testid="empty-state"
                className="bg-card text-muted-foreground border-border mx-6 my-6 rounded-[6px] border px-6 py-10 text-center text-[13px] italic"
              >
                No projects found. Create your first terrain project to get started.
              </div>
            ) : (
              <ul className="divide-border divide-y">
                {projects.map((project) => (
                  <li key={project.projectId}>
                    <button
                      type="button"
                      data-testid="project-item"
                      data-project-id={project.projectId}
                      onClick={() => void handleOpenProject(project)}
                      className="group hover:bg-muted/30 focus-visible:bg-muted/30 focus-visible:border-primary w-full cursor-pointer border-l-2 border-l-transparent px-6 py-4 text-left transition-colors focus-visible:outline-none"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <div
                            data-testid="project-name"
                            className="group-hover:text-primary text-foreground truncate text-[15px] font-medium tracking-[-0.01em]"
                          >
                            {project.name}
                          </div>
                          <p className="text-muted-foreground mt-1 truncate text-[13px]">
                            {project.cogPath
                              ? fileNameFromPath(project.cogPath)
                              : 'No COG path yet'}
                          </p>
                          <div className="text-muted-foreground mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px]">
                            <span>
                              EPSG{' '}
                              <span className="text-foreground font-medium">
                                {project.epsg ?? '—'}
                              </span>
                            </span>
                            <span data-testid="project-created-date">
                              Updated{' '}
                              <span className="text-foreground font-medium">
                                {formatDate(project.updatedAt)}
                              </span>
                            </span>
                          </div>
                        </div>
                        <span className="text-muted-foreground shrink-0 font-mono text-[11px]">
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
