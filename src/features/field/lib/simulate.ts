import { HEIGHT, WIDTH } from '../../../shared/geometry';
import type { FieldConfig, Particle, Species, Trajectory, TrackPoint } from '../../../shared/types';
import { fieldAt } from '../model/field';
import { GRID_NX, GRID_NZ, MAIN_SLICE, sampleField, type SolvedVolume } from '../model/volume';

const STEP = 1 / 48;
const profile: Record<Species, { charge: number; signal: number; drag: number }> = {
  electron: { charge: -1, signal: 0.73, drag: 0.042 },
  positron: { charge: 1, signal: 0.67, drag: 0.04 },
  alpha: { charge: 2, signal: 0.93, drag: 0.14 },
};

function trace(particle: Particle, field: FieldConfig): Trajectory {
  const { charge, signal, drag } = profile[particle.species];
  let { x, y } = particle.position;
  let { angle, momentum } = particle;
  const points: TrackPoint[] = [];
  for (let sample = 0; sample < 235; sample++) {
    if (x < 16 || x > WIDTH - 16 || y < 16 || y > HEIGHT - 16 || momentum < 0.20) break;
    points.push({ x, y, time: particle.emitted + sample * STEP, signal: Math.min(1, signal + sample * 0.0008) });
    const speed = 155 + 31 * Math.sqrt(momentum);
    const turn = -charge * fieldAt(x, field) * 1.79 / momentum;
    const heading = angle + turn * STEP / 2;
    x += Math.cos(heading) * speed * STEP;
    y += Math.sin(heading) * speed * STEP;
    angle += turn * STEP;
    momentum -= drag * STEP;
  }
  return { particle, points };
}

export function simulate(particles: Particle[], field: FieldConfig): Trajectory[] {
  return particles.map(particle => trace(particle, field));
}

export interface DivergenceMark { slice: number; point: TrackPoint }

export interface VolumeTrace {
  trajectory: Trajectory;
  /** 主平面（z = MAIN_SLICE）上的下投影，与实算路径逐点对应。 */
  projection: TrackPoint[];
  /** 实算路径首次离开起始深度带、进入的第一个切片。 */
  divergence: DivergenceMark | null;
  isProbe: boolean;
}

/** 一个深度网格单位对应的平面像素，保证三轴速度量纲一致。 */
const CELL_PX = WIDTH / GRID_NX;

function rotate(v: number[], bx: number, by: number, bz: number, angle: number): number[] {
  const norm = Math.hypot(bx, by, bz);
  if (norm < 1e-12 || angle === 0) return v;
  // 罗德里格斯公式：v' = v cosθ + (u×v) sinθ + u(u·v)(1-cosθ)
  const ux = bx / norm, uy = by / norm, uz = bz / norm;
  const c = Math.cos(angle), s = Math.sin(angle), d = 1 - c;
  const [vx, vy, vz] = v;
  const dot = ux * vx + uy * vy + uz * vz;
  return [
    vx * c + (uy * vz - uz * vy) * s + ux * dot * d,
    vy * c + (uz * vx - ux * vz) * s + uy * dot * d,
    vz * c + (ux * vy - uy * vx) * s + uz * dot * d,
  ];
}

function trace3D(particle: Particle, field: FieldConfig, solved: SolvedVolume, isProbe: boolean): VolumeTrace {
  const { charge, signal, drag } = profile[particle.species];
  const probe = field.volume?.probe;
  let x = particle.position.x;
  let y = particle.position.y;
  let zGrid = MAIN_SLICE + (isProbe ? probe?.depthOffset ?? 0 : 0);
  let momentum = particle.momentum;
  let angle = particle.angle;
  const elevation = isProbe ? (probe?.outOfPlane ?? 0) * Math.PI / 180 : 0;
  const startBand = Math.max(0, Math.min(GRID_NZ - 1, Math.floor(zGrid)));
  let speed = 155 + 31 * Math.sqrt(momentum);
  let v: number[] = [
    speed * Math.cos(elevation) * Math.cos(angle),
    speed * Math.cos(elevation) * Math.sin(angle),
    speed * Math.sin(elevation),
  ];
  const points: TrackPoint[] = [];
  let divergence: DivergenceMark | null = null;
  for (let sample = 0; sample < 235; sample++) {
    if (x < 16 || x > WIDTH - 16 || y < 16 || y > HEIGHT - 16 || zGrid < 0 || zGrid > GRID_NZ || momentum < 0.2) break;
    const point: TrackPoint = { x, y, z: zGrid, time: particle.emitted + sample * STEP, signal: Math.min(1, signal + sample * 0.0008) };
    points.push(point);
    const band = Math.max(0, Math.min(GRID_NZ - 1, Math.floor(zGrid)));
    if (!divergence && band !== startBand) divergence = { slice: band, point };
    const kappa = charge * 1.79 / momentum;
    const b0 = sampleField(solved, x, y, zGrid);
    v = rotate(v, b0.x, b0.y, b0.z, kappa * Math.hypot(b0.x, b0.y, b0.z) * STEP / 2);
    x += v[0] * STEP;
    y += v[1] * STEP;
    zGrid += (v[2] * STEP) / CELL_PX;
    const b1 = sampleField(solved, x, y, zGrid);
    v = rotate(v, b1.x, b1.y, b1.z, kappa * Math.hypot(b1.x, b1.y, b1.z) * STEP / 2);
    momentum -= drag * STEP;
    speed = 155 + 31 * Math.sqrt(momentum);
    const vNorm = Math.hypot(v[0], v[1], v[2]) || 1;
    v = v.map(component => component / vNorm * speed);
    angle = Math.atan2(v[1], v[0]);
  }
  const projection = points.map(point => ({ ...point, z: MAIN_SLICE }));
  return { trajectory: { particle, points }, projection, divergence, isProbe };
}

export interface VolumeSimulation { traces: VolumeTrace[]; trajectories: Trajectory[] }

export function simulateVolume(particles: Particle[], field: FieldConfig, solved: SolvedVolume): VolumeSimulation {
  const traces = particles.map((particle, index) => trace3D(particle, field, solved, index === 0));
  return { traces, trajectories: traces.map(trace => trace.trajectory) };
}
