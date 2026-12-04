export type Species = 'electron' | 'positron' | 'alpha';
export type SourceMode = Species | 'mixed';
export type FieldLayout = 'uniform' | 'split' | 'off' | 'volume';
export type Charge = 'negative' | 'positive' | 'unclear';
export type Axis3 = 'x' | 'y' | 'z';

export interface Point { x: number; y: number }
export interface SourceConfig { mode: SourceMode; count: number; energy: number; spread: number; seed: number }
export interface FieldConfig { layout: FieldLayout; strength: number; split: number; volume?: VolumeConfig }

/** 在深度切片 k 上对节点 (i,j) 的某个矢量分量加锁。 */
export interface VolumeLock { i: number; j: number; k: number; axis: Axis3; value: number }
/** 偏离主平面的三维探针粒子设置。 */
export interface ProbeConfig { depthOffset: number; outOfPlane: number }
export interface VolumeConfig {
  strength: number;
  /** 0..1，越大邻面通量越平滑。 */
  smoothing: number;
  /** 外框三个轴对的目标净通量，物理闭合要求三者之和为 0。 */
  frame: Record<Axis3, number>;
  locks: VolumeLock[];
  probe: ProbeConfig;
}

export interface DetectorConfig { threshold: number; resolution: number; exposure: number }
export interface Experiment { source: SourceConfig; field: FieldConfig; detector: DetectorConfig }
export interface Particle {
  id: number; species: Species; position: Point; angle: number; momentum: number; emitted: number
}
export interface TrackPoint extends Point { time: number; signal: number; z?: number }
export interface Trajectory { particle: Particle; points: TrackPoint[] }
export interface Hit extends TrackPoint { key: string; merged: number }
export interface Detection {
  id: string; points: Hit[]; charge: Charge; confidence: number; radius: number | null; merged: number
}
export interface Mark { id: string; hitKey: string; at: Point; time: number; text: string; configKey: string }
export interface Trial { version: 1; id: string; title: string; created: string; experiment: Experiment; time: number; marks: Mark[]; count: number }
