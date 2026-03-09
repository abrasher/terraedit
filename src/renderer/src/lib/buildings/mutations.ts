import {
  clearBuildingHeightOverride,
  setBuildingGroupHeightOverride,
} from '@renderer/lib/buildings/api'
import {
  createBuilding,
  removeBuilding,
  setBuildingEnabled,
  setBuildingHeight,
  setLayerLock,
  updateBuildingGeometry,
} from '@renderer/lib/api/generated'
import type {
  BuildingFeature,
  BuildingMutationResponse,
  CreateBuildingInput,
  SetBuildingEnabledInput,
  SetBuildingHeightInput,
  UpdateBuildingGeometryInput,
} from '@renderer/lib/api/generated/schemas'
import { useBuildingsStore } from '@renderer/stores/buildings'

function extractApiErrorMessage(response: unknown, fallback: string): string {
  const message = (response as { data?: { error?: { message?: string } } })?.data?.error?.message
  return typeof message === 'string' && message.trim().length > 0 ? message : fallback
}

function toSummary(building: BuildingFeature) {
  return {
    buildingId: building.properties.buildingId,
    enabled: building.properties.enabled,
    heightM: building.properties.heightM,
    roofElevationM: building.properties.roofElevationM,
    heightOverridden: building.properties.heightOverridden,
    updatedAtMs: building.properties.updatedAtMs,
  }
}

function applyMutationResult(
  payload: BuildingMutationResponse,
  removedBuildingId?: string
): BuildingMutationResponse {
  const store = useBuildingsStore.getState()
  store.applySnapshot(payload.snapshot)

  if (payload.building) {
    store.upsertListItem(toSummary(payload.building))
    store.upsertQueriedFeature(payload.building)
    return payload
  }

  if (removedBuildingId) {
    store.removeListItem(removedBuildingId)
    store.removeQueriedFeature(removedBuildingId)
    if (store.selectedBuildingId === removedBuildingId) {
      store.setSelectedBuildingId(null)
    }
  }

  return payload
}

export async function mutateCreateBuilding(input: CreateBuildingInput): Promise<BuildingFeature> {
  const response = await createBuilding(input)
  if (response.status !== 200) {
    throw new Error(extractApiErrorMessage(response, 'Failed to create building'))
  }
  const payload = applyMutationResult(response.data)
  if (!payload.building) {
    throw new Error('Backend did not return created building')
  }
  return payload.building
}

export async function mutateUpdateBuildingGeometry(
  input: UpdateBuildingGeometryInput
): Promise<BuildingFeature | null> {
  const response = await updateBuildingGeometry(input)
  if (response.status !== 200) {
    throw new Error(extractApiErrorMessage(response, 'Failed to update building geometry'))
  }
  return applyMutationResult(response.data).building ?? null
}

export async function mutateRemoveBuilding(buildingId: string): Promise<void> {
  const response = await removeBuilding({ buildingId })
  if (response.status !== 200) {
    throw new Error(extractApiErrorMessage(response, 'Failed to remove building'))
  }
  applyMutationResult(response.data, buildingId)
}

export async function mutateSetBuildingEnabled(input: SetBuildingEnabledInput): Promise<void> {
  const response = await setBuildingEnabled(input)
  if (response.status !== 200) {
    throw new Error(extractApiErrorMessage(response, 'Failed to update building enabled state'))
  }
  applyMutationResult(response.data)
}

export async function mutateSetBuildingHeight(input: SetBuildingHeightInput): Promise<void> {
  const response = await setBuildingHeight(input)
  if (response.status !== 200) {
    throw new Error(extractApiErrorMessage(response, 'Failed to update building height'))
  }
  applyMutationResult(response.data)
}

export async function mutateClearBuildingHeightOverride(buildingId: string): Promise<void> {
  const response = await clearBuildingHeightOverride({ buildingId })
  if (response.status !== 200) {
    throw new Error(extractApiErrorMessage(response, 'Failed to clear building height override'))
  }
  applyMutationResult(response.data)
}

export async function mutateSetBuildingGroupHeightOverride(input: {
  groupId: string
  heightM?: number | null
}): Promise<void> {
  const response = await setBuildingGroupHeightOverride(input)
  if (response.status !== 200) {
    throw new Error(extractApiErrorMessage(response, 'Failed to update group height override'))
  }
  applyMutationResult(response.data)
}

export async function mutateSetBuildingsLayerLock(layerLocked: boolean): Promise<void> {
  const response = await setLayerLock({ layerLocked })
  if (response.status !== 200) {
    throw new Error(extractApiErrorMessage(response, 'Failed to set buildings layer lock'))
  }
  applyMutationResult(response.data)
}
