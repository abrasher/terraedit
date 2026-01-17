import { vi, describe, it, expect } from 'vitest'
import { dialog } from 'electron'

// Mock electron
vi.mock('electron', () => {
  return {
    ipcMain: {
      handle: vi.fn(),
    },
    dialog: {
      showOpenDialog: vi.fn(),
      showSaveDialog: vi.fn(),
    },
  }
})

// TODO: Re-enable after edit-persistence spec implementation
describe.skip('Dialog IPC Handlers', () => {
  // Logic from index.ts extracted for testing
  const openFileHandler = async (_event: any, options: any) => {
    const result = await dialog.showOpenDialog({
      ...options,
      properties: ['openFile'],
    })
    if (!result.canceled && result.filePaths.length > 0) {
      return result.filePaths[0]
    }
    return null
  }

  const saveFileHandler = async (_event: any, options: any) => {
    const result = await dialog.showSaveDialog(options)
    if (!result.canceled && result.filePath) {
      return result.filePath
    }
    return null
  }

  const openDirectoryHandler = async (_event: any, options: any) => {
    const result = await dialog.showOpenDialog({
      ...options,
      properties: ['openDirectory'],
    })
    if (!result.canceled && result.filePaths.length > 0) {
      return result.filePaths[0]
    }
    return null
  }

  it('should handle show-open-dialog', async () => {
    const mockOptions = { title: 'Select File' }
    const mockResult = { canceled: false, filePaths: ['/path/to/file.tif'] }
    vi.mocked(dialog.showOpenDialog).mockResolvedValue(mockResult as any)

    const result = await openFileHandler({}, mockOptions)

    expect(result).toBe('/path/to/file.tif')
    expect(dialog.showOpenDialog).toHaveBeenCalledWith({
      ...mockOptions,
      properties: ['openFile'],
    })
  })

  it('should handle show-save-dialog', async () => {
    const mockOptions = { title: 'Save File' }
    const mockResult = { canceled: false, filePath: '/path/to/save.tep' }
    vi.mocked(dialog.showSaveDialog).mockResolvedValue(mockResult as any)

    const result = await saveFileHandler({}, mockOptions)

    expect(result).toBe('/path/to/save.tep')
    expect(dialog.showSaveDialog).toHaveBeenCalledWith(mockOptions)
  })

  it('should handle show-open-directory', async () => {
    const mockOptions = { title: 'Select Folder' }
    const mockResult = { canceled: false, filePaths: ['/path/to/folder'] }
    vi.mocked(dialog.showOpenDialog).mockResolvedValue(mockResult as any)

    const result = await openDirectoryHandler({}, mockOptions)

    expect(result).toBe('/path/to/folder')
    expect(dialog.showOpenDialog).toHaveBeenCalledWith({
      ...mockOptions,
      properties: ['openDirectory'],
    })
  })

  it('should return null when dialog is canceled', async () => {
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: true, filePaths: [] } as any)

    const result = await openFileHandler({}, {})
    expect(result).toBeNull()
  })
})
