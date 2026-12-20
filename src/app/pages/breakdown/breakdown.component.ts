import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgTemplateOutlet } from '@angular/common';
import { DbService } from '../../core/services/db.service';
import { TaskService } from '../../core/services/task.service';
import { GoalService } from '../../core/services/goal.service';
import { GoalPlanService } from '../../core/services/goal-plan.service';
import { DailyBreakdownService } from '../../core/services/daily-breakdown.service';
import { ScheduleService } from '../../core/services/schedule.service';
import { I18nService } from '../../core/services/i18n.service';
import { Goal } from '../../core/models/goal.model';
import { GoalPlan, GoalPlanItem, PlanBreakdownMethod } from '../../core/models/goal-plan.model';
import {
  DailyObjective,
  DailySessionStatus,
  DailySprint,
  DailyFocusSession,
} from '../../core/models/daily-breakdown.model';
import { journalText } from '../../core/utils/journal-content.util';
import { ExtractionSession, extractGoals } from '../../core/utils/goal-extraction.util';
import {
  PLAN_BREAKDOWN_LABELS,
  PLAN_STATUS_LEGEND,
  buildBreakdownPlans,
  formatPlanFrequency,
  planLeafIds,
  sessionMinutes,
  shortPlanId,
} from '../../core/utils/goal-plan.util';
import {
  DAILY_FOCUS_INCREMENT_MINUTES,
  DAILY_STATUS_CHIPS,
  buildDailyBreakdown,
  dailyQuadrantLabel,
  defaultDailyTaskEstimate,
  deriveDailyQuadrant,
  formatDailyClock,
  shouldExpandDailySprint,
  validateSessionActivation,
  type DailyValidationContext,
} from '../../core/utils/daily-breakdown.util';
import { GOAL_DOMAIN_LABELS, formatBlockRange, localDateKey } from '../../core/utils/goal.util';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { IconComponent } from '../../shared/components/icon/icon.component';

/**
 * Breakdown & schedule — turns extracted or tracked goals into dated,
 * dependency-aware action blocks and milestones, reserves a conflict-free
 * DeepWork session for each actionable item, and validates the whole hierarchy
 * on every render.
 *
 * The page is built around progressive disclosure: a goal plan, its top-level
 * milestones (or direct action blocks for short goals) and status chips are
 * visible first; child tasks, their structured fields, reserved sessions and
 * the validation log open on demand. Suggestions come from the same
 * deterministic offline extraction used by Goals, and every label carries text
 * alongside its colour so status never depends on colour alone.
 */
@Component({
  selector: 'app-breakdown',
  imports: [PageHeaderComponent, IconComponent, RouterLink, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [eyebrow]="i18n.t('pages.breakdown.eyebrow', 'DeepWork focus')"
      [title]="i18n.t('pages.breakdown.title', 'Breakdown & schedule')"
      [subtitle]="
        i18n.t(
          'pages.breakdown.subtitle',
          'Decompose goals into scheduled action blocks with clear dependencies, cadence and live timeline validation — short goals skip milestones and become daily or multi-day blocks directly.'
        )
      "
    >
      <div class="header-stats">
        <div class="stat-pill">
          <span class="stat-value">{{ planResult().plans.length }}</span>
          <span class="stat-label">goal plans</span>
        </div>
        <div class="stat-pill">
          <span class="stat-value">{{ planResult().sessionCount }}</span>
          <span class="stat-label">focus blocks</span>
        </div>
        <div class="stat-pill">
          <span class="stat-value">{{ formatMinutes(planResult().scheduledMinutes) }}</span>
          <span class="stat-label">protected time</span>
        </div>
        <div class="stat-pill">
          <span class="stat-value">{{ attentionCount() }}</span>
          <span class="stat-label">need attention</span>
        </div>
        <a class="btn btn-primary" routerLink="/goals">
          <app-icon name="target" [size]="15" />
          Goals
        </a>
      </div>
    </app-page-header>

    <section class="legend animate-fade-in" aria-label="Breakdown status chips">
      <span class="legend-title">Status chips</span>
      <ul class="legend-list">
        @for (entry of statusLegend; track entry.key) {
          <li>
            <span [class]="'plan-chip status-' + entry.key">
              <span class="chip-shape" aria-hidden="true"></span>{{ entry.label }}
            </span>
          </li>
        }
      </ul>
    </section>

    @if (notice()) {
      <p class="notice" role="status">{{ notice() }}</p>
    }

    <details class="panel guide" aria-labelledby="breakdown-guide-title">
      <summary class="guide-summary">
        <span class="guide-title" id="breakdown-guide-title">
          How breakdown, scheduling &amp; validation work
        </span>
        <span class="disclosure-meta">
          Deterministic · offline · collision-free DeepWork blocks
        </span>
      </summary>
      <div class="guide-body">
        <ul class="guide-list">
          <li>
            <strong>Short goals (15 days or fewer)</strong> bypass the milestone layer. 1–7 days
            become daily action blocks; 8–15 days become multi-day blocks of 2–3 days, split evenly
            across the total timeframe.
          </li>
          <li>
            <strong>Longer goals</strong> keep top-level milestones as the summary layer, each
            broken into 1–3 dependency-linked child tasks sized to fit its window.
          </li>
          <li>
            <strong>Scheduling</strong> reserves one DeepWork session per actionable item inside its
            own dates, routing around existing planned blocks and every other generated session
            across all goals.
          </li>
          <li>
            <strong>Auto-validation (Timeline Overlaps)</strong> checks every child against parent
            Start/End bounds, dependency order and cycles, session overlaps across tasks, collisions
            with existing DeepWork blocks, and items with no free slot. Each issue carries a plain
            suggestion.
          </li>
        </ul>
      </div>
    </details>

    @if (!loading()) {
      <section class="daily-breakdown" aria-labelledby="daily-breakdown-title">
        <header class="daily-head">
          <div class="daily-heading">
            <span class="daily-eyebrow">Daily planning rhythm · {{ daily().date }}</span>
            <h2 class="daily-title" id="daily-breakdown-title">Daily task breakdown</h2>
            <p class="daily-desc">
              Today’s macro objectives are ordered by the priority matrix, decomposed into 25-minute
              actionable increments and checked for mandatory 5-minute breaks.
            </p>
          </div>
          <dl class="daily-stats">
            <div class="daily-stat">
              <dt>Estimated</dt>
              <dd>{{ formatMinutes(daily().estimatedMinutes) }}</dd>
            </div>
            <div class="daily-stat">
              <dt>Actual</dt>
              <dd>{{ formatMinutes(daily().actualMinutes) }}</dd>
            </div>
            <div class="daily-stat">
              <dt>Buffers &amp; breaks</dt>
              <dd>{{ formatMinutes(daily().bufferMinutes) }}</dd>
            </div>
            <div class="daily-stat">
              <dt>Progress</dt>
              <dd>{{ daily().doneCount }}/{{ daily().totalCount }}</dd>
            </div>
          </dl>
        </header>

        <div class="daily-chip-row">
          <span class="daily-label">Pomodoro status chips</span>
          <ul class="daily-chip-legend" aria-label="Pomodoro status chips">
            @for (chip of dailyStatusChips; track chip.key) {
              <li>
                <span [class]="'daily-chip status-' + chip.key.toLowerCase()">
                  <span class="chip-shape" aria-hidden="true"></span>{{ chip.label }}
                </span>
              </li>
            }
          </ul>
          <span class="daily-window">
            Rhythm window {{ formatClock(daily().dayStartMin) }}–{{
              formatClock(daily().dayEndMin)
            }}
          </span>
        </div>

        @if (daily().sprints.length === 0) {
          <p class="daily-empty">
            No open macro objectives are scheduled for today. Add a task for today or schedule a
            goal block on the Breakdown above and it will be split into 25-minute steps here.
          </p>
        } @else {
          <div class="daily-matrix" role="list" aria-label="Daily priority matrix">
            @for (group of daily().matrix; track group.quadrant) {
              <div
                class="matrix-cell"
                role="listitem"
                [attr.data-quadrant]="group.quadrant"
                [class.is-empty]="group.totalCount === 0"
              >
                <span class="matrix-label">{{ group.label }}</span>
                <span class="matrix-meta">
                  {{ group.totalCount }} step{{ group.totalCount === 1 ? '' : 's' }} ·
                  {{ formatMinutes(group.estimatedMinutes) }} · {{ group.completedCount }}/{{
                    group.totalCount
                  }}
                  done
                </span>
              </div>
            }
          </div>

          @if (daily().issues.length > 0) {
            <details class="daily-validation has-issues" open>
              <summary>
                <span class="disclosure-title">Daily auto-validation</span>
                <span class="disclosure-meta">{{ dailyIssueSummary() }}</span>
              </summary>
              <ul class="issue-list daily-issue-list">
                @for (issue of daily().issues; track issue.code + issue.message) {
                  <li class="issue" [attr.data-severity]="issue.severity">
                    <span class="issue-kind">
                      {{ issue.severity === 'error' ? 'Blocked' : 'Warning' }}
                    </span>
                    <p class="issue-message">{{ issue.message }}</p>
                    <p class="issue-suggestion">
                      <strong>Suggestion:</strong> {{ issue.suggestion }}
                    </p>
                  </li>
                }
              </ul>
            </details>
          } @else {
            <p class="daily-validation-ok">
              <app-icon name="check" [size]="14" />
              <span>
                Auto-validation passed: every step is 25 minutes or less, no continuous focus run
                exceeds 50 minutes without a 5-minute break, and parent-child dependency IDs
                resolve.
              </span>
            </p>
          }

          <div class="daily-sprints">
            @for (sprint of daily().sprints; track sprint.parentId) {
              <details
                class="daily-sprint"
                [class.is-completed]="sprint.completed"
                [class.is-selected]="selectedSprintId() === sprint.parentId"
                [attr.data-quadrant]="sprint.quadrant"
                [open]="isDailySprintOpen(sprint)"
                (toggle)="onDailySprintToggle(sprint, $event)"
              >
                <summary
                  class="daily-sprint-summary"
                  (click)="onDailySprintSummaryClick(sprint, $event)"
                >
                  <span class="node-caret" aria-hidden="true">
                    <app-icon name="chevron-down" [size]="14" />
                  </span>
                  <span class="sprint-main">
                    <span class="sprint-title-row">
                      <span class="matrix-badge">{{ quadrantLabel(sprint.quadrant) }}</span>
                      <span class="sprint-title">{{ sprint.title }}</span>
                    </span>
                    <span class="sprint-sub">
                      <span>
                        {{ sprint.totalCount }} micro-task{{ sprint.totalCount === 1 ? '' : 's' }}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{{ dailyRangeLabel(sprint) }}</span>
                      <span aria-hidden="true">·</span>
                      <span>{{ formatMinutes(sprint.estimatedMinutes) }} estimated</span>
                      <span aria-hidden="true">·</span>
                      <span>{{ formatMinutes(sprint.actualMinutes) }} actual</span>
                      <span aria-hidden="true">·</span>
                      <span>{{ formatMinutes(sprint.bufferMinutes) }} buffers</span>
                    </span>
                  </span>
                  <span class="node-side">
                    <span class="node-progress"
                      >{{ sprint.doneCount }}/{{ sprint.totalCount }}</span
                    >
                    <span [class]="'daily-chip status-' + sprint.status.toLowerCase()">
                      <span class="chip-shape" aria-hidden="true"></span>{{ sprint.statusLabel }}
                    </span>
                  </span>
                </summary>

                <div class="daily-sprint-body">
                  <ol class="daily-step-list">
                    @for (step of sprint.sessions; track step.sessionId) {
                      <li
                        class="daily-step"
                        [class.is-selected]="selectedSessionId() === step.sessionId"
                        [class.is-completed]="step.status === 'COMPLETED'"
                        [attr.data-status]="step.status"
                      >
                        <div class="daily-step-head">
                          <div class="daily-step-title">
                            <span class="step-index"
                              >Step {{ step.stepNumber }}/{{ step.stepCount }}</span
                            >
                            <span class="step-name">{{ step.title }}</span>
                          </div>
                          <div class="daily-step-side">
                            <span class="marker-pill">
                              {{ formatClock(step.startMin) }} → {{ formatClock(step.endMin) }}
                            </span>
                            <span [class]="'daily-chip status-' + step.status.toLowerCase()">
                              <span class="chip-shape" aria-hidden="true"></span
                              >{{ step.statusLabel }}
                            </span>
                          </div>
                        </div>

                        @if (step.status !== 'COMPLETED') {
                          <dl class="daily-step-fields">
                            <div>
                              <dt>Session ID</dt>
                              <dd>
                                <code>{{ step.sessionId }}</code>
                              </dd>
                            </div>
                            <div>
                              <dt>Parent ID</dt>
                              <dd>
                                <code>{{ step.parentId }}</code>
                              </dd>
                            </div>
                            <div>
                              <dt>Estimated</dt>
                              <dd>{{ step.estimatedMinutes }} min</dd>
                            </div>
                            <div>
                              <dt>Actual</dt>
                              <dd>
                                <label class="actual-input">
                                  <input
                                    type="number"
                                    min="0"
                                    max="1440"
                                    step="1"
                                    [value]="step.actualMinutes"
                                    [attr.aria-label]="'Actual minutes for ' + step.title"
                                    (change)="updateDailyActual(step, $event)"
                                  />
                                  <span>min</span>
                                </label>
                              </dd>
                            </div>
                            <div>
                              <dt>Start marker</dt>
                              <dd>{{ formatClock(step.startMin) }}</dd>
                            </div>
                            <div>
                              <dt>End marker</dt>
                              <dd>{{ formatClock(step.endMin) }}</dd>
                            </div>
                            <div>
                              <dt>Buffer</dt>
                              <dd>
                                {{ step.bufferAfterMin }} min ({{
                                  formatClock(step.bufferStartMin)
                                }}
                                → {{ formatClock(step.bufferEndMin) }})
                                @if (step.mandatoryBreak) {
                                  <span class="break-flag">Mandatory 5-min break</span>
                                }
                              </dd>
                            </div>
                            <div>
                              <dt>Depends on</dt>
                              <dd>
                                {{
                                  step.dependsOn.length > 0
                                    ? step.dependsOn.join(', ')
                                    : 'None — ready to start'
                                }}
                              </dd>
                            </div>
                          </dl>

                          @if (step.issues.length > 0) {
                            <ul class="daily-step-issues">
                              @for (issue of step.issues; track issue.code + issue.message) {
                                <li [attr.data-severity]="issue.severity">
                                  {{ issue.message }} <span>{{ issue.suggestion }}</span>
                                </li>
                              }
                            </ul>
                          }

                          <div class="node-actions">
                            @if (step.status === 'TODO') {
                              <button
                                type="button"
                                class="btn btn-sm btn-primary"
                                [attr.aria-label]="'Start ' + step.title"
                                (click)="startDailySession(sprint, step)"
                              >
                                Start step
                              </button>
                            }
                            <button
                              type="button"
                              class="btn btn-sm"
                              [attr.aria-label]="'Complete ' + step.title"
                              (click)="completeDailySession(sprint, step)"
                            >
                              <app-icon name="check" [size]="14" />
                              Complete step
                            </button>
                          </div>
                        } @else {
                          <div class="daily-step-completed-meta">
                            <span>Estimated {{ step.estimatedMinutes }} min</span>
                            <span aria-hidden="true">·</span>
                            <span>Actual {{ step.actualMinutes }} min</span>
                            <span aria-hidden="true">·</span>
                            <span
                              >Session ID <code>{{ step.sessionId }}</code></span
                            >
                            <span aria-hidden="true">·</span>
                            <span
                              >Parent ID <code>{{ step.parentId }}</code></span
                            >
                          </div>
                          <div class="node-actions">
                            <button
                              type="button"
                              class="btn btn-sm"
                              [attr.aria-label]="'Reopen ' + step.title"
                              (click)="reopenDailySession(sprint, step)"
                            >
                              <app-icon name="reset" [size]="14" />
                              Reopen step
                            </button>
                          </div>
                        }
                      </li>
                    }
                  </ol>
                </div>
              </details>
            }
          </div>
        }
      </section>
    }

    @if (loading()) {
      <p class="loading" role="status">Building your breakdown and checking every slot…</p>
    } @else if (rows().length === 0) {
      <div class="empty animate-fade-in-delay-1">
        <span class="empty-icon" aria-hidden="true">
          <app-icon name="tasks" [size]="30" />
        </span>
        <h2>No goals to break down yet</h2>
        <p>
          Extract DeepWork goals from your records on the Goals page, or write one by hand. Once a
          goal has dates, Breakdown turns it into scheduled action blocks and validates every
          dependency and DeepWork slot.
        </p>
        <div class="empty-actions">
          <a class="btn btn-primary" routerLink="/goals">
            <app-icon name="target" [size]="15" />
            Open Goals
          </a>
        </div>
      </div>
    } @else {
      <div class="plan-list">
        @for (row of rows(); track row.plan.goal.id) {
          <article
            class="plan-card"
            [class.child-plan]="row.depth > 0"
            [style.--plan-depth]="row.depth"
            [attr.aria-labelledby]="'plan-title-' + row.plan.goal.id"
          >
            <header class="plan-head">
              <div class="plan-heading">
                <div class="badge-row">
                  <span [class]="'plan-chip status-' + row.plan.chip.key">
                    <span class="chip-shape" aria-hidden="true"></span>{{ row.plan.chip.label }}
                  </span>
                  <span class="domain-badge" [attr.data-domain]="row.plan.goal.domain">
                    {{ domainLabels[row.plan.goal.domain] }}
                  </span>
                  @if (isSuggested(row.plan.goal.id)) {
                    <span class="origin-badge">Suggested</span>
                  } @else if (row.plan.goal.origin === 'extracted') {
                    <span class="origin-badge">Extracted</span>
                  } @else {
                    <span class="origin-badge">Manual</span>
                  }
                  <span class="strategy-badge">{{ breakdownLabels[row.plan.strategy] }}</span>
                  @if (row.plan.direct) {
                    <span class="direct-badge">Direct · {{ row.plan.totalDays }} days</span>
                  }
                  @if (row.depth > 0) {
                    <span class="hierarchy-badge">Child goal</span>
                  }
                </div>
                <h2 class="plan-title" [id]="'plan-title-' + row.plan.goal.id">
                  {{ row.plan.goal.name }}
                </h2>
                <p class="plan-desc">{{ row.plan.chip.description }}</p>
              </div>
              <dl class="plan-meta">
                <div class="meta-item">
                  <dt>Start Date</dt>
                  <dd>{{ row.plan.goal.startDate }}</dd>
                </div>
                <div class="meta-item">
                  <dt>End Date</dt>
                  <dd>{{ row.plan.goal.endDate }}</dd>
                </div>
                <div class="meta-item">
                  <dt>Frequency</dt>
                  <dd>{{ frequencyLabel(row.plan.goal.frequency) }}</dd>
                </div>
                <div class="meta-item">
                  <dt>Breakdown Method</dt>
                  <dd>{{ breakdownLabels[row.plan.strategy] }}</dd>
                </div>
                <div class="meta-item meta-wide">
                  <dt>Relational Parent ID</dt>
                  <dd>
                    @if (row.plan.goal.parentId) {
                      <code>{{ shortId(row.plan.goal.parentId) }}</code>
                      @if (row.plan.parentGoalName) {
                        <span class="meta-note">{{ row.plan.parentGoalName }}</span>
                      }
                    } @else {
                      <code>null</code><span class="meta-note">Top-level goal</span>
                    }
                  </dd>
                </div>
              </dl>

              <div class="plan-progress">
                <div class="progress-line">
                  <span>
                    {{ row.plan.doneLeafCount }}/{{ row.plan.leafCount }} action blocks done
                  </span>
                  <span>
                    {{ row.plan.sessionCount }} focus blocks ·
                    {{ formatMinutes(row.plan.scheduledMinutes) }} · {{ row.plan.progressPercent }}%
                  </span>
                </div>
                <progress
                  class="progress-bar"
                  max="100"
                  [value]="row.plan.progressPercent"
                  [attr.aria-label]="row.plan.goal.name + ' breakdown progress'"
                ></progress>
              </div>
            </header>

            <div class="roots">
              @if (row.plan.roots.length === 0) {
                <p class="empty-note">
                  Fix the goal’s Start Date and End Date in Goals to generate its breakdown.
                </p>
              }
              @for (item of row.plan.roots; track item.id) {
                <details
                  class="plan-node"
                  [class.node-milestone]="item.kind === 'milestone'"
                  [class.is-done]="item.done"
                  [class.is-conflict]="item.chip.key === 'blocked'"
                >
                  <summary class="node-summary">
                    <span class="node-caret" aria-hidden="true">
                      <app-icon name="chevron-down" [size]="14" />
                    </span>
                    <span class="node-main">
                      <span class="node-title-row">
                        <span class="node-kind">
                          {{ item.kind === 'milestone' ? 'Milestone' : 'Action block' }}
                        </span>
                        <span class="node-name">{{ item.name }}</span>
                      </span>
                      <span class="node-sub">
                        <span>{{ item.startDate }} → {{ item.endDate }}</span>
                        <span aria-hidden="true">·</span>
                        <span>{{ frequencyLabel(item.frequency) }}</span>
                        <span aria-hidden="true">·</span>
                        <span>{{ breakdownLabel(item.breakdownMethod) }}</span>
                        @if (item.kind === 'milestone') {
                          <span aria-hidden="true">·</span>
                          <span>
                            {{ item.children.length }} child task{{
                              item.children.length === 1 ? '' : 's'
                            }}
                          </span>
                        } @else if (item.sessions.length > 0) {
                          <span aria-hidden="true">·</span>
                          <span>{{ sessionSummary(item) }}</span>
                        }
                      </span>
                    </span>
                    <span class="node-side">
                      <span class="node-progress">{{ item.doneCount }}/{{ item.totalCount }}</span>
                      <span [class]="'plan-chip status-' + item.chip.key">
                        <span class="chip-shape" aria-hidden="true"></span>{{ item.chip.label }}
                      </span>
                    </span>
                  </summary>

                  <div class="node-body">
                    <p class="node-note">{{ item.chip.description }}</p>

                    @if (item.kind === 'milestone') {
                      @if (item.children.length > 0) {
                        <ul class="child-list">
                          @for (child of item.children; track child.id) {
                            <li>
                              <details class="child-node" [class.is-done]="child.done">
                                <summary class="child-summary">
                                  <span class="node-caret" aria-hidden="true">
                                    <app-icon name="chevron-down" [size]="12" />
                                  </span>
                                  <span class="child-main">
                                    <span class="child-name">{{ child.name }}</span>
                                    <span class="child-sub">
                                      {{ child.startDate }} → {{ child.endDate }} ·
                                      {{ frequencyLabel(child.frequency) }}
                                    </span>
                                  </span>
                                  <span class="child-side">
                                    @if (child.sessions[0]; as session) {
                                      <span class="session-pill">
                                        {{ session.date }} · {{ formatRange(session) }}
                                      </span>
                                    } @else {
                                      <span class="session-pill session-missing">No free slot</span>
                                    }
                                    <span [class]="'plan-chip status-' + child.chip.key">
                                      <span class="chip-shape" aria-hidden="true"></span
                                      >{{ child.chip.label }}
                                    </span>
                                  </span>
                                </summary>
                                <div class="child-body">
                                  <p class="node-note">{{ child.chip.description }}</p>
                                  <ng-container
                                    *ngTemplateOutlet="itemFields; context: { $implicit: child }"
                                  ></ng-container>
                                  <ng-container
                                    *ngTemplateOutlet="itemSessions; context: { $implicit: child }"
                                  ></ng-container>
                                  <ng-container
                                    *ngTemplateOutlet="itemIssues; context: { $implicit: child }"
                                  ></ng-container>
                                  <div class="node-actions">
                                    <button
                                      type="button"
                                      class="btn btn-sm"
                                      [attr.aria-label]="
                                        (child.done ? 'Reopen task: ' : 'Mark task done: ') +
                                        child.name
                                      "
                                      (click)="toggleItem(row.plan.goal, child)"
                                    >
                                      <app-icon
                                        [name]="child.done ? 'reset' : 'check'"
                                        [size]="14"
                                      />
                                      {{ child.done ? 'Reopen task' : 'Mark done' }}
                                    </button>
                                  </div>
                                </div>
                              </details>
                            </li>
                          }
                        </ul>
                      }
                      <div class="node-actions">
                        <button
                          type="button"
                          class="btn btn-sm"
                          [attr.aria-label]="
                            (item.done ? 'Reopen milestone: ' : 'Mark milestone done: ') + item.name
                          "
                          (click)="toggleItem(row.plan.goal, item)"
                        >
                          <app-icon [name]="item.done ? 'reset' : 'check'" [size]="14" />
                          {{ item.done ? 'Reopen milestone' : 'Mark milestone done' }}
                        </button>
                      </div>
                    } @else {
                      <ng-container
                        *ngTemplateOutlet="itemFields; context: { $implicit: item }"
                      ></ng-container>
                      <ng-container
                        *ngTemplateOutlet="itemSessions; context: { $implicit: item }"
                      ></ng-container>
                      <ng-container
                        *ngTemplateOutlet="itemIssues; context: { $implicit: item }"
                      ></ng-container>
                      <div class="node-actions">
                        <button
                          type="button"
                          class="btn btn-sm"
                          [attr.aria-label]="
                            (item.done ? 'Reopen action block: ' : 'Mark action block done: ') +
                            item.name
                          "
                          (click)="toggleItem(row.plan.goal, item)"
                        >
                          <app-icon [name]="item.done ? 'reset' : 'check'" [size]="14" />
                          {{ item.done ? 'Reopen action block' : 'Mark done' }}
                        </button>
                      </div>
                    }
                  </div>
                </details>
              }
            </div>

            <details
              class="validation-log"
              [class.has-issues]="row.plan.validation.issues.length > 0"
            >
              <summary>
                <span class="disclosure-title">Validation log</span>
                <span class="disclosure-meta">
                  {{ issueSummary(row.plan) }} · {{ row.plan.sessionCount }} focus blocks ·
                  {{ formatMinutes(row.plan.scheduledMinutes) }}
                </span>
              </summary>
              <div class="log-body">
                @if (row.plan.validation.issues.length === 0) {
                  <p class="validation-ok">
                    <app-icon name="check" [size]="14" />
                    <span>
                      Child dates sit inside parent bounds, dependencies run in order, and no
                      DeepWork session overlaps another task or an existing focus block.
                    </span>
                  </p>
                } @else {
                  <ul class="issue-list">
                    @for (issue of row.plan.validation.issues; track issue.code + issue.message) {
                      <li class="issue" [attr.data-severity]="issue.severity">
                        <span class="issue-kind">
                          {{ issue.severity === 'error' ? 'Conflict' : 'Overlap' }}
                        </span>
                        <p class="issue-message">{{ issue.message }}</p>
                        <p class="issue-suggestion">
                          <strong>Suggestion:</strong> {{ issue.suggestion }}
                        </p>
                      </li>
                    }
                  </ul>
                }
              </div>
            </details>

            <footer class="plan-actions">
              @if (isSuggested(row.plan.goal.id)) {
                <button
                  type="button"
                  class="btn btn-primary"
                  [attr.aria-label]="'Track goal: ' + row.plan.goal.name"
                  (click)="trackGoal(row.plan.goal)"
                >
                  <app-icon name="plus" [size]="15" />
                  Track goal
                </button>
                <span class="footer-note">Preview built from your extracted goal signals.</span>
              } @else {
                <span class="tracked-state">
                  <app-icon name="check" [size]="14" />
                  Tracked goal
                </span>
              }
              <a class="btn" routerLink="/goals">Edit in Goals</a>
            </footer>
          </article>
        }
      </div>
    }

    <ng-template #itemFields let-item>
      <dl class="field-grid">
        <div>
          <dt>Task Name</dt>
          <dd>{{ item.name }}</dd>
        </div>
        <div>
          <dt>Start Date</dt>
          <dd>{{ item.startDate }}</dd>
        </div>
        <div>
          <dt>End Date</dt>
          <dd>{{ item.endDate }}</dd>
        </div>
        <div>
          <dt>Frequency</dt>
          <dd>{{ frequencyLabel(item.frequency) }}</dd>
        </div>
        <div>
          <dt>Breakdown Method</dt>
          <dd>{{ breakdownLabel(item.breakdownMethod) }}</dd>
        </div>
        <div>
          <dt>Relational Parent ID</dt>
          <dd>
            <code>{{ shortId(item.parentId) }}</code>
            <span class="meta-note">{{ item.parentName }}</span>
          </dd>
        </div>
      </dl>
      <p class="dependency-line">
        <strong>Depends on:</strong>
        @if (item.dependencyNames.length > 0) {
          {{ item.dependencyNames.join(', ') }}
        } @else {
          None — this is the first step
        }
      </p>
    </ng-template>

    <ng-template #itemSessions let-item>
      <div class="session-box">
        <h4 class="detail-title">Scheduled deep-focus blocks</h4>
        @if (item.sessions.length > 0) {
          <ul class="session-list">
            @for (session of item.sessions; track session.id) {
              <li class="session-item">
                <app-icon name="clock" [size]="14" />
                <span>{{ session.date }} · {{ formatRange(session) }}</span>
                <span class="meta-note">{{ sessionMinutes(session) }} min reserved</span>
              </li>
            }
          </ul>
        } @else {
          <p class="validation-warn">
            No free slot was found inside this item’s window. Free a focus block or widen the dates
            to schedule it.
          </p>
        }
      </div>
    </ng-template>

    <ng-template #itemIssues let-item>
      <div class="validation-box">
        <h4 class="detail-title">Auto-Validation Rules (Timeline Overlaps)</h4>
        @if (item.issues.length === 0) {
          <p class="validation-ok">
            <app-icon name="check" [size]="14" />
            <span>
              Inside parent bounds, dependencies finish first, and its session has no collisions.
            </span>
          </p>
        } @else {
          <ul class="issue-list">
            @for (issue of item.issues; track issue.code + issue.message) {
              <li class="issue" [attr.data-severity]="issue.severity">
                <span class="issue-kind">
                  {{ issue.severity === 'error' ? 'Conflict' : 'Overlap' }}
                </span>
                <p class="issue-message">{{ issue.message }}</p>
                <p class="issue-suggestion"><strong>Suggestion:</strong> {{ issue.suggestion }}</p>
              </li>
            }
          </ul>
        }
      </div>
    </ng-template>
  `,
  styles: [
    `
      :host {
        display: block;
        --plan-info: #60a5fa;
        --plan-info-bg: rgba(96, 165, 250, 0.14);
        --plan-info-border: rgba(96, 165, 250, 0.38);
      }

      :host-context(html[data-theme='light']),
      :host-context(html.theme-light) {
        --plan-info: #2563eb;
        --plan-info-bg: rgba(37, 99, 235, 0.1);
        --plan-info-border: rgba(37, 99, 235, 0.34);
      }

      @media (prefers-color-scheme: light) {
        :host-context(html[data-theme='auto']) {
          --plan-info: #2563eb;
          --plan-info-bg: rgba(37, 99, 235, 0.1);
          --plan-info-border: rgba(37, 99, 235, 0.34);
        }
      }

      .header-stats {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }

      .stat-pill {
        display: flex;
        flex-direction: column;
        gap: 1px;
        min-width: 88px;
        padding: 8px 14px;
        border-radius: var(--radius-lg);
        background: var(--glass-bg);
        border: 1px solid var(--glass-border);
      }

      .stat-value {
        font-size: 16px;
        font-weight: 700;
        color: var(--color-text-primary);
        font-variant-numeric: tabular-nums;
      }

      .stat-label {
        font-size: 12px;
        font-weight: 600;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: var(--color-text-muted);
      }

      .btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 8px 13px;
        border-radius: 9px;
        border: 1px solid var(--glass-border);
        background: var(--glass-bg);
        color: var(--color-text-secondary);
        font: inherit;
        font-size: 13px;
        font-weight: 650;
        line-height: 1.25;
        text-decoration: none;
        cursor: pointer;
        transition:
          background 0.2s,
          border-color 0.2s,
          color 0.2s;
      }

      .btn:hover {
        background: var(--glass-bg-hover);
        color: var(--color-text-primary);
      }

      .btn-primary {
        border-color: rgba(139, 92, 246, 0.48);
        background: linear-gradient(135deg, rgba(139, 92, 246, 0.28), rgba(6, 182, 212, 0.18));
        color: var(--color-text-primary);
      }

      .btn-primary:hover {
        border-color: rgba(139, 92, 246, 0.7);
        background: linear-gradient(135deg, rgba(139, 92, 246, 0.38), rgba(6, 182, 212, 0.26));
      }

      .btn-sm {
        padding: 6px 10px;
        font-size: 12px;
      }

      .legend {
        display: flex;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
        margin-bottom: var(--space-lg);
      }

      .legend-title {
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: var(--color-text-muted);
      }

      .legend-list {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        list-style: none;
        margin: 0;
        padding: 0;
      }

      .daily-breakdown {
        margin-bottom: var(--space-lg);
        padding: 20px;
        border-radius: var(--radius-xl);
        background: var(--glass-bg);
        border: 1px solid var(--glass-border);
        backdrop-filter: blur(var(--glass-blur));
        box-shadow: var(--glass-shadow);
        min-width: 0;
      }

      .daily-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 14px 22px;
        flex-wrap: wrap;
      }

      .daily-heading {
        min-width: 0;
        flex: 1 1 320px;
      }

      .daily-eyebrow {
        display: block;
        margin-bottom: 4px;
        font-size: 12px;
        font-weight: 750;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: var(--color-accent-secondary);
      }

      .daily-title {
        margin: 0;
        font-size: 19px;
        font-weight: 750;
        line-height: 1.3;
        color: var(--color-text-primary);
      }

      .daily-desc {
        margin: 5px 0 0;
        max-width: 72ch;
        font-size: 13px;
        line-height: 1.5;
        color: var(--color-text-muted);
      }

      .daily-stats {
        display: grid;
        grid-template-columns: repeat(4, minmax(76px, auto));
        gap: 8px;
        margin: 0;
      }

      .daily-stat {
        padding: 8px 12px;
        border-radius: var(--radius-lg);
        border: 1px solid var(--glass-border);
        background: rgba(148, 163, 184, 0.06);
      }

      .daily-stat dt {
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--color-text-muted);
        white-space: nowrap;
      }

      .daily-stat dd {
        margin: 2px 0 0;
        font-size: 15px;
        font-weight: 700;
        color: var(--color-text-primary);
        font-variant-numeric: tabular-nums;
      }

      .daily-chip-row {
        display: flex;
        align-items: center;
        gap: 8px 12px;
        flex-wrap: wrap;
        margin-top: 14px;
        padding-top: 12px;
        border-top: 1px solid var(--glass-border);
      }

      .daily-label {
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--color-text-muted);
      }

      .daily-chip-legend {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        list-style: none;
        margin: 0;
        padding: 0;
      }

      .daily-window {
        margin-left: auto;
        font-size: 12px;
        color: var(--color-text-muted);
        font-variant-numeric: tabular-nums;
      }

      .daily-chip {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 3px 9px;
        border-radius: var(--radius-pill);
        border: 1px solid transparent;
        font-family: var(--font-mono, monospace);
        font-size: 12px;
        font-weight: 700;
        line-height: 1.3;
        white-space: nowrap;
      }

      .daily-chip.status-todo {
        color: var(--color-text-secondary);
        background: rgba(148, 163, 184, 0.12);
        border-color: rgba(148, 163, 184, 0.34);
      }

      .daily-chip.status-in_progress {
        color: var(--plan-info);
        background: var(--plan-info-bg);
        border-color: var(--plan-info-border);
      }

      .daily-chip.status-completed {
        color: var(--color-success);
        background: rgba(52, 211, 153, 0.12);
        border-color: rgba(52, 211, 153, 0.38);
      }

      .daily-empty {
        margin: 14px 0 0;
        padding: 14px;
        border-radius: var(--radius-md);
        border: 1px dashed var(--glass-border);
        font-size: 13px;
        line-height: 1.55;
        color: var(--color-text-muted);
      }

      .daily-matrix {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 8px;
        margin-top: 14px;
      }

      .matrix-cell {
        display: flex;
        flex-direction: column;
        gap: 3px;
        padding: 9px 11px;
        border-radius: var(--radius-lg);
        border: 1px solid var(--glass-border);
        border-left-width: 3px;
        background: rgba(255, 255, 255, 0.025);
        min-width: 0;
      }

      .matrix-cell[data-quadrant='urgent-important'] {
        border-left-color: #f87171;
      }

      .matrix-cell[data-quadrant='important'] {
        border-left-color: #a78bfa;
      }

      .matrix-cell[data-quadrant='urgent'] {
        border-left-color: #fbbf24;
      }

      .matrix-cell[data-quadrant='neither'] {
        border-left-color: #9ca3af;
      }

      .matrix-cell.is-empty {
        opacity: 0.62;
      }

      .matrix-label {
        font-size: 12px;
        font-weight: 750;
        color: var(--color-text-primary);
      }

      .matrix-meta {
        font-size: 12px;
        line-height: 1.4;
        color: var(--color-text-muted);
        font-variant-numeric: tabular-nums;
      }

      .daily-validation {
        margin-top: 12px;
        border-radius: var(--radius-lg);
        border: 1px solid var(--glass-border);
        background: rgba(52, 211, 153, 0.04);
      }

      .daily-validation.has-issues {
        background: rgba(251, 191, 36, 0.04);
      }

      .daily-validation > summary {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        padding: 10px 12px;
        cursor: pointer;
        list-style: none;
      }

      .daily-validation > summary::-webkit-details-marker {
        display: none;
      }

      .daily-issue-list {
        padding: 0 12px 12px;
      }

      .daily-validation-ok {
        display: flex;
        align-items: flex-start;
        gap: 7px;
        margin: 12px 0 0;
        padding: 9px 12px;
        border-radius: var(--radius-md);
        border: 1px solid rgba(52, 211, 153, 0.28);
        background: rgba(52, 211, 153, 0.07);
        color: var(--color-success);
        font-size: 12px;
        line-height: 1.5;
      }

      .daily-sprints {
        display: grid;
        gap: 8px;
        margin-top: 12px;
      }

      .daily-sprint {
        border-radius: var(--radius-lg);
        border: 1px solid var(--glass-border);
        background: rgba(255, 255, 255, 0.025);
        min-width: 0;
      }

      .daily-sprint.is-selected {
        border-color: rgba(139, 92, 246, 0.5);
      }

      .daily-sprint.is-completed {
        opacity: 0.82;
      }

      .daily-sprint-summary {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 11px 12px;
        cursor: pointer;
        list-style: none;
      }

      .daily-sprint-summary::-webkit-details-marker {
        display: none;
      }

      .sprint-main {
        display: flex;
        flex-direction: column;
        gap: 3px;
        flex: 1 1 auto;
        min-width: 0;
      }

      .sprint-title-row {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        min-width: 0;
      }

      .sprint-title {
        font-size: 14px;
        font-weight: 700;
        color: var(--color-text-primary);
        overflow-wrap: anywhere;
      }

      .sprint-sub {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
        font-size: 12px;
        line-height: 1.4;
        color: var(--color-text-muted);
        font-variant-numeric: tabular-nums;
      }

      .matrix-badge {
        display: inline-flex;
        align-items: center;
        padding: 2px 7px;
        border-radius: var(--radius-pill);
        border: 1px solid var(--glass-border);
        background: var(--glass-bg);
        font-size: 12px;
        font-weight: 700;
        color: var(--color-text-secondary);
        white-space: nowrap;
      }

      .daily-sprint-body {
        padding: 0 12px 12px 34px;
      }

      .daily-step-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        gap: 8px;
      }

      .daily-step {
        display: grid;
        gap: 9px;
        padding: 10px 12px;
        border-radius: var(--radius-md);
        border: 1px solid var(--glass-border);
        background: rgba(255, 255, 255, 0.03);
        min-width: 0;
      }

      .daily-step.is-selected {
        border-color: rgba(96, 165, 250, 0.55);
      }

      .daily-step.is-completed {
        background: rgba(148, 163, 184, 0.05);
        opacity: 0.88;
      }

      .daily-step-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }

      .daily-step-title {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        min-width: 0;
      }

      .step-index {
        font-size: 12px;
        font-weight: 800;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--color-accent-secondary);
        white-space: nowrap;
      }

      .step-name {
        font-size: 13px;
        font-weight: 700;
        color: var(--color-text-primary);
        overflow-wrap: anywhere;
      }

      .daily-step-side {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }

      .marker-pill {
        display: inline-flex;
        align-items: center;
        padding: 3px 7px;
        border-radius: var(--radius-pill);
        border: 1px solid rgba(96, 165, 250, 0.3);
        background: rgba(96, 165, 250, 0.1);
        color: var(--plan-info);
        font-size: 12px;
        font-weight: 650;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }

      .daily-step-fields {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 8px 12px;
        margin: 0;
        padding: 9px 11px;
        border-radius: var(--radius-md);
        background: rgba(148, 163, 184, 0.06);
        border: 1px solid var(--glass-border);
      }

      .daily-step-fields > div {
        min-width: 0;
      }

      .daily-step-fields dt {
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--color-text-muted);
      }

      .daily-step-fields dd {
        margin: 2px 0 0;
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 5px;
        font-size: 12px;
        line-height: 1.45;
        color: var(--color-text-primary);
        overflow-wrap: anywhere;
      }

      .daily-step-fields code,
      .daily-step-completed-meta code {
        font-family: var(--font-mono, monospace);
        font-size: 12px;
        padding: 1px 5px;
        border-radius: 5px;
        background: rgba(148, 163, 184, 0.14);
        color: var(--color-text-secondary);
      }

      .actual-input {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 12px;
        color: var(--color-text-muted);
      }

      .actual-input input {
        width: 64px;
        padding: 4px 7px;
        border-radius: 7px;
        border: 1px solid var(--glass-border);
        background: rgba(148, 163, 184, 0.08);
        color: var(--color-text-primary);
        font: inherit;
        font-variant-numeric: tabular-nums;
      }

      .actual-input input:focus-visible {
        outline: 2px solid var(--color-accent-secondary);
        outline-offset: 1px;
      }

      .break-flag {
        display: inline-flex;
        align-items: center;
        padding: 2px 6px;
        border-radius: var(--radius-pill);
        border: 1px solid rgba(251, 191, 36, 0.35);
        background: rgba(251, 191, 36, 0.1);
        color: var(--color-warning);
        font-size: 12px;
        font-weight: 700;
      }

      .daily-step-issues {
        list-style: none;
        margin: 0;
        padding: 8px 10px;
        display: grid;
        gap: 5px;
        border-radius: var(--radius-sm);
        border: 1px solid rgba(251, 191, 36, 0.3);
        background: rgba(251, 191, 36, 0.08);
        font-size: 12px;
        line-height: 1.45;
        color: var(--color-text-primary);
      }

      .daily-step-issues li[data-severity='error'] {
        color: var(--color-danger);
      }

      .daily-step-issues span {
        display: block;
        color: var(--color-text-secondary);
      }

      .daily-step-completed-meta {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
        font-size: 12px;
        color: var(--color-text-muted);
        font-variant-numeric: tabular-nums;
      }

      .daily-breakdown .node-actions {
        margin: 0;
      }

      .daily-breakdown .btn-primary {
        color: var(--color-text-primary);
      }

      @media (max-width: 1100px) {
        .daily-stats {
          grid-template-columns: repeat(2, minmax(76px, auto));
        }

        .daily-matrix {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }

        .daily-step-fields {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }

      @media (max-width: 640px) {
        .daily-breakdown {
          padding: 15px;
        }

        .daily-stats,
        .daily-matrix,
        .daily-step-fields {
          grid-template-columns: 1fr;
        }

        .daily-window {
          margin-left: 0;
        }

        .daily-sprint-body {
          padding-left: 12px;
        }

        .daily-sprint-summary {
          align-items: flex-start;
          flex-wrap: wrap;
        }
      }

      .plan-chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 9px;
        border-radius: var(--radius-pill);
        border: 1px solid transparent;
        font-size: 12px;
        font-weight: 700;
        line-height: 1.25;
        white-space: nowrap;
      }

      .chip-shape {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: currentColor;
        flex-shrink: 0;
      }

      .plan-chip.status-on-track {
        color: var(--color-success);
        background: rgba(52, 211, 153, 0.12);
        border-color: rgba(52, 211, 153, 0.38);
      }

      .plan-chip.status-at-risk {
        color: var(--color-warning);
        background: rgba(251, 191, 36, 0.12);
        border-color: rgba(251, 191, 36, 0.38);
      }

      .plan-chip.status-blocked {
        color: var(--color-danger);
        background: rgba(248, 113, 113, 0.12);
        border-color: rgba(248, 113, 113, 0.38);
      }

      .plan-chip.status-scheduled {
        color: var(--plan-info);
        background: var(--plan-info-bg);
        border-color: var(--plan-info-border);
      }

      .plan-chip.status-done {
        color: var(--color-text-muted);
        background: rgba(148, 163, 184, 0.12);
        border-color: rgba(148, 163, 184, 0.32);
      }

      .notice {
        margin: 0 0 var(--space-md);
        padding: 10px 12px;
        border-radius: var(--radius-md);
        border: 1px solid rgba(52, 211, 153, 0.32);
        background: rgba(52, 211, 153, 0.09);
        color: var(--color-text-primary);
        font-size: 13px;
        line-height: 1.5;
      }

      .panel {
        padding: 16px 20px;
        margin-bottom: var(--space-lg);
        border-radius: var(--radius-xl);
        background: var(--glass-bg);
        border: 1px solid var(--glass-border);
        backdrop-filter: blur(var(--glass-blur));
        box-shadow: var(--glass-shadow);
      }

      .guide-summary {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
        cursor: pointer;
        list-style: none;
      }

      .guide-summary::-webkit-details-marker {
        display: none;
      }

      .guide-title {
        font-size: 14px;
        font-weight: 700;
        color: var(--color-text-primary);
      }

      .disclosure-meta {
        font-size: 12px;
        color: var(--color-text-muted);
      }

      .guide-body {
        margin-top: 12px;
        padding-top: 12px;
        border-top: 1px solid var(--glass-border);
      }

      .guide-list {
        margin: 0;
        padding-left: 18px;
        display: grid;
        gap: 8px;
        font-size: 13px;
        line-height: 1.55;
        color: var(--color-text-secondary);
      }

      .guide-list strong {
        color: var(--color-text-primary);
      }

      .loading {
        margin: 0 0 var(--space-lg);
        color: var(--color-text-muted);
        font-size: 13px;
      }

      .empty {
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        gap: 10px;
        padding: 40px 24px;
        border-radius: var(--radius-xl);
        background: var(--glass-bg);
        border: 1px dashed var(--glass-border);
      }

      .empty-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 58px;
        height: 58px;
        border-radius: 50%;
        background: rgba(139, 92, 246, 0.14);
        color: var(--color-accent-secondary);
      }

      .empty h2 {
        margin: 0;
        font-size: 18px;
        color: var(--color-text-primary);
      }

      .empty p {
        margin: 0;
        max-width: 58ch;
        font-size: 13px;
        line-height: 1.55;
        color: var(--color-text-muted);
      }

      .empty-actions {
        margin-top: 6px;
      }

      .plan-list {
        display: grid;
        gap: var(--space-lg);
      }

      .plan-card {
        padding: 20px;
        border-radius: var(--radius-xl);
        background: var(--glass-bg);
        border: 1px solid var(--glass-border);
        backdrop-filter: blur(var(--glass-blur));
        box-shadow: var(--glass-shadow);
        min-width: 0;
      }

      .plan-card.child-plan {
        margin-left: calc(min(var(--plan-depth, 0), 2) * 22px);
        border-left: 3px solid rgba(139, 92, 246, 0.45);
      }

      .plan-head {
        display: grid;
        grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
        gap: 14px 22px;
        align-items: start;
      }

      .plan-heading {
        min-width: 0;
      }

      .badge-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        margin-bottom: 8px;
      }

      .domain-badge,
      .origin-badge,
      .strategy-badge,
      .direct-badge,
      .hierarchy-badge {
        display: inline-flex;
        align-items: center;
        padding: 4px 8px;
        border-radius: var(--radius-pill);
        border: 1px solid var(--glass-border);
        font-size: 12px;
        font-weight: 650;
        line-height: 1.2;
        color: var(--color-text-secondary);
        background: var(--glass-bg);
        white-space: nowrap;
      }

      .domain-badge[data-domain='professional'] {
        color: #93c5fd;
        border-color: rgba(147, 197, 253, 0.35);
        background: rgba(96, 165, 250, 0.1);
      }

      .domain-badge[data-domain='personal'] {
        color: #f9a8d4;
        border-color: rgba(249, 168, 212, 0.35);
        background: rgba(244, 114, 182, 0.1);
      }

      .strategy-badge {
        color: #c4b5fd;
        border-color: rgba(196, 181, 253, 0.32);
        background: rgba(139, 92, 246, 0.12);
      }

      .direct-badge {
        color: var(--color-warning);
        border-color: rgba(251, 191, 36, 0.35);
        background: rgba(251, 191, 36, 0.1);
      }

      .hierarchy-badge {
        color: #a5b4fc;
      }

      .plan-title {
        margin: 0;
        font-size: 19px;
        font-weight: 750;
        line-height: 1.3;
        color: var(--color-text-primary);
        overflow-wrap: anywhere;
      }

      .plan-desc {
        margin: 5px 0 0;
        font-size: 13px;
        line-height: 1.5;
        color: var(--color-text-muted);
      }

      .plan-meta {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px 14px;
        margin: 0;
      }

      .meta-item {
        min-width: 0;
      }

      .meta-item.meta-wide {
        grid-column: 1 / -1;
      }

      .meta-item dt {
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--color-text-muted);
      }

      .meta-item dd {
        margin: 2px 0 0;
        display: flex;
        align-items: baseline;
        gap: 6px;
        flex-wrap: wrap;
        font-size: 13px;
        color: var(--color-text-primary);
        overflow-wrap: anywhere;
      }

      .meta-item code,
      .field-grid code {
        font-family: var(--font-mono, monospace);
        font-size: 12px;
        padding: 1px 5px;
        border-radius: 5px;
        background: rgba(148, 163, 184, 0.14);
        color: var(--color-text-secondary);
      }

      .meta-note {
        font-size: 12px;
        color: var(--color-text-muted);
      }

      .plan-progress {
        grid-column: 1 / -1;
      }

      .progress-line {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        margin-bottom: 6px;
        font-size: 12px;
        color: var(--color-text-muted);
        font-variant-numeric: tabular-nums;
      }

      .progress-bar {
        appearance: none;
        border: 0 solid;
        overflow: clip;
        display: block;
        width: 100%;
        height: 8px;
        border-radius: 1e5px;
        background: rgba(148, 163, 184, 0.18);
      }

      .progress-bar::-webkit-progress-bar {
        background: transparent;
      }

      .progress-bar::-webkit-progress-value {
        background: linear-gradient(90deg, #8b5cf6, #06b6d4);
        border-radius: 1e5px;
      }

      .progress-bar::-moz-progress-bar {
        background: linear-gradient(90deg, #8b5cf6, #06b6d4);
        border-radius: 1e5px;
      }

      .roots {
        display: grid;
        gap: 8px;
        margin-top: 16px;
      }

      .empty-note {
        margin: 0;
        padding: 12px;
        border-radius: var(--radius-md);
        border: 1px dashed var(--glass-border);
        color: var(--color-text-muted);
        font-size: 13px;
      }

      .plan-node,
      .child-node {
        border-radius: var(--radius-lg);
        border: 1px solid var(--glass-border);
        background: rgba(255, 255, 255, 0.025);
        min-width: 0;
      }

      .plan-node.is-done,
      .child-node.is-done {
        opacity: 0.82;
      }

      .plan-node.is-conflict {
        border-color: rgba(248, 113, 113, 0.35);
      }

      .node-summary,
      .child-summary {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 11px 12px;
        cursor: pointer;
        list-style: none;
      }

      .node-summary::-webkit-details-marker,
      .child-summary::-webkit-details-marker {
        display: none;
      }

      .node-caret {
        display: inline-flex;
        flex-shrink: 0;
        color: var(--color-text-muted);
        transition: transform 0.18s ease;
      }

      details[open] > summary .node-caret {
        transform: rotate(180deg);
      }

      @media (prefers-reduced-motion: reduce) {
        .node-caret {
          transition: none;
        }
      }

      .node-main,
      .child-main {
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
        flex: 1 1 auto;
      }

      .node-title-row {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        min-width: 0;
      }

      .node-kind {
        font-size: 12px;
        font-weight: 800;
        letter-spacing: 0.07em;
        text-transform: uppercase;
        color: var(--color-accent-secondary);
        flex-shrink: 0;
      }

      .node-name,
      .child-name {
        font-size: 14px;
        font-weight: 700;
        color: var(--color-text-primary);
        overflow-wrap: anywhere;
      }

      .node-sub,
      .child-sub {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
        font-size: 12px;
        line-height: 1.4;
        color: var(--color-text-muted);
      }

      .node-side,
      .child-side {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 8px;
        flex-wrap: wrap;
        flex-shrink: 0;
      }

      .node-progress {
        font-size: 12px;
        font-weight: 650;
        color: var(--color-text-muted);
        font-variant-numeric: tabular-nums;
      }

      .node-body {
        padding: 0 12px 12px 36px;
        display: grid;
        gap: 10px;
      }

      .node-note {
        margin: 0;
        font-size: 12px;
        line-height: 1.5;
        color: var(--color-text-muted);
      }

      .child-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        gap: 7px;
      }

      .child-node {
        background: rgba(255, 255, 255, 0.035);
      }

      .child-summary {
        padding: 9px 10px;
        gap: 8px;
      }

      .child-side {
        gap: 6px;
      }

      .child-body {
        padding: 2px 12px 12px 30px;
        display: grid;
        gap: 10px;
      }

      .session-pill {
        display: inline-flex;
        align-items: center;
        padding: 3px 7px;
        border-radius: var(--radius-pill);
        border: 1px solid rgba(96, 165, 250, 0.3);
        background: rgba(96, 165, 250, 0.1);
        color: var(--plan-info);
        font-size: 12px;
        font-weight: 650;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }

      .session-pill.session-missing {
        border-color: rgba(248, 113, 113, 0.35);
        background: rgba(248, 113, 113, 0.1);
        color: var(--color-danger);
      }

      .field-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px 12px;
        margin: 0;
        padding: 10px 12px;
        border-radius: var(--radius-md);
        background: rgba(148, 163, 184, 0.06);
        border: 1px solid var(--glass-border);
      }

      .field-grid > div {
        min-width: 0;
      }

      .field-grid dt {
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--color-text-muted);
      }

      .field-grid dd {
        margin: 2px 0 0;
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 5px;
        font-size: 13px;
        line-height: 1.4;
        color: var(--color-text-primary);
        overflow-wrap: anywhere;
      }

      .dependency-line {
        margin: 0;
        padding: 8px 10px;
        border-radius: var(--radius-md);
        background: rgba(139, 92, 246, 0.07);
        border: 1px solid rgba(139, 92, 246, 0.2);
        font-size: 12px;
        line-height: 1.5;
        color: var(--color-text-secondary);
        overflow-wrap: anywhere;
      }

      .dependency-line strong {
        color: var(--color-text-primary);
      }

      .detail-title {
        margin: 0 0 6px;
        font-size: 12px;
        font-weight: 750;
        letter-spacing: 0.03em;
        color: var(--color-text-primary);
      }

      .session-box,
      .validation-box {
        padding: 10px 12px;
        border-radius: var(--radius-md);
        border: 1px solid var(--glass-border);
        background: rgba(255, 255, 255, 0.02);
      }

      .session-list,
      .issue-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        gap: 6px;
      }

      .session-item {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
        font-size: 12px;
        color: var(--color-text-primary);
        font-variant-numeric: tabular-nums;
      }

      .validation-ok,
      .validation-warn {
        display: flex;
        align-items: flex-start;
        gap: 7px;
        margin: 0;
        font-size: 12px;
        line-height: 1.5;
      }

      .validation-ok {
        color: var(--color-success);
      }

      .validation-warn {
        color: var(--color-danger);
      }

      .validation-ok app-icon,
      .validation-warn app-icon {
        margin-top: 1px;
      }

      .issue {
        display: grid;
        gap: 3px;
        padding: 8px 10px;
        border-radius: var(--radius-sm);
        border: 1px solid rgba(251, 191, 36, 0.3);
        background: rgba(251, 191, 36, 0.08);
      }

      .issue[data-severity='error'] {
        border-color: rgba(248, 113, 113, 0.35);
        background: rgba(248, 113, 113, 0.08);
      }

      .issue-kind {
        justify-self: start;
        font-size: 12px;
        font-weight: 800;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--color-warning);
      }

      .issue[data-severity='error'] .issue-kind {
        color: var(--color-danger);
      }

      .issue-message {
        margin: 0;
        font-size: 13px;
        line-height: 1.45;
        color: var(--color-text-primary);
        overflow-wrap: anywhere;
      }

      .issue-suggestion {
        margin: 0;
        font-size: 12px;
        line-height: 1.45;
        color: var(--color-text-secondary);
      }

      .validation-log {
        margin-top: 12px;
        border-radius: var(--radius-lg);
        border: 1px solid var(--glass-border);
        background: rgba(52, 211, 153, 0.04);
      }

      .validation-log.has-issues {
        background: rgba(251, 191, 36, 0.04);
      }

      .validation-log > summary {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        padding: 10px 12px;
        cursor: pointer;
        list-style: none;
      }

      .validation-log > summary::-webkit-details-marker {
        display: none;
      }

      .disclosure-title {
        font-size: 13px;
        font-weight: 700;
        color: var(--color-text-primary);
      }

      .log-body {
        padding: 0 12px 12px;
      }

      .node-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }

      .plan-actions {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 10px;
        margin-top: 12px;
        padding-top: 12px;
        border-top: 1px solid var(--glass-border);
      }

      .tracked-state {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        font-weight: 650;
        color: var(--color-success);
      }

      .footer-note {
        font-size: 12px;
        color: var(--color-text-muted);
        flex: 1 1 180px;
      }

      @media (max-width: 900px) {
        .plan-head {
          grid-template-columns: 1fr;
        }

        .field-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }

      @media (max-width: 640px) {
        .plan-card {
          padding: 15px;
        }

        .plan-card.child-plan {
          margin-left: 0;
        }

        .node-body {
          padding-left: 14px;
        }

        .child-body {
          padding-left: 14px;
        }

        .node-side,
        .child-side {
          justify-content: flex-start;
        }

        .node-summary,
        .child-summary {
          align-items: flex-start;
          flex-wrap: wrap;
        }

        .field-grid {
          grid-template-columns: 1fr;
        }
      }

      @media (forced-colors: active) {
        .plan-chip,
        .domain-badge,
        .origin-badge,
        .strategy-badge,
        .direct-badge,
        .hierarchy-badge,
        .session-pill,
        .issue,
        .validation-log {
          border-color: CanvasText;
        }

        .progress-bar {
          forced-color-adjust: none;
        }
      }
    `,
  ],
})
export class BreakdownComponent implements OnInit {
  private readonly db = inject(DbService);
  private readonly taskService = inject(TaskService);
  private readonly scheduleService = inject(ScheduleService);
  private readonly goalService = inject(GoalService);
  private readonly planState = inject(GoalPlanService);
  private readonly dailyState = inject(DailyBreakdownService);
  protected readonly i18n = inject(I18nService);

  /** Local day key at page load; the page's deterministic "today". */
  protected readonly today = localDateKey();

  protected readonly statusLegend = PLAN_STATUS_LEGEND;
  protected readonly dailyStatusChips = DAILY_STATUS_CHIPS;
  protected readonly breakdownLabels = PLAN_BREAKDOWN_LABELS;
  protected readonly domainLabels = GOAL_DOMAIN_LABELS;
  protected readonly frequencyLabel = formatPlanFrequency;
  protected readonly formatRange = formatBlockRange;
  protected readonly formatClock = formatDailyClock;
  protected readonly quadrantLabel = dailyQuadrantLabel;
  protected readonly shortId = shortPlanId;
  protected readonly sessionMinutes = sessionMinutes;

  protected readonly goals = this.goalService.goals;
  protected readonly loading = signal(true);
  protected readonly notice = signal('');
  private readonly localCandidates = signal<Goal[]>([]);

  /** Progressive-disclosure selection for the daily sprint list. */
  protected readonly selectedSprintId = signal<string | null>(null);
  protected readonly selectedSessionId = signal<string | null>(null);
  private readonly expandedDailySprintIds = signal<ReadonlySet<string>>(new Set());

  protected readonly trackedIds = computed(() => new Set(this.goals().map((goal) => goal.id)));

  /**
   * Tracked goals plus not-yet-tracked suggestions. Suggestions come from the
   * latest Goals-page extraction (including pasted logs) and from this page's
   * own local-records extraction, so opening Breakdown directly still works.
   */
  protected readonly combinedGoals = computed<Goal[]>(() => {
    const merged = new Map<string, Goal>();
    for (const goal of [
      ...this.goals(),
      ...this.planState.extractedCandidates(),
      ...this.localCandidates(),
    ]) {
      if (!goal || merged.has(goal.id)) continue;
      merged.set(goal.id, goal);
    }
    return [...merged.values()];
  });

  protected readonly planResult = computed(() =>
    buildBreakdownPlans(this.combinedGoals(), this.scheduleService.plannedFocusBlocks(), {
      today: this.today,
      dayStartMin: this.scheduleService.prefs().dayStart,
      dayEndMin: this.scheduleService.prefs().dayEnd,
      focusMinutes: this.scheduleService.focusMinutes(),
      snapMinutes: 5,
      doneIds: this.planState.doneIds(),
      locale: this.i18n.locale(),
    }),
  );

  /**
   * Today's macro objectives: open tasks from the Today list plus every open
   * leaf of a tracked goal whose reserved focus block falls on today. Suggested
   * (untracked) goal plans stay previews on the plan cards and do not claim
   * daily slots. Task estimates come from the day planner's reserved pomodoros
   * when there is more than one, otherwise from the priority quadrant's default
   * focus estimate.
   */
  protected readonly dailyObjectives = computed<DailyObjective[]>(() => {
    const today = this.today;
    const focusMinutes = this.scheduleService.focusMinutes();
    const scheduledToday = this.scheduleService.selectedDate() === today;
    const objectives = new Map<string, DailyObjective>();

    for (const task of this.taskService.todayTasks()) {
      if (task.status === 'done') continue;
      const quadrant = deriveDailyQuadrant(
        { quadrant: task.quadrant, priority: task.priority, deadline: task.deadline },
        today,
      );
      const reserved = scheduledToday ? this.scheduleService.pomodorosOf(task.id) : 1;
      const plannedMinutes = reserved > 1 ? reserved * focusMinutes : 0;
      objectives.set(task.id, {
        id: task.id,
        title: task.title,
        estimatedMinutes: plannedMinutes > 0 ? plannedMinutes : defaultDailyTaskEstimate(quadrant),
        quadrant,
        priority: task.priority,
        deadline: task.deadline,
        source: 'task',
        parentId: null,
        dependsOn: [],
      });
    }

    const planResult = this.planResult();
    const tracked = this.trackedIds();
    for (const goalPlan of planResult.plans) {
      if (!tracked.has(goalPlan.goal.id)) continue;
      const priority =
        goalPlan.goal.focusAlignment >= 75
          ? 1
          : goalPlan.goal.focusAlignment >= 55
            ? 2
            : goalPlan.goal.focusAlignment >= 35
              ? 3
              : 4;
      const quadrant = deriveDailyQuadrant({ priority, deadline: goalPlan.goal.endDate }, today);
      for (const leaf of goalPlan.leaves) {
        if (leaf.done || objectives.has(leaf.id)) continue;
        const todaysSessions = leaf.sessions.filter((session) => session.date === today);
        if (todaysSessions.length === 0) continue;
        const estimated = todaysSessions.reduce((sum, session) => sum + sessionMinutes(session), 0);
        objectives.set(leaf.id, {
          id: leaf.id,
          title: leaf.name,
          estimatedMinutes: estimated > 0 ? estimated : DAILY_FOCUS_INCREMENT_MINUTES,
          quadrant,
          priority,
          deadline: goalPlan.goal.endDate,
          source: 'goal',
          parentId: goalPlan.goal.id,
          dependsOn: [...leaf.dependsOn],
        });
      }
    }

    return [...objectives.values()];
  });

  /** Known and completed ids used to verify parent-child dependency links. */
  protected readonly dailyValidationContext = computed<DailyValidationContext>(() => {
    const planResult = this.planResult();
    const known = new Set<string>();
    const completed = new Set<string>();
    for (const item of planResult.allItems) known.add(item.id);
    for (const goalPlan of planResult.plans) {
      for (const leaf of goalPlan.leaves) {
        if (!leaf.done) continue;
        known.add(leaf.id);
        completed.add(leaf.id);
      }
    }
    const objectives = this.dailyObjectives();
    for (const objective of objectives) known.add(objective.id);
    return {
      parentIds: objectives.map((objective) => objective.id),
      knownDependencyIds: [...known],
      completedDependencyIds: [...completed],
    };
  });

  protected readonly daily = computed(() => {
    const records = this.dailyState.records();
    const statusById: Record<string, DailySessionStatus> = {};
    const actualMinutesById: Record<string, number> = {};
    for (const [sessionId, record] of Object.entries(records)) {
      statusById[sessionId] = record.status;
      actualMinutesById[sessionId] = record.actualMinutes;
    }
    const context = this.dailyValidationContext();
    const prefs = this.scheduleService.prefs();
    return buildDailyBreakdown(this.dailyObjectives(), {
      date: this.today,
      dayStartMin: prefs.dayStart,
      dayEndMin: prefs.dayEnd,
      incrementMinutes: DAILY_FOCUS_INCREMENT_MINUTES,
      statusById,
      actualMinutesById,
      parentIds: context.parentIds,
      knownDependencyIds: context.knownDependencyIds,
      completedDependencyIds: context.completedDependencyIds,
      locale: this.i18n.locale(),
    });
  });

  protected readonly rows = computed(() => this.planResult().rows);

  protected readonly attentionCount = computed(
    () =>
      this.planResult().plans.filter(
        (plan) => plan.validation.hasErrors || plan.validation.hasWarnings,
      ).length,
  );

  async ngOnInit(): Promise<void> {
    await this.db.init();
    await Promise.all([
      this.taskService.loadTasks(),
      this.goalService.loadGoals(),
      this.scheduleService.load(),
      this.planState.load(),
      this.dailyState.load(),
    ]);
    const [sessions, journal, habits] = await Promise.all([
      this.db.getAllSessions(),
      this.db.getJournalEntries(),
      this.db.getHabits(),
    ]);

    // Suggestions come from the same offline extraction as Goals, so opening
    // Breakdown directly still shows a plan even before anything is tracked.
    const localSessions: ExtractionSession[] = sessions;
    const result = extractGoals({
      tasks: this.taskService.tasks(),
      sessions: localSessions,
      notes: journal
        .map((entry) => ({ date: entry.date, content: journalText(entry.content) }))
        .filter((entry) => entry.content.trim().length > 0),
      habits: habits.map((habit) => ({ name: habit.name })),
      blocks: this.scheduleService.plannedFocusBlocks(),
      now: new Date(),
      maxGoals: 6,
      locale: this.i18n.locale(),
    });
    this.localCandidates.set(result.candidates);
    this.loading.set(false);
    this.restoreDailySelection();
  }

  /** Reopens the sprint that owns a persisted `[IN_PROGRESS]` session. */
  private restoreDailySelection(): void {
    const active = this.daily().sessions.find((session) => session.status === 'IN_PROGRESS');
    if (!active) return;
    this.selectedSprintId.set(active.parentId);
    this.selectedSessionId.set(active.sessionId);
    this.expandedDailySprintIds.set(new Set([active.parentId]));
  }

  protected isSuggested(goalId: string): boolean {
    return !this.trackedIds().has(goalId);
  }

  protected async trackGoal(goal: Goal): Promise<void> {
    if (this.trackedIds().has(goal.id)) return;
    await this.goalService.createGoal(goal);
    this.notice.set(`Tracking goal: ${goal.name}`);
  }

  /**
   * Toggles a leaf, or every leaf under a milestone. Completing the last leaf
   * completes the parent goal; reopening a leaf on a completed goal preserves
   * the other completed leaves while reopening that goal.
   */
  protected async toggleItem(goal: Goal, item: GoalPlanItem): Promise<void> {
    const plan = this.planResult().planByGoalId.get(goal.id);
    if (!plan) return;
    const leafIds = planLeafIds(item);
    if (leafIds.length === 0) return;
    const targetDone = !item.done;
    const changes: Array<{ id: string; done: boolean }> = [];

    if (!targetDone && goal.completedAt) {
      for (const leaf of plan.leaves) {
        if (!leafIds.includes(leaf.id)) changes.push({ id: leaf.id, done: true });
      }
    }
    for (const id of leafIds) changes.push({ id, done: targetDone });
    await this.planState.applyDoneState(changes);

    const noun = `action block${leafIds.length === 1 ? '' : 's'}`;
    if (targetDone) {
      const doneIds = this.planState.doneIds();
      const allDone = plan.leaves.length > 0 && plan.leaves.every((leaf) => doneIds.has(leaf.id));
      if (allDone && !goal.completedAt) await this.goalService.setCompleted(goal.id, true);
      this.notice.set(`Marked done: ${leafIds.length} ${noun}.`);
    } else {
      if (goal.completedAt) await this.goalService.setCompleted(goal.id, false);
      this.notice.set(`Reopened ${leafIds.length} ${noun}.`);
    }
  }

  protected issueSummary(plan: GoalPlan): string {
    const { errors, warnings } = plan.validation;
    if (errors.length > 0) {
      return `${errors.length} conflict${errors.length === 1 ? '' : 's'}`;
    }
    if (warnings.length > 0) {
      return `${warnings.length} overlap warning${warnings.length === 1 ? '' : 's'}`;
    }
    return 'No conflicts';
  }

  protected breakdownLabel(method: PlanBreakdownMethod): string {
    return this.breakdownLabels[method] ?? this.breakdownLabels['milestone-based'];
  }

  protected sessionSummary(item: GoalPlanItem): string {
    const session = item.sessions[0];
    if (!session) return 'No free slot';
    return `${session.date} · ${formatBlockRange(session)}`;
  }

  // ── Daily task breakdown ──────────────────────────────────────────────────

  protected isDailySprintOpen(sprint: DailySprint): boolean {
    return shouldExpandDailySprint(sprint, this.selectedSprintId(), this.expandedDailySprintIds());
  }

  protected onDailySprintSummaryClick(sprint: DailySprint, _event: MouseEvent): void {
    if (sprint.completed) {
      // Completed blocks stay collapsed on selection; the native summary toggle
      // still lets the user explicitly open one to inspect or reopen finished steps.
      if (this.selectedSprintId() === sprint.parentId) this.selectedSprintId.set(null);
      this.selectedSessionId.set(null);
      return;
    }
    this.selectedSprintId.set(sprint.parentId);
    this.expandedDailySprintIds.update((ids) => new Set(ids).add(sprint.parentId));
  }

  protected onDailySprintToggle(sprint: DailySprint, event: Event): void {
    const details = event.target as HTMLDetailsElement;
    if (sprint.completed) {
      this.expandedDailySprintIds.update((ids) => {
        const next = new Set(ids);
        if (details.open) next.add(sprint.parentId);
        else next.delete(sprint.parentId);
        return next;
      });
      if (this.selectedSprintId() === sprint.parentId) this.selectedSprintId.set(null);
      return;
    }
    if (details.open) {
      this.selectedSprintId.set(sprint.parentId);
      this.expandedDailySprintIds.update((ids) => new Set(ids).add(sprint.parentId));
      return;
    }
    this.expandedDailySprintIds.update((ids) => {
      const next = new Set(ids);
      next.delete(sprint.parentId);
      return next;
    });
    if (this.selectedSprintId() === sprint.parentId) this.selectedSprintId.set(null);
  }

  private collapseDailySprint(parentId: string): void {
    this.expandedDailySprintIds.update((ids) => {
      const next = new Set(ids);
      next.delete(parentId);
      return next;
    });
    if (this.selectedSprintId() === parentId) this.selectedSprintId.set(null);
    this.selectedSessionId.set(null);
  }

  protected async startDailySession(sprint: DailySprint, step: DailyFocusSession): Promise<void> {
    const activation = validateSessionActivation(
      this.daily().sessions,
      step.sessionId,
      this.dailyValidationContext(),
    );
    if (!activation.allowed) {
      const first = activation.issues[0];
      this.notice.set(
        `Cannot start “${step.title}”: ${first?.message ?? 'parent/dependency check failed.'} ${first?.suggestion ?? ''}`.trim(),
      );
      this.selectedSprintId.set(sprint.parentId);
      this.expandedDailySprintIds.update((ids) => new Set(ids).add(sprint.parentId));
      return;
    }
    await this.dailyState.setStatus(step.sessionId, 'IN_PROGRESS');
    this.selectedSprintId.set(sprint.parentId);
    this.selectedSessionId.set(step.sessionId);
    this.expandedDailySprintIds.update((ids) => new Set(ids).add(sprint.parentId));
    this.notice.set(`Started: ${step.title}`);
  }

  protected async completeDailySession(
    sprint: DailySprint,
    step: DailyFocusSession,
  ): Promise<void> {
    if (step.status !== 'IN_PROGRESS') {
      const activation = validateSessionActivation(
        this.daily().sessions,
        step.sessionId,
        this.dailyValidationContext(),
      );
      if (!activation.allowed) {
        const first = activation.issues[0];
        this.notice.set(
          `Cannot complete “${step.title}”: ${first?.message ?? 'parent/dependency check failed.'} ${first?.suggestion ?? ''}`.trim(),
        );
        this.selectedSprintId.set(sprint.parentId);
        this.expandedDailySprintIds.update((ids) => new Set(ids).add(sprint.parentId));
        return;
      }
    }
    const actual = step.actualMinutes > 0 ? step.actualMinutes : step.estimatedMinutes;
    await this.dailyState.setStatus(step.sessionId, 'COMPLETED', {
      actualMinutes: actual,
      fallbackActualMinutes: step.estimatedMinutes,
    });
    const updated = this.daily().sprints.find((entry) => entry.parentId === sprint.parentId);
    if (updated?.completed) {
      // Completed blocks collapse automatically.
      this.collapseDailySprint(sprint.parentId);
    } else {
      this.selectedSprintId.set(sprint.parentId);
      this.selectedSessionId.set(step.sessionId);
    }
    this.notice.set(`Completed: ${step.title} · ${actual} min actual.`);
  }

  protected async reopenDailySession(sprint: DailySprint, step: DailyFocusSession): Promise<void> {
    await this.dailyState.resetSession(step.sessionId);
    this.selectedSprintId.set(sprint.parentId);
    this.selectedSessionId.set(step.sessionId);
    this.expandedDailySprintIds.update((ids) => new Set(ids).add(sprint.parentId));
    this.notice.set(`Reopened: ${step.title}`);
  }

  protected async updateDailyActual(step: DailyFocusSession, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const parsed = Number(input.value);
    const minutes = Number.isFinite(parsed)
      ? Math.max(0, Math.min(24 * 60, Math.round(parsed)))
      : step.actualMinutes;
    input.value = String(minutes);
    await this.dailyState.setActualMinutes(step.sessionId, minutes);
    this.notice.set(`Logged ${minutes} actual min for ${step.title}.`);
  }

  protected dailyRangeLabel(sprint: DailySprint): string {
    if (sprint.startMin === null || sprint.endMin === null) return 'Unscheduled';
    return `${formatDailyClock(sprint.startMin)} → ${formatDailyClock(sprint.endMin)}`;
  }

  protected dailyIssueSummary(): string {
    const { errors, warnings } = this.daily().validation;
    if (errors.length > 0) {
      return `${errors.length} blocking issue${errors.length === 1 ? '' : 's'}`;
    }
    return `${warnings.length} warning${warnings.length === 1 ? '' : 's'}`;
  }

  protected formatMinutes(minutes: number): string {
    const total = Math.max(0, Math.round(minutes || 0));
    const hours = Math.floor(total / 60);
    const rest = total % 60;
    if (hours > 0 && rest > 0) return `${hours}h ${rest}m`;
    if (hours > 0) return `${hours}h`;
    return `${rest}m`;
  }
}
