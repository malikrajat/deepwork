import { test, expect } from '@playwright/test';

function dayKey(offset: number): string {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

test.describe('Progress & adaptive rescheduling page', () => {
  test('shows macro/micro analytics, charts, check-ins and adapts schedules around a disruption', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });

    const created = new Date();
    created.setHours(9, 0, 0, 0);
    const started = new Date();
    started.setHours(10, 0, 0, 0);
    const completed = new Date(started.getTime() + 25 * 60_000);

    const goal = {
      id: 'e2e-goal',
      name: 'E2E Launch sprint',
      why: 'Launch on time.',
      domain: 'professional',
      startDate: dayKey(0),
      endDate: dayKey(10),
      frequency: { cadence: 'daily', interval: 1, days: [], sessionsPerWeek: 5, note: '' },
      breakdownMethod: 'focus-blocks',
      breakdownNote: '',
      milestones: [
        { id: 'm1', title: 'Build core', targetDate: dayKey(6), done: false },
        { id: 'm2', title: 'Ship', targetDate: dayKey(10), done: false },
      ],
      parentId: null,
      linkedTaskIds: ['e2e-task'],
      focusAlignment: 80,
      origin: 'manual',
      createdAt: created.toISOString(),
      updatedAt: created.toISOString(),
      completedAt: null,
    };
    const task = {
      id: 'e2e-task',
      title: 'Draft launch page',
      description: '',
      priority: 2,
      status: 'todo',
      quadrant: 'important',
      deadline: dayKey(2),
      tags: [],
      recurrence: null,
      todayOrder: null,
      createdAt: created.toISOString(),
      completedAt: null,
      updatedAt: created.toISOString(),
    };
    const session = {
      id: 'e2e-session-1',
      taskId: 'e2e-task',
      taskTitle: 'Draft launch page',
      type: 'work',
      durationPlanned: 1500,
      durationActual: 1500,
      startedAt: started.toISOString(),
      completedAt: completed.toISOString(),
      interrupted: false,
    };
    const progressState = {
      preferences: {
        quietHoursStart: '00:00',
        quietHoursEnd: '00:00',
        checkInTime: '00:00',
        preferredStartTime: '00:00',
        notifySessionStart: false,
        notifyMilestoneCheckIn: false,
        notifyDeadlineRisk: false,
      },
      disruptions: [],
      feedback: [],
      appliedReschedules: [],
      sentTriggerKeys: [],
      checkInLog: [],
    };

    await page.addInitScript(
      (seed) => {
        if (localStorage.getItem('__progress_seeded')) return;
        localStorage.clear();
        localStorage.setItem('deepwork_goals', JSON.stringify(seed.goals));
        localStorage.setItem('deepwork_tasks', JSON.stringify(seed.tasks));
        localStorage.setItem('deepwork_sessions', JSON.stringify(seed.sessions));
        localStorage.setItem('deepwork_state_goal_plan_done', JSON.stringify({ doneIds: [] }));
        localStorage.setItem('deepwork_state_daily_breakdown', JSON.stringify({ sessions: {} }));
        localStorage.setItem('deepwork_state_progress_state', JSON.stringify(seed.progressState));
        localStorage.setItem('deepwork_state_schedule_days', JSON.stringify({}));
        localStorage.setItem('__progress_seeded', '1');
      },
      { goals: [goal], tasks: [task], sessions: [session], progressState },
    );

    await page.goto('/progress');
    await expect(page.locator('.page-title').first()).toHaveText(
      'Progress & adaptive rescheduling',
      { timeout: 10000 },
    );

    // Status chip legend.
    const legend = page.locator('section.legend');
    for (const label of ['Ahead', 'On Track', 'At Risk', 'Behind', 'Done']) {
      await expect(legend).toContainText(label);
    }

    // Macro analytics, charts and velocity roll-up.
    const macro = page.locator('#progress-macro');
    await expect(macro).toContainText('Overall system analytics');
    await expect(macro).toContainText('Total deep work');
    await expect(macro).toContainText('0.4h');
    await expect(macro).toContainText('Completion rate');
    await expect(macro).toContainText('Actual vs planned velocity');
    await expect(macro.locator('svg.donut')).toHaveCount(3);
    await expect(macro.locator('.bar-chart')).toHaveCount(2);
    await expect(macro).toContainText('E2E Launch sprint');
    await expect(macro).toContainText('Completed vs remaining');
    await expect(macro).toContainText('Time allocation');

    const velocity = page.locator('#progress-velocity');
    await expect(velocity.locator('article.velocity-card')).toHaveCount(1);
    await expect(velocity).toContainText('E2E Launch sprint');
    await expect(velocity).toContainText('Planned pace');
    await expect(velocity).toContainText('Actual pace');
    await expect(velocity).toContainText('Projected finish');
    await expect(velocity).toContainText('Bottlenecks & variances');

    const projections = page.locator('#progress-projections');
    await expect(projections.locator('article.forecast-row')).toHaveCount(1);
    await expect(projections).toContainText('Target');
    await expect(projections).toContainText('projected');
    await expect(projections).toContainText('confidence');

    // Unified macro and micro dashboard: goal, subtask and task analytics.
    const micro = page.locator('#progress-micro');
    await expect(micro).toContainText('Unified macro & micro dashboard');
    await expect(micro).toContainText('Task & subtask level analytics');
    await expect(micro.locator('details.entity-card')).toHaveCount(2);

    const goalCard = micro
      .locator('details.entity-card')
      .filter({ hasText: 'E2E Launch sprint' })
      .first();
    await goalCard.locator('summary').first().click();
    await expect(goalCard).toContainText('Cumulative time');
    await expect(goalCard).toContainText('Breakdown efficiency');
    await expect(goalCard).toContainText('Individual velocity');
    await expect(goalCard).toContainText('Projection');
    await expect(goalCard).toContainText('Weekly cumulative time');
    await expect(goalCard).toContainText('Monthly cumulative time');
    const subtaskRow = goalCard.locator('details.entity-row').first();
    await subtaskRow.locator('summary').click();
    await expect(subtaskRow).toContainText('Future projection');
    await expect(subtaskRow).toContainText('Weekly cumulative');

    const taskCard = micro
      .locator('details.entity-card')
      .filter({ hasText: 'Draft launch page' })
      .first();
    await taskCard.locator('summary').first().click();
    await expect(taskCard).toContainText('Breakdown efficiency');
    await expect(taskCard).toContainText('Individual velocity');
    await expect(taskCard).toContainText('Future projection');
    await expect(taskCard).toContainText('Monthly cumulative time');

    // Coach: check-ins, tailored routine and evidence-based tips.
    const coach = page.locator('#progress-coach');
    await expect(coach).toContainText('Proactive check-ins');
    await expect(coach).toContainText('Tailored deep-work routine');
    await expect(coach).toContainText('Productivity tips & tricks');
    for (const tip of [
      'Time-boxing',
      'Environment optimization',
      'Reducing cognitive switching costs',
      'Strategic energy management',
    ]) {
      await expect(coach).toContainText(tip);
    }
    await expect(coach.locator('article.tip-card').first()).toBeVisible();

    // Adaptive rescheduling: log a sickness disruption, review the proposal, apply it.
    const reschedule = page.locator('#progress-reschedule');
    await reschedule.locator('input[type="text"]').first().fill('Flu');
    await reschedule.locator('input[type="date"]').nth(1).fill(dayKey(2));
    await reschedule.getByRole('button', { name: /Log disruption/ }).click();
    await expect(reschedule.locator('.disruption-item')).toContainText('Flu');
    const goalProposal = reschedule
      .locator('article.proposal-card')
      .filter({ hasText: 'E2E Launch sprint' });
    await expect(goalProposal).toBeVisible();
    await expect(goalProposal).toContainText('Apply adaptive reschedule');
    await expect(goalProposal).toContainText('kept');
    await expect(reschedule).toContainText('Slipped task deadlines');
    await expect(reschedule).toContainText('Draft launch page');
    await expect(reschedule).toContainText(`${dayKey(2)} → ${dayKey(5)}`);

    await goalProposal.getByRole('button', { name: 'Apply adaptive reschedule' }).click();
    await expect(page.getByRole('status')).toContainText('Adapted "E2E Launch sprint"');
    await expect(page.getByRole('status')).toContainText(dayKey(13));
    await expect(reschedule.locator('.history-list')).toContainText('E2E Launch sprint');
    await expect(goalProposal).toHaveCount(0);

    await reschedule.getByRole('button', { name: 'Apply task deadline shifts' }).click();
    await expect(page.getByRole('status')).toContainText('Moved 1 task deadline');
    await expect(reschedule).not.toContainText('Slipped task deadlines');

    // Preferences and feedback tailoring.
    await page.getByLabel('Focus block length').selectOption('50');
    await expect(page.getByRole('status')).toContainText('Preferences saved');
    const feedbackForm = page.locator('form.feedback-form');
    await feedbackForm.locator('select').nth(1).selectOption('energy');
    await feedbackForm
      .locator('textarea')
      .fill('Afternoons are best and I want longer blocks with breaks');
    await feedbackForm.getByRole('button', { name: 'Capture feedback' }).click();
    await expect(page.getByRole('status')).toContainText('Feedback captured');
    const feedbackItem = page.locator('#progress-tailoring .feedback-item').first();
    await expect(feedbackItem).toContainText('Afternoons are best');
    await expect(feedbackItem.locator('.refinement')).toContainText(
      'Move the energy peak to the afternoon',
    );
    await feedbackItem.locator('.refinement button').click();
    await expect(page.getByRole('status')).toContainText(
      'Applied: Move the energy peak to the afternoon',
    );
    await expect(page.getByLabel('Energy peak')).toHaveValue('afternoon');
    await expect(coach).toContainText('afternoon peak');

    // Smart notification triggers: turn milestone / cadence check-ins on, see
    // the daily check-in due now, run it and record its history.
    const tailoring = page.locator('#progress-tailoring');
    await expect(tailoring).toContainText('Smart notification triggers & proactive reminders');
    await page.getByLabel('Milestone & cadence check-ins').check();
    await expect(page.getByRole('status')).toContainText('Preferences saved');
    const dueCheckIn = tailoring
      .locator('.trigger-item')
      .filter({ hasText: 'Daily check-in: E2E Launch sprint' });
    await expect(dueCheckIn).toContainText('Due now');
    await tailoring.getByRole('button', { name: /Run check-in now/ }).click();
    await expect(page.getByRole('status')).toContainText(/Fired \d+ proactive check-in/);
    await expect(tailoring).toContainText('Recent check-in history');
    await expect(tailoring.locator('.trigger-list').last()).toContainText(
      'Daily check-in: E2E Launch sprint',
    );

    // Everything persists across a reload.
    await page.reload();
    await expect(page.locator('.page-title').first()).toHaveText(
      'Progress & adaptive rescheduling',
      { timeout: 10000 },
    );
    await expect(page.locator('#progress-reschedule .disruption-item')).toContainText('Flu');
    await expect(page.locator('#progress-reschedule .history-list')).toContainText(
      'E2E Launch sprint',
    );
    await expect(page.locator('#progress-tailoring .feedback-item').first()).toContainText(
      'Afternoons are best',
    );
    await expect(page.getByLabel('Energy peak')).toHaveValue('afternoon');
    await expect(page.locator('#progress-tailoring')).toContainText('Recent check-in history');

    expect(errors).toEqual([]);
  });
});
