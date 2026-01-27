import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, afterEach } from 'vitest'
import Feature from 'ol/Feature'
import LineString from 'ol/geom/LineString'
import { ChannelPropertiesEditor } from './ChannelPropertiesEditor'
import { UndoManager } from '@renderer/lib/undo/UndoManager'
import { SyncQueue } from '@renderer/lib/undo/SyncQueue'
import { registerUndoManager, unregisterUndoManager } from '@renderer/lib/undo/undoManagerRegistry'

function createMockVectorSource(feature: Feature | null, featureId: string) {
  return {
    getFeatureById: (id: string) => (id === featureId ? feature : null),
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
    const feature = new Feature({
      geometry: new LineString([
        [0, 0],
        [1, 1],
      ]),
    })
    feature.set('mode', 'cut')
    feature.set('startCrossSection', { points: [{ offset: -5, elevation: 10 }, { offset: 0, elevation: 8 }, { offset: 5, elevation: 12 }] })
    feature.set('endCrossSection', { points: [{ offset: -10, elevation: 11 }, { offset: 0, elevation: 9 }, { offset: 10, elevation: 13 }] })

    const vectorSource = createMockVectorSource(feature, 'channel-1')
    const store = createMockStore()
    const syncQueue = new SyncQueue(store, vectorSource as unknown as import('ol/source/Vector').default)
    const undoManager = new UndoManager(
      { vectorSource: vectorSource as unknown as import('ol/source/Vector').default, store },
      syncQueue
    )
    registerUndoManager(undoManager)

    render(<ChannelPropertiesEditor featureId="channel-1" />)

    await user.click(screen.getByTestId('mode-fill'))
    expect(feature.get('mode')).toBe('fill')
  })

  it('switches tabs and updates width input', async () => {
    const user = userEvent.setup()
    const feature = new Feature({
      geometry: new LineString([
        [0, 0],
        [1, 1],
      ]),
    })
    feature.set('mode', 'cut')
    feature.set('startCrossSection', { points: [{ offset: -5, elevation: 10 }, { offset: 0, elevation: 8 }, { offset: 5, elevation: 12 }] })
    feature.set('endCrossSection', { points: [{ offset: -8, elevation: 11 }, { offset: 0, elevation: 9 }, { offset: 8, elevation: 13 }] })

    const vectorSource = createMockVectorSource(feature, 'channel-2')
    const store = createMockStore()
    const syncQueue = new SyncQueue(store, vectorSource as unknown as import('ol/source/Vector').default)
    const undoManager = new UndoManager(
      { vectorSource: vectorSource as unknown as import('ol/source/Vector').default, store },
      syncQueue
    )
    registerUndoManager(undoManager)

    render(<ChannelPropertiesEditor featureId="channel-2" />)

    const widthInput = screen.getByLabelText('Width')
    expect(widthInput).toHaveValue(10)

    await user.click(screen.getByRole('tab', { name: 'End' }))
    expect(screen.getByLabelText('Width')).toHaveValue(16)
  })
})
