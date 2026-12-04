import type { Axis3, VolumeConfig, VolumeLock } from '../../../shared/types';

/**
 * 三维磁通场在交错（MAC）网格上构造：
 *  - 节点 (i,j,k) 上的箭头是用户可锁定的矢量分量；
 *  - 面元上的法向磁通是真正的未知量，单元六面通量之和被强制为 0（div B = 0），
 *    因此薄盒内部不会凭空出现源；这与"逐切片做二维平滑再拼接"有本质区别。
 */
export const GRID_NX = 9;
export const GRID_NY = 7;
export const GRID_NZ = 5;
/** 主平面（下投影所在切片）的深度索引。 */
export const MAIN_SLICE = 2;
/** 允许锁定箭头的两个不同深度切片。 */
export const LOCK_SLICES: readonly number[] = [1, 3];

export const AXES: Axis3[] = ['x', 'y', 'z'];
/** 每个方向的面元数量：x 方向法向面位于 i=0..nx，共 (nx+1)*ny*nz 个。 */
export const FACE_COUNTS: Record<Axis3, number> = {
  x: (GRID_NX + 1) * GRID_NY * GRID_NZ,
  y: GRID_NX * (GRID_NY + 1) * GRID_NZ,
  z: GRID_NX * GRID_NY * (GRID_NZ + 1),
};

export function faceIndex(axis: Axis3, i: number, j: number, k: number): number {
  if (axis === 'x') return (i * GRID_NY + j) * GRID_NZ + k;
  if (axis === 'y') return (i * (GRID_NY + 1) + j) * GRID_NZ + k;
  return (i * GRID_NY + j) * (GRID_NZ + 1) + k;
}

export interface FaceAddress { axis: Axis3; index: number }

/** 节点 (i,j,k) 的某个矢量分量对应的面元（箭头锁映射到相邻法向面）。 */
export function componentFaces(axis: Axis3, i: number, j: number, k: number): FaceAddress[] {
  const out: FaceAddress[] = [];
  if (axis === 'x') {
    out.push({ axis, index: faceIndex('x', i, j, k) });
    if (i < GRID_NX) out.push({ axis, index: faceIndex('x', i + 1, j, k) });
  } else if (axis === 'y') {
    out.push({ axis, index: faceIndex('y', i, j, k) });
    if (j < GRID_NY) out.push({ axis, index: faceIndex('y', i, j + 1, k) });
  } else {
    out.push({ axis, index: faceIndex('z', i, j, k) });
    if (k < GRID_NZ) out.push({ axis, index: faceIndex('z', i, j, k + 1) });
  }
  return out;
}

export function lockKey(lock: Pick<VolumeLock, 'i' | 'j' | 'k' | 'axis'>): string {
  return `${lock.axis}:${lock.i},${lock.j},${lock.k}`;
}

export function initialVolumeConfig(): VolumeConfig {
  return {
    strength: 0.72,
    smoothing: 0.6,
    frame: { x: 0, y: 0, z: 0 },
    locks: defaultLocks(),
    probe: { depthOffset: 0.9, outOfPlane: 18 },
  };
}

/** 一组默认即可通过闭合磁通核验的锁定箭头，分布在两个不同深度切片。 */
export function defaultLocks(): VolumeLock[] {
  return [
    { i: 2, j: 2, k: 1, axis: 'x', value: 0.9 },
    { i: 6, j: 4, k: 1, axis: 'y', value: -0.7 },
    { i: 4, j: 5, k: 1, axis: 'z', value: 0.55 },
    { i: 2, j: 3, k: 3, axis: 'y', value: 0.7 },
    { i: 6, j: 2, k: 3, axis: 'x', value: -0.85 },
    { i: 5, j: 4, k: 3, axis: 'z', value: -0.5 },
  ];
}

export interface FieldReport {
  /** 所有小盒中 |六面通量和| 的最大值，闭合磁通核验残差。 */
  divergence: number;
  /** 外框三对净通量相对目标的最大偏差。 */
  frameError: number;
  /** 锁定箭头分量相对目标的最大偏差（可行解应为 0）。 */
  lockError: number;
}

export interface SolvedVolume {
  /** 按轴分块的面元法向磁通。 */
  faces: Record<Axis3, Float64Array>;
  /** 由相邻面平均得到的节点矢量场，用于平滑、采样与箭头显示。 */
  nodes: Record<Axis3, Float64Array>;
  report: FieldReport;
}

const TOTAL_FACES = FACE_COUNTS.x + FACE_COUNTS.y + FACE_COUNTS.z;
const NODE_COUNT = (GRID_NX + 1) * (GRID_NY + 1) * (GRID_NZ + 1);

export function nodeIndex(i: number, j: number, k: number): number {
  return (i * (GRID_NY + 1) + j) * (GRID_NZ + 1) + k;
}

/** 由面元通量平均出节点分量（与 componentFaces 互为逆映射的平均版本）。 */
function buildNodes(faces: Record<Axis3, Float64Array>): Record<Axis3, Float64Array> {
  const nodes: Record<Axis3, Float64Array> = {
    x: new Float64Array(NODE_COUNT), y: new Float64Array(NODE_COUNT), z: new Float64Array(NODE_COUNT),
  };
  for (let i = 0; i <= GRID_NX; i++) for (let j = 0; j <= GRID_NY; j++) for (let k = 0; k <= GRID_NZ; k++) {
    const n = nodeIndex(i, j, k);
    // 面元在各轴的合法上界比节点少一格，边界节点把面元索引钳到最后一个面。
    const fxj = Math.min(j, GRID_NY - 1), fxk = Math.min(k, GRID_NZ - 1);
    const fyi = Math.min(i, GRID_NX - 1), fyk = Math.min(k, GRID_NZ - 1);
    const fzi = Math.min(i, GRID_NX - 1), fzj = Math.min(j, GRID_NY - 1);
    let sx = 0, cx = 0, sy = 0, cy = 0, sz = 0, cz = 0;
    sx += faces.x[faceIndex('x', i, fxj, fxk)]; cx++;
    if (i > 0) { sx += faces.x[faceIndex('x', i - 1, fxj, fxk)]; cx++; }
    sy += faces.y[faceIndex('y', fyi, j, fyk)]; cy++;
    if (j > 0) { sy += faces.y[faceIndex('y', fyi, j - 1, fyk)]; cy++; }
    sz += faces.z[faceIndex('z', fzi, fzj, k)]; cz++;
    if (k > 0) { sz += faces.z[faceIndex('z', fzi, fzj, k - 1)]; cz++; }
    nodes.x[n] = sx / cx; nodes.y[n] = sy / cy; nodes.z[n] = sz / cz;
  }
  return nodes;
}

interface WeightedRow { indices: number[]; weights: number[]; rhs: number; weight: number }

const HARD_WEIGHT = 1e4;    // 锁定与闭合约束的惩罚（重标定后仍比软约束强八个数量级）
const FRAME_WEIGHT = 1e2;    // 外框目标的惩罚，冲突时主动低于硬约束以便优先保锁定
const ANCHOR_WEIGHT = 0.6; // 轻度锚定到基准强度，避免无约束面随平滑漂移

function flatOffset(axis: Axis3): number {
  return axis === 'x' ? 0 : axis === 'y' ? FACE_COUNTS.x : FACE_COUNTS.x + FACE_COUNTS.y;
}

/** 构造带权最小二乘的全部设计行：平滑、锚定、锁定（硬）、散度闭合（硬）、外框（可松弛）。 */
function buildDesign(config: VolumeConfig, enforceFrame: boolean): WeightedRow[] {
  const rows: WeightedRow[] = [];
  const smooth = Math.min(0.95, Math.max(0, config.smoothing));
  const off = (axis: Axis3, idx: number) => flatOffset(axis) + idx;
  const neighbors: Record<Axis3, (i: number, j: number, k: number) => number[]> = {
    x: (i, j, k) => {
      const list = [faceIndex('x', i, j, k)];
      if (i > 0) list.push(faceIndex('x', i - 1, j, k));
      if (i < GRID_NX) list.push(faceIndex('x', i + 1, j, k));
      if (j > 0) list.push(faceIndex('x', i, j - 1, k));
      if (j < GRID_NY - 1) list.push(faceIndex('x', i, j + 1, k));
      if (k > 0) list.push(faceIndex('x', i, j, k - 1));
      if (k < GRID_NZ - 1) list.push(faceIndex('x', i, j, k + 1));
      return list;
    },
    y: (i, j, k) => {
      const list = [faceIndex('y', i, j, k)];
      if (i > 0) list.push(faceIndex('y', i - 1, j, k));
      if (i < GRID_NX - 1) list.push(faceIndex('y', i + 1, j, k));
      if (j > 0) list.push(faceIndex('y', i, j - 1, k));
      if (j < GRID_NY) list.push(faceIndex('y', i, j + 1, k));
      if (k > 0) list.push(faceIndex('y', i, j, k - 1));
      if (k < GRID_NZ - 1) list.push(faceIndex('y', i, j, k + 1));
      return list;
    },
    z: (i, j, k) => {
      const list = [faceIndex('z', i, j, k)];
      if (i > 0) list.push(faceIndex('z', i - 1, j, k));
      if (i < GRID_NX - 1) list.push(faceIndex('z', i + 1, j, k));
      if (j > 0) list.push(faceIndex('z', i, j - 1, k));
      if (j < GRID_NY - 1) list.push(faceIndex('z', i, j + 1, k));
      if (k > 0) list.push(faceIndex('z', i, j, k - 1));
      if (k < GRID_NZ) list.push(faceIndex('z', i, j, k + 1));
      return list;
    },
  };

  // 1) 平滑行：每个面元与其邻面平均之差，权重随平滑度可调。
  for (const axis of AXES) {
    const bounds = axis === 'x' ? [GRID_NX + 1, GRID_NY, GRID_NZ]
      : axis === 'y' ? [GRID_NX, GRID_NY + 1, GRID_NZ] : [GRID_NX, GRID_NY, GRID_NZ + 1];
    for (let i = 0; i < bounds[0]; i++) for (let j = 0; j < bounds[1]; j++) for (let k = 0; k < bounds[2]; k++) {
      const local = neighbors[axis](i, j, k);
      const indices = local.map(idx => off(axis, idx));
      const weights = local.map((_, n) => n === 0 ? 1 - 1 / local.length : -1 / local.length);
      rows.push({ indices, weights, rhs: 0, weight: smooth });
    }
  }
  // 2) 锚定行：把各面轻度拉向基准强度，保证唯一且有界。
  for (const axis of AXES) for (let idx = 0; idx < FACE_COUNTS[axis]; idx++) {
    rows.push({ indices: [off(axis, idx)], weights: [1], rhs: config.strength, weight: ANCHOR_WEIGHT });
  }
  // 3) 锁定行（硬约束）：分量涉及的每个面元磁通都精确等于锁定值。
  for (const lock of config.locks) {
    for (const address of componentFaces(lock.axis, lock.i, lock.j, lock.k)) {
      rows.push({ indices: [off(address.axis, address.index)], weights: [1], rhs: lock.value, weight: HARD_WEIGHT });
    }
  }
  // 4) 散度闭合行（硬约束）：每单元六面通量和 = 0，薄盒内无源。
  for (let i = 0; i < GRID_NX; i++) for (let j = 0; j < GRID_NY; j++) for (let k = 0; k < GRID_NZ; k++) {
    rows.push({
      indices: [
        off('x', faceIndex('x', i + 1, j, k)), off('x', faceIndex('x', i, j, k)),
        off('y', faceIndex('y', i, j + 1, k)), off('y', faceIndex('y', i, j, k)),
        off('z', faceIndex('z', i, j, k + 1)), off('z', faceIndex('z', i, j, k)),
      ],
      weights: [1, -1, 1, -1, 1, -1], rhs: 0, weight: HARD_WEIGHT,
    });
  }
  // 5) 外框净通量行（仅在可行时强制；冲突时以较低权重软处理，保住锁定与闭合）。
  if (enforceFrame) {
    for (const axis of AXES) {
      const indices: number[] = [];
      const weights: number[] = [];
      if (axis === 'x') for (let j = 0; j < GRID_NY; j++) for (let k = 0; k < GRID_NZ; k++) {
        indices.push(off('x', faceIndex('x', GRID_NX, j, k)), off('x', faceIndex('x', 0, j, k)));
        weights.push(1, -1);
      }
      else if (axis === 'y') for (let i = 0; i < GRID_NX; i++) for (let k = 0; k < GRID_NZ; k++) {
        indices.push(off('y', faceIndex('y', i, GRID_NY, k)), off('y', faceIndex('y', i, 0, k)));
        weights.push(1, -1);
      }
      else for (let i = 0; i < GRID_NX; i++) for (let j = 0; j < GRID_NY; j++) {
        indices.push(off('z', faceIndex('z', i, j, GRID_NZ)), off('z', faceIndex('z', i, j, 0)));
        weights.push(1, -1);
      }
      rows.push({ indices, weights, rhs: config.frame[axis], weight: FRAME_WEIGHT });
    }
  }
  return rows;
}

/** 解正定的正规方程 A x = b（A 已加相对岭项），Cholesky + 前代/回代，主元按对角尺度保护。 */
function solveNormal(matrix: Float64Array, rhs: Float64Array, n: number): Float64Array {
  const lower = new Float64Array(n * n);
  // 主元下限取各对角元量级的极小分数，避免绝对值阈值在病态矩阵上失效。
  let diagScale = 1e-12;
  for (let i = 0; i < n; i++) diagScale = Math.max(diagScale, Math.abs(matrix[i * n + i]));
  const pivotFloor = Math.max(1e-12, diagScale * 1e-12);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = matrix[i * n + j];
      for (let k = 0; k < j; k++) sum -= lower[i * n + k] * lower[j * n + k];
      if (i === j) lower[i * n + j] = Math.sqrt(Math.max(sum, pivotFloor));
      else lower[i * n + j] = sum / lower[j * n + j];
    }
  }
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = rhs[i];
    for (let k = 0; k < i; k++) sum -= lower[i * n + k] * y[k];
    y[i] = sum / lower[i * n + i];
  }
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let sum = y[i];
    for (let k = i + 1; k < n; k++) sum -= lower[k * n + i] * x[k];
    x[i] = sum / lower[i * n + i];
  }
  return x;
}

/**
 * 在通量空间直接求带权最小二乘：锁定与每盒闭合为硬约束，外框仅在可行时强制，
 * 平滑度通过邻面差分惩罚控制。解天然满足六面通量平衡，盒内不会凭空出现源。
 */
export function solveVolume(config: VolumeConfig, enforceFrame: boolean): SolvedVolume {
  const n = TOTAL_FACES;
  const rows = buildDesign(config, enforceFrame);
  const normal = new Float64Array(n * n);
  const normalRhs = new Float64Array(n);
  for (const row of rows) {
    const w2 = row.weight * row.weight;
    for (let a = 0; a < row.indices.length; a++) {
      const ia = row.indices[a];
      normalRhs[ia] += w2 * row.weights[a] * row.rhs;
      for (let b = 0; b < row.indices.length; b++) {
        normal[ia * n + row.indices[b]] += w2 * row.weights[a] * row.weights[b];
      }
    }
  }
  // 相对岭项保证正规方程严格正定，量级按各列对角尺度自适应（远小于软约束贡献）。
  let diagScale = 1;
  for (let i = 0; i < n; i++) diagScale = Math.max(diagScale, Math.abs(normal[i * n + i]));
  const ridge = diagScale * 1e-10;
  for (let i = 0; i < n; i++) normal[i * n + i] += ridge;
  const flat = solveNormal(normal, normalRhs, n);

  const faces: Record<Axis3, Float64Array> = {
    x: flat.slice(0, FACE_COUNTS.x),
    y: flat.slice(FACE_COUNTS.x, FACE_COUNTS.x + FACE_COUNTS.y),
    z: flat.slice(FACE_COUNTS.x + FACE_COUNTS.y),
  };
  const nodes = buildNodes(faces);
  const locked = new Map(config.locks.map(lock => [lockKey(lock), lock]));
  return { faces, nodes, report: measureReport(faces, config, enforceFrame, locked) };
}

export function measureReport(
  faces: Record<Axis3, Float64Array>, config: VolumeConfig, enforceFrame: boolean,
  locked?: Map<string, VolumeLock>,
): FieldReport {
  let divergence = 0;
  for (let i = 0; i < GRID_NX; i++) for (let j = 0; j < GRID_NY; j++) for (let k = 0; k < GRID_NZ; k++) {
    const div = Math.abs(faces.x[faceIndex('x', i + 1, j, k)] - faces.x[faceIndex('x', i, j, k)]
      + faces.y[faceIndex('y', i, j + 1, k)] - faces.y[faceIndex('y', i, j, k)]
      + faces.z[faceIndex('z', i, j, k + 1)] - faces.z[faceIndex('z', i, j, k)]);
    if (div > divergence) divergence = div;
  }
  let frameError = 0;
  if (enforceFrame) {
    for (const axis of AXES) {
      let low = 0, high = 0;
      if (axis === 'x') for (let j = 0; j < GRID_NY; j++) for (let k = 0; k < GRID_NZ; k++) {
        low += faces.x[faceIndex('x', 0, j, k)]; high += faces.x[faceIndex('x', GRID_NX, j, k)];
      }
      else if (axis === 'y') for (let i = 0; i < GRID_NX; i++) for (let k = 0; k < GRID_NZ; k++) {
        low += faces.y[faceIndex('y', i, 0, k)]; high += faces.y[faceIndex('y', i, GRID_NY, k)];
      }
      else for (let i = 0; i < GRID_NX; i++) for (let j = 0; j < GRID_NY; j++) {
        low += faces.z[faceIndex('z', i, j, 0)]; high += faces.z[faceIndex('z', i, j, GRID_NZ)];
      }
      frameError = Math.max(frameError, Math.abs((high - low) - config.frame[axis]));
    }
  }
  const lockMap = locked ?? new Map(config.locks.map(lock => [lockKey(lock), lock]));
  let lockError = 0;
  for (const lock of lockMap.values()) {
    for (const address of componentFaces(lock.axis, lock.i, lock.j, lock.k)) {
      lockError = Math.max(lockError, Math.abs(faces[address.axis][address.index] - lock.value));
    }
  }
  return { divergence, frameError, lockError };
}

export interface FaceFluxSummary {
  /** 外框六个面各自的外向总通量。 */
  faces: Record<Axis3, { low: number; high: number }>;
  /** 每个轴的净外框通量（high - low）。 */
  net: Record<Axis3, number>;
  /** 三轴净值之和，物理上必须为 0 才能闭合。 */
  total: number;
}

export function summarizeFrame(faces: Record<Axis3, Float64Array>): FaceFluxSummary {
  const result = { faces: { x: { low: 0, high: 0 }, y: { low: 0, high: 0 }, z: { low: 0, high: 0 } }, net: { x: 0, y: 0, z: 0 }, total: 0 } as FaceFluxSummary;
  for (const axis of AXES) {
    let low = 0, high = 0;
    if (axis === 'x') for (let j = 0; j < GRID_NY; j++) for (let k = 0; k < GRID_NZ; k++) {
      low += faces.x[faceIndex('x', 0, j, k)]; high += faces.x[faceIndex('x', GRID_NX, j, k)];
    }
    else if (axis === 'y') for (let i = 0; i < GRID_NX; i++) for (let k = 0; k < GRID_NZ; k++) {
      low += faces.y[faceIndex('y', i, 0, k)]; high += faces.y[faceIndex('y', i, GRID_NY, k)];
    }
    else for (let i = 0; i < GRID_NX; i++) for (let j = 0; j < GRID_NY; j++) {
      low += faces.z[faceIndex('z', i, j, 0)]; high += faces.z[faceIndex('z', i, j, GRID_NZ)];
    }
    result.faces[axis] = { low, high };
    result.net[axis] = high - low;
    result.total += high - low;
  }
  return result;
}

/* ----------------------------- 可行性诊断 ----------------------------- */

export interface ConstraintRow {
  /** 该约束涉及的面元（全局扁平移位后的索引）。 */
  indices: number[];
  weights: number[];
  rhs: number;
  kind: 'divergence' | 'lock' | 'frame';
  label: string;
}

export interface ConflictItem { kind: 'lock' | 'frame'; label: string; residual: number }

export interface FeasibilityDiagnosis {
  feasible: boolean;
  residual: number;
  conflicts: ConflictItem[];
  /** 外框三轴净值之和是否为 0（高斯闭合条件）。 */
  frameBalance: number;
  rowCount: number;
  variableCount: number;
}

function buildConstraintRows(config: VolumeConfig): ConstraintRow[] {
  const rows: ConstraintRow[] = [];
  // 单元散度：Bx(i+1)-Bx(i)+By(j+1)-By(j)+Bz(k+1)-Bz(k) = 0
  for (let i = 0; i < GRID_NX; i++) for (let j = 0; j < GRID_NY; j++) for (let k = 0; k < GRID_NZ; k++) {
    rows.push({
      kind: 'divergence', label: `盒(${i},${j},${k}) 闭合`,
      indices: [
        flatOffset('x') + faceIndex('x', i + 1, j, k), flatOffset('x') + faceIndex('x', i, j, k),
        flatOffset('y') + faceIndex('y', i, j + 1, k), flatOffset('y') + faceIndex('y', i, j, k),
        flatOffset('z') + faceIndex('z', i, j, k + 1), flatOffset('z') + faceIndex('z', i, j, k),
      ],
      weights: [1, -1, 1, -1, 1, -1], rhs: 0,
    });
  }
  // 锁定箭头：分量涉及的每个面元磁通都等于锁定值（逐面等式）。
  for (const lock of config.locks) {
    const label = `锁定 ${lock.axis.toUpperCase()}(${lock.i},${lock.j},${lock.k})=${lock.value.toFixed(2)}`;
    for (const address of componentFaces(lock.axis, lock.i, lock.j, lock.k)) {
      rows.push({
        kind: 'lock', label,
        indices: [flatOffset(address.axis) + address.index],
        weights: [1], rhs: lock.value,
      });
    }
  }
  // 外框净通量：每轴 high 面之和 - low 面之和 = 目标净值。
  for (const axis of AXES) {
    const indices: number[] = [];
    const weights: number[] = [];
    if (axis === 'x') for (let j = 0; j < GRID_NY; j++) for (let k = 0; k < GRID_NZ; k++) {
      indices.push(flatOffset('x') + faceIndex('x', GRID_NX, j, k), flatOffset('x') + faceIndex('x', 0, j, k));
      weights.push(1, -1);
    }
    else if (axis === 'y') for (let i = 0; i < GRID_NX; i++) for (let k = 0; k < GRID_NZ; k++) {
      indices.push(flatOffset('y') + faceIndex('y', i, GRID_NY, k), flatOffset('y') + faceIndex('y', i, 0, k));
      weights.push(1, -1);
    }
    else for (let i = 0; i < GRID_NX; i++) for (let j = 0; j < GRID_NY; j++) {
      indices.push(flatOffset('z') + faceIndex('z', i, j, GRID_NZ), flatOffset('z') + faceIndex('z', i, j, 0));
      weights.push(1, -1);
    }
    rows.push({ kind: 'frame', label: `外框 ${axis.toUpperCase()} 净通量=${config.frame[axis].toFixed(2)}`, indices, weights, rhs: config.frame[axis] });
  }
  return rows;
}

/** 带部分主元的高斯消元解 A y = b（方阵），配合岭回归正则保证数值稳定。 */
function gaussianSolve(matrix: Float64Array, size: number, rhs: Float64Array, ridge: number): Float64Array {
  const a = new Float64Array(matrix);
  const b = Float64Array.from(rhs);
  for (let col = 0; col < size; col++) {
    a[col * size + col] += ridge;
    let pivot = col;
    for (let r = col + 1; r < size; r++) if (Math.abs(a[r * size + col]) > Math.abs(a[pivot * size + col])) pivot = r;
    if (Math.abs(a[pivot * size + col]) < 1e-12) continue;
    if (pivot !== col) {
      for (let c = 0; c < size; c++) {
        const tmp = a[col * size + c]; a[col * size + c] = a[pivot * size + c]; a[pivot * size + c] = tmp;
      }
      const tb = b[col]; b[col] = b[pivot]; b[pivot] = tb;
    }
    const piv = a[col * size + col];
    for (let r = 0; r < size; r++) {
      if (r === col) continue;
      const factor = a[r * size + col] / piv;
      if (factor === 0) continue;
      a[r * size + col] = 0;
      for (let c = col + 1; c < size; c++) a[r * size + c] -= factor * a[col * size + c];
      b[r] -= factor * b[col];
    }
  }
  const y = new Float64Array(size);
  for (let i = 0; i < size; i++) y[i] = Math.abs(a[i * size + i]) < 1e-12 ? 0 : b[i] / a[i * size + i];
  return y;
}

/**
 * 等式一致性诊断：求约束系统 C f = d 的最小二乘解，再逐行看残差。
 * 若所有锁定+外框+闭合约束无法同时成立，残差最大的行就是相互冲突的锁定箭头 / 外框通量。
 * 通过 CᵀC（规模 = 面元数，约千级）求解，避免构造上万的稠密矩阵。
 */
export function diagnoseFeasibility(config: VolumeConfig): FeasibilityDiagnosis {
  const rows = buildConstraintRows(config);
  const n = TOTAL_FACES;
  const normal = new Float64Array(n * n);
  const normalRhs = new Float64Array(n);
  for (const row of rows) {
    for (let a = 0; a < row.indices.length; a++) {
      const ia = row.indices[a], wa = row.weights[a];
      normalRhs[ia] += wa * row.rhs;
      for (let b = 0; b < row.indices.length; b++) {
        normal[ia * n + row.indices[b]] += wa * row.weights[b];
      }
    }
  }
  const y = gaussianSolve(normal, n, normalRhs, 1e-9);
  const residuals = rows.map(row => {
    let got = 0;
    for (let a = 0; a < row.indices.length; a++) got += row.weights[a] * y[row.indices[a]];
    return Math.abs(got - row.rhs);
  });
  const scale = rows.map(row => Math.max(1, Math.abs(row.rhs), row.weights.reduce((s, w) => s + Math.abs(w), 0) * 0.5));
  const scaled = residuals.map((r, i) => r / scale[i]);
  const maxScaled = Math.max(0, ...scaled);
  const threshold = 1e-4;
  const feasible = maxScaled < threshold;
  const conflicts: ConflictItem[] = [];
  if (!feasible) {
    const order = scaled.map((value, index) => ({ value, index })).filter(item => rows[item.index].kind !== 'divergence')
      .sort((a, b) => b.value - a.value);
    const top = order[0]?.value ?? 0;
    for (const item of order) {
      if (item.value < Math.max(threshold, top * 0.25)) break;
      const row = rows[item.index];
      conflicts.push({ kind: row.kind === 'frame' ? 'frame' : 'lock', label: row.label, residual: residuals[item.index] });
    }
  }
  const frameBalance = config.frame.x + config.frame.y + config.frame.z;
  return { feasible, residual: maxScaled, conflicts, frameBalance, rowCount: rows.length, variableCount: n };
}

/* ------------------------------- 采样 ------------------------------- */

export interface Sample3 { x: number; y: number; z: number }

/** 把云室平面坐标 + 深度（网格单位）映射到网格分数坐标，再三线性插值节点场。 */
export function sampleField(solved: SolvedVolume, px: number, py: number, depth: number): Sample3 {
  const gx = px / 1000 * GRID_NX;
  const gy = py / 660 * GRID_NY;
  const gz = depth;
  const i0 = Math.max(0, Math.min(GRID_NX - 1, Math.floor(gx)));
  const j0 = Math.max(0, Math.min(GRID_NY - 1, Math.floor(gy)));
  const k0 = Math.max(0, Math.min(GRID_NZ - 1, Math.floor(gz)));
  // 边缘处把“+1 邻居”钳回最后一个节点；对应方向的插值权重此时已趋于 0。
  const i1 = Math.min(GRID_NX, i0 + 1);
  const j1 = Math.min(GRID_NY, j0 + 1);
  const k1 = Math.min(GRID_NZ, k0 + 1);
  const tx = Math.max(0, Math.min(1, gx - i0));
  const ty = Math.max(0, Math.min(1, gy - j0));
  const tz = Math.max(0, Math.min(1, gz - k0));
  const out: Sample3 = { x: 0, y: 0, z: 0 };
  for (const axis of AXES) {
    let acc = 0;
    for (let di = 0; di <= 1; di++) for (let dj = 0; dj <= 1; dj++) for (let dk = 0; dk <= 1; dk++) {
      const w = (di ? tx : 1 - tx) * (dj ? ty : 1 - ty) * (dk ? tz : 1 - tz);
      const ii = di ? i1 : i0, jj = dj ? j1 : j0, kk = dk ? k1 : k0;
      acc += w * solved.nodes[axis][nodeIndex(ii, jj, kk)];
    }
    out[axis] = acc;
  }
  return out;
}
