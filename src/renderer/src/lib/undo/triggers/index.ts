/**
 * Trigger exports for the undo/redo system.
 */

export { setupGeometryTrigger, createGeometryTriggerHandler } from './geometryTrigger'

export {
  createFeature,
  deleteFeature,
  createFeatureTrigger,
  deleteFeatureFromRegistry,
  type CreateFeatureOptions,
  type DeleteFeatureOptions,
} from './featureTrigger'

export {
  reorderLayers,
  renameLayer,
  toggleLayerEnabled,
  createLayerTrigger,
  reorderLayersFromRegistry,
  renameLayerFromRegistry,
  toggleLayerEnabledFromRegistry,
} from './layerTrigger'

export {
  setPropertyWithUndo,
  setPropertiesWithUndo,
  setPropertyFromRegistry,
  setPropertiesFromRegistry,
  setChannelCrossSection,
  setChannelMode,
  type SetPropertyOptions,
  type SetPropertiesOptions,
} from './propertyTrigger'
