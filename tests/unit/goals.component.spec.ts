import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { readComponent } from './component-source.helper';

describe('GoalsComponent', () => {
  it('exists, is standalone and covers the structured goal fields', () => {
    const src = readComponent('src/app/pages/goals/goals.component.ts');
    const pack = readFileSync(
      resolve(__dirname, '../../src/app/core/i18n/packs/goals/en-US.json'),
      'utf8',
    );
    expect(src).toContain('export class GoalsComponent');
    expect(src).not.toContain('standalone: true');
    expect(src).toContain("import '../../core/i18n/packs/goals'");
    for (const key of [
      'pages.goals.form.name',
      'pages.goals.form.startDate',
      'pages.goals.form.endDate',
      'pages.goals.form.frequency',
      'pages.goals.form.breakdown',
      'pages.goals.form.parentId',
      'pages.goals.form.steps',
      'pages.goals.tracked.openBreakdown',
      'pages.goals.suggested.rulesTitle',
    ]) {
      expect(src, key).toContain(key.split('.').slice(-1)[0]);
    }
    for (const field of [
      'Goal name',
      'Area of life',
      'Check-in rhythm',
      'How should Breakdown split the work?',
      'Part of a larger goal',
      'Smaller steps (optional)',
      'No — this is a top-level goal',
      'Auto-Validation Rules (Timeline Overlaps)',
      'Focus alignment',
      'Immediate priorities',
    ]) {
      expect(pack, field).toContain(field);
    }
  });

  it('is registered in the app routes, navigation and command palette', () => {
    const root = resolve(__dirname, '../..');
    const routes = readFileSync(resolve(root, 'src/app/app.routes.ts'), 'utf8');
    const sidebar = readComponent('src/app/shared/components/sidebar/sidebar.component.ts');
    const palette = readComponent(
      'src/app/shared/components/command-palette/command-palette.component.ts',
    );
    expect(routes).toContain("path: 'goals'");
    expect(sidebar).toContain("path: 'goals'");
    expect(palette).toContain("path: 'goals'");
  });
});
