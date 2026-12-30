import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { readComponent } from './component-source.helper';

const root = resolve(__dirname, '../..');
const component = () => readComponent('src/app/pages/progress/progress.component.ts');
const utilPath = resolve(root, 'src/app/core/utils/progress.util.ts');
const reschedulePath = resolve(root, 'src/app/core/utils/reschedule.util.ts');
const coachPath = resolve(root, 'src/app/core/utils/progress-coach.util.ts');
const packPath = resolve(root, 'src/app/core/i18n/packs/progress/en-US.json');

describe('ProgressComponent', () => {
  it('exists, is standalone and exposes the progress, velocity and rescheduling surfaces', () => {
    const src = component();
    const pack = readFileSync(packPath, 'utf8');
    expect(src).toContain('export class ProgressComponent');
    expect(src).not.toContain('standalone: true');
    expect(src).toContain("import '../../core/i18n/packs/progress'");
    for (const id of [
      'progress-macro',
      'progress-velocity',
      'progress-projections',
      'progress-micro',
      'progress-coach',
      'progress-reschedule',
      'progress-tailoring',
    ]) {
      expect(src, id).toContain(id);
    }
    for (const key of [
      'pages.progress.macro.title',
      'pages.progress.macro.totalDeepWork',
      'pages.progress.macro.completionRate',
      'pages.progress.macro.velocity',
      'pages.progress.macro.activeGoals',
      'pages.progress.macro.consistency',
      'pages.progress.macro.focusQuality',
      'pages.progress.charts.panelTitle',
      'pages.progress.charts.completedTitle',
      'pages.progress.charts.statusTitle',
      'pages.progress.charts.allocationTitle',
      'pages.progress.charts.weeklyTitle',
      'pages.progress.velocity.title',
      'pages.progress.velocity.bottleneckTitle',
      'pages.progress.projections.title',
      'pages.progress.micro.title',
      'pages.progress.micro.goalsTitle',
      'pages.progress.micro.tasksTitle',
      'pages.progress.micro.cumulativeTime',
      'pages.progress.micro.breakdownEfficiency',
      'pages.progress.micro.individualVelocity',
      'pages.progress.micro.projection',
      'pages.progress.micro.weeklyCumulative',
      'pages.progress.micro.monthlyCumulative',
      'pages.progress.micro.subtasksTitle',
      'pages.progress.coach.checkInsTitle',
      'pages.progress.coach.routineTitle',
      'pages.progress.coach.tipsTitle',
      'pages.progress.reschedule.title',
      'pages.progress.reschedule.logDisruption',
      'pages.progress.reschedule.proposalsTitle',
      'pages.progress.reschedule.applyProposal',
      'pages.progress.reschedule.slippedTitle',
      'pages.progress.reschedule.appliedTitle',
      'pages.progress.preferences.title',
      'pages.progress.suggestions.title',
      'pages.progress.feedback.title',
      'pages.progress.feedback.capture',
      'pages.progress.preferences.workflowNotes',
      'pages.progress.triggers.title',
      'pages.progress.triggers.runNow',
      'pages.progress.triggers.clearHistory',
      'pages.progress.triggers.dueNow',
    ]) {
      expect(src, key).toContain(key.split('.').slice(-1)[0]);
    }
    for (const marker of [
      'Progress & adaptive rescheduling',
      'Overall system analytics',
      'Total deep work',
      'Completion rate',
      'Actual vs planned velocity',
      'Active goals',
      'Consistency',
      'Focus quality',
      'Visual progress tracking',
      'Completed vs remaining',
      'Goal status mix',
      'Time allocation',
      'Deep work per week',
      'Planned vs actual velocity',
      'Actual velocity vs planned targets',
      'Bottlenecks & variances',
      'Future velocity-based projections',
      'Unified macro & micro dashboard',
      'Task & subtask level analytics',
      'Goal, milestone and subtask analytics',
      'Task analytics & projections',
      'Cumulative time',
      'Breakdown efficiency',
      'Individual velocity',
      'Future projection',
      'Weekly cumulative time',
      'Monthly cumulative time',
      'Subtasks & milestones',
      'Proactive check-ins',
      'Tailored deep-work routine',
      'Productivity tips & tricks',
      'Time-boxing',
      'environment optimization',
      'switching costs',
      'energy management',
      'Adaptive rescheduling for slipped deadlines',
      'Log disruption',
      'Adaptive reschedule proposals',
      'Apply adaptive reschedule',
      'Slipped task deadlines',
      'Applied adaptations',
      'User preferences, tailoring & notifications',
      'Tailored suggestions',
      'Feedback loop',
      'Capture feedback',
      'Workflow notes (captured for tailoring)',
      'Smart notification triggers & proactive reminders',
      'Run check-in now',
      'Clear check-in history',
      'Due now',
    ]) {
      expect(pack, marker).toContain(marker);
    }
  });

  it('uses accessible charts, progressive disclosure and status-chip semantics', () => {
    const src = component();
    expect(src).toContain('<details');
    expect(src).toContain('<summary');
    expect(src).toContain('<progress');
    expect(src).toContain('class="bar-chart"');
    expect(src).toContain('class="donut"');
    expect(src).toContain('donut-slice');
    expect(src).toContain('role="img"');
    expect(src).toContain('aria-label');
    expect(src).toContain("'progress-chip status-' +");
    expect(src).toContain('buildProgressDashboard');
    expect(src).toContain('buildRescheduleProposals');
    expect(src).toContain('buildProactiveTriggers');
    expect(src).toContain('selectProductivityTips');
    expect(src).toContain('buildTailoredRoutine');
    expect(src).toContain('buildFeedbackRefinements');
    expect(src).toContain('ProgressReminderService');
  });

  it('keeps the deterministic engines and spec vocabulary in the core utilities', () => {
    const util = readFileSync(utilPath, 'utf8');
    const reschedule = readFileSync(reschedulePath, 'utf8');
    const coach = readFileSync(coachPath, 'utf8');
    const model = readFileSync(resolve(root, 'src/app/core/models/progress.model.ts'), 'utf8');

    for (const marker of [
      'PROGRESS_STATUS_LEGEND',
      'buildVelocityProjection',
      'buildProgressDashboard',
      'disruptionLossDays',
      'disruptionCapacityOn',
      'planLeafIds',
      'collectDailyRecords',
      'parseDailySessionId',
    ]) {
      expect(util, marker).toContain(marker);
    }
    for (const marker of ['Ahead', 'On Track', 'At Risk', 'Behind', 'Done']) {
      expect(model, marker).toContain(marker);
    }
    for (const marker of [
      'buildRescheduleProposals',
      'buildAdaptedGoal',
      'buildTaskDeadlineShifts',
      'buildAppliedRescheduleRecord',
      'extensionForLostCapacity',
      'MilestoneShift',
    ]) {
      expect(reschedule, marker).toContain(marker);
    }
    for (const marker of [
      'PRODUCTIVITY_TIPS',
      'time-boxing',
      'environment',
      'switching-cost',
      'energy',
      'recovery',
      'selectProductivityTips',
      'refineFromFeedback',
      'buildFeedbackRefinements',
      'buildTailoredSuggestions',
      'buildTailoredRoutine',
      'buildCheckInFeed',
      'buildProactiveTriggers',
      'isTriggerDue',
      'inQuietHours',
    ]) {
      expect(coach, marker).toContain(marker);
    }
  });

  it('is registered in routes, navigation, command palette, keyboard pages and app startup', () => {
    const routes = readFileSync(resolve(root, 'src/app/app.routes.ts'), 'utf8');
    const sidebar = readComponent('src/app/shared/components/sidebar/sidebar.component.ts');
    const palette = readComponent(
      'src/app/shared/components/command-palette/command-palette.component.ts',
    );
    const app = readFileSync(resolve(root, 'src/app/app.ts'), 'utf8');
    const config = readFileSync(resolve(root, 'src/app/app.config.ts'), 'utf8');

    expect(routes).toContain("path: 'progress'");
    expect(routes).toContain('ProgressComponent');
    expect(sidebar).toContain("path: 'progress'");
    expect(sidebar).toContain("label: 'Progress'");
    expect(palette).toContain("path: 'progress'");
    expect(palette).toContain("label: 'Progress'");
    expect(app).toContain("'progress'");
    expect(config).toContain('ProgressReminderService');
  });
});
