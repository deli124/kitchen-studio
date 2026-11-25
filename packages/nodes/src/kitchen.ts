// Kitchen Studio: the cabinet internals the quoting engine and the layout wizard need.
export { buildCabinetGeometry } from './cabinet/geometry'
export { type CabinetPresetId, cabinetPresetById } from './cabinet/presets'
export {
  addCabinetModuleSide,
  addCornerRun,
  addWallChildAbove,
  cabinetModulesForRun,
  runModuleBaseY,
  wallChildOf,
} from './cabinet/run-ops'
export {
  type CabinetCompartment,
  isCooktopCompartmentType,
  isFridgeCompartmentType,
  isHoodCompartmentType,
  stackForCabinet,
} from './cabinet/stack'
