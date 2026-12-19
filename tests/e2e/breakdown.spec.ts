import { test, expect } from '@playwright/test';

function dayKey(offset: number): string {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function goal(overrides: Record<string, unknown>) {
  return {
    id: 'goal-1',
    name: 'Goal',
    why: 'Focus matters.',
    domain: 'professional',
    startDate: dayKey(0),
    endDate: dayKey(5),
    frequency: {
      cadence: 'weekly',
      interval: 1,
      days: [1, 3, 5],
      sessionsPerWeek: 3,
      note: '',
    },
    breakdownMethod: 'focus-blocks',
    breakdownNote: '',
    milestones: [],
    parentId: null,
    linkedTaskIds: [],
    focusAlignment: 75,
    origin: 'manual',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    completedAt: null,
    ...overrides,
  };
}

test.describe('Breakdown & schedule page', () => {
  test('decomposes short and long goals, discloses details, validates and persists progress', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });

    const goals = [
      goal({
        id: 'short-goal',
        name: 'Six day launch sprint',
        startDate: dayKey(0),
        endDate: dayKey(5),
        milestones: [
          { id: 's1', title: 'Draft launch note', targetDate: dayKey(1), done: false },
          { id: 's2', title: 'Build landing page', targetDate: dayKey(3), done: false },
          { id: 's3', title: 'Review and ship', targetDate: dayKey(5), done: false },
        ],
      }),
      goal({
        id: 'long-goal',
        name: 'Ship the DeepWork release',
        startDate: dayKey(0),
        endDate: dayKey(30),
        breakdownMethod: 'weekly-sprints',
        milestones: [
          { id: 'm1', title: 'Define finish line', targetDate: dayKey(9), done: false },
          { id: 'm2', title: 'Build core deliverable', targetDate: dayKey(19), done: false },
          { id: 'm3', title: 'Review and ship', targetDate: dayKey(30), done: false },
        ],
      }),
    ];

    await page.addInitScript((seedGoals) => {
      if (localStorage.getItem('__breakdown_seeded')) return;
      localStorage.clear();
      localStorage.setItem('deepwork_goals', JSON.stringify(seedGoals));
      localStorage.setItem('deepwork_state_goal_plan_done', JSON.stringify({ doneIds: [] }));
      localStorage.setItem('__breakdown_seeded', '1');
    }, goals);

    await page.goto('/breakdown');
    await expect(page.locator('.page-title').first()).toHaveText('Breakdown & schedule', {
      timeout: 10000,
    });
    await expect(page.locator('article.plan-card')).toHaveCount(2, { timeout: 10000 });

    // All five text-labelled status chips are visible in the legend.
    const legend = page.locator('section.legend');
    for (const label of [
      'On Track',
      'Overlap / At Risk',
      'Conflict / Blocked',
      'Scheduled',
      'Done',
    ]) {
      await expect(legend).toContainText(label);
    }

    const shortCard = page.locator('article.plan-card', { hasText: 'Six day launch sprint' });
    const longCard = page.locator('article.plan-card', { hasText: 'Ship the DeepWork release' });

    // Short goal: direct daily action blocks, no intermediate milestone layer.
    await expect(shortCard).toContainText('Direct · 6 days');
    await expect(shortCard).toContainText('Direct daily action blocks');
    const shortNodes = shortCard.locator('details.plan-node');
    await expect(shortNodes).toHaveCount(6);
    await expect(shortNodes.first()).toContainText('Action block');
    await expect(shortCard.locator('details.node-milestone')).toHaveCount(0);

    // Long goal: milestone summaries are visible by default; child tasks are collapsed.
    const milestone = longCard.locator('details.plan-node').first();
    await expect(milestone.locator('summary.node-summary')).toContainText('Milestone');
    await expect(milestone.locator('summary.node-summary')).toContainText('child tasks');
    await expect(milestone.locator('details.child-node').first()).toBeHidden();

    await milestone.locator('summary.node-summary').click();
    const child = milestone.locator('details.child-node').first();
    await expect(child).toBeVisible();
    await child.locator('summary.child-summary').click();

    // Child detail exposes every structured field, the dependency and its session.
    for (const label of [
      'Task Name',
      'Start Date',
      'End Date',
      'Frequency',
      'Breakdown Method',
      'Relational Parent ID',
      'Auto-Validation Rules (Timeline Overlaps)',
    ]) {
      await expect(child).toContainText(label);
    }
    await expect(child).toContainText('Depends on:');
    await expect(child).toContainText('None — this is the first step');
    await expect(child).toContainText('Scheduled deep-focus blocks');
    await expect(child).toContainText('min reserved');
    await expect(child).toContainText('Inside parent bounds');

    // Validation log opens on demand and confirms the clean schedule.
    const log = longCard.locator('details.validation-log');
    await expect(log).not.toHaveAttribute('open', '');
    await log.locator('summary').click();
    await expect(log).toContainText('Child dates sit inside parent bounds');

    // Marking a child task done updates the rollup progress and persists on reload.
    await child.getByRole('button', { name: /Mark task done/ }).click();
    await expect(page.getByRole('status')).toContainText('Marked done: 1 action block');
    await expect(longCard).toContainText('1/9 action blocks done');
    await expect(child.locator('summary.child-summary')).toContainText('Done');

    // Direct action block can be completed from its collapsible detail.
    const firstShort = shortNodes.first();
    await firstShort.locator('summary.node-summary').click();
    await firstShort.getByRole('button', { name: /Mark action block done/ }).click();
    await expect(shortCard).toContainText('1/6 action blocks done');
    await expect(firstShort.locator('summary.node-summary')).toContainText('Done');

    await page.reload();
    await expect(page.locator('article.plan-card')).toHaveCount(2, { timeout: 10000 });
    await expect(
      page.locator('article.plan-card', { hasText: 'Six day launch sprint' }),
    ).toContainText('1/6 action blocks done');
    await expect(
      page.locator('article.plan-card', { hasText: 'Ship the DeepWork release' }),
    ).toContainText('1/9 action blocks done');

    expect(errors).toEqual([]);
  });

  test('decomposes today into 25-minute Pomodoro steps with status, actuals, breaks and disclosure', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });

    await page.addInitScript(() => {
      if (localStorage.getItem('__daily_breakdown_seeded')) return;
      localStorage.clear();
      const created = new Date();
      created.setHours(12, 0, 0, 0);
      const task = (
        id: string,
        title: string,
        priority: number,
        quadrant: string,
      ): Record<string, unknown> => ({
        id,
        title,
        description: '',
        priority,
        status: 'todo',
        quadrant,
        deadline: null,
        tags: [],
        recurrence: null,
        todayOrder: null,
        todayOrderDate: null,
        createdAt: created.toISOString(),
        completedAt: null,
        updatedAt: created.toISOString(),
      });
      localStorage.setItem(
        'deepwork_tasks',
        JSON.stringify([
          task('task-outage', 'Fix checkout outage', 1, 'urgent-important'),
          task('task-report', 'Write launch narrative', 2, 'important'),
        ]),
      );
      localStorage.setItem('deepwork_state_daily_breakdown', JSON.stringify({ sessions: {} }));
      localStorage.setItem('__daily_breakdown_seeded', '1');
    });

    await page.goto('/breakdown');
    await expect(page.locator('.page-title').first()).toHaveText('Breakdown & schedule', {
      timeout: 10000,
    });

    const daily = page.locator('section.daily-breakdown');
    await expect(daily).toBeVisible({ timeout: 10000 });
    for (const chip of ['[TODO]', '[IN_PROGRESS]', '[COMPLETED]']) {
      await expect(daily.locator('.daily-chip-legend')).toContainText(chip);
    }
    await expect(daily).toContainText('Q1 · Do First');
    await expect(daily).toContainText('Q2 · Schedule');

    // Q1 work precedes Q2 work even though the Q2 task was written first.
    const sprints = daily.locator('details.daily-sprint');
    await expect(sprints).toHaveCount(2);
    const outage = sprints.filter({ hasText: 'Fix checkout outage' });
    const report = sprints.filter({ hasText: 'Write launch narrative' });
    await expect(sprints.first()).toContainText('Fix checkout outage');
    await expect(sprints.nth(1)).toContainText('Write launch narrative');

    // A 50-minute macro objective splits into two 25-minute steps; everything
    // starts collapsed until the sprint is selected.
    await expect(outage).not.toHaveAttribute('open', '');
    await expect(outage).toContainText('2 micro-tasks');
    await outage.locator('summary.daily-sprint-summary').click();
    await expect(outage).toHaveAttribute('open', '');

    const steps = outage.locator('li.daily-step');
    await expect(steps).toHaveCount(2);
    const step1 = steps.nth(0);
    const step2 = steps.nth(1);
    for (const label of [
      'Session ID',
      'Parent ID',
      'Estimated',
      'Actual',
      'Start marker',
      'End marker',
      'Buffer',
      'Depends on',
    ]) {
      await expect(step1).toContainText(label);
    }
    await expect(step1).toContainText('daily:task-outage:step:1');
    await expect(step1).toContainText('Fix checkout outage — step 1/2');
    await expect(step1).toContainText('09:00');
    await expect(step1).toContainText('09:25');
    await expect(step1).toContainText('[TODO]');
    await expect(step2).toContainText('daily:task-outage:step:2');
    await expect(step2).toContainText('daily:task-outage:step:1');
    await expect(step2).toContainText('Mandatory 5-min break');
    await expect(step2).toContainText('5 min (09:50 → 09:55)');

    // Activation gate: step 2 cannot start before step 1 is completed.
    await step2.getByRole('button', { name: /Start Fix checkout outage — step 2\/2/ }).click();
    await expect(page.locator('.notice')).toContainText('Cannot start');
    await expect(step2).toContainText('[TODO]');

    // Start step 1, log actual minutes, then complete it.
    await step1.getByRole('button', { name: /Start Fix checkout outage — step 1\/2/ }).click();
    await expect(step1).toContainText('[IN_PROGRESS]');
    await expect(daily.locator('.daily-stat', { hasText: 'Progress' })).toContainText('0/4');
    const actualInput = step1.getByLabel('Actual minutes for Fix checkout outage — step 1/2');
    await actualInput.fill('18');
    await actualInput.blur();
    await expect(page.locator('.notice')).toContainText('18 actual min');
    await step1.getByRole('button', { name: /Complete Fix checkout outage — step 1\/2/ }).click();
    await expect(step1).toContainText('[COMPLETED]');
    await expect(step1).toContainText('Actual 18 min');

    // Step 2 unlocks, completes with the estimated actual, and the finished
    // sprint collapses automatically.
    await step2.getByRole('button', { name: /Start Fix checkout outage — step 2\/2/ }).click();
    await step2.getByRole('button', { name: /Complete Fix checkout outage — step 2\/2/ }).click();
    await expect(outage.locator('summary.daily-sprint-summary')).toContainText('[COMPLETED]');
    await expect(outage).not.toHaveAttribute('open', '');
    await expect(daily.locator('.daily-stat', { hasText: 'Progress' })).toContainText('2/4');

    // The Q2 objective remains untouched and its buffer markers are intact.
    await expect(report).not.toHaveAttribute('open', '');
    await expect(report.locator('summary.daily-sprint-summary')).toContainText('[TODO]');

    // Reload: statuses and actual minutes persist; the active Q2 sprint opens on demand.
    await page.reload();
    await expect(page.locator('section.daily-breakdown')).toBeVisible({ timeout: 10000 });
    const reloaded = page.locator('section.daily-breakdown');
    const reloadedOutage = reloaded
      .locator('details.daily-sprint')
      .filter({ hasText: 'Fix checkout outage' });
    await expect(reloadedOutage.locator('summary.daily-sprint-summary')).toContainText(
      '[COMPLETED]',
    );
    await expect(reloadedOutage).not.toHaveAttribute('open', '');
    await expect(reloaded.locator('.daily-stat', { hasText: 'Progress' })).toContainText('2/4');

    // Selecting a completed block keeps it collapsed; an explicit second click
    // opens it so finished steps can be inspected and reopened.
    await reloadedOutage.locator('summary.daily-sprint-summary').click();
    await expect(reloadedOutage).toHaveAttribute('open', '');
    const completedStep1 = reloadedOutage.locator('li.daily-step.is-completed').first();
    await expect(completedStep1).toContainText('Actual 18 min');
    await reloadedOutage
      .locator('li.daily-step')
      .nth(1)
      .getByRole('button', { name: /Reopen Fix checkout outage — step 2\/2/ })
      .click();
    await expect(reloadedOutage.locator('summary.daily-sprint-summary')).toContainText(
      '[IN_PROGRESS]',
    );
    await expect(reloaded.locator('.daily-stat', { hasText: 'Progress' })).toContainText('1/4');

    expect(errors).toEqual([]);
  });

  test('carries Goals extraction candidates into Breakdown before they are tracked', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      if (localStorage.getItem('__breakdown_flow_seeded')) return;
      localStorage.clear();
      localStorage.setItem('__breakdown_flow_seeded', '1');
    });

    await page.goto('/goals');
    await expect(page.locator('.page-title').first()).toHaveText('Goals', { timeout: 10000 });
    await page.getByRole('button', { name: 'Use an example' }).click();

    const candidates = page.locator('article.goal-card.suggested');
    await expect(candidates.first()).toBeVisible({ timeout: 10000 });
    const count = await candidates.count();
    expect(count).toBeGreaterThan(0);

    await page.locator('.header-actions').getByRole('link', { name: 'Breakdown' }).click();
    await expect(page.locator('.page-title').first()).toHaveText('Breakdown & schedule', {
      timeout: 10000,
    });
    await expect(page.locator('article.plan-card')).toHaveCount(count, { timeout: 10000 });
    await expect(page.locator('article.plan-card').first()).toContainText('Suggested');

    await page
      .locator('article.plan-card')
      .first()
      .getByRole('button', { name: /Track goal/ })
      .click();
    await expect(page.locator('article.plan-card').first()).toContainText('Tracked goal');
  });
});
