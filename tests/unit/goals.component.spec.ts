import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

describe('GoalsComponent', () => {
  it('exists, is standalone and covers the structured goal fields', () => {
    const path = resolve(__dirname, '../../src/app/pages/goals/goals.component.ts');
    const src = readFileSync(path, 'utf8');
    expect(src).toContain('export class GoalsComponent');
    expect(src).not.toContain('standalone: true');
    for (const field of [
      'Task Name',
      'Start Date',
      'End Date',
      'Frequency',
      'Breakdown Method',
      'Relational Parent ID',
      'Auto-Validation Rules (Timeline Overlaps)',
      'Focus alignment',
      'Immediate priorities',
    ]) {
      expect(src, field).toContain(field);
    }
  });

  it('is registered in the app routes, navigation and command palette', () => {
    const root = resolve(__dirname, '../..');
    const routes = readFileSync(resolve(root, 'src/app/app.routes.ts'), 'utf8');
    const sidebar = readFileSync(
      resolve(root, 'src/app/shared/components/sidebar/sidebar.component.ts'),
      'utf8',
    );
    const palette = readFileSync(
      resolve(root, 'src/app/shared/components/command-palette/command-palette.component.ts'),
      'utf8',
    );
    expect(routes).toContain("path: 'goals'");
    expect(sidebar).toContain("path: 'goals'");
    expect(palette).toContain("path: 'goals'");
  });
});
