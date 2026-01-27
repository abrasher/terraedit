import type { Feature } from 'ol'
import type { Geometry } from 'ol/geom'
import type { ChannelMode, CrossSection } from './types'
import type {
  SampleCrossSectionRequest,
  SampleCrossSectionResponse,
} from '@renderer/lib/api/generated/schemas'

export interface ChannelSamplingDefaults {
  width: number
  mode: ChannelMode
  sampleInterval?: number
}

export type SampleCrossSectionFn = (
  input: SampleCrossSectionRequest
) => Promise<{ data: SampleCrossSectionResponse }>

export async function applyChannelSampling({
  feature,
  centerline,
  defaults,
  sampleCrossSection,
}: {
  feature: Feature<Geometry>
  centerline: number[][]
  defaults: ChannelSamplingDefaults
  sampleCrossSection: SampleCrossSectionFn
}): Promise<void> {
  const sampleInterval = defaults.sampleInterval ?? 1

  const [startResponse, endResponse] = await Promise.all([
    sampleCrossSection({
      centerline,
      which: 'start',
      width: defaults.width,
      sampleInterval,
    }),
    sampleCrossSection({
      centerline,
      which: 'end',
      width: defaults.width,
      sampleInterval,
    }),
  ])

  const startCrossSection: CrossSection = { points: startResponse.data.points }
  const endCrossSection: CrossSection = { points: endResponse.data.points }
  const startTerrain: CrossSection = { points: startResponse.data.terrainPoints }
  const endTerrain: CrossSection = { points: endResponse.data.terrainPoints }

  feature.set('mode', defaults.mode)
  feature.set('startCrossSection', startCrossSection)
  feature.set('endCrossSection', endCrossSection)
  feature.set('startTerrainCrossSection', startTerrain)
  feature.set('endTerrainCrossSection', endTerrain)
}
