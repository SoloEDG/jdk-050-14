import type { Detection, FieldConfig, Hit } from '../../../shared/types';
import { linkHits } from './linkHits';
import { measure } from './curvature';

export function reconstruct(
  hits: Hit[], field: FieldConfig,
  fieldZAt?: (x: number, y: number) => number,
): Detection[] {
  return linkHits(hits).map(points => ({
    id: points[0].key,
    points,
    ...measure(points, field, fieldZAt),
  })).sort((a, b) => b.confidence - a.confidence || a.id.localeCompare(b.id));
}
