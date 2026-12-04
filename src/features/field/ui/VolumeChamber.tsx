import { useEffect, useRef } from 'react';
import { Crosshair, Grid2X2 } from 'lucide-react';
import { HEIGHT, WIDTH } from '../../../shared/geometry';
import type { Point, VolumeConfig, VolumeLock } from '../../../shared/types';
import {
  GRID_NX, GRID_NY, GRID_NZ, LOCK_SLICES, MAIN_SLICE, nodeIndex,
  type SolvedVolume,
} from '../model/volume';
import type { VolumeTrace } from '../lib/simulate';

const axisColor: Record<'x' | 'y' | 'z', string> = { x: '#e08a72', y: '#8fc0ec', z: '#a6d68a' };
const sliceTint = ['#3a6f8f26', '#7a5f9626'];

interface Props {
  config: VolumeConfig;
  solved: SolvedVolume;
  traces: VolumeTrace[];
  activeSlice: number;
  grid: boolean;
  computing: boolean;
  switchGrid: () => void;
  pickNode: (i: number, j: number, k: number) => void;
}

function nodeScreen(i: number, j: number): Point {
  return { x: (i / GRID_NX) * WIDTH, y: (j / GRID_NY) * HEIGHT };
}

function drawArrow(ctx: CanvasRenderingContext2D, origin: Point, axis: 'x' | 'y' | 'z', value: number, locked: boolean, dimmed: boolean) {
  const length = 12 + 16 * Math.min(1.2, Math.abs(value));
  const dir = value >= 0 ? 1 : -1;
  const dx = axis === 'x' ? dir * length : axis === 'z' ? dir * length * 0.45 : 0;
  const dy = axis === 'y' ? dir * length : axis === 'z' ? dir * length * 0.32 : 0;
  ctx.save();
  ctx.globalAlpha = dimmed ? 0.32 : 1;
  ctx.strokeStyle = axisColor[axis];
  ctx.fillStyle = axisColor[axis];
  ctx.lineWidth = locked ? 2.4 : 1.3;
  ctx.setLineDash(locked ? [] : [4, 3]);
  ctx.beginPath(); ctx.moveTo(origin.x, origin.y); ctx.lineTo(origin.x + dx, origin.y + dy); ctx.stroke();
  ctx.setLineDash([]);
  const angle = Math.atan2(dy, dx);
  ctx.beginPath();
  ctx.moveTo(origin.x + dx, origin.y + dy);
  ctx.lineTo(origin.x + dx - 6 * Math.cos(angle - 0.42), origin.y + dy - 6 * Math.sin(angle - 0.42));
  ctx.lineTo(origin.x + dx - 6 * Math.cos(angle + 0.42), origin.y + dy - 6 * Math.sin(angle + 0.42));
  ctx.closePath(); ctx.fill();
  if (locked) {
    ctx.strokeStyle = '#fff0af';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(origin.x, origin.y, 4.2, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}

function drawVolume(ctx: CanvasRenderingContext2D, props: Props) {
  const { config, solved, traces, activeSlice, grid } = props;
  ctx.fillStyle = '#0c1f1a';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // 锁定切片带（半透明横带 + 边线），主平面高亮。
  LOCK_SLICES.forEach((k, order) => {
    const y0 = (k / GRID_NZ) * HEIGHT * 0.22 + 8;
    ctx.fillStyle = k === activeSlice ? '#8fd0b41f' : sliceTint[order];
    ctx.fillRect(0, y0, WIDTH, 26);
    ctx.strokeStyle = k === activeSlice ? '#9fe6c399' : '#6f8fa066';
    ctx.setLineDash([7, 6]);
    ctx.beginPath(); ctx.moveTo(0, y0 + 13); ctx.lineTo(WIDTH, y0 + 13); ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = '11px monospace';
    ctx.fillStyle = '#9fc7b8';
    ctx.fillText(`k=${k}${k === MAIN_SLICE ? ' 主平面' : ''}`, 10, y0 + 9);
  });

  if (grid) {
    ctx.strokeStyle = '#699a8b22';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i <= GRID_NX; i++) { const x = nodeScreen(i, 0).x; ctx.moveTo(x, 0); ctx.lineTo(x, HEIGHT); }
    for (let j = 0; j <= GRID_NY; j++) { const y = nodeScreen(0, j).y; ctx.moveTo(0, y); ctx.lineTo(WIDTH, y); }
    ctx.stroke();
  }

  // 节点矢量箭头：活动切片全亮，另一锁定切片淡化。
  const lockMap = new Map<string, VolumeLock>();
  for (const lock of config.locks) lockMap.set(`${lock.i},${lock.j},${lock.k}`, lock);
  for (const k of LOCK_SLICES) {
    const dimmed = k !== activeSlice;
    for (let i = 0; i < GRID_NX; i++) for (let j = 0; j < GRID_NY; j++) {
      const origin = nodeScreen(i, j);
      const n = nodeIndex(i, j, k);
      const lock = lockMap.get(`${i},${j},${k}`);
      if (lock) {
        drawArrow(ctx, origin, lock.axis, lock.value, true, dimmed);
      } else {
        (['x', 'y', 'z'] as const).forEach(axis => {
          drawArrow(ctx, { x: origin.x + (axis === 'y' ? 3 : 0), y: origin.y + (axis === 'x' ? 3 : 0) },
            axis, solved.nodes[axis][n], false, dimmed);
        });
      }
    }
  }

  // 非探针粒子：浅色实算路径。
  for (const trace of traces) {
    if (trace.isProbe) continue;
    ctx.strokeStyle = '#5f8f7d88';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    trace.trajectory.points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.stroke();
  }

  const probe = traces.find(t => t.isProbe);
  if (probe) {
    // 下投影（虚线）。
    ctx.strokeStyle = '#8fc0ec';
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    probe.projection.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.stroke();
    ctx.setLineDash([]);
    // 实算三维路径（亮色实线，带辉光）。
    ctx.strokeStyle = '#ffd27d';
    ctx.shadowColor = '#ffb84d';
    ctx.shadowBlur = 10;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    probe.trajectory.points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.stroke();
    ctx.shadowBlur = 0;
    // 首个偏离切片标记。
    if (probe.divergence) {
      const p = probe.divergence.point;
      ctx.strokeStyle = '#ff7d6b';
      ctx.fillStyle = '#ff7d6b';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, 9, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p.x - 12, p.y); ctx.lineTo(p.x + 12, p.y); ctx.moveTo(p.x, p.y - 12); ctx.lineTo(p.x, p.y + 12); ctx.stroke();
      ctx.font = '12px monospace';
      ctx.fillText(`首个偏离切片 k=${probe.divergence.slice}`, Math.min(WIDTH - 175, p.x + 12), Math.max(16, p.y - 12));
    }
  }

  ctx.font = '12px monospace';
  ctx.fillStyle = '#9fc7b8';
  ctx.fillText(`活动切片 k=${activeSlice} · 实线=实算路径 · 蓝虚线=主平面下投影 · 红标=首个偏离切片`, 12, HEIGHT - 12);
}

export function VolumeChamber(props: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (ctx) drawVolume(ctx, props);
  }, [props]);
  return <section aria-label="三维轨迹成像" className="chamber">
    <div className="plate-toolbar"><h2><Crosshair size={17} /> 三维场成像</h2>
      <div className="plate-tools"><button className="icon" aria-label="网格" title="切换坐标网格" aria-pressed={props.grid} onClick={props.switchGrid}><Grid2X2 size={15} /></button></div></div>
    <div className="plate">
      <canvas width={WIDTH} height={HEIGHT} ref={canvas} aria-label="三维云室粒子轨迹图" onClick={event => {
        const rect = event.currentTarget.getBoundingClientRect();
        const px = (event.clientX - rect.left) * WIDTH / rect.width;
        const py = (event.clientY - rect.top) * HEIGHT / rect.height;
        const i = Math.round(px / WIDTH * GRID_NX);
        const j = Math.round(py / HEIGHT * GRID_NY);
        if (i >= 0 && i < GRID_NX && j >= 0 && j < GRID_NY) props.pickNode(i, j, props.activeSlice);
      }} />
      <div className="plate-corner"><i className={props.computing ? 'spinning' : ''} />{props.computing ? '重新求解中…' : `三维无散度场 · 切片 k=${props.activeSlice}`}</div>
    </div>
    <div className="plate-meta">
      <span><i className="dot" style={{ background: axisColor.x }} />X 分量</span>
      <span><i className="dot" style={{ background: axisColor.y }} />Y 分量</span>
      <span><i className="dot" style={{ background: axisColor.z }} />Z 分量</span>
      <span><i className="dot" style={{ background: '#fff0af' }} />已锁定</span>
      <span className="mono stats">{props.config.locks.length} 个锁定箭头 · {tracesCount(props.traces)} 路径</span>
    </div>
  </section>;
}

function tracesCount(traces: VolumeTrace[]): number {
  return traces.length;
}
