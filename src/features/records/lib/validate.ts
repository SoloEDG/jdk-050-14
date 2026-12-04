import { DURATION, HEIGHT, WIDTH } from '../../../shared/geometry';
import { GRID_NX, GRID_NY, LOCK_SLICES } from '../../field/model/volume';
import type { Trial, VolumeLock } from '../../../shared/types';

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function between(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}
function short(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max;
}
function isAxis(value: unknown): value is 'x' | 'y' | 'z' {
  return value === 'x' || value === 'y' || value === 'z';
}

function validLock(raw: unknown): raw is VolumeLock {
  if (!object(raw) || !isAxis(raw.axis) || !between(raw.value, -1.5, 1.5)) return false;
  const i = raw.i as number, j = raw.j as number, k = raw.k as number;
  if (!Number.isInteger(i) || !Number.isInteger(j) || !Number.isInteger(k)) return false;
  if (i < 0 || i > GRID_NX - 1 || j < 0 || j > GRID_NY - 1 || !LOCK_SLICES.includes(k)) return false;
  return true;
}

function validVolume(raw: unknown): boolean {
  if (!object(raw) || !between(raw.strength, -1.5, 1.5) || !between(raw.smoothing, 0, 1) ||
      !object(raw.frame) || !between(raw.frame.x, -40, 40) || !between(raw.frame.y, -40, 40) ||
      !between(raw.frame.z, -40, 40) || !Array.isArray(raw.locks) || raw.locks.length > 60 ||
      !raw.locks.every(validLock) || !object(raw.probe) ||
      !between(raw.probe.depthOffset, -2, 2) || !between(raw.probe.outOfPlane, -80, 80)) return false;
  return true;
}

export function validateTrial(raw: unknown): raw is Trial {
  if (!object(raw) || raw.version !== 1 || !short(raw.id, 100) || !short(raw.title, 80) ||
      !short(raw.created, 80) || !Number.isFinite(Date.parse(raw.created)) || !between(raw.time, 0, DURATION) ||
      !between(raw.count, 0, 10000) || !Number.isInteger(raw.count) || !object(raw.experiment)) return false;
  const { source, field, detector } = raw.experiment;
  if (!object(source) || !['mixed', 'alpha', 'electron', 'positron'].includes(String(source.mode)) ||
      !between(source.count, 1, 24) || !Number.isInteger(source.count) || !between(source.energy, .45, 2.1) ||
      !between(source.spread, 0, 75) || !between(source.seed, 0, 999999) || !Number.isInteger(source.seed)) return false;
  if (!object(field) || !['uniform', 'split', 'off', 'volume'].includes(String(field.layout)) ||
      !between(field.strength, -1.5, 1.5) || !between(field.split, .2, .8)) return false;
  // 旧二维记录没有 volume 字段，按原场推进；新三维记录必须带合法的 volume 配置。
  if (field.layout === 'volume' && !validVolume(field.volume)) return false;
  if (field.layout !== 'volume' && field.volume !== undefined && !validVolume(field.volume)) return false;
  if (!object(detector) || !between(detector.threshold, .05, .94) || !between(detector.resolution, 4, 36) ||
      !Number.isInteger(detector.resolution) || !between(detector.exposure, .4, 7)) return false;
  return Array.isArray(raw.marks) && raw.marks.length <= 100 && raw.marks.every(mark => object(mark) &&
    short(mark.id, 100) && short(mark.hitKey, 60) && short(mark.configKey, 200) && short(mark.text, 100) &&
    between(mark.time, 0, DURATION) && object(mark.at) && between(mark.at.x, 0, WIDTH) && between(mark.at.y, 0, HEIGHT));
}
