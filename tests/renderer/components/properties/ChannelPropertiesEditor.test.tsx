import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, afterEach } from 'vitest'
import { ChannelPropertiesEditor } from '@renderer/components/properties/ChannelPropertiesEditor'
import { UndoManager } from '@renderer/lib/undo/UndoManager'
import { SyncQueue } from '@renderer/lib/undo/SyncQueue'
import { registerUndoManager, unregisterUndoManager } from '@renderer/lib/undo/undoManagerRegistry'

function createMockFeature(props: Record<string, unknown> = {}) {
  const properties = new Map(Object.entries(props))
  return {
    get: (key: string) => properties.get(key),
    set: (key: string, value: unknown) => properties.set(key, value),
    getGeometry: () => null,
  }
}

function createMockVectorSource(featureId: string, featureProps?: Record<string, unknown>) {
  const feature = featureProps ? createMockFeature(featureProps) : null
  return {
    getFeatureById: vi.fn((id: string) => (id === featureId ? feature : null)),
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
    // Provide a feature with different cross-section widths for start and end
    const vectorSource = createMockVectorSource('channel-2', {
      mode: 'cut',
      startCrossSection: {
        points: [
          { offset: -5, elevation: 0 },
          { offset: 0, elevation: 0 },
          { offset: 5, elevation: 0 },
        ],
      },
      endCrossSection: {
        points: [
          { offset: -8, elevation: 0 },
          { offset: 0, elevation: -2 },
          { offset: 8, elevation: 0 },
        ],
      },
    })
    const store = createMockStore()
    const syncQueue = new SyncQueue(store, vectorSource as any)
    const undoManager = new UndoManager({ vectorSource: vectorSource as any, store }, syncQueue)
    registerUndoManager(undoManager)

    render(<ChannelPropertiesEditor featureId="channel-2" />)

    // Start tab: width = max(|-5|, |5|) * 2 = 10
    const widthInput = screen.getByLabelText('Width')
    expect(widthInput).toHaveValue(10)

    // End tab: width = max(|-8|, |8|) * 2 = 16
    await user.click(screen.getByRole('tab', { name: 'End' }))
    expect(screen.getByLabelText('Width')).toHaveValue(16)

    unregisterUndoManager()
  })
})
