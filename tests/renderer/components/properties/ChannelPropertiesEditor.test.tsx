import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, afterEach } from 'vitest'
import { ChannelPropertiesEditor } from '@renderer/components/properties/ChannelPropertiesEditor'
import { UndoManager } from '@renderer/lib/undo/UndoManager'
import { SyncQueue } from '@renderer/lib/undo/SyncQueue'
import { registerUndoManager, unregisterUndoManager } from '@renderer/lib/undo/undoManagerRegistry'

function createMockVectorSource(featureId: string) {
  return {
    getFeatureById: vi.fn(() => null),
  }
}

function createMockStore() {
  return {
    addLayer: () => undefined,
    removeLayer: () => undefined,
    insertLayer: () => undefined,
    setLayerOrder: () => undefined,
    renameLayer: () => undefined,
    updateLayerEnabled: () => undefined,
    getLayerName: () => undefined,
    getLayerIndex: () => -1,
    getLayerType: () => undefined,
    getLayerOrder: () => [],
    setEditVersion: () => undefined,
  }
}

describe('ChannelPropertiesEditor', () => {
  afterEach(() => {
    unregisterUndoManager()
  })

  it('switches mode with undo-backed setter', async () => {
    const user = userEvent.setup()
    const vectorSource = createMockVectorSource('channel-1')
    const store = createMockStore()
    const syncQueue = new SyncQueue(store, vectorSource as any)
    const undoManager = new UndoManager({ vectorSource: vectorSource as any, store }, syncQueue)
    registerUndoManager(undoManager)

    render(<ChannelPropertiesEditor featureId="channel-1" />)

    await user.click(screen.getByTestId('mode-fill'))

    unregisterUndoManager()
  })

  it('switches tabs and updates width input', async () => {
    const user = userEvent.setup()
    const vectorSource = createMockVectorSource('channel-2')
    const store = createMockStore()
    const syncQueue = new SyncQueue(store, vectorSource as any)
    const undoManager = new UndoManager({ vectorSource: vectorSource as any, store }, syncQueue)
    registerUndoManager(undoManager)

    render(<ChannelPropertiesEditor featureId="channel-2" />)

    const widthInput = screen.getByLabelText('Width')
    expect(widthInput).toHaveValue(10)

    await user.click(screen.getByRole('tab', { name: 'End' }))
    expect(screen.getByLabelText('Width')).toHaveValue(16)

    unregisterUndoManager()
  })
})
