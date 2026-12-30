import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { readComponent } from './component-source.helper';

const root = resolve(__dirname, '../..');
const component = () => readComponent('src/app/pages/breakdown/breakdown.component.ts');
const utilPath = resolve(root, 'src/app/core/utils/goal-plan.util.ts');
const packPath = resolve(root, 'src/app/core/i18n/packs/breakdown/en-US.json');

describe('BreakdownComponent', () => {
  it('exists, is standalone and exposes the structured breakdown fields', () => {
    const src = component();
    const pack = readFileSync(packPath, 'utf8');
    expect(src).toContain('export class BreakdownComponent');
    expect(src).not.toContain('standalone: true');
    expect(src).toContain("import '../../core/i18n/packs/breakdown'");
    expect(src).toContain('pages.breakdown.plan.meta.dates');
    expect(src).toContain('pages.breakdown.picker.label');
    expect(src).toContain('pages.breakdown.flow.goals');
    for (const field of [
      'Choose a goal to break down',
      'All goals (overview)',
      'Today’s focus steps',
      'No smaller steps yet',
      'Edit goal and steps',
    ]) {
      expect(pack, field).toContain(field);
    }
  });

  it('uses native progressive disclosure, progress and status-chip semantics', () => {
    const src = component();
    const util = readFileSync(utilPath, 'utf8');
    expect(src).toContain('<details');
    expect(src).toContain('<summary');
    expect(src).toContain('<progress');
    expect(src).toContain("'plan-chip status-' + ");
    expect(src).toContain('pages.breakdown.plan.badges.suggested');
    expect(readFileSync(packPath, 'utf8')).toContain('Child goal');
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

  it('keeps the daily focus steps concise while retaining the scheduling rules', () => {
    const src = component();
    const pack = readFileSync(packPath, 'utf8');
    for (const key of [
      'pages.breakdown.daily.quickTitle',
      'pages.breakdown.daily.eyebrow',
      'pages.breakdown.daily.step.estimated',
      'pages.breakdown.daily.step.actual',
      'pages.breakdown.daily.step.waitForPrevious',
      'pages.breakdown.daily.validationTitle',
      'shouldExpandDailySprint',
      'validateSessionActivation',
    ]) {
      expect(src, key).toContain(key.split('.').slice(-1)[0]);
    }
    for (const marker of [
      'Today’s focus steps',
      'Daily planning rhythm',
      'Estimated',
      'Actual',
      'Daily auto-validation',
    ]) {
      expect(pack, marker).toContain(marker);
    }
    expect(src).not.toContain('pages.breakdown.daily.step.sessionId');
    expect(src).not.toContain('pages.breakdown.daily.step.parentId');
    expect(src).toContain("'daily-chip status-' + ");
    expect(src).toContain('[open]="isDailySprintOpen(sprint)"');
    expect(src).toContain('Completed blocks collapse automatically');
    expect(pack).not.toContain('"[TODO]"');
    expect(pack).not.toContain('"[IN_PROGRESS]"');
    expect(pack).not.toContain('"[COMPLETED]"');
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
    const sidebar = readComponent('src/app/shared/components/sidebar/sidebar.component.ts');
    const palette = readComponent(
      'src/app/shared/components/command-palette/command-palette.component.ts',
    );
    const goals = readComponent('src/app/pages/goals/goals.component.ts');
    expect(routes).toContain("path: 'breakdown'");
    expect(routes).toContain('BreakdownComponent');
    expect(sidebar).toContain("path: 'breakdown'");
    expect(sidebar).toContain("label: 'Breakdown'");
    expect(palette).toContain("path: 'breakdown'");
    expect(goals).toContain('routerLink="/breakdown"');
  });
});
