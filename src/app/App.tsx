import { useDeferredValue, useMemo, useState } from 'react';
import { Atom, CircleDot, PanelLeft } from 'lucide-react';
import type { Experiment, Mark, Trial, VolumeLock } from '../shared/types';
import { DURATION } from '../shared/geometry';
import { experimentKey } from '../shared/configKey';
import { emitParticles, initialSource, SourcePanel } from '../features/source';
import {
  FieldPanel, VolumeChamber, initialField, simulate, simulateVolume,
  solveVolume, summarizeFrame, diagnoseFeasibility, initialVolumeConfig,
  LOCK_SLICES, MAIN_SLICE, sampleField,
  GRID_NX, GRID_NY,
  type SolvedVolume, type FeasibilityDiagnosis, type FaceFluxSummary, type FieldReport,
} from '../features/field';
import { Chamber, DetectorPanel, initialDetector, observe, visibleHits } from '../features/imaging';
import { EventsPanel, filterEvents, initialFilter, nearestEvent, reconstruct } from '../features/events';
import { importTrial, makeTrial, RecordsPanel, readTrials, writeTrials } from '../features/records';
import { useClock } from './useClock';
import { Transport } from './Transport';

const initial: Experiment = { source: initialSource, field: initialField, detector: initialDetector };
const AXIS_CYCLE = ['x', 'y', 'z'] as const;

export function App() {
  const [experiment, setExperiment] = useState(initial);
  const [filter, setFilter] = useState(initialFilter);
  const [selected, setSelected] = useState('');
  const [marks, setMarks] = useState<Mark[]>([]);
  const [grid, setGrid] = useState(true);
  const [reconstructed, setReconstructed] = useState(true);
  const [activeSlice, setActiveSlice] = useState<number>(LOCK_SLICES[0]);
  const [library, setLibrary] = useState(readTrials);
  const clock = useClock();

  const isVolume = experiment.field.layout === 'volume' && !!experiment.field.volume;
  // 三维求解是百毫秒级稠密计算，延迟到输入停顿后再跑，保证滑块/点击即时响应。
  const deferredVolume = useDeferredValue(experiment.field.volume);
  const volumeComputing = isVolume && deferredVolume !== experiment.field.volume;
  const effectiveVolume = isVolume ? deferredVolume : experiment.field.volume;

  const particles = useMemo(() => emitParticles(experiment.source), [experiment.source]);

  // 三维有效场：由锁定、外框、平滑度唯一确定；成像、探针、保存共用这一份求解结果。
  const feasibility = useMemo(
    () => effectiveVolume ? diagnoseFeasibility(effectiveVolume) : null,
    [effectiveVolume],
  );
  const solved: SolvedVolume | null = useMemo(() => {
    if (!isVolume || !effectiveVolume) return null;
    return solveVolume(effectiveVolume, feasibility?.feasible ?? true);
  }, [isVolume, effectiveVolume, feasibility]);

  const fieldForSim: Experiment['field'] = effectiveVolume
    ? { ...experiment.field, volume: effectiveVolume } : experiment.field;
  const volumeSim = useMemo(() => {
    if (!isVolume || !solved) return null;
    return simulateVolume(particles, fieldForSim, solved);
  }, [isVolume, solved, particles, fieldForSim]);

  const trajectories2D = useMemo(
    () => isVolume ? [] : simulate(particles, experiment.field),
    [isVolume, particles, experiment.field],
  );
  const trajectories = volumeSim?.trajectories ?? trajectories2D;

  const plate = useMemo(() => observe(trajectories, experiment.detector, experiment.source.seed), [trajectories, experiment.detector, experiment.source.seed]);
  const hits = useMemo(() => visibleHits(plate, clock.time, experiment.detector), [plate, clock.time, experiment.detector]);
  const fieldZAt = useMemo(() => {
    if (!solved) return undefined;
    return (x: number, y: number) => sampleField(solved, x, y, MAIN_SLICE).z;
  }, [solved]);
  const events = useMemo(() => reconstruct(hits, experiment.field, fieldZAt), [hits, experiment.field, fieldZAt]);
  const active = filterEvents(events, filter);
  const chosen = active.find(event => event.id === selected);
  const key = experimentKey(experiment);
  const currentMarks = marks.filter(mark => mark.configKey === key);
  const hitKeys = new Set(hits.map(hit => hit.key));
  const visibleMarks = currentMarks.filter(mark => hitKeys.has(mark.hitKey));

  const summary = useMemo(() => (solved ? summarizeFrame(solved.faces) : null), [solved]);

  function changeExperiment<K extends keyof Experiment>(part: K, value: Experiment[K]) {
    setExperiment(previous => ({ ...previous, [part]: value }));
    setSelected('');
  }
  function changeField(value: Experiment['field']) {
    // 首次切到三维布局时补齐确定性的默认三维配置。
    if (value.layout === 'volume' && !value.volume) value = { ...value, volume: initialVolumeConfig() };
    changeExperiment('field', value);
  }
  function pickNode(i: number, j: number, k: number) {
    if (!experiment.field.volume) return;
    const volume = experiment.field.volume;
    const existing = volume.locks.find(lock => lock.i === i && lock.j === j && lock.k === k);
    let locks: VolumeLock[];
    if (!existing) {
      const axis = AXIS_CYCLE[0];
      const n = solved ? sampleField(solved, nodeX(i), nodeY(j), k)[axis] : volume.strength;
      locks = [...volume.locks, { i, j, k, axis, value: clampLock(n) }];
    } else {
      const axisIndex = AXIS_CYCLE.indexOf(existing.axis);
      if (axisIndex < AXIS_CYCLE.length - 1) {
        locks = volume.locks.map(lock => lock === existing ? { ...lock, axis: AXIS_CYCLE[axisIndex + 1] } : lock);
      } else {
        locks = volume.locks.filter(lock => lock !== existing);
      }
    }
    changeField({ ...experiment.field, volume: { ...volume, locks } });
  }
  function resetVolume() {
    if (!experiment.field.volume) return;
    changeField({ ...experiment.field, volume: initialVolumeConfig() });
  }
  function updateLibrary(trial: Trial, message: string) {
    const trials = [trial, ...library.trials.filter(item => item.id !== trial.id)].slice(0, 15);
    try { writeTrials(trials); }
    catch { message = '本地存储空间不足，本次记录可下载'; }
    setLibrary({ trials, message });
  }
  function openTrial(trial: Trial) {
    clock.pause();
    clock.seek(trial.time);
    setExperiment(trial.experiment);
    setMarks(trial.marks);
    setSelected('');
    setFilter(initialFilter);
    if (trial.experiment.field.layout === 'volume') setActiveSlice(LOCK_SLICES[0]);
    setLibrary(current => ({ ...current, message: `已恢复 ${trial.title}` }));
  }
  function markEvent(text: string) {
    if (!chosen || clock.running) return;
    const hit = chosen.points[Math.floor(chosen.points.length / 2)];
    setMarks(current => [...current.slice(-99), { id: crypto.randomUUID(), hitKey: hit.key,
      at: { x: hit.x, y: hit.y }, time: clock.time, text, configKey: key }]);
  }

  return <main className="lab">
    <header className="topbar">
      <div className="brand"><div className="brand-icon"><Atom size={25}/></div><div><span className="edition mono">CLOUD CHAMBER / 020</span><h1>云室粒子轨迹实验台</h1></div></div>
      <div className="stage-state mono"><CircleDot size={12}/> {clock.running ? '采集中' : '已暂停'}</div>
    </header>
    <div className="workbench">
      <aside className="controls" aria-label="实验设置">
        <div className="column-heading"><PanelLeft size={14}/> 实验设置</div>
        <SourcePanel value={experiment.source} change={value => changeExperiment('source', value)}/>
        <FieldPanel value={experiment.field} change={changeField} activeSlice={activeSlice} selectSlice={setActiveSlice}
          feasibility={feasibility ?? emptyFeasibility} summary={summary ?? emptySummary}
          report={solved?.report ?? emptyReport} resetVolume={resetVolume} />
        <DetectorPanel value={experiment.detector} change={value => changeExperiment('detector', value)}/>
      </aside>
      <div className="stage">
        {isVolume && solved && volumeSim && effectiveVolume ? <VolumeChamber config={effectiveVolume} solved={solved}
          traces={volumeSim.traces} activeSlice={activeSlice} grid={grid} computing={volumeComputing}
          switchGrid={() => setGrid(!grid)} pickNode={pickNode} />
          : <Chamber hits={hits} detections={active} selected={chosen?.id ?? ''} time={clock.time} field={experiment.field} marks={visibleMarks} grid={grid} reconstructed={reconstructed} switchView={() => setReconstructed(!reconstructed)} switchGrid={() => setGrid(!grid)} pick={point => setSelected(nearestEvent(active, point))} />}
        <Transport time={clock.time} running={clock.running} toggle={clock.toggle} reset={() => { clock.pause(); clock.seek(0); setSelected(''); }} seek={time => { clock.pause(); clock.seek(time); }} step={() => clock.seek(Math.min(DURATION, clock.time + 1 / 16))}/>
      </div>
      <aside className="analysis" aria-label="分析与记录">
        <EventsPanel events={active} total={events.length} chosen={chosen} filter={filter} paused={!clock.running} marks={currentMarks} change={setFilter} select={setSelected} mark={markEvent} removeMark={id => setMarks(current => current.filter(mark => mark.id !== id))}/>
        <RecordsPanel trials={library.trials} status={library.message} open={openTrial}
          save={title => updateLibrary(makeTrial(title || `实验 ${new Date().toLocaleTimeString('zh-CN')}`, experiment, clock.time, currentMarks, events.length), '实验已保存')}
          read={file => { void importTrial(file).then(trial => updateLibrary(trial, '记录已导入')).catch(error => setLibrary(current => ({ ...current, message: error.message }))); }}/>
      </aside>
    </div>
    <footer className="footer mono"><span>JDK-020 / 合成观测 · 三维场为无散度闭合磁通解</span><span>磁感应强度 T · 长度 mm · 时间 s</span></footer>
  </main>;
}

function nodeX(i: number) { return (i / GRID_NX) * 1000; }
function nodeY(j: number) { return (j / GRID_NY) * 660; }
function clampLock(value: number) { return Math.max(-1.5, Math.min(1.5, Number(value.toFixed(2)))); }

const emptyFeasibility: FeasibilityDiagnosis = { feasible: true, residual: 0, conflicts: [], frameBalance: 0, rowCount: 0, variableCount: 0 };
const emptySummary: FaceFluxSummary = { faces: { x: { low: 0, high: 0 }, y: { low: 0, high: 0 }, z: { low: 0, high: 0 } }, net: { x: 0, y: 0, z: 0 }, total: 0 };
const emptyReport: FieldReport = { divergence: 0, frameError: 0, lockError: 0 };
