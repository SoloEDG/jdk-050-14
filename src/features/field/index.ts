export { FieldPanel } from './ui/FieldPanel';
export { VolumeChamber } from './ui/VolumeChamber';
export { VolumePanel } from './ui/VolumePanel';
export { initialField, fieldAt } from './model/field';
export { simulate, simulateVolume } from './lib/simulate';
export type { VolumeSimulation, VolumeTrace, DivergenceMark } from './lib/simulate';
export {
  GRID_NX, GRID_NY, GRID_NZ, MAIN_SLICE, LOCK_SLICES, AXES, FACE_COUNTS,
  faceIndex, nodeIndex, componentFaces, lockKey, initialVolumeConfig, defaultLocks,
  solveVolume, summarizeFrame, diagnoseFeasibility, sampleField,
} from './model/volume';
export type {
  SolvedVolume, FieldReport, FaceFluxSummary, FeasibilityDiagnosis,
  ConflictItem, ConstraintRow, Sample3,
} from './model/volume';
