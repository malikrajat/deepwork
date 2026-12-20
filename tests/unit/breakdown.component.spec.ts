import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const root = resolve(__dirname, '../..');
const componentPath = resolve(root, 'src/app/pages/breakdown/breakdown.component.ts');
const utilPath = resolve(root, 'src/app/core/utils/goal-plan.util.ts');

describe('BreakdownComponent', () => {
  it('exists, is standalone and exposes the structured breakdown fields', () => {
    const src = readFileSync(componentPath, 'utf8');
    expect(src).toContain('export class BreakdownComponent');
    expect(src).not.toContain('standalone: true');
    for (const field of [
      'Task Name',
      'Start Date',
      'End Date',
      'Frequency',
      'Breakdown Method',
      'Relational Parent ID',
      'Auto-Validation Rules (Timeline Overlaps)',
      'Depends on:',
      'Scheduled deep-focus blocks',
      'Validation log',
      'Status chips',
    ]) {
      expect(src, field).toContain(field);
    }
  });

  it('uses native progressive disclosure, progress and status-chip semantics', () => {
    const src = readFileSync(componentPath, 'utf8');
    const util = readFileSync(utilPath, 'utf8');
    expect(src).toContain('<details');
    expect(src).toContain('<summary');
    expect(src).toContain('<progress');
    expect(src).toContain("'plan-chip status-' + ");
    expect(src).toContain('Child goal');
    expect(src).toContain('Short goals (15 days or fewer)');
    expect(src).toContain('bypass the milestone layer');
    expect(util).toContain('SHORT_GOAL_MAX_DAYS = 15');
    for (const label of [
      'On Track',
      'Overlap / At Risk',
      'Conflict / Blocked',
      'Scheduled',
      'Done',
    ]) {
      expect(util, label).toContain(label);
    }
  });

  it('exposes the daily breakdown, Pomodoro fields and auto-validation rules', () => {
    const src = readFileSync(componentPath, 'utf8');
    const util = readFileSync(utilPath, 'utf8');
    for (const marker of [
      'Daily task breakdown',
      'Daily planning rhythm',
      'Daily priority matrix',
      'Pomodoro status chips',
      'Session ID',
      'Parent ID',
      'Estimated',
      'Actual',
      'Start marker',
      'End marker',
      'Buffer',
      'Depends on',
      'Mandatory 5-min break',
      'Daily auto-validation',
      'shouldExpandDailySprint',
      'validateSessionActivation',
    ]) {
      expect(src, marker).toContain(marker);
    }
    expect(src).toContain("'daily-chip status-' + ");
    expect(src).toContain('[open]="isDailySprintOpen(sprint)"');
    expect(src).toContain('Completed blocks collapse automatically');
    for (const label of ['[TODO]', '[IN_PROGRESS]', '[COMPLETED]']) {
      expect(util, label).not.toContain(`'${label}'`);
    }
    const dailyUtil = readFileSync(
      resolve(root, 'src/app/core/utils/daily-breakdown.util.ts'),
      'utf8',
    );
    for (const label of ['[TODO]', '[IN_PROGRESS]', '[COMPLETED]']) {
      expect(dailyUtil, label).toContain(label);
    }
    expect(dailyUtil).toContain('DAILY_FOCUS_INCREMENT_MINUTES = 25');
    expect(dailyUtil).toContain('DAILY_MAX_CONTINUOUS_FOCUS_MINUTES = 50');
    expect(dailyUtil).toContain('DAILY_MANDATORY_BREAK_MINUTES = 5');
    expect(dailyUtil).toContain('requireCompletedDependencies');
    expect(dailyUtil).toContain('validateSessionActivation');
  });

  it('is registered in the app routes, navigation, command palette and Goals page', () => {
    const routes = readFileSync(resolve(root, 'src/app/app.routes.ts'), 'utf8');
    const sidebar = readFileSync(
      resolve(root, 'src/app/shared/components/sidebar/sidebar.component.ts'),
      'utf8',
    );
    const palette = readFileSync(
      resolve(root, 'src/app/shared/components/command-palette/command-palette.component.ts'),
      'utf8',
    );
    const goals = readFileSync(resolve(root, 'src/app/pages/goals/goals.component.ts'), 'utf8');
    expect(routes).toContain("path: 'breakdown'");
    expect(routes).toContain('BreakdownComponent');
    expect(sidebar).toContain("path: 'breakdown'");
    expect(sidebar).toContain("label: 'Breakdown'");
    expect(palette).toContain("path: 'breakdown'");
    expect(goals).toContain('routerLink="/breakdown"');
  });
});
