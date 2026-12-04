import { AlertTriangle, Box, CheckCircle2, RotateCcw } from 'lucide-react';
import type { Axis3, VolumeConfig } from '../../../shared/types';
import {
  AXES, FACE_COUNTS, LOCK_SLICES, MAIN_SLICE,
  type FaceFluxSummary, type FeasibilityDiagnosis, type FieldReport,
} from '../model/volume';

interface Props {
  value: VolumeConfig;
  activeSlice: number;
  feasibility: FeasibilityDiagnosis;
  summary: FaceFluxSummary;
  report: FieldReport;
  change: (value: VolumeConfig) => void;
  selectSlice: (slice: number) => void;
  reset: () => void;
}

const axisName: Record<Axis3, string> = { x: 'X（左右面）', y: 'Y（上下面）', z: 'Z（深浅面）' };
const axisColor: Record<Axis3, string> = { x: '#c9745f', y: '#6f9cc9', z: '#7fae63' };

export function VolumePanel({ value, activeSlice, feasibility, summary, report, change, selectSlice, reset }: Props) {
  const balanced = Math.abs(feasibility.frameBalance) < 1e-6;
  return <div className="volume-editor">
    <div className="vol-slices">
      {LOCK_SLICES.map(slice => <button key={slice} className="vol-slice" aria-pressed={activeSlice === slice}
        onClick={() => selectSlice(slice)}>深度切片 k={slice}{slice === MAIN_SLICE ? '（主平面）' : ''}</button>)}
    </div>
    <p className="vol-hint">在成像区点击网格节点可循环锁定 X / Y / Z 分量；两个深度切片上的锁定箭头始终为硬约束。</p>

    <div className={`feas-banner ${feasibility.feasible ? 'ok' : 'bad'}`} role="status">
      {feasibility.feasible ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
      <span>{feasibility.feasible
        ? `闭合磁通核验通过（${feasibility.rowCount} 条约束 / ${feasibility.variableCount} 个面元变量，残差 ${feasibility.residual.toExponential(1)}）`
        : '锁定箭头与外框通量无法同时成立，已保留全部锁定、仅松外框目标'}</span>
    </div>
    {!balanced && <p className="vol-warn">三对净通量之和 = {summary.total.toFixed(2)} ≠ 0，违反高斯闭合条件（无源场必须为 0）。</p>}

    {!feasibility.feasible && feasibility.conflicts.length > 0 && <ul className="conflict-list">
      {feasibility.conflicts.map((item, i) => <li key={i} className={item.kind}>
        <i className="dot" style={{ background: item.kind === 'frame' ? '#c98a4b' : '#bd7199' }} />
        <span>{item.label}</span><b className="mono">残差 {item.residual.toFixed(3)}</b>
      </li>)}
    </ul>}

    <h3 className="vol-sub"><Box size={13} /> 外框净通量（可调）</h3>
    {AXES.map(axis => <label className="range-label" key={axis}>
      <span><i className="axis-tag" style={{ background: axisColor[axis] }} />{axisName[axis]}
        <output>{value.frame[axis].toFixed(2)}</output></span>
      <input type="range" min={-FACE_COUNTS[axis] * 0.6} max={FACE_COUNTS[axis] * 0.6} step="0.1"
        value={value.frame[axis]} onChange={e => change({ ...value, frame: { ...value.frame, [axis]: +e.target.value } })} />
    </label>)}
    <p className={`vol-balance ${balanced ? 'ok' : 'bad'}`}>三轴净通量之和：<b className="mono">{summary.total.toFixed(3)}</b>{balanced ? '（闭合）' : '（不闭合）'}</p>

    <h3 className="vol-sub">平滑度与探针</h3>
    <label className="range-label"><span>邻面平滑权重 <output>{Math.round(value.smoothing * 100)}%</output></span>
      <input type="range" min="0" max="0.95" step="0.01" value={value.smoothing}
        onChange={e => change({ ...value, smoothing: +e.target.value })} /></label>
    <label className="range-label"><span>探针主平面深度偏移 <output>{value.probe.depthOffset.toFixed(2)}</output></span>
      <input type="range" min="-1.8" max="1.8" step="0.05" value={value.probe.depthOffset}
        onChange={e => change({ ...value, probe: { ...value.probe, depthOffset: +e.target.value } })} /></label>
    <label className="range-label"><span>离面发射角 <output>{value.probe.outOfPlane}°</output></span>
      <input type="range" min="-70" max="70" step="1" value={value.probe.outOfPlane}
        onChange={e => change({ ...value, probe: { ...value.probe, outOfPlane: +e.target.value } })} /></label>

    <h3 className="vol-sub">六面通量分配（锁定不变下的剩余分配）</h3>
    <table className="flux-table mono">
      <thead><tr><th>轴</th><th>低面</th><th>高面</th><th>净值</th><th>目标</th></tr></thead>
      <tbody>{AXES.map(axis => <tr key={axis}>
        <td><i className="axis-tag" style={{ background: axisColor[axis] }} />{axis.toUpperCase()}</td>
        <td>{summary.faces[axis].low.toFixed(2)}</td>
        <td>{summary.faces[axis].high.toFixed(2)}</td>
        <td>{summary.net[axis].toFixed(2)}</td>
        <td>{value.frame[axis].toFixed(2)}</td>
      </tr>)}</tbody>
    </table>
    <p className="vol-metrics mono">盒内最大散度 {report.divergence.toExponential(1)} · 锁定偏差 {report.lockError.toExponential(1)} · 外框偏差 {report.frameError.toExponential(1)}</p>
    <button className="vol-reset" onClick={reset}><RotateCcw size={13} /> 恢复默认锁定与外框</button>
  </div>;
}
