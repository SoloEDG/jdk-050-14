import type { Experiment, VolumeConfig } from './types';

function volumeKey(volume?: VolumeConfig): string {
  if (!volume) return '-';
  return [
    volume.strength, volume.smoothing,
    `fx${volume.frame.x}fy${volume.frame.y}fz${volume.frame.z}`,
    volume.locks.map(lock => `${lock.axis}${lock.i}${lock.j}${lock.k}=${lock.value}`).join(','),
    `p${volume.probe.depthOffset},${volume.probe.outOfPlane}`,
  ].join('|');
}

export function experimentKey({ source, field, detector }: Experiment): string {
  return [
    source.mode, source.count, source.energy, source.spread, source.seed,
    field.layout, field.strength, field.split, volumeKey(field.volume),
    detector.threshold, detector.resolution, detector.exposure,
  ].join('/');
}
