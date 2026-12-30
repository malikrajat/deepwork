import { describe, expect, it } from 'vitest';
import {
  MATRIX_COLUMN_WEIGHTS_KEY,
  MATRIX_PANE_COLLAPSED_KEY,
  MATRIX_PANE_WIDTH_KEY,
  MATRIX_QUADRANT_COLLAPSED_KEY,
  MATRIX_QUADRANT_IDS,
  MATRIX_ROW_WEIGHTS_KEY,
  persistStoredValue,
  persistStoredWeights,
  readStoredPaneCollapsed,
  readStoredPaneWidth,
  readStoredQuadrantCollapse,
  readStoredValue,
  readStoredWeights,
  type StorageLike,
} from '../../src/app/pages/matrix/matrix-storage';

const limits = { min: 220, default: 300, max: 760 };

function memoryStorage(initial: Record<string, string> = {}): StorageLike & {
  data: Record<string, string>;
} {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

describe('matrix layout storage', () => {
  it('keeps the localStorage keys stable and lists the quadrants in order', () => {
    expect(MATRIX_PANE_WIDTH_KEY).toBe('deepwork_matrix_pane_width');
    expect(MATRIX_PANE_COLLAPSED_KEY).toBe('deepwork_matrix_pane_collapsed');
    expect(MATRIX_QUADRANT_COLLAPSED_KEY).toBe('deepwork_matrix_collapsed_quadrants');
    expect(MATRIX_COLUMN_WEIGHTS_KEY).toBe('deepwork_matrix_column_weights');
    expect(MATRIX_ROW_WEIGHTS_KEY).toBe('deepwork_matrix_row_weights');
    expect(MATRIX_QUADRANT_IDS).toEqual(['urgent-important', 'important', 'urgent', 'neither']);
  });

  it('reads, rounds and clamps the stored pane width', () => {
    expect(readStoredPaneWidth(limits, memoryStorage())).toBe(300);
    expect(
      readStoredPaneWidth(limits, memoryStorage({ [MATRIX_PANE_WIDTH_KEY]: 'nonsense' })),
    ).toBe(300);
    expect(readStoredPaneWidth(limits, memoryStorage({ [MATRIX_PANE_WIDTH_KEY]: '360.6' }))).toBe(
      361,
    );
    expect(readStoredPaneWidth(limits, memoryStorage({ [MATRIX_PANE_WIDTH_KEY]: '50' }))).toBe(220);
    expect(readStoredPaneWidth(limits, memoryStorage({ [MATRIX_PANE_WIDTH_KEY]: '9999' }))).toBe(
      760,
    );
  });

  it('reads the collapsed pane flag only when it is exactly true', () => {
    expect(readStoredPaneCollapsed(memoryStorage())).toBe(false);
    expect(readStoredPaneCollapsed(memoryStorage({ [MATRIX_PANE_COLLAPSED_KEY]: 'false' }))).toBe(
      false,
    );
    expect(readStoredPaneCollapsed(memoryStorage({ [MATRIX_PANE_COLLAPSED_KEY]: 'true' }))).toBe(
      true,
    );
  });

  it('repairs stored quadrant collapse state and falls back on bad JSON', () => {
    expect(readStoredQuadrantCollapse(memoryStorage())).toEqual({
      'urgent-important': false,
      important: false,
      urgent: false,
      neither: false,
    });
    expect(
      readStoredQuadrantCollapse(
        memoryStorage({
          [MATRIX_QUADRANT_COLLAPSED_KEY]: JSON.stringify({
            'urgent-important': true,
            important: 'yes',
            neither: true,
          }),
        }),
      ),
    ).toEqual({
      'urgent-important': true,
      important: false,
      urgent: false,
      neither: true,
    });
    expect(
      readStoredQuadrantCollapse(memoryStorage({ [MATRIX_QUADRANT_COLLAPSED_KEY]: '{bad json' })),
    ).toEqual({
      'urgent-important': false,
      important: false,
      urgent: false,
      neither: false,
    });
  });

  it('reads weights as two usable positive shares or falls back to an even split', () => {
    expect(readStoredWeights(MATRIX_COLUMN_WEIGHTS_KEY, memoryStorage())).toEqual([0.5, 0.5]);
    expect(
      readStoredWeights(
        MATRIX_COLUMN_WEIGHTS_KEY,
        memoryStorage({ [MATRIX_COLUMN_WEIGHTS_KEY]: JSON.stringify([0.7, 0.3, 0.9]) }),
      ),
    ).toEqual([0.7, 0.3]);
    expect(
      readStoredWeights(
        MATRIX_ROW_WEIGHTS_KEY,
        memoryStorage({ [MATRIX_ROW_WEIGHTS_KEY]: JSON.stringify(['0.4', 'bad', -1, '0.6']) }),
      ),
    ).toEqual([0.4, 0.6]);
    expect(
      readStoredWeights(
        MATRIX_ROW_WEIGHTS_KEY,
        memoryStorage({ [MATRIX_ROW_WEIGHTS_KEY]: JSON.stringify([0.5]) }),
      ),
    ).toEqual([0.5, 0.5]);
    expect(
      readStoredWeights(
        MATRIX_ROW_WEIGHTS_KEY,
        memoryStorage({ [MATRIX_ROW_WEIGHTS_KEY]: JSON.stringify({ a: 1 }) }),
      ),
    ).toEqual([0.5, 0.5]);
    expect(
      readStoredWeights(
        MATRIX_ROW_WEIGHTS_KEY,
        memoryStorage({ [MATRIX_ROW_WEIGHTS_KEY]: 'not-json' }),
      ),
    ).toEqual([0.5, 0.5]);
  });

  it('persists values and weights as JSON', () => {
    const storage = memoryStorage();
    persistStoredValue(MATRIX_PANE_WIDTH_KEY, '420', storage);
    persistStoredWeights(MATRIX_COLUMN_WEIGHTS_KEY, [0.25, 0.75], storage);
    expect(storage.data[MATRIX_PANE_WIDTH_KEY]).toBe('420');
    expect(storage.data[MATRIX_COLUMN_WEIGHTS_KEY]).toBe('[0.25,0.75]');
    expect(readStoredValue(MATRIX_COLUMN_WEIGHTS_KEY, storage)).toBe('[0.25,0.75]');
    expect(readStoredValue('missing', storage)).toBeNull();
  });

  it('swallows storage exceptions instead of breaking layout', () => {
    const throwing: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(readStoredValue(MATRIX_PANE_WIDTH_KEY, throwing)).toBeNull();
    expect(readStoredPaneWidth(limits, throwing)).toBe(300);
    expect(readStoredPaneCollapsed(throwing)).toBe(false);
    expect(readStoredQuadrantCollapse(throwing)).toEqual({
      'urgent-important': false,
      important: false,
      urgent: false,
      neither: false,
    });
    expect(readStoredWeights(MATRIX_ROW_WEIGHTS_KEY, throwing)).toEqual([0.5, 0.5]);
    expect(() => persistStoredValue(MATRIX_PANE_WIDTH_KEY, '1', throwing)).not.toThrow();
    expect(() => persistStoredWeights(MATRIX_ROW_WEIGHTS_KEY, [0.5, 0.5], throwing)).not.toThrow();
  });
});
