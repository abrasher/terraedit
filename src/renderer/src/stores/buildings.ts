import { create } from 'zustand'
import type {
  BuildingFeature,
  BuildingProperties,
  BuildingSummary,
  BuildingsSnapshot,
} from '@renderer/lib/api/generated/schemas'

export interface BuildingType {
  buildingId: string
  enabled: boolean
  heightM: number
  sourceHeightM: number | null
  heightOverridden: boolean
  baseGroundM: number
  roofElevationM: number
}

export interface BuildingImportGroupSummary {
  groupId: string
  sourceImportId?: string | null
  totalCount: number
  enabledCount: number
  buildingOverrideCount: number
  groupHeightOverrideM?: number | null
  updatedAtMs: number
}

export function toBuildingType(properties: BuildingProperties): BuildingType {
  return {
    buildingId: properties.buildingId,
    enabled: properties.enabled,
    heightM: properties.heightM,
    sourceHeightM: properties.sourceHeightM ?? null,
    heightOverridden: properties.heightOverridden,
    baseGroundM: properties.baseGroundM,
    roofElevationM: properties.roofElevationM,
  }
}

interface BuildingsStoreState {
  buildingsVersion: number
  defaultHeightM: number
  layerLocked: boolean
  totalCount: number
  selectedBuildingId: string | null
  listItems: BuildingSummary[]
  groupItems: BuildingImportGroupSummary[]
  queriedFeatures: BuildingFeature[]

  applySnapshot: (snapshot: BuildingsSnapshot) => void
  setLayerLocked: (locked: boolean) => void
  setSelectedBuildingId: (buildingId: string | null) => void
  setListItems: (items: BuildingSummary[]) => void
  setGroupItems: (items: BuildingImportGroupSummary[]) => void
  setQueriedFeatures: (items: BuildingFeature[]) => void
  upsertListItem: (item: BuildingSummary) => void
  removeListItem: (buildingId: string) => void
  upsertQueriedFeature: (feature: BuildingFeature) => void
  removeQueriedFeature: (buildingId: string) => void
  clear: () => void
}

const initialState = {
  buildingsVersion: 0,
  defaultHeightM: 5,
  layerLocked: false,
  totalCount: 0,
  selectedBuildingId: null,
  listItems: [] as BuildingSummary[],
  groupItems: [] as BuildingImportGroupSummary[],
  queriedFeatures: [] as BuildingFeature[],
}

export const useBuildingsStore = create<BuildingsStoreState>()((set) => ({
  ...initialState,

  applySnapshot: (snapshot) =>
    set({
      buildingsVersion: snapshot.buildingsVersion,
      defaultHeightM: snapshot.defaultHeightM,
      layerLocked: snapshot.layerLocked,
      totalCount: snapshot.totalCount,
    }),

  setLayerLocked: (locked) => set({ layerLocked: locked }),
  setSelectedBuildingId: (buildingId) => set({ selectedBuildingId: buildingId }),
  setListItems: (items) => set({ listItems: items }),
  setGroupItems: (items) => set({ groupItems: items }),
  setQueriedFeatures: (items) => set({ queriedFeatures: items }),
  upsertListItem: (item) =>
    set((state) => {
      const next = state.listItems.filter((existing) => existing.buildingId !== item.buildingId)
      next.push(item)
      next.sort((a, b) => b.updatedAtMs - a.updatedAtMs)
      return { listItems: next }
    }),
  removeListItem: (buildingId) =>
    set((state) => ({
      listItems: state.listItems.filter((item) => item.buildingId !== buildingId),
    })),
  upsertQueriedFeature: (feature) =>
    set((state) => {
      const buildingId = feature.properties.buildingId
      const next = state.queriedFeatures.filter((item) => item.properties.buildingId !== buildingId)
      next.push(feature)
      return { queriedFeatures: next }
    }),
  removeQueriedFeature: (buildingId) =>
    set((state) => ({
      queriedFeatures: state.queriedFeatures.filter(
        (item) => item.properties.buildingId !== buildingId
      ),
    })),
  clear: () => set({ ...initialState }),
}))
