import { describe, it, expect, vi } from 'vitest'
import { applyChannelSampling } from './channelSampling'

describe('applyChannelSampling', () => {
  it('calls sampling endpoint and sets feature properties', async () => {
    const featureProps: Record<string, unknown> = {}
    const feature = {
      set: (key: string, value: unknown) => {
        featureProps[key] = value
      },
    } as unknown as import('ol/Feature').default

    const sampleCrossSection = vi.fn().mockResolvedValueOnce({
      data: {
        points: [{ offset: 0, elevation: 10 }],
        terrainPoints: [{ offset: 0, elevation: 11 }],
      },
    })
    sampleCrossSection.mockResolvedValueOnce({
      data: {
        points: [{ offset: 0, elevation: 12 }],
        terrainPoints: [{ offset: 0, elevation: 13 }],
      },
    })

    await applyChannelSampling({
      feature,
      centerline: [
        [0, 0],
        [1, 1],
      ],
      defaults: { width: 20, mode: 'cut', sampleInterval: 1 },
      sampleCrossSection,
    })

    expect(sampleCrossSection).toHaveBeenCalledTimes(2)
    expect(sampleCrossSection).toHaveBeenNthCalledWith(1, {
      centerline: [
        [0, 0],
        [1, 1],
      ],
      which: 'start',
      width: 20,
      sampleInterval: 1,
    })
    expect(sampleCrossSection).toHaveBeenNthCalledWith(2, {
      centerline: [
        [0, 0],
        [1, 1],
      ],
      which: 'end',
      width: 20,
      sampleInterval: 1,
    })

    expect(featureProps.mode).toBe('cut')
    expect(featureProps.startCrossSection).toEqual({ points: [{ offset: 0, elevation: 10 }] })
    expect(featureProps.endCrossSection).toEqual({ points: [{ offset: 0, elevation: 12 }] })
    expect(featureProps.startTerrainCrossSection).toEqual({
      points: [{ offset: 0, elevation: 11 }],
    })
    expect(featureProps.endTerrainCrossSection).toEqual({ points: [{ offset: 0, elevation: 13 }] })
  })
})
