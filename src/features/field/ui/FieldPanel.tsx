import { Magnet } from 'lucide-react';
import type { FieldConfig, FieldLayout } from '../../../shared/types';
import {
  type FaceFluxSummary, type FeasibilityDiagnosis, type FieldReport,
} from '../model/volume';
import { VolumePanel } from './VolumePanel';

const layouts: { value: FieldLayout; label: string }[] = [
  { value: 'uniform', label: '均匀场' }, { value: 'split', label: '反向区' },
  { value: 'volume', label: '三维场' }, { value: 'off', label: '关闭' },
];
interface Props {
  value: FieldConfig; change: (value: FieldConfig) => void;
  activeSlice: number; selectSlice: (slice: number) => void;
  feasibility: FeasibilityDiagnosis; summary: FaceFluxSummary; report: FieldReport;
  resetVolume: () => void;
}

export function FieldPanel({ value, change, activeSlice, selectSlice, feasibility, summary, report, resetVolume }: Props) {
  return <section className="section" aria-label="磁场布置">
    <h2><Magnet size={17} /> 磁场布置</h2>
    <div className="segment">{layouts.map(layout => <button key={layout.value} aria-pressed={value.layout === layout.value} onClick={() => change({ ...value, layout: layout.value })}>{layout.label}</button>)}</div>
    {value.layout !== 'volume' && <>
      <label className="range-label"><span>垂直磁感应强度 <output>{value.layout === 'off' ? '0.00' : value.strength.toFixed(2)} T</output></span><input aria-label="磁感应强度" type="range" min="-1.5" max="1.5" step=".02" value={value.strength} disabled={value.layout === 'off'} onChange={e => change({ ...value, strength: +e.target.value })}/></label>
      {value.layout === 'split' && <label className="range-label"><span>反向区边界 <output>{Math.round(value.split * 100)}%</output></span><input aria-label="反向区边界" type="range" min=".2" max=".8" step=".02" value={value.split} onChange={e => change({ ...value, split: +e.target.value })}/></label>}
    </>}
    {value.layout === 'volume' && value.volume && <VolumePanel value={value.volume} activeSlice={activeSlice}
      feasibility={feasibility} summary={summary} report={report}
      change={volume => change({ ...value, volume })} selectSlice={selectSlice} reset={resetVolume} />}
  </section>;
}
