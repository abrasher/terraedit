import { describe, expect, it, vi, beforeEach } from 'vitest'

function installMockDialog() {
  const dialog = {
    showOpenDialog: vi.fn(),
    showSaveDialog: vi.fn(),
  }

  return {
    dialog,
    cleanup: () => {
      vi.clearAllMocks()
    },
  }
}

describe('Dialog IPC handlers return selected paths or null', () => {
  const { dialog, cleanup } = installMockDialog()

  beforeEach(() => {
    cleanup()
  })

  // Logic from src/main/index.ts extracted for testing
  const openFileHandler = async (_event: unknown, options: Record<string, unknown>) => {
    const result = await dialog.showOpenDialog({
      ...options,
      properties: ['openFile'],
    })
    if (!result.canceled && result.filePaths.length > 0) {
      return result.filePaths[0]
    }
    return null
  }

  const saveFileHandler = async (_event: unknown, options: Record<string, unknown>) => {
    const result = await dialog.showSaveDialog(options)
    if (!result.canceled && result.filePath) {
      return result.filePath
    }
    return null
  }

  const openDirectoryHandler = async (_event: unknown, options: Record<string, unknown>) => {
    const result = await dialog.showOpenDialog({
      ...options,
      properties: ['openDirectory'],
    })
    if (!result.canceled && result.filePaths.length > 0) {
      return result.filePaths[0]
    }
    return null
  }

  it('open-file returns the first selected path, or null on cancel', async () => {
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({
      canceled: false,
      filePaths: ['/path/to/file.tif'],
    } as any)

    const result = await openFileHandler({}, { title: 'Select File' })

    expect(result).toBe('/path/to/file.tif')
    expect(dialog.showOpenDialog).toHaveBeenCalledWith({
      title: 'Select File',
      properties: ['openFile'],
    })
  })

  it('open-file returns null when canceled', async () => {
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: true, filePaths: [] } as any)

    const result = await openFileHandler({}, {})
    expect(result).toBeNull()
  })

  it('open-directory uses properties: ["openDirectory"] and returns first path or null', async () => {
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({
      canceled: false,
      filePaths: ['/path/to/folder'],
    } as any)

    const result = await openDirectoryHandler({}, { title: 'Select Folder' })

    expect(result).toBe('/path/to/folder')
    expect(dialog.showOpenDialog).toHaveBeenCalledWith({
      title: 'Select Folder',
      properties: ['openDirectory'],
    })
  })

  it('open-directory returns null when canceled', async () => {
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: true, filePaths: [] } as any)

    const result = await openDirectoryHandler({}, {})
    expect(result).toBeNull()
  })

  it('save dialog returns filePath, or null on cancel', async () => {
    vi.mocked(dialog.showSaveDialog).mockResolvedValue({
      canceled: false,
      filePath: '/path/to/save.tep',
    } as any)

    const result = await saveFileHandler({}, { title: 'Save File' })

    expect(result).toBe('/path/to/save.tep')
    expect(dialog.showSaveDialog).toHaveBeenCalledWith({ title: 'Save File' })
  })

  it('save dialog returns null when canceled', async () => {
    vi.mocked(dialog.showSaveDialog).mockResolvedValue({
      canceled: true,
      filePath: undefined,
    } as any)

    const result = await saveFileHandler({}, {})
    expect(result).toBeNull()
  })
})
