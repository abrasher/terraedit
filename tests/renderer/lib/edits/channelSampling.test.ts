/**
 * Tests for channel sampling utility.
 */

import { describe, it, expect, vi } from 'vitest'
import { applyChannelSampling } from '@/lib/edits/channelSampling'
import type { ChannelMode } from '@/lib/edits/types'
import type {
  SampleCrossSectionRequest,
  SampleCrossSectionResponse,
} from '@renderer/lib/api/generated/schemas'

describe('applyChannelSampling', () => {
  it('calls sampling endpoint for both start and end cross-sections', async () => {
    const mockSampleCrossSection = vi.fn()

    const startResponse: SampleCrossSectionResponse = {
      points: [{ offset: 0, elevation: 10 }],
      terrainPoints: [{ offset: 0, elevation: 11 }],
    }

    const endResponse: SampleCrossSectionResponse = {
      points: [{ offset: 0, elevation: 12 }],
      terrainPoints: [{ offset: 0, elevation: 13 }],
    }

    mockSampleCrossSection
      .mockResolvedValueOnce({ data: startResponse, status: 200, headers: new Headers() })
      .mockResolvedValueOnce({ data: endResponse, status: 200, headers: new Headers() })

    // Mock feature adapter (avoids importing OL)
    const featureProps: Record<string, unknown> = {}
    const mockFeature = {
      set: (key: string, value: unknown) => {
        featureProps[key] = value
      },
    }

    const centerline = [
      [0, 0],
      [1, 1],
    ]
    const defaults = { width: 20, mode: 'cut' as ChannelMode, sampleInterval: 1 }

    await applyChannelSampling({
      feature: mockFeature as any,
      centerline,
      defaults,
      sampleCrossSection: mockSampleCrossSection as any,
    })

    expect(mockSampleCrossSection).toHaveBeenCalledTimes(2)
    expect(mockSampleCrossSection).toHaveBeenNthCalledWith(1, {
      centerline: centerline as unknown as SampleCrossSectionRequest['centerline'],
      which: 'start',
      width: 20,
      sampleInterval: 1,
    } as SampleCrossSectionRequest)
    expect(mockSampleCrossSection).toHaveBeenNthCalledWith(2, {
      centerline: centerline as unknown as SampleCrossSectionRequest['centerline'],
      which: 'end',
      width: 20,
      sampleInterval: 1,
    } as SampleCrossSectionRequest)

    expect(featureProps.mode).toBe('cut')
    expect(featureProps.startCrossSection).toEqual({ points: [{ offset: 0, elevation: 10 }] })
    expect(featureProps.endCrossSection).toEqual({ points: [{ offset: 0, elevation: 12 }] })
    expect(featureProps.startTerrainCrossSection).toEqual({
      points: [{ offset: 0, elevation: 11 }],
    })
    expect(featureProps.endTerrainCrossSection).toEqual({ points: [{ offset: 0, elevation: 13 }] })
  })

  it('uses default sampleInterval of 1 when not provided', async () => {
    const mockSampleCrossSection = vi.fn()

    const startResponse: SampleCrossSectionResponse = {
      points: [{ offset: 0, elevation: 10 }],
      terrainPoints: [{ offset: 0, elevation: 11 }],
    }

    const endResponse: SampleCrossSectionResponse = {
      points: [{ offset: 0, elevation: 12 }],
      terrainPoints: [{ offset: 0, elevation: 13 }],
    }

    mockSampleCrossSection
      .mockResolvedValueOnce({ data: startResponse, status: 200, headers: new Headers() })
      .mockResolvedValueOnce({ data: endResponse, status: 200, headers: new Headers() })

    const featureProps: Record<string, unknown> = {}
    const mockFeature = {
      set: (key: string, value: unknown) => {
        featureProps[key] = value
      },
    }

    const centerline = [
      [0, 0],
      [1, 1],
    ]
    const defaults = { width: 20, mode: 'fill' as ChannelMode }

    await applyChannelSampling({
      feature: mockFeature as any,
      centerline,
      defaults,
      sampleCrossSection: mockSampleCrossSection as any,
    })

    expect(mockSampleCrossSection).toHaveBeenNthCalledWith(1, {
      centerline: centerline as unknown as SampleCrossSectionRequest['centerline'],
      which: 'start',
      width: 20,
      sampleInterval: 1,
    } as SampleCrossSectionRequest)

    expect(featureProps.mode).toBe('fill')
  })

  it('propagates sampling errors', async () => {
    const mockSampleCrossSection = vi.fn()
    mockSampleCrossSection.mockRejectedValueOnce(new Error('Sampling failed'))

    const mockFeature = {
      set: vi.fn(),
    }

    await expect(
      applyChannelSampling({
        feature: mockFeature as any,
        centerline: [
          [0, 0],
          [1, 1],
        ],
        defaults: { width: 20, mode: 'cut' as ChannelMode },
        sampleCrossSection: mockSampleCrossSection as any,
      })
    ).rejects.toThrow('Sampling failed')
  })
})
