import { useEffect, useState } from 'react'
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

  async function handleCreateProject() {
    setError(null)
    try {
      console.log('[StartScreen] handleCreateProject called')
      const dtmPath = await window.api.showOpenDialog({
        title: 'Select DTM File',
        filters: [
          { name: 'GeoTIFF', extensions: ['tif', 'tiff'] },
          { name: 'All Files', extensions: ['*'] },
        ],
      })
      console.log('[StartScreen] dtmPath:', dtmPath, 'type:', typeof dtmPath)
      if (!dtmPath) {
        console.log('[StartScreen] No dtmPath, returning')
        return
      }
      console.log('[StartScreen] Setting pending DTM path and opening dialog')
      setPendingDTMPath(dtmPath)
      setIsDialogOpen(true)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      console.error('[StartScreen] Error in handleCreateProject:', msg, e)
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

      // First get metadata to verify it's a valid DTM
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
      <div className="flex h-screen items-center justify-center bg-slate-900">
        <div className="flex flex-col items-center">
          <div className="mb-4 h-12 w-12 animate-spin rounded-full border-t-2 border-b-2 border-blue-500" />
          <div className="font-medium text-blue-400">Processing...</div>
        </div>
      </div>
    )
  }

  return (
    <div
      data-testid="start-screen"
      className="min-h-screen bg-slate-950 p-8 font-sans text-slate-200 selection:bg-blue-500/30"
    >
      <div className="mx-auto max-w-4xl">
        <header className="mb-12">
          <h1 className="mb-2 bg-gradient-to-r from-blue-400 to-indigo-500 bg-clip-text text-5xl font-extrabold tracking-tight text-transparent">
            TerraEdit
          </h1>
          <p className="text-lg text-slate-400">Digital Terrain Model Editor</p>
        </header>

        {activeError && (
          <div
            data-testid="error-banner"
            className="mb-8 flex items-center rounded-lg border border-red-500/50 bg-red-900/20 px-4 py-3 text-red-200 shadow-lg"
          >
            <svg
              className="mr-3 h-5 w-5 text-red-400"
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

        <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
          <div data-testid="project-list" className="md:col-span-2">
            <h2 className="mb-6 flex items-center text-xl font-semibold text-slate-100">
              <svg
                className="mr-2 h-5 w-5 text-blue-400"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
              Recent Projects
            </h2>

            {isListLoading ? (
              <div
                data-testid="project-loading"
                className="rounded-xl border border-slate-800 bg-slate-900/50 p-12 text-center text-slate-500 italic"
              >
                Loading projects...
              </div>
            ) : projects.length === 0 ? (
              <div
                data-testid="empty-state"
                className="rounded-xl border border-slate-800 bg-slate-900/50 p-12 text-center text-slate-500 italic"
              >
                No projects found. Create your first terrain project to get started.
              </div>
            ) : (
              <ul className="grid gap-4">
                {projects.map((project) => (
                  <li
                    key={project.projectId}
                    data-testid="project-item"
                    data-project-id={project.projectId}
                    className="group cursor-pointer rounded-xl border border-slate-800 bg-slate-900 p-5 shadow-sm transition-all hover:border-blue-500/50 hover:bg-slate-800/80 hover:shadow-blue-500/10"
                    onClick={() => void handleOpenProject(project)}
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <div
                          data-testid="project-name"
                          className="text-lg font-bold text-slate-100 transition-colors group-hover:text-blue-400"
                        >
                          {project.name}
                        </div>
                        <div className="mt-1 flex items-center text-sm text-slate-500">
                          <svg
                            className="mr-1 h-4 w-4 opacity-60"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth="2"
                              d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                            />
                          </svg>
                          {project.cogPath ? project.cogPath.split(/[/\\]/).pop() : ''}
                        </div>
                      </div>
                      <div
                        data-testid="project-created-date"
                        className="rounded bg-slate-950 px-2 py-1 text-xs text-slate-600"
                      >
                        {new Date(project.updatedAt).toLocaleDateString()}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-6">
            <h2 className="mb-6 flex items-center text-xl font-semibold text-slate-100">
              <svg
                className="mr-2 h-5 w-5 text-blue-400"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M12 6v6m0 0v6m0-6h6m-6 0H6"
                />
              </svg>
              Actions
            </h2>

            <button
              data-testid="new-project-button"
              onClick={() => void handleCreateProject()}
              className="group relative flex w-full items-center justify-center overflow-hidden rounded-xl bg-blue-600 px-6 py-4 font-bold text-white shadow-lg shadow-blue-900/20 transition-all hover:bg-blue-500 active:scale-95"
            >
              <div className="absolute inset-0 bg-gradient-to-r from-blue-400 to-indigo-500 opacity-0 transition-opacity group-hover:opacity-100" />
              <span className="relative flex items-center">
                New Project
                <svg className="ml-2 h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M14 5l7 7m0 0l-7 7m7-7H3"
                  />
                </svg>
              </span>
            </button>

            <button
              data-testid="open-folder-button"
              onClick={() => void handleOpenProjectsFolder()}
              className="group flex w-full items-center justify-center rounded-xl border border-slate-700 bg-slate-900/50 px-6 py-3 font-medium text-slate-300 transition-all hover:border-slate-600 hover:bg-slate-800 hover:text-slate-100 active:scale-95"
            >
              <svg
                className="mr-2 h-5 w-5 text-slate-400 group-hover:text-slate-300"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"
                />
              </svg>
              Open Projects Folder
            </button>

            <div className="rounded-xl border border-slate-800 bg-slate-900/30 p-6">
              <h3 className="mb-3 text-sm font-bold tracking-wider text-slate-400 uppercase">
                About TerraEdit
              </h3>
              <p className="text-sm leading-relaxed text-slate-500">
                Non-destructive Digital Terrain Model (DTM) editor using COG (Cloud Optimized
                GeoTIFF) for high-performance rendering and editing.
              </p>
            </div>
          </div>
        </div>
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
