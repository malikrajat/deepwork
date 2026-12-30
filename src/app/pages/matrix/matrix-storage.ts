import type { TaskQuadrant } from '../../core/models/task.model';

export const MATRIX_PANE_WIDTH_KEY = 'deepwork_matrix_pane_width';
export const MATRIX_PANE_COLLAPSED_KEY = 'deepwork_matrix_pane_collapsed';
export const MATRIX_QUADRANT_COLLAPSED_KEY = 'deepwork_matrix_collapsed_quadrants';
/** The share of the board each column and row takes, when it has been dragged. */
export const MATRIX_COLUMN_WEIGHTS_KEY = 'deepwork_matrix_column_weights';
export const MATRIX_ROW_WEIGHTS_KEY = 'deepwork_matrix_row_weights';

export const MATRIX_QUADRANT_IDS: readonly TaskQuadrant[] = [
  'urgent-important',
  'important',
  'urgent',
  'neither',
];

export interface MatrixPaneLimits {
  min: number;
  default: number;
  max: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Storage is best-effort: private mode or a blocked origin can throw. */
function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readStoredValue(key: string, storage?: StorageLike | null): string | null {
  try {
    return resolveStorage(storage)?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function persistStoredValue(key: string, value: string, storage?: StorageLike | null): void {
  try {
    resolveStorage(storage)?.setItem(key, value);
  } catch {
    // Layout preferences are best-effort only.
  }
}

export function readStoredPaneWidth(
  limits: MatrixPaneLimits,
  storage?: StorageLike | null,
): number {
  const raw = readStoredValue(MATRIX_PANE_WIDTH_KEY, storage);
  const parsed = raw === null ? NaN : Number(raw);
  if (!Number.isFinite(parsed)) return limits.default;
  return Math.min(Math.max(Math.round(parsed), limits.min), limits.max);
}

export function readStoredPaneCollapsed(storage?: StorageLike | null): boolean {
  return readStoredValue(MATRIX_PANE_COLLAPSED_KEY, storage) === 'true';
}

export function readStoredQuadrantCollapse(
  storage?: StorageLike | null,
): Record<TaskQuadrant, boolean> {
  const empty: Record<TaskQuadrant, boolean> = {
    'urgent-important': false,
    important: false,
    urgent: false,
    neither: false,
  };
  const raw = readStoredValue(MATRIX_QUADRANT_COLLAPSED_KEY, storage);
  if (!raw) return empty;
  try {
    const parsed = JSON.parse(raw) as Partial<Record<TaskQuadrant, boolean>>;
    return {
      'urgent-important': parsed['urgent-important'] === true,
      important: parsed['important'] === true,
      urgent: parsed['urgent'] === true,
      neither: parsed['neither'] === true,
    };
  } catch {
    return empty;
  }
}

/**
 * A stored column or row split, repaired into two usable shares.
 *
 * The pair is a share of the board rather than two pixel widths, so it survives
 * a window resize and a different monitor. A store that cannot be read, or
 * that holds one number, falls back to an even split rather than to a board
 * with a missing column.
 */
export function readStoredWeights(key: string, storage?: StorageLike | null): number[] {
  const raw = readStoredValue(key, storage);
  if (!raw) return [0.5, 0.5];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [0.5, 0.5];
    const values = parsed
      .map((value) => Number(value))
      .filter((value) => Number.isFinite(value) && value > 0);
    return values.length >= 2 ? values.slice(0, 2) : [0.5, 0.5];
  } catch {
    return [0.5, 0.5];
  }
}

export function persistStoredWeights(
  key: string,
  weights: readonly number[],
  storage?: StorageLike | null,
): void {
  persistStoredValue(key, JSON.stringify(weights), storage);
}
