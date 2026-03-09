import { fetcher } from '@renderer/lib/api/fetcher'
import type {
  ApiErrorResponse,
  BuildingMutationResponse,
  BuildingsSnapshot,
} from '@renderer/lib/api/generated/schemas'
import type { BuildingImportGroupSummary } from '@renderer/stores/buildings'

export interface BuildingsGroupsResponse {
  groups: BuildingImportGroupSummary[]
  snapshot: BuildingsSnapshot
  terrainVersion: string
}

interface ApiResponse<TData, TStatus extends number = 200> {
  data: TData
  status: TStatus
}

export async function listBuildingGroups(): Promise<
  ApiResponse<BuildingsGroupsResponse> | ApiResponse<ApiErrorResponse, 409 | 500>
> {
  return fetcher('/api/buildings/groups', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
}

export async function setBuildingGroupHeightOverride(input: {
  groupId: string
  heightM?: number | null
}): Promise<
  ApiResponse<BuildingMutationResponse> | ApiResponse<ApiErrorResponse, 400 | 409 | 500>
> {
  return fetcher('/api/buildings/set_group_height_override', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      groupId: input.groupId,
      heightM: input.heightM ?? null,
    }),
  })
}

export async function clearBuildingHeightOverride(input: {
  buildingId: string
}): Promise<
  ApiResponse<BuildingMutationResponse> | ApiResponse<ApiErrorResponse, 400 | 409 | 500>
> {
  return fetcher('/api/buildings/clear_height_override', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
}
