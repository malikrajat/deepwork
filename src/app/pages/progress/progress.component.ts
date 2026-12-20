import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { DbService } from '../../core/services/db.service';
import { TaskService } from '../../core/services/task.service';
import { GoalService } from '../../core/services/goal.service';
import { GoalPlanService } from '../../core/services/goal-plan.service';
import { DailyBreakdownService } from '../../core/services/daily-breakdown.service';
import { ScheduleService } from '../../core/services/schedule.service';
import { ProgressService } from '../../core/services/progress.service';
import { ProgressReminderService } from '../../core/services/progress-reminder.service';
import { I18nService } from '../../core/services/i18n.service';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { PomodoroSession } from '../../core/models/session.model';
import {
  CheckInCadence,
  DISRUPTION_KINDS,
  DisruptionKind,
  EnergyPeak,
  FeedbackKind,
  FeedbackTarget,
  PlanningIntensity,
  PROGRESS_BREAK_OPTIONS,
  PROGRESS_FOCUS_OPTIONS,
  PROGRESS_LEAD_OPTIONS,
  PROGRESS_STATUS_LEGEND,
  ProgressFeedback,
  ProgressPreferences,
  ProgressTrigger,
  RescheduleProposal,
  TIP_CATEGORIES,
  TipCategory,
  WorkEnvironment,
} from '../../core/models/progress.model';
import { isValidDayKey, localDateKey } from '../../core/utils/goal.util';
import { buildBreakdownPlans } from '../../core/utils/goal-plan.util';
import {
  buildProgressDashboard,
  formatProgressDuration,
  formatSignedDays,
} from '../../core/utils/progress.util';
import {
  buildAdaptedGoal,
  buildAppliedRescheduleRecord,
  buildRescheduleProposals,
  buildTaskDeadlineShifts,
  formatDayShort,
} from '../../core/utils/reschedule.util';
import {
  buildCheckInFeed,
  buildFeedbackRefinements,
  buildProactiveTriggers,
  buildTailoredRoutine,
  buildTailoredSuggestions,
  describeTriggerKind,
  inQuietHours,
  isTriggerDue,
  selectProductivityTips,
} from '../../core/utils/progress-coach.util';

/**
 * Progress & adaptive rescheduling.
 *
 * The unified macro and micro dashboard: overall deep-work totals, completion
 * rates, planned-versus-actual velocity, forward projections, charts, and a
 * dedicated analytics and forecast view for every goal, milestone, task and
 * subtask. Around that sit disruption-aware adaptive rescheduling, proactive
 * check-ins and smart notification triggers, evidence-based productivity tips,
 * and a tailoring loop that turns preferences and captured feedback into
 * concrete routine adjustments.
 *
 * Everything is computed offline and deterministically from the records the
 * app already keeps; only preferences, disruptions, feedback, applied
 * reschedules and the check-in log are persisted (`progress_state`).
 */
@Component({
  selector: 'app-progress',
  imports: [PageHeaderComponent, IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [eyebrow]="i18n.t('pages.progress.eyebrow', 'Progress & velocity')"
      [title]="i18n.t('pages.progress.title', 'Progress & adaptive rescheduling')"
      [subtitle]="
        i18n.t(
          'pages.progress.subtitle',
          'Roll up progress across goals, tasks and subtasks, compare actual velocity with planned targets, project future finish dates, and adapt schedules around disruptions with proactive check-ins, tailored routines and evidence-based tips.'
        )
      "
    >
      <div class="header-stats">
        <div class="stat-pill">
          <span class="stat-value">{{ macro().totalDeepWorkHours }}h</span>
          <span class="stat-label">deep work</span>
        </div>
        <div class="stat-pill">
          <span class="stat-value">{{ macro().completionRate }}%</span>
          <span class="stat-label">complete</span>
        </div>
        <div class="stat-pill">
          <span class="stat-value">{{ macro().activeGoals }}</span>
          <span class="stat-label">active goals</span>
        </div>
        <a class="btn" routerLink="/breakdown">
          <app-icon name="tasks" [size]="14" />
          Breakdown
        </a>
        <a class="btn btn-primary" routerLink="/analytics">
          <app-icon name="chart" [size]="14" />
          Analytics
        </a>
      </div>
    </app-page-header>

    <section class="legend animate-fade-in" aria-label="Progress status chips">
      <span class="legend-title">Status chips</span>
      <ul class="legend-list">
        @for (chip of statusLegend; track chip.key) {
          <li>
            <span [class]="'progress-chip status-' + chip.key" [title]="chip.description">
              <span class="chip-shape" aria-hidden="true"></span>{{ chip.label }}
            </span>
          </li>
        }
      </ul>
    </section>

    @if (notice()) {
      <p class="notice" role="status">{{ notice() }}</p>
    }

    <nav class="chip-row" aria-label="Jump to a progress section">
      <button class="chip-link" type="button" (click)="jumpTo('progress-macro')">
        Macro analytics
      </button>
      <button class="chip-link" type="button" (click)="jumpTo('progress-velocity')">
        Velocity vs planned
      </button>
      <button class="chip-link" type="button" (click)="jumpTo('progress-projections')">
        Projections
      </button>
      <button class="chip-link" type="button" (click)="jumpTo('progress-micro')">
        Task &amp; subtask analytics
      </button>
      <button class="chip-link" type="button" (click)="jumpTo('progress-coach')">
        Check-ins &amp; tips
      </button>
      <button class="chip-link" type="button" (click)="jumpTo('progress-reschedule')">
        Adaptive rescheduling
      </button>
      <button class="chip-link" type="button" (click)="jumpTo('progress-tailoring')">
        Preferences &amp; feedback
      </button>
    </nav>

    <details class="panel guide" aria-labelledby="progress-guide-title">
      <summary class="guide-summary">
        <span class="guide-title" id="progress-guide-title"
          >How progress tracking, velocity &amp; adaptive rescheduling work</span
        >
        <span class="disclosure-meta">Deterministic · offline · nothing leaves this machine</span>
      </summary>
      <div class="guide-body">
        <ul class="guide-list">
          <li>
            <strong>Roll-ups</strong> combine goal-plan completions, logged daily Pomodoro steps,
            focus sessions and task status, so the macro view and every goal, milestone, task and
            subtask read from one source of truth.
          </li>
          <li>
            <strong>Velocity vs planned targets</strong> compares the pace the plan expected with
            what was actually delivered, period by period, and flags bottlenecks early.
          </li>
          <li>
            <strong>Future projections</strong> use observed velocity (falling back to planned pace
            until real data exists), subtract focus days lost to disruptions and compare the
            projected finish with the target date.
          </li>
          <li>
            <strong>Adaptive rescheduling</strong> shifts unfinished plan items, milestones,
            reserved sessions and task deadlines around sickness or personal events while preserving
            completed work. Nothing changes until you apply a proposal.
          </li>
          <li>
            <strong>Notifications &amp; check-ins</strong> are scheduled from the same live data for
            session starts, milestone / cadence check-ins and deadline risks, and respect quiet
            hours.
          </li>
        </ul>
      </div>
    </details>

    <!-- ── Macro analytics & charts ─────────────────────────────────────── -->
    <section id="progress-macro" aria-labelledby="progress-macro-title">
      <div class="section-head">
        <h2 class="section-title" id="progress-macro-title">Overall system analytics</h2>
        <span class="section-note"
          >Macro view across every active goal, task and focus session</span
        >
      </div>

      <div class="kpi-grid" aria-label="Overall deep work analytics">
        <article class="kpi-card">
          <span class="kpi-label">Total deep work</span>
          <span class="kpi-value">{{ macro().totalDeepWorkHours }}h</span>
          <span class="kpi-hint">
            {{ macro().totalDeepWorkMinutes }} min across {{ macro().totalFocusSessions }} focus
            session{{ macro().totalFocusSessions === 1 ? '' : 's' }}
          </span>
        </article>
        <article class="kpi-card">
          <span class="kpi-label">Completion rate</span>
          <span class="kpi-value">{{ macro().completionRate }}%</span>
          <span class="kpi-hint">
            {{ macro().completedLeaves }}/{{ macro().totalLeaves }} goal units ·
            {{ macro().completedTasks }}/{{ macro().totalTasks }} tasks
          </span>
        </article>
        <article class="kpi-card">
          <span class="kpi-label">Actual vs planned velocity</span>
          <span class="kpi-value">
            {{ macro().overallVelocity.actualPerWeek }}<span class="kpi-unit">/wk</span>
          </span>
          <span class="kpi-hint">
            planned {{ macro().overallVelocity.plannedPerWeek }}/wk ·
            @if (macro().overallVelocity.variancePercent !== null) {
              {{ macro().overallVelocity.variancePercent! > 0 ? '+' : ''
              }}{{ macro().overallVelocity.variancePercent }}% variance
            } @else {
              no planned targets yet
            }
          </span>
        </article>
        <article class="kpi-card">
          <span class="kpi-label">Active goals</span>
          <span class="kpi-value">{{ macro().activeGoals }}</span>
          <span class="kpi-hint">
            {{ macro().statusCounts['on-track'] }} on track · {{ macro().statusCounts.ahead }} ahead
            · {{ macro().statusCounts['at-risk'] }} at risk ·
            {{ macro().statusCounts.behind }} behind
          </span>
        </article>
        <article class="kpi-card">
          <span class="kpi-label">Consistency</span>
          <span class="kpi-value">{{ macro().streakDays }}d</span>
          <span class="kpi-hint">
            focus streak · {{ macro().activeDaysLast30 }} active day{{
              macro().activeDaysLast30 === 1 ? '' : 's'
            }}
            in the last 30
          </span>
        </article>
        <article class="kpi-card">
          <span class="kpi-label">Focus quality</span>
          <span class="kpi-value">{{ macro().interruptedShare }}%</span>
          <span class="kpi-hint">
            interrupted sessions · {{ macro().averageSessionMinutes }} min average session ·
            {{ macro().appliedRescheduleCount }} adaptation{{
              macro().appliedRescheduleCount === 1 ? '' : 's'
            }}
            applied
          </span>
        </article>
      </div>

      <div class="panel">
        <div class="panel-head">
          <h3 class="panel-title">Visual progress tracking</h3>
          <span class="panel-note"
            >Bar and pie charts: completed vs remaining, time allocation, status mix, weekly
            output</span
          >
        </div>

        <div class="chart-grid">
          <article class="chart-card">
            <h4 class="chart-title">
              Completed vs remaining <span class="title-note">all goal units and task blocks</span>
            </h4>
            @if (charts().completionPie.length > 0) {
              <div class="donut-wrap">
                <svg
                  class="donut"
                  viewBox="0 0 42 42"
                  role="img"
                  aria-label="Completed versus remaining work"
                >
                  <circle
                    class="donut-track"
                    cx="21"
                    cy="21"
                    r="15.9155"
                    fill="none"
                    stroke-width="5"
                    pathLength="100"
                  />
                  @for (slice of charts().completionPie; track slice.key) {
                    <circle
                      class="donut-slice"
                      cx="21"
                      cy="21"
                      r="15.9155"
                      fill="none"
                      stroke-width="5"
                      pathLength="100"
                      [attr.stroke]="slice.color"
                      [attr.stroke-dasharray]="slice.percent + ' ' + (100 - slice.percent)"
                      [attr.stroke-dashoffset]="-slice.offset"
                      transform="rotate(-90 21 21)"
                    />
                  }
                  <text x="21" y="21.6" text-anchor="middle" class="donut-total" font-size="6">
                    {{ macro().completionRate }}%
                  </text>
                  <text x="21" y="25.8" text-anchor="middle" class="donut-caption" font-size="3">
                    complete
                  </text>
                </svg>
                <ul class="pie-legend">
                  @for (slice of charts().completionPie; track slice.key) {
                    <li class="legend-item">
                      <span
                        class="legend-swatch"
                        [style.background]="slice.color"
                        aria-hidden="true"
                      ></span>
                      <span class="legend-copy">{{ slice.label }}</span>
                      <span class="legend-value">{{ slice.display }} · {{ slice.percent }}%</span>
                    </li>
                  }
                </ul>
              </div>
            } @else {
              <p class="empty-note">
                Add a goal on Goals or action blocks on Breakdown to see completed vs remaining
                work.
              </p>
            }
          </article>

          <article class="chart-card">
            <h4 class="chart-title">
              Goal status mix <span class="title-note">velocity health</span>
            </h4>
            @if (charts().statusPie.length > 0) {
              <div class="donut-wrap">
                <svg class="donut" viewBox="0 0 42 42" role="img" aria-label="Goal status mix">
                  <circle
                    class="donut-track"
                    cx="21"
                    cy="21"
                    r="15.9155"
                    fill="none"
                    stroke-width="5"
                    pathLength="100"
                  />
                  @for (slice of charts().statusPie; track slice.key) {
                    <circle
                      class="donut-slice"
                      cx="21"
                      cy="21"
                      r="15.9155"
                      fill="none"
                      stroke-width="5"
                      pathLength="100"
                      [attr.stroke]="slice.color"
                      [attr.stroke-dasharray]="slice.percent + ' ' + (100 - slice.percent)"
                      [attr.stroke-dashoffset]="-slice.offset"
                      transform="rotate(-90 21 21)"
                    />
                  }
                  <text x="21" y="21.6" text-anchor="middle" class="donut-total" font-size="6">
                    {{ macro().totalGoals }}
                  </text>
                  <text x="21" y="25.8" text-anchor="middle" class="donut-caption" font-size="3">
                    goals
                  </text>
                </svg>
                <ul class="pie-legend">
                  @for (slice of charts().statusPie; track slice.key) {
                    <li class="legend-item">
                      <span
                        class="legend-swatch"
                        [style.background]="slice.color"
                        aria-hidden="true"
                      ></span>
                      <span class="legend-copy">{{ slice.label }}</span>
                      <span class="legend-value">{{ slice.display }} · {{ slice.percent }}%</span>
                    </li>
                  }
                </ul>
              </div>
            } @else {
              <p class="empty-note">
                Track a goal to see how many goals are ahead, on track, at risk or behind.
              </p>
            }
          </article>

          <article class="chart-card">
            <h4 class="chart-title">
              Time allocation <span class="title-note">protected minutes by goal</span>
            </h4>
            @if (charts().timeAllocationPie.length > 0) {
              <div class="donut-wrap">
                <svg
                  class="donut"
                  viewBox="0 0 42 42"
                  role="img"
                  aria-label="Time allocation by goal"
                >
                  <circle
                    class="donut-track"
                    cx="21"
                    cy="21"
                    r="15.9155"
                    fill="none"
                    stroke-width="5"
                    pathLength="100"
                  />
                  @for (slice of charts().timeAllocationPie; track slice.key) {
                    <circle
                      class="donut-slice"
                      cx="21"
                      cy="21"
                      r="15.9155"
                      fill="none"
                      stroke-width="5"
                      pathLength="100"
                      [attr.stroke]="slice.color"
                      [attr.stroke-dasharray]="slice.percent + ' ' + (100 - slice.percent)"
                      [attr.stroke-dashoffset]="-slice.offset"
                      transform="rotate(-90 21 21)"
                    />
                  }
                  <text x="21" y="21.6" text-anchor="middle" class="donut-total" font-size="6">
                    {{ formatDuration(macro().plannedMinutes) }}
                  </text>
                  <text x="21" y="25.8" text-anchor="middle" class="donut-caption" font-size="3">
                    planned
                  </text>
                </svg>
                <ul class="pie-legend">
                  @for (slice of charts().timeAllocationPie; track slice.key) {
                    <li class="legend-item">
                      <span
                        class="legend-swatch"
                        [style.background]="slice.color"
                        aria-hidden="true"
                      ></span>
                      <span class="legend-copy">{{ slice.label }}</span>
                      <span class="legend-value">{{ slice.display }} · {{ slice.percent }}%</span>
                    </li>
                  }
                </ul>
              </div>
            } @else {
              <p class="empty-note">
                Planned focus time appears once goals are broken down or tasks carry estimates.
              </p>
            }
          </article>
        </div>

        <div class="two-col">
          <article class="chart-card">
            <h4 class="chart-title">
              Deep work per week <span class="title-note">last 8 weeks · hours</span>
            </h4>
            <div class="bar-chart" role="img" aria-label="Deep work hours per week">
              @for (bar of charts().weeklyDeepWorkBars; track bar.key) {
                <div
                  class="bar-col"
                  [class.is-current]="bar.highlight"
                  [title]="bar.label + ': ' + bar.display"
                >
                  <span class="bar-value">{{ bar.display }}</span>
                  <span class="bar-fill" [style.height.%]="bar.percent"></span>
                  <span class="bar-label">{{ bar.label }}</span>
                </div>
              }
            </div>
          </article>

          <article class="chart-card">
            <h4 class="chart-title">
              Planned vs actual velocity <span class="title-note">units per week</span>
            </h4>
            <div class="bar-chart" role="img" aria-label="Planned versus actual velocity per week">
              @for (bar of charts().velocityBars; track bar.key) {
                <div
                  class="bar-col"
                  [class.is-current]="bar.highlight"
                  [title]="bar.label + ': ' + bar.display + ' · ' + bar.secondaryDisplay"
                >
                  <span class="bar-value">{{ bar.display }}</span>
                  <span class="bar-pair">
                    <span class="bar-fill plan" [style.height.%]="bar.secondaryPercent ?? 0"></span>
                    <span class="bar-fill actual" [style.height.%]="bar.percent"></span>
                  </span>
                  <span class="bar-label">{{ bar.label }}</span>
                </div>
              }
            </div>
            <div class="bar-legend">
              <span class="bar-key"><span class="bar-swatch actual"></span>actual completed</span>
              <span class="bar-key"><span class="bar-swatch plan"></span>planned</span>
            </div>
          </article>
        </div>
      </div>
    </section>

    <!-- ── Velocity vs planned targets ──────────────────────────────────── -->
    <section id="progress-velocity" class="panel" aria-labelledby="progress-velocity-title">
      <div class="panel-head">
        <h2 class="panel-title" id="progress-velocity-title">Actual velocity vs planned targets</h2>
        <span class="panel-note"
          >Deviations, variances and bottlenecks detected early ·
          {{ bottlenecks().length }} bottleneck{{ bottlenecks().length === 1 ? '' : 's' }}</span
        >
      </div>

      @if (dashboard().goals.length === 0) {
        <p class="empty-note">
          No tracked goals yet. Track extracted goals on <a routerLink="/goals">Goals</a> and
          schedule them on <a routerLink="/breakdown">Breakdown</a>; velocity against planned
          targets appears here.
        </p>
      } @else {
        <div class="velocity-grid">
          @for (ga of dashboard().goals; track ga.goal.id) {
            <article class="velocity-card">
              <div class="entity-head">
                <div class="entity-title-wrap">
                  <h3 class="entity-title">{{ ga.goal.name }}</h3>
                  <span class="entity-sub">
                    {{ ga.goal.startDate }} → {{ ga.goal.endDate }} ·
                    {{ ga.entity.completedUnits }}/{{ ga.entity.totalUnits }} units ·
                    {{ ga.entity.expectedPercent }}% expected by today
                  </span>
                </div>
                <span [class]="'progress-chip status-' + ga.entity.status.key">
                  <span class="chip-shape" aria-hidden="true"></span>{{ ga.entity.status.label }}
                </span>
              </div>
              <progress class="entity-progress" max="100" [value]="ga.entity.completionPercent">
                {{ ga.entity.completionPercent }}%
              </progress>
              <dl class="stat-grid">
                <div class="stat-box">
                  <dt>Planned pace</dt>
                  <dd>{{ ga.entity.velocity.plannedPerWeek }}/wk</dd>
                </div>
                <div class="stat-box">
                  <dt>Actual pace</dt>
                  <dd>{{ ga.entity.velocity.actualPerWeek }}/wk</dd>
                </div>
                <div class="stat-box">
                  <dt>Variance</dt>
                  <dd>
                    @if (ga.entity.velocity.variancePercent !== null) {
                      {{ ga.entity.velocity.variancePercent > 0 ? '+' : ''
                      }}{{ ga.entity.velocity.variancePercent }}%
                    } @else {
                      —
                    }
                  </dd>
                </div>
                <div class="stat-box">
                  <dt>Progress vs expected</dt>
                  <dd>{{ ga.entity.completionPercent }}% / {{ ga.entity.expectedPercent }}%</dd>
                </div>
                <div class="stat-box">
                  <dt>Projected finish</dt>
                  <dd>{{ ga.entity.forecast.projectedDate ?? '—' }}</dd>
                </div>
                <div class="stat-box">
                  <dt>Target variance</dt>
                  <dd>{{ formatDays(ga.entity.forecast.varianceDays) }}</dd>
                </div>
              </dl>
              @if (ga.entity.bottleneck) {
                <p class="bottleneck-line">{{ ga.entity.bottleneck }}</p>
              }
              <details class="sub-details">
                <summary>Weekly velocity · trend {{ ga.entity.velocity.trend }}</summary>
                <ul class="week-velocity-list">
                  @for (period of ga.entity.velocity.weekly; track period.key) {
                    <li>
                      <span class="week-name">{{ period.label }}</span>
                      <span class="week-bars" aria-hidden="true">
                        <span
                          class="mini-bar plan"
                          [style.width.%]="
                            miniPercent(period.plannedUnits, ga.entity.velocity.weekly)
                          "
                        ></span>
                        <span
                          class="mini-bar actual"
                          [style.width.%]="
                            miniPercent(period.completedUnits, ga.entity.velocity.weekly)
                          "
                        ></span>
                      </span>
                      <span class="week-numbers"
                        >{{ period.completedUnits }}/{{ period.plannedUnits }} ·
                        {{ formatDuration(period.actualMinutes) }} logged</span
                      >
                    </li>
                  }
                </ul>
              </details>
            </article>
          }
        </div>
      }

      <div class="bottleneck-block">
        <h3 class="sub-title">Bottlenecks &amp; variances</h3>
        @if (bottlenecks().length > 0) {
          <ul class="bottleneck-list">
            @for (entry of bottlenecks(); track entry.id) {
              <li class="bottleneck" [attr.data-severity]="entry.severity">
                <div class="bottleneck-head">
                  <span class="bottleneck-kind">{{ entry.kind }}</span>
                  <strong>{{ entry.entityName }}</strong>
                </div>
                <p class="bottleneck-msg">{{ entry.message }}</p>
                <p class="bottleneck-suggestion">
                  <strong>Suggestion:</strong> {{ entry.suggestion }}
                </p>
              </li>
            }
          </ul>
        } @else {
          <p class="empty-note">
            No bottlenecks detected: progress, pace and estimates are aligned with the plan.
          </p>
        }
      </div>
    </section>

    <!-- ── Future velocity-based projections ────────────────────────────── -->
    <section id="progress-projections" class="panel" aria-labelledby="progress-projections-title">
      <div class="panel-head">
        <h2 class="panel-title" id="progress-projections-title">
          Future velocity-based projections
        </h2>
        <span class="panel-note"
          >Forecasts from observed velocity, planned pace and focus days lost to disruptions</span
        >
      </div>
      @if (dashboard().goals.length === 0) {
        <p class="empty-note">No active goals to project yet.</p>
      } @else {
        <div class="forecast-list">
          @for (ga of dashboard().goals; track ga.goal.id) {
            <article class="forecast-row" [attr.data-status]="ga.entity.status.key">
              <div class="forecast-main">
                <div class="entity-head">
                  <h3 class="entity-title">{{ ga.goal.name }}</h3>
                  <span [class]="'progress-chip status-' + ga.entity.status.key">
                    <span class="chip-shape" aria-hidden="true"></span>{{ ga.entity.status.label }}
                  </span>
                </div>
                <p class="forecast-meta">
                  Target {{ ga.entity.targetDate ?? '—' }} · projected
                  <strong>{{ ga.entity.forecast.projectedDate ?? '—' }}</strong>
                  ({{ formatDays(ga.entity.forecast.varianceDays) }}) · confidence
                  {{ ga.entity.forecast.confidence }}
                </p>
                <p class="forecast-rec">{{ ga.entity.forecast.recommendation }}</p>
              </div>
              <dl class="forecast-numbers">
                <div>
                  <dt>Needed / week</dt>
                  <dd>{{ ga.entity.forecast.requiredPerWeek }}</dd>
                </div>
                <div>
                  <dt>Actual / week</dt>
                  <dd>{{ ga.entity.forecast.actualPerWeek }}</dd>
                </div>
                <div>
                  <dt>By target</dt>
                  <dd>{{ ga.entity.forecast.projectedCompletionPercent }}%</dd>
                </div>
              </dl>
            </article>
          }
        </div>
      }
    </section>

    <!-- ── Unified macro & micro dashboard ──────────────────────────────── -->
    <section id="progress-micro" class="panel" aria-labelledby="progress-micro-title">
      <div class="panel-head">
        <h2 class="panel-title" id="progress-micro-title">Unified macro &amp; micro dashboard</h2>
        <span class="panel-note">
          Task &amp; subtask level analytics: every goal, milestone, task and subtask keeps its own
          cumulative time, velocity, breakdown efficiency and future projection.
        </span>
      </div>

      <h3 class="sub-title">Goal, milestone and subtask analytics</h3>
      @if (dashboard().goals.length === 0) {
        <p class="empty-note">Track a goal to unlock task and subtask level analytics.</p>
      } @else {
        <div class="entity-list">
          @for (ga of dashboard().goals; track ga.goal.id) {
            <details class="entity-card" [class.is-done]="ga.entity.done">
              <summary class="entity-summary">
                <span class="entity-summary-main">
                  <span class="kind-badge" data-kind="goal">Goal</span>
                  <span class="entity-name">{{ ga.goal.name }}</span>
                  <span class="entity-meta">
                    {{ ga.entity.completionPercent }}% · {{ ga.entity.completedUnits }}/{{
                      ga.entity.totalUnits
                    }}
                    units · {{ formatDuration(ga.entity.actualMinutes) }} logged /
                    {{ formatDuration(ga.entity.plannedMinutes) }} planned
                  </span>
                </span>
                <span [class]="'progress-chip status-' + ga.entity.status.key">
                  <span class="chip-shape" aria-hidden="true"></span>{{ ga.entity.status.label }}
                </span>
              </summary>
              <div class="entity-body">
                <dl class="metric-grid">
                  <div class="metric-box">
                    <dt>Cumulative time</dt>
                    <dd>{{ formatDuration(ga.entity.actualMinutes) }}</dd>
                    <span class="metric-note">all-time logged focus</span>
                  </div>
                  <div class="metric-box">
                    <dt>Breakdown efficiency</dt>
                    <dd>
                      {{
                        ga.entity.breakdownEfficiency !== null
                          ? ga.entity.breakdownEfficiency + '%'
                          : '—'
                      }}
                    </dd>
                    <span class="metric-note">estimated ÷ actual time</span>
                  </div>
                  <div class="metric-box">
                    <dt>Individual velocity</dt>
                    <dd>{{ ga.entity.velocity.actualPerWeek }}/wk</dd>
                    <span class="metric-note"
                      >planned {{ ga.entity.velocity.plannedPerWeek }}/wk</span
                    >
                  </div>
                  <div class="metric-box">
                    <dt>Projection</dt>
                    <dd>{{ ga.entity.forecast.projectedDate ?? '—' }}</dd>
                    <span class="metric-note"
                      >{{ formatDays(ga.entity.forecast.varianceDays) }} ·
                      {{ ga.entity.forecast.confidence }} confidence</span
                    >
                  </div>
                </dl>
                <p class="forecast-rec">{{ ga.entity.forecast.recommendation }}</p>

                <div class="bucket-block">
                  <h4 class="bucket-title">
                    Weekly cumulative time <span class="title-note">last 8 weeks</span>
                  </h4>
                  <div
                    class="bucket-bars"
                    role="img"
                    aria-label="Weekly cumulative minutes for goal"
                  >
                    @for (bucket of ga.entity.weekly; track bucket.key) {
                      <div
                        class="bucket-col"
                        [title]="
                          bucket.label +
                          ': ' +
                          formatDuration(bucket.minutes) +
                          ' in week · ' +
                          formatDuration(bucket.cumulativeMinutes) +
                          ' cumulative'
                        "
                      >
                        <span
                          class="bucket-fill"
                          [style.height.%]="
                            bucketPercent(bucket.cumulativeMinutes, ga.entity.weekly)
                          "
                        ></span>
                        <span class="bucket-label">{{ bucket.label }}</span>
                      </div>
                    }
                  </div>
                </div>
                <div class="bucket-block">
                  <h4 class="bucket-title">
                    Monthly cumulative time <span class="title-note">last 6 months</span>
                  </h4>
                  <div
                    class="bucket-bars"
                    role="img"
                    aria-label="Monthly cumulative minutes for goal"
                  >
                    @for (bucket of ga.entity.monthly; track bucket.key) {
                      <div
                        class="bucket-col"
                        [title]="
                          bucket.label +
                          ': ' +
                          formatDuration(bucket.minutes) +
                          ' in month · ' +
                          formatDuration(bucket.cumulativeMinutes) +
                          ' cumulative'
                        "
                      >
                        <span
                          class="bucket-fill month"
                          [style.height.%]="
                            bucketPercent(bucket.cumulativeMinutes, ga.entity.monthly)
                          "
                        ></span>
                        <span class="bucket-label">{{ bucket.label }}</span>
                      </div>
                    }
                  </div>
                </div>

                <h4 class="bucket-title">Subtasks &amp; milestones</h4>
                <div class="item-list">
                  @for (item of ga.items; track item.id) {
                    <details
                      class="entity-row"
                      [class.is-done]="item.done"
                      [attr.data-depth]="item.depth"
                      [attr.data-kind]="item.kind"
                    >
                      <summary class="item-summary">
                        <span class="item-summary-main">
                          <span class="kind-badge" [attr.data-kind]="item.kind">{{
                            itemKindLabel(item.kind)
                          }}</span>
                          <span class="entity-name">{{ item.name }}</span>
                          <span class="entity-meta">
                            {{ item.completionPercent }}% · {{ item.completedUnits }}/{{
                              item.totalUnits
                            }}
                            units · {{ formatDuration(item.actualMinutes) }} /
                            {{ formatDuration(item.plannedMinutes) }} ·
                            {{ item.startDate ?? '—' }} → {{ item.endDate ?? '—' }}
                          </span>
                        </span>
                        <span [class]="'progress-chip status-' + item.status.key">
                          <span class="chip-shape" aria-hidden="true"></span>{{ item.status.label }}
                        </span>
                      </summary>
                      <div class="entity-row-body">
                        <dl class="metric-grid">
                          <div class="metric-box">
                            <dt>Cumulative time</dt>
                            <dd>{{ formatDuration(item.actualMinutes) }}</dd>
                            <span class="metric-note"
                              >planned {{ formatDuration(item.plannedMinutes) }}</span
                            >
                          </div>
                          <div class="metric-box">
                            <dt>Breakdown efficiency</dt>
                            <dd>
                              {{
                                item.breakdownEfficiency !== null
                                  ? item.breakdownEfficiency + '%'
                                  : '—'
                              }}
                            </dd>
                            <span class="metric-note">estimated ÷ actual</span>
                          </div>
                          <div class="metric-box">
                            <dt>Individual velocity</dt>
                            <dd>{{ item.velocity.actualPerWeek }}/wk</dd>
                            <span class="metric-note"
                              >planned {{ item.velocity.plannedPerWeek }}/wk · trend
                              {{ item.velocity.trend }}</span
                            >
                          </div>
                          <div class="metric-box">
                            <dt>Future projection</dt>
                            <dd>{{ item.forecast.projectedDate ?? '—' }}</dd>
                            <span class="metric-note"
                              >{{ formatDays(item.forecast.varianceDays) }} ·
                              {{ item.forecast.confidence }} confidence</span
                            >
                          </div>
                        </dl>
                        <p class="forecast-rec">{{ item.forecast.recommendation }}</p>
                        <div class="mini-buckets">
                          <div class="mini-bucket-group">
                            <span class="mini-bucket-title">Weekly cumulative</span>
                            <div
                              class="bucket-bars compact"
                              role="img"
                              [attr.aria-label]="'Weekly cumulative minutes for ' + item.name"
                            >
                              @for (bucket of item.weekly; track bucket.key) {
                                <div
                                  class="bucket-col"
                                  [title]="
                                    bucket.label +
                                    ': ' +
                                    formatDuration(bucket.minutes) +
                                    ' · ' +
                                    formatDuration(bucket.cumulativeMinutes) +
                                    ' cumulative'
                                  "
                                >
                                  <span
                                    class="bucket-fill"
                                    [style.height.%]="
                                      bucketPercent(bucket.cumulativeMinutes, item.weekly)
                                    "
                                  ></span>
                                  <span class="bucket-label">{{ bucket.label }}</span>
                                </div>
                              }
                            </div>
                          </div>
                          <div class="mini-bucket-group">
                            <span class="mini-bucket-title">Monthly cumulative</span>
                            <div
                              class="bucket-bars compact"
                              role="img"
                              [attr.aria-label]="'Monthly cumulative minutes for ' + item.name"
                            >
                              @for (bucket of item.monthly; track bucket.key) {
                                <div
                                  class="bucket-col"
                                  [title]="
                                    bucket.label +
                                    ': ' +
                                    formatDuration(bucket.minutes) +
                                    ' · ' +
                                    formatDuration(bucket.cumulativeMinutes) +
                                    ' cumulative'
                                  "
                                >
                                  <span
                                    class="bucket-fill month"
                                    [style.height.%]="
                                      bucketPercent(bucket.cumulativeMinutes, item.monthly)
                                    "
                                  ></span>
                                  <span class="bucket-label">{{ bucket.label }}</span>
                                </div>
                              }
                            </div>
                          </div>
                        </div>
                      </div>
                    </details>
                  }
                </div>
              </div>
            </details>
          }
        </div>
      }

      <h3 class="sub-title">Task analytics &amp; projections</h3>
      @if (dashboard().tasks.length === 0) {
        <p class="empty-note">
          No tasks yet. Add tasks on Tasks or Today to track their time, velocity and projections
          here.
        </p>
      } @else {
        <div class="entity-list">
          @for (ta of dashboard().tasks; track ta.task.id) {
            <details class="entity-card" [class.is-done]="ta.entity.done">
              <summary class="entity-summary">
                <span class="entity-summary-main">
                  <span class="kind-badge" data-kind="task">Task</span>
                  <span class="entity-name">{{ ta.task.title }}</span>
                  <span class="entity-meta">
                    {{ ta.entity.completionPercent }}% ·
                    {{ formatDuration(ta.entity.actualMinutes) }} /
                    {{ formatDuration(ta.entity.plannedMinutes) }} · deadline
                    {{ ta.task.deadline ?? 'none' }}
                    @if (ta.entity.parentName) {
                      · goal {{ ta.entity.parentName }}
                    }
                  </span>
                </span>
                <span [class]="'progress-chip status-' + ta.entity.status.key">
                  <span class="chip-shape" aria-hidden="true"></span>{{ ta.entity.status.label }}
                </span>
              </summary>
              <div class="entity-body">
                <dl class="metric-grid">
                  <div class="metric-box">
                    <dt>Cumulative time</dt>
                    <dd>{{ formatDuration(ta.entity.actualMinutes) }}</dd>
                    <span class="metric-note"
                      >planned {{ formatDuration(ta.entity.plannedMinutes) }}</span
                    >
                  </div>
                  <div class="metric-box">
                    <dt>Breakdown efficiency</dt>
                    <dd>
                      {{
                        ta.entity.breakdownEfficiency !== null
                          ? ta.entity.breakdownEfficiency + '%'
                          : '—'
                      }}
                    </dd>
                    <span class="metric-note">{{
                      ta.entity.done ? 'finished work' : 'so far'
                    }}</span>
                  </div>
                  <div class="metric-box">
                    <dt>Individual velocity</dt>
                    <dd>{{ ta.entity.velocity.actualPerWeek }}/wk</dd>
                    <span class="metric-note"
                      >planned {{ ta.entity.velocity.plannedPerWeek }}/wk · trend
                      {{ ta.entity.velocity.trend }}</span
                    >
                  </div>
                  <div class="metric-box">
                    <dt>Future projection</dt>
                    <dd>{{ ta.entity.forecast.projectedDate ?? '—' }}</dd>
                    <span class="metric-note"
                      >{{ formatDays(ta.entity.forecast.varianceDays) }} ·
                      {{ ta.entity.forecast.confidence }} confidence</span
                    >
                  </div>
                </dl>
                <p class="forecast-rec">{{ ta.entity.forecast.recommendation }}</p>
                <div class="mini-buckets">
                  <div class="mini-bucket-group">
                    <span class="mini-bucket-title">Weekly cumulative time</span>
                    <div
                      class="bucket-bars compact"
                      role="img"
                      [attr.aria-label]="'Weekly cumulative minutes for ' + ta.task.title"
                    >
                      @for (bucket of ta.entity.weekly; track bucket.key) {
                        <div
                          class="bucket-col"
                          [title]="
                            bucket.label +
                            ': ' +
                            formatDuration(bucket.minutes) +
                            ' · ' +
                            formatDuration(bucket.cumulativeMinutes) +
                            ' cumulative'
                          "
                        >
                          <span
                            class="bucket-fill"
                            [style.height.%]="
                              bucketPercent(bucket.cumulativeMinutes, ta.entity.weekly)
                            "
                          ></span>
                          <span class="bucket-label">{{ bucket.label }}</span>
                        </div>
                      }
                    </div>
                  </div>
                  <div class="mini-bucket-group">
                    <span class="mini-bucket-title">Monthly cumulative time</span>
                    <div
                      class="bucket-bars compact"
                      role="img"
                      [attr.aria-label]="'Monthly cumulative minutes for ' + ta.task.title"
                    >
                      @for (bucket of ta.entity.monthly; track bucket.key) {
                        <div
                          class="bucket-col"
                          [title]="
                            bucket.label +
                            ': ' +
                            formatDuration(bucket.minutes) +
                            ' · ' +
                            formatDuration(bucket.cumulativeMinutes) +
                            ' cumulative'
                          "
                        >
                          <span
                            class="bucket-fill month"
                            [style.height.%]="
                              bucketPercent(bucket.cumulativeMinutes, ta.entity.monthly)
                            "
                          ></span>
                          <span class="bucket-label">{{ bucket.label }}</span>
                        </div>
                      }
                    </div>
                  </div>
                </div>
              </div>
            </details>
          }
        </div>
      }
    </section>

    <!-- ── Proactive check-ins, routine & tips ──────────────────────────── -->
    <section id="progress-coach" aria-labelledby="progress-coach-title">
      <div class="section-head">
        <h2 class="section-title" id="progress-coach-title">
          Proactive check-ins, tailored routine &amp; productivity tips
        </h2>
        <span class="section-note"
          >Evidence-based strategies and reminders derived from your own data and preferences</span
        >
      </div>

      <div class="two-col">
        <article class="panel">
          <div class="panel-head">
            <h3 class="panel-title">Proactive check-ins</h3>
            <span class="panel-note">Milestones, deadline risks, today's plan and momentum</span>
          </div>
          <ul class="checkin-list">
            @for (message of checkIns(); track message.id) {
              <li class="checkin" [attr.data-tone]="message.tone">
                <span class="checkin-kind">{{ message.kind }}</span>
                <div class="checkin-body">
                  <strong>{{ message.title }}</strong>
                  <p>{{ message.body }}</p>
                </div>
              </li>
            }
          </ul>
        </article>

        <article class="panel">
          <div class="panel-head">
            <h3 class="panel-title">Tailored deep-work routine</h3>
            <span class="panel-note"
              >Follows your focus length, peak energy, break cadence and planning intensity</span
            >
          </div>
          <ol class="routine-list">
            @for (step of routine(); track step.key) {
              <li class="routine-step" [attr.data-kind]="step.kind">
                <span class="step-time">{{ step.time }}</span>
                <div class="step-body">
                  <strong>{{ step.title }}</strong>
                  <p>{{ step.detail }}</p>
                </div>
              </li>
            }
          </ol>
        </article>
      </div>

      <div class="panel">
        <div class="panel-head">
          <h3 class="panel-title">Productivity tips &amp; tricks</h3>
          <span class="panel-note"
            >Time-boxing · environment optimization · reducing cognitive switching costs · strategic
            energy management · recovery</span
          >
        </div>
        <div class="tip-grid">
          @for (tip of tips(); track tip.id) {
            <article class="tip-card">
              <div class="tip-head">
                <span class="tip-category">{{ categoryLabel(tip.category) }}</span>
                <span class="tip-score">relevance {{ tip.relevance }}</span>
              </div>
              <h4 class="tip-title">{{ tip.title }}</h4>
              <p class="tip-summary">{{ tip.summary }}</p>
              <p class="tip-reason"><strong>Why now:</strong> {{ tip.reason }}</p>
              <p class="tip-evidence"><strong>Evidence:</strong> {{ tip.evidence }}</p>
              <p class="tip-action"><strong>Try it:</strong> {{ tip.action }}</p>
            </article>
          }
        </div>
      </div>
    </section>

    <!-- ── Disruptions & adaptive rescheduling ──────────────────────────── -->
    <section id="progress-reschedule" class="panel" aria-labelledby="progress-reschedule-title">
      <div class="panel-head">
        <h2 class="panel-title" id="progress-reschedule-title">
          Adaptive rescheduling for slipped deadlines
        </h2>
        <span class="panel-note"
          >Log a disruption such as sickness or a personal event; remaining work, sessions,
          milestones and task deadlines adapt around it.</span
        >
      </div>

      <form class="form-grid disruption-form" (submit)="submitDisruption($event)" novalidate>
        <label class="field">
          <span class="field-label">Disruption type</span>
          <select [value]="disruptionKind()" (change)="onDisruptionKindInput($event)">
            @for (option of disruptionKinds; track option.kind) {
              <option [value]="option.kind" [selected]="option.kind === disruptionKind()">
                {{ option.label }}
              </option>
            }
          </select>
        </label>
        <label class="field">
          <span class="field-label">Label</span>
          <input
            type="text"
            maxlength="120"
            placeholder="e.g. Flu, family event, travel"
            [value]="disruptionLabel()"
            (input)="onDisruptionLabelInput($event)"
          />
        </label>
        <label class="field">
          <span class="field-label">Start date</span>
          <input type="date" [value]="disruptionStart()" (input)="onDisruptionStartInput($event)" />
        </label>
        <label class="field">
          <span class="field-label">End date</span>
          <input type="date" [value]="disruptionEnd()" (input)="onDisruptionEndInput($event)" />
        </label>
        <label class="field">
          <span class="field-label">Available capacity (%)</span>
          <input
            type="number"
            min="0"
            max="100"
            step="5"
            [value]="disruptionCapacity()"
            (input)="onDisruptionCapacityInput($event)"
          />
        </label>
        <label class="field field-wide">
          <span class="field-label">Notes</span>
          <input
            type="text"
            maxlength="500"
            placeholder="Optional context for the adaptation"
            [value]="disruptionNotes()"
            (input)="onDisruptionNotesInput($event)"
          />
        </label>
        <div class="form-actions">
          <button class="btn btn-primary" type="submit">
            <app-icon name="plus" [size]="14" />
            Log disruption
          </button>
        </div>
      </form>

      @if (disruptions().length > 0) {
        <ul class="disruption-list">
          @for (entry of disruptions(); track entry.id) {
            <li class="disruption-item">
              <div class="disruption-main">
                <strong>{{ entry.label }}</strong>
                <span class="disruption-meta">
                  {{ disruptionKindLabel(entry.kind) }} · {{ formatDay(entry.startDate) }} –
                  {{ formatDay(entry.endDate) }} · {{ entry.capacityPercent }}% capacity
                  @if (entry.notes) {
                    · {{ entry.notes }}
                  }
                </span>
              </div>
              <button
                class="btn btn-sm btn-danger"
                type="button"
                (click)="removeDisruption(entry.id)"
              >
                Remove
              </button>
            </li>
          }
        </ul>
      } @else {
        <p class="empty-note">No disruptions logged. Your schedule is running at full capacity.</p>
      }

      @if (taskDeadlineShifts().length > 0) {
        <div class="proposal-card">
          <div class="proposal-head">
            <h3 class="entity-title">Slipped task deadlines</h3>
            <button
              class="btn btn-sm btn-primary"
              type="button"
              (click)="applyTaskDeadlineShifts()"
            >
              Apply task deadline shifts
            </button>
          </div>
          <ul class="change-list">
            @for (shift of taskDeadlineShifts(); track shift.taskId) {
              <li class="change-row">
                <div class="change-main">
                  <strong>{{ shift.title }}</strong>
                  <span class="change-dates"
                    >{{ shift.oldDeadline }} → {{ shift.newDeadline }} ({{
                      shift.shiftDays > 0 ? '+' : ''
                    }}{{ shift.shiftDays }} day{{
                      shift.shiftDays === 1 || shift.shiftDays === -1 ? '' : 's'
                    }})</span
                  >
                  <span class="change-note">{{ shift.reason }}</span>
                </div>
              </li>
            }
          </ul>
        </div>
      }

      <div class="section-head compact-head">
        <h3 class="sub-title">Adaptive reschedule proposals</h3>
        @if (rescheduleProposals().length > 0) {
          <button class="btn btn-sm btn-primary" type="button" (click)="applyAllReschedules()">
            Apply all proposed changes
          </button>
        }
      </div>

      @if (rescheduleProposals().length === 0) {
        <p class="empty-note">
          No slipped deadlines right now: every active goal is on pace and no remaining focus days
          are lost to a disruption. Log a disruption above to generate specific, reviewable
          proposals.
        </p>
      } @else {
        <div class="proposal-list">
          @for (proposal of rescheduleProposals(); track proposal.id) {
            <article class="proposal-card">
              <div class="proposal-head">
                <div class="entity-title-wrap">
                  <h3 class="entity-title">{{ proposal.goalName }}</h3>
                  <span class="entity-sub">
                    {{ proposal.originalEndDate }} → {{ proposal.newEndDate }} · +{{
                      proposal.slipDays
                    }}
                    day{{ proposal.slipDays === 1 ? '' : 's' }} ·
                    {{ proposal.affectedItemCount }} item{{
                      proposal.affectedItemCount === 1 ? '' : 's'
                    }}
                    updated · {{ proposal.preservedDoneCount }} finished block{{
                      proposal.preservedDoneCount === 1 ? '' : 's'
                    }}
                    kept
                  </span>
                </div>
                <button
                  class="btn btn-sm btn-primary"
                  type="button"
                  (click)="applyProposal(proposal)"
                >
                  Apply adaptive reschedule
                </button>
              </div>
              <p class="forecast-rec">{{ proposal.summary }}</p>
              <ul class="proposal-reasons">
                @for (reason of proposal.reasons; track reason) {
                  <li>{{ reason }}</li>
                }
              </ul>
              @if (proposal.milestoneShifts.length > 0) {
                <p class="change-note">
                  Milestones:
                  @for (shift of proposal.milestoneShifts; track shift.milestoneId) {
                    <span class="milestone-shift">
                      {{ shift.title }}
                      {{
                        shift.done
                          ? '(done, kept)'
                          : shift.oldTargetDate + ' → ' + (shift.newTargetDate ?? '—')
                      }}
                    </span>
                  }
                </p>
              }
              <details class="sub-details">
                <summary>
                  {{ proposal.changes.length }} adapted item{{
                    proposal.changes.length === 1 ? '' : 's'
                  }}
                  · {{ proposal.displacedSessions }} session{{
                    proposal.displacedSessions === 1 ? '' : 's'
                  }}
                  moved
                </summary>
                <ul class="change-list">
                  @for (change of proposal.changes; track change.itemId) {
                    <li class="change-row">
                      <div class="change-main">
                        <strong>{{ change.itemName }}</strong>
                        <span class="change-dates">
                          {{ change.oldStartDate ?? 'new' }} → {{ change.oldEndDate ?? '' }} ⇒
                          {{ change.newStartDate }} → {{ change.newEndDate }} ({{
                            change.changeKind
                          }})
                        </span>
                        <span class="change-note">
                          {{ change.note }} Sessions: {{ change.oldSessions.length }} →
                          {{ change.newSessions.length }}.
                        </span>
                      </div>
                    </li>
                  }
                </ul>
              </details>
            </article>
          }
        </div>
      }

      <div class="bottleneck-block">
        <h3 class="sub-title">Applied adaptations</h3>
        @if (appliedReschedules().length > 0) {
          <ul class="history-list">
            @for (record of appliedReschedules(); track record.id) {
              <li class="history-item">
                <strong>{{ record.summary }}</strong>
                <span class="disruption-meta">applied {{ record.appliedAt.slice(0, 10) }}</span>
                @for (adjustment of record.goalAdjustments; track adjustment.goalId) {
                  <span class="history-detail"
                    >{{ adjustment.goalName }}: {{ adjustment.previousEndDate }} →
                    {{ adjustment.newEndDate }} (+{{ adjustment.slipDays }}d)</span
                  >
                }
                @for (adjustment of record.taskAdjustments; track adjustment.taskId) {
                  <span class="history-detail"
                    >{{ adjustment.title }}: {{ adjustment.previousDeadline }} →
                    {{ adjustment.newDeadline }}</span
                  >
                }
              </li>
            }
          </ul>
        } @else {
          <p class="empty-note">
            No adaptations applied yet. Applying a proposal updates the goal window and regenerates
            the breakdown plan around it.
          </p>
        }
      </div>
    </section>

    <!-- ── Preferences, tailoring, feedback & notifications ─────────────── -->
    <section id="progress-tailoring" class="panel" aria-labelledby="progress-tailoring-title">
      <div class="panel-head">
        <h2 class="panel-title" id="progress-tailoring-title">
          User preferences, tailoring &amp; notifications
        </h2>
        <span class="panel-note"
          >Preferences, workflow notes and feedback refine routines, tips, check-ins and reminder
          triggers dynamically</span
        >
      </div>

      <form class="form-grid prefs-grid" (submit)="$event.preventDefault()" novalidate>
        <label class="field">
          <span class="field-label">Focus block length</span>
          <select
            [value]="preferences().focusBlockMinutes"
            (change)="onPrefNumber('focusBlockMinutes', $event)"
          >
            @for (option of focusOptions; track option) {
              <option [value]="option" [selected]="option === preferences().focusBlockMinutes">
                {{ option }} minutes
              </option>
            }
          </select>
        </label>
        <label class="field">
          <span class="field-label">Recovery break every</span>
          <select
            [value]="preferences().breakEveryMinutes"
            (change)="onPrefNumber('breakEveryMinutes', $event)"
          >
            @for (option of breakOptions; track option) {
              <option [value]="option" [selected]="option === preferences().breakEveryMinutes">
                {{ option }} minutes
              </option>
            }
          </select>
        </label>
        <label class="field">
          <span class="field-label">Preferred start time</span>
          <input
            type="time"
            [value]="preferences().preferredStartTime"
            (change)="onPrefText('preferredStartTime', $event)"
          />
        </label>
        <label class="field">
          <span class="field-label">Energy peak</span>
          <select [value]="preferences().energyPeak" (change)="onPrefSelect('energyPeak', $event)">
            @for (option of energyOptions; track option) {
              <option [value]="option" [selected]="option === preferences().energyPeak">
                {{ option }}
              </option>
            }
          </select>
        </label>
        <label class="field">
          <span class="field-label">Planning intensity</span>
          <select
            [value]="preferences().planningIntensity"
            (change)="onPrefSelect('planningIntensity', $event)"
          >
            @for (option of intensityOptions; track option) {
              <option [value]="option" [selected]="option === preferences().planningIntensity">
                {{ option }}
              </option>
            }
          </select>
        </label>
        <label class="field">
          <span class="field-label">Work environment</span>
          <select
            [value]="preferences().workEnvironment"
            (change)="onPrefSelect('workEnvironment', $event)"
          >
            @for (option of environmentOptions; track option.value) {
              <option
                [value]="option.value"
                [selected]="option.value === preferences().workEnvironment"
              >
                {{ option.label }}
              </option>
            }
          </select>
        </label>
        <label class="field">
          <span class="field-label">Deadline reminder lead</span>
          <select
            [value]="preferences().reminderLeadDays"
            (change)="onPrefNumber('reminderLeadDays', $event)"
          >
            @for (option of leadOptions; track option) {
              <option [value]="option" [selected]="option === preferences().reminderLeadDays">
                {{ option }} day{{ option === 1 ? '' : 's' }} before
              </option>
            }
          </select>
        </label>
        <label class="field">
          <span class="field-label">Check-in cadence</span>
          <select
            [value]="preferences().checkInCadence"
            (change)="onPrefSelect('checkInCadence', $event)"
          >
            @for (option of cadenceOptions; track option) {
              <option [value]="option" [selected]="option === preferences().checkInCadence">
                {{ option }}
              </option>
            }
          </select>
        </label>
        <label class="field">
          <span class="field-label">Check-in time</span>
          <input
            type="time"
            [value]="preferences().checkInTime"
            (change)="onPrefText('checkInTime', $event)"
          />
        </label>
        <label class="field">
          <span class="field-label">Quiet hours start</span>
          <input
            type="time"
            [value]="preferences().quietHoursStart"
            (change)="onPrefText('quietHoursStart', $event)"
          />
        </label>
        <label class="field">
          <span class="field-label">Quiet hours end</span>
          <input
            type="time"
            [value]="preferences().quietHoursEnd"
            (change)="onPrefText('quietHoursEnd', $event)"
          />
        </label>
        <div class="check-grid">
          <label class="check-item">
            <input
              type="checkbox"
              [checked]="preferences().notifySessionStart"
              (change)="onPrefToggle('notifySessionStart', $event)"
            />
            <span>Session-start reminders</span>
          </label>
          <label class="check-item">
            <input
              type="checkbox"
              [checked]="preferences().notifyMilestoneCheckIn"
              (change)="onPrefToggle('notifyMilestoneCheckIn', $event)"
            />
            <span>Milestone &amp; cadence check-ins</span>
          </label>
          <label class="check-item">
            <input
              type="checkbox"
              [checked]="preferences().notifyDeadlineRisk"
              (change)="onPrefToggle('notifyDeadlineRisk', $event)"
            />
            <span>Deadline-risk alerts</span>
          </label>
          <label class="check-item">
            <input
              type="checkbox"
              [checked]="preferences().batchShallowWork"
              (change)="onPrefToggle('batchShallowWork', $event)"
            />
            <span>Batch shallow work (fewer switches)</span>
          </label>
        </div>
        <fieldset class="tip-prefs">
          <legend class="field-label">Tip categories</legend>
          <div class="check-grid">
            @for (category of tipCategories; track category.key) {
              <label class="check-item">
                <input
                  type="checkbox"
                  [checked]="preferences().tipCategories.includes(category.key)"
                  (change)="onTipToggle(category.key, $event)"
                />
                <span>{{ category.label }}</span>
              </label>
            }
          </div>
        </fieldset>
        <label class="field field-wide">
          <span class="field-label">Workflow notes (captured for tailoring)</span>
          <textarea
            rows="2"
            maxlength="2000"
            placeholder="e.g. mornings are my best focus time; batch email until noon; prefer shorter blocks"
            [value]="preferences().workflowNotes"
            (change)="onPrefText('workflowNotes', $event)"
          ></textarea>
        </label>
      </form>

      <div class="two-col">
        <article class="sub-panel">
          <div class="panel-head">
            <h3 class="panel-title">Tailored suggestions</h3>
            <span class="panel-note">From your data, workflow notes and feedback</span>
          </div>
          @if (suggestions().length > 0) {
            <ul class="suggestion-list">
              @for (entry of suggestions(); track entry.id) {
                <li class="suggestion" [class.is-applied]="entry.applied">
                  <div class="suggestion-head">
                    <span class="tag">{{
                      entry.source === 'analytics'
                        ? 'From analytics'
                        : entry.source === 'feedback'
                          ? 'From feedback'
                          : 'From workflow notes'
                    }}</span>
                    <span class="tag">{{ entry.category }}</span>
                  </div>
                  <strong>{{ entry.title }}</strong>
                  <p>{{ entry.rationale }}</p>
                  <p class="suggestion-patch">{{ patchSummary(entry.patch) }}</p>
                  <button
                    class="btn btn-sm"
                    type="button"
                    [disabled]="entry.applied"
                    (click)="applyPatch(entry.patch, entry.title)"
                  >
                    {{ entry.applied ? 'Applied' : 'Apply refinement' }}
                  </button>
                </li>
              }
            </ul>
          } @else {
            <p class="empty-note">
              No refinements suggested yet. Add workflow notes or capture feedback and concrete
              adjustments appear here.
            </p>
          }
        </article>

        <article class="sub-panel">
          <div class="panel-head">
            <h3 class="panel-title">Feedback loop</h3>
            <span class="panel-note">Capture what worked, what to adjust and blockers</span>
          </div>
          <form class="feedback-form" (submit)="submitFeedback($event)" novalidate>
            <div class="form-grid compact-grid">
              <label class="field">
                <span class="field-label">Kind</span>
                <select [value]="feedbackKind()" (change)="onFeedbackKindInput($event)">
                  @for (option of feedbackKinds; track option.value) {
                    <option [value]="option.value" [selected]="option.value === feedbackKind()">
                      {{ option.label }}
                    </option>
                  }
                </select>
              </label>
              <label class="field">
                <span class="field-label">About</span>
                <select [value]="feedbackTarget()" (change)="onFeedbackTargetInput($event)">
                  @for (option of feedbackTargets; track option.value) {
                    <option [value]="option.value" [selected]="option.value === feedbackTarget()">
                      {{ option.label }}
                    </option>
                  }
                </select>
              </label>
              <label class="field">
                <span class="field-label">Rating</span>
                <select [value]="feedbackRating()" (change)="onFeedbackRatingInput($event)">
                  @for (rating of ratings; track rating) {
                    <option [value]="rating" [selected]="rating === feedbackRating()">
                      {{ rating }} / 5
                    </option>
                  }
                </select>
              </label>
            </div>
            <label class="field">
              <span class="field-label">What should the routine learn?</span>
              <textarea
                rows="2"
                maxlength="2000"
                placeholder="e.g. longer blocks work better in the morning, but I need breaks every 45 minutes"
                [value]="feedbackMessage()"
                (input)="onFeedbackMessageInput($event)"
              ></textarea>
            </label>
            <div class="form-actions">
              <button class="btn btn-primary btn-sm" type="submit">
                <app-icon name="edit" [size]="13" />
                Capture feedback
              </button>
            </div>
          </form>

          @if (feedback().length > 0) {
            <ul class="feedback-list">
              @for (entry of feedback(); track entry.id) {
                <li class="feedback-item">
                  <div class="feedback-head">
                    <strong
                      >{{ feedbackKindLabel(entry.kind) }} ·
                      {{ feedbackTargetLabel(entry.target) }}</strong
                    >
                    <span class="muted"
                      >{{ entry.rating }}/5 · {{ entry.createdAt.slice(0, 10) }}</span
                    >
                  </div>
                  <p class="feedback-message">{{ entry.message }}</p>
                  @if (refinementFor(entry.id); as refinement) {
                    <div class="refinement">
                      <span class="refinement-title"
                        >{{ refinement.title }}: {{ refinement.rationale }}</span
                      >
                      <button
                        class="btn btn-sm"
                        type="button"
                        [disabled]="refinement.applied"
                        (click)="applyPatch(refinement.patch, refinement.title)"
                      >
                        {{ refinement.applied ? 'Applied' : 'Apply' }}
                      </button>
                    </div>
                  }
                  <button
                    class="btn btn-sm btn-danger"
                    type="button"
                    (click)="removeFeedback(entry.id)"
                  >
                    Remove
                  </button>
                </li>
              }
            </ul>
          } @else {
            <p class="empty-note">
              No feedback captured yet. Each note becomes a deterministic, applicable refinement
              above.
            </p>
          }
        </article>
      </div>

      <div class="sub-panel">
        <div class="panel-head">
          <h3 class="panel-title">Smart notification triggers &amp; proactive reminders</h3>
          <span class="panel-note">
            Session starts, milestone / cadence check-ins and impending deadline risks ·
            @if (quietNow()) {
              quiet hours active
            } @else {
              quiet hours clear
            }
            · {{ dueTriggers().length }} due now
          </span>
        </div>
        <div class="inline-actions">
          <button class="btn btn-sm btn-primary" type="button" (click)="runCheckIn()">
            <app-icon name="sparkles" [size]="13" />
            Run check-in now
          </button>
          <button class="btn btn-sm" type="button" (click)="clearHistory()">
            Clear check-in history
          </button>
        </div>
        @if (upcomingTriggers().length > 0) {
          <ul class="trigger-list">
            @for (trigger of upcomingTriggers(); track trigger.key) {
              <li class="trigger-item" [attr.data-priority]="trigger.priority">
                <div class="trigger-main">
                  <div class="trigger-head">
                    <span class="trigger-kind">{{ triggerKindLabel(trigger.kind) }}</span>
                    <strong>{{ trigger.title }}</strong>
                    @if (isDue(trigger)) {
                      <span class="due-badge">Due now</span>
                    } @else {
                      <span class="scheduled-badge"
                        >{{ trigger.dueDate }} {{ trigger.dueTime }}</span
                      >
                    }
                  </div>
                  <p>{{ trigger.body }}</p>
                  <span class="trigger-meta">{{ trigger.reason }}</span>
                </div>
              </li>
            }
          </ul>
        } @else {
          <p class="empty-note">
            No pending triggers. Scheduled session starts, check-ins and deadline risks appear here
            as they become due.
          </p>
        }

        @if (checkInLog().length > 0) {
          <h4 class="bucket-title">Recent check-in history</h4>
          <ul class="trigger-list">
            @for (entry of checkInLog().slice(0, 8); track entry.id) {
              <li class="trigger-item">
                <div class="trigger-main">
                  <div class="trigger-head">
                    <span class="trigger-kind">{{ triggerKindLabel(entry.kind) }}</span>
                    <strong>{{ entry.title }}</strong>
                    <span class="scheduled-badge">{{
                      entry.firedAt.slice(0, 16).replace('T', ' ')
                    }}</span>
                  </div>
                  <p>{{ entry.body }}</p>
                </div>
              </li>
            }
          </ul>
        }
      </div>
    </section>
  `,
  styles: [
    `
      :host {
        display: block;
      }

      :host-context(html[data-theme='light']),
      :host-context(html.theme-light) {
        --progress-track: rgba(15, 23, 42, 0.08);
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
        min-width: 82px;
        padding: 7px 12px;
        border-radius: var(--radius-lg);
        background: var(--glass-bg);
        border: 1px solid var(--glass-border);
      }

      .stat-value {
        font-size: 15px;
        font-weight: 750;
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

      .btn:hover:not(:disabled) {
        background: var(--glass-bg-hover);
        color: var(--color-text-primary);
      }

      .btn:disabled {
        opacity: 0.55;
        cursor: default;
      }

      .btn-primary {
        border-color: rgba(139, 92, 246, 0.48);
        background: linear-gradient(135deg, rgba(139, 92, 246, 0.28), rgba(6, 182, 212, 0.18));
        color: var(--color-text-primary);
      }

      .btn-primary:hover:not(:disabled) {
        border-color: rgba(139, 92, 246, 0.7);
        background: linear-gradient(135deg, rgba(139, 92, 246, 0.38), rgba(6, 182, 212, 0.26));
      }

      .btn-sm {
        padding: 6px 10px;
        font-size: 12px;
      }

      .btn-danger {
        border-color: rgba(248, 113, 113, 0.35);
        color: #fca5a5;
      }

      .notice {
        margin: 0 0 var(--space-lg);
        padding: 10px 14px;
        border-radius: var(--radius-lg);
        border: 1px solid rgba(52, 211, 153, 0.32);
        background: rgba(52, 211, 153, 0.1);
        color: var(--color-text-primary);
        font-size: 13px;
        line-height: 1.5;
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

      .progress-chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 10px;
        border-radius: 999px;
        border: 1px solid var(--glass-border);
        font-size: 12px;
        font-weight: 700;
        white-space: nowrap;
      }

      .chip-shape {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: currentColor;
        flex-shrink: 0;
      }

      .progress-chip.status-ahead {
        color: #34d399;
        background: rgba(52, 211, 153, 0.12);
        border-color: rgba(52, 211, 153, 0.35);
      }

      .progress-chip.status-on-track {
        color: #60a5fa;
        background: rgba(96, 165, 250, 0.12);
        border-color: rgba(96, 165, 250, 0.35);
      }

      .progress-chip.status-at-risk {
        color: #fbbf24;
        background: rgba(251, 191, 36, 0.12);
        border-color: rgba(251, 191, 36, 0.35);
      }

      .progress-chip.status-behind {
        color: #f87171;
        background: rgba(248, 113, 113, 0.12);
        border-color: rgba(248, 113, 113, 0.35);
      }

      .progress-chip.status-done {
        color: #94a3b8;
        background: rgba(148, 163, 184, 0.14);
        border-color: rgba(148, 163, 184, 0.35);
      }

      .panel {
        margin-bottom: var(--space-lg);
        padding: 20px;
        border-radius: var(--radius-xl);
        background: var(--glass-bg);
        border: 1px solid var(--glass-border);
        backdrop-filter: blur(var(--glass-blur));
        box-shadow: var(--glass-shadow);
        min-width: 0;
      }

      .panel-head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 8px 16px;
        flex-wrap: wrap;
        margin-bottom: 14px;
      }

      .panel-title {
        margin: 0;
        font-size: 17px;
        font-weight: 750;
        color: var(--color-text-primary);
      }

      .panel-note {
        font-size: 12px;
        color: var(--color-text-muted);
        max-width: 70ch;
        line-height: 1.5;
      }

      .section-head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 8px 16px;
        flex-wrap: wrap;
        margin: 0 0 12px;
      }

      .compact-head {
        margin-top: 18px;
      }

      .section-title {
        margin: 0;
        font-size: 19px;
        font-weight: 750;
        color: var(--color-text-primary);
      }

      .section-note {
        font-size: 12px;
        color: var(--color-text-muted);
      }

      .sub-title {
        margin: 18px 0 10px;
        font-size: 14px;
        font-weight: 750;
        color: var(--color-text-secondary);
      }

      .guide {
        padding: 0;
      }

      .guide-summary {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px 16px;
        flex-wrap: wrap;
        padding: 14px 18px;
        cursor: pointer;
        list-style-position: inside;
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
        padding: 0 18px 16px;
      }

      .guide-list {
        margin: 0;
        padding-left: 18px;
        display: grid;
        gap: 6px;
        font-size: 13px;
        line-height: 1.55;
        color: var(--color-text-secondary);
      }

      .kpi-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 12px;
        margin-bottom: var(--space-lg);
      }

      .kpi-card {
        display: flex;
        flex-direction: column;
        gap: 3px;
        padding: 14px;
        border-radius: 14px;
        background: var(--glass-bg);
        border: 1px solid rgba(139, 92, 246, 0.12);
      }

      .kpi-label {
        font-size: 12px;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--color-text-muted);
        font-weight: 650;
      }

      .kpi-value {
        font-size: 24px;
        font-weight: 800;
        color: var(--color-text-primary);
        font-variant-numeric: tabular-nums;
      }

      .kpi-unit {
        font-size: 13px;
        font-weight: 600;
        color: var(--color-text-muted);
        margin-left: 2px;
      }

      .kpi-hint {
        font-size: 12px;
        color: var(--color-text-muted);
        line-height: 1.45;
      }

      .chart-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 14px;
        margin-bottom: 16px;
      }

      .chart-card {
        padding: 14px;
        border-radius: 14px;
        background: rgba(148, 163, 184, 0.05);
        border: 1px solid var(--glass-border);
        min-width: 0;
      }

      .chart-title {
        margin: 0 0 12px;
        font-size: 13px;
        font-weight: 700;
        color: var(--color-text-secondary);
        display: flex;
        align-items: baseline;
        gap: 8px;
        flex-wrap: wrap;
      }

      .title-note {
        font-size: 12px;
        font-weight: 500;
        color: var(--color-text-muted);
      }

      .empty-note {
        margin: 0;
        font-size: 13px;
        color: var(--color-text-muted);
        line-height: 1.55;
      }

      .empty-note a {
        color: var(--color-accent-secondary);
      }

      .donut-wrap {
        display: flex;
        align-items: center;
        gap: 14px;
        flex-wrap: wrap;
      }

      .donut {
        width: 116px;
        height: 116px;
        flex-shrink: 0;
      }

      .donut-track {
        stroke: var(--progress-track, rgba(255, 255, 255, 0.08));
      }

      .donut-slice {
        transition: stroke-dasharray 0.3s ease;
      }

      .donut-total {
        fill: var(--color-text-primary);
        font-weight: 800;
      }

      .donut-caption {
        fill: var(--color-text-muted);
        font-weight: 600;
        letter-spacing: 0.04em;
      }

      .pie-legend {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        gap: 6px;
        flex: 1;
        min-width: 140px;
      }

      .legend-item {
        display: flex;
        align-items: center;
        gap: 7px;
        font-size: 12px;
        color: var(--color-text-secondary);
      }

      .legend-swatch {
        width: 9px;
        height: 9px;
        border-radius: 3px;
        flex-shrink: 0;
      }

      .legend-copy {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .legend-value {
        color: var(--color-text-muted);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }

      .two-col {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-lg);
        margin-bottom: var(--space-lg);
      }

      .two-col > .panel,
      .two-col > .sub-panel {
        margin-bottom: 0;
      }

      .bar-chart {
        display: flex;
        align-items: flex-end;
        gap: 5px;
        height: 140px;
      }

      .bar-col {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: flex-end;
        gap: 3px;
        height: 100%;
      }

      .bar-value {
        font-size: 12px;
        color: var(--color-text-muted);
        white-space: nowrap;
      }

      .bar-fill {
        display: block;
        width: 100%;
        max-width: 22px;
        min-height: 2px;
        border-radius: 4px 4px 0 0;
        background: linear-gradient(to top, rgba(139, 92, 246, 0.35), rgba(6, 182, 212, 0.6));
        border: 1px solid rgba(139, 92, 246, 0.25);
        border-bottom: none;
        flex: 1;
      }

      .bar-pair {
        display: flex;
        align-items: flex-end;
        justify-content: center;
        gap: 2px;
        width: 100%;
        flex: 1;
        min-height: 0;
      }

      .bar-pair .bar-fill {
        max-width: 12px;
        height: 100%;
      }

      .bar-fill.plan {
        background: rgba(139, 92, 246, 0.32);
        border-color: rgba(139, 92, 246, 0.3);
      }

      .bar-fill.actual {
        background: linear-gradient(to top, rgba(52, 211, 153, 0.4), rgba(6, 182, 212, 0.6));
        border-color: rgba(52, 211, 153, 0.35);
      }

      .bar-col.is-current .bar-label {
        color: var(--color-text-primary);
        font-weight: 700;
      }

      .bar-label {
        font-size: 12px;
        color: var(--color-text-muted);
        white-space: nowrap;
      }

      .bar-legend {
        display: flex;
        align-items: center;
        gap: 14px;
        margin-top: 10px;
        font-size: 12px;
        color: var(--color-text-muted);
        flex-wrap: wrap;
      }

      .bar-key {
        display: inline-flex;
        align-items: center;
        gap: 5px;
      }

      .bar-swatch {
        width: 9px;
        height: 9px;
        border-radius: 2px;
        display: inline-block;
      }

      .bar-swatch.actual {
        background: rgba(52, 211, 153, 0.65);
      }

      .bar-swatch.plan {
        background: rgba(139, 92, 246, 0.5);
      }

      .velocity-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 14px;
      }

      .velocity-card,
      .proposal-card {
        padding: 14px;
        border-radius: 14px;
        background: rgba(148, 163, 184, 0.05);
        border: 1px solid var(--glass-border);
        min-width: 0;
      }

      .entity-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        margin-bottom: 10px;
      }

      .entity-title-wrap {
        min-width: 0;
        flex: 1 1 220px;
      }

      .entity-title {
        margin: 0;
        font-size: 15px;
        font-weight: 750;
        color: var(--color-text-primary);
        overflow-wrap: anywhere;
      }

      .entity-sub {
        display: block;
        margin-top: 3px;
        font-size: 12px;
        color: var(--color-text-muted);
        line-height: 1.45;
      }

      .entity-progress {
        width: 100%;
        height: 8px;
        accent-color: var(--color-accent-primary);
        margin-bottom: 10px;
      }

      .stat-grid,
      .metric-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px;
        margin: 0 0 10px;
      }

      .metric-grid {
        grid-template-columns: repeat(4, minmax(0, 1fr));
      }

      .stat-box,
      .metric-box {
        padding: 8px 10px;
        border-radius: var(--radius-md);
        background: rgba(148, 163, 184, 0.06);
        border: 1px solid var(--glass-border);
        min-width: 0;
      }

      .stat-box dt,
      .metric-box dt {
        font-size: 12px;
        font-weight: 650;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--color-text-muted);
      }

      .stat-box dd,
      .metric-box dd {
        margin: 2px 0 0;
        font-size: 14px;
        font-weight: 700;
        color: var(--color-text-primary);
        font-variant-numeric: tabular-nums;
        overflow-wrap: anywhere;
      }

      .metric-note {
        display: block;
        margin-top: 2px;
        font-size: 12px;
        color: var(--color-text-muted);
        line-height: 1.35;
      }

      .bottleneck-line {
        margin: 0 0 8px;
        padding: 8px 10px;
        border-radius: var(--radius-md);
        background: rgba(251, 191, 36, 0.1);
        border: 1px solid rgba(251, 191, 36, 0.3);
        font-size: 12px;
        line-height: 1.5;
        color: var(--color-text-primary);
      }

      .sub-details {
        margin-top: 8px;
      }

      .sub-details summary {
        cursor: pointer;
        font-size: 12px;
        font-weight: 650;
        color: var(--color-accent-secondary);
        padding: 4px 0;
      }

      .week-velocity-list {
        list-style: none;
        margin: 8px 0 0;
        padding: 0;
        display: grid;
        gap: 5px;
      }

      .week-velocity-list li {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 12px;
        color: var(--color-text-muted);
      }

      .week-name {
        width: 48px;
        flex-shrink: 0;
      }

      .week-bars {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 40px;
      }

      .mini-bar {
        display: block;
        height: 4px;
        border-radius: 999px;
        min-width: 2px;
      }

      .mini-bar.plan {
        background: rgba(139, 92, 246, 0.5);
      }

      .mini-bar.actual {
        background: rgba(52, 211, 153, 0.7);
      }

      .week-numbers {
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }

      .bottleneck-block {
        margin-top: 18px;
      }

      .bottleneck-list,
      .suggestion-list,
      .checkin-list,
      .routine-list,
      .disruption-list,
      .change-list,
      .history-list,
      .feedback-list,
      .trigger-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        gap: 8px;
      }

      .bottleneck {
        padding: 10px 12px;
        border-radius: var(--radius-lg);
        border: 1px solid rgba(251, 191, 36, 0.3);
        background: rgba(251, 191, 36, 0.08);
      }

      .bottleneck[data-severity='error'] {
        border-color: rgba(248, 113, 113, 0.35);
        background: rgba(248, 113, 113, 0.08);
      }

      .bottleneck-head {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        font-size: 13px;
        color: var(--color-text-primary);
      }

      .bottleneck-kind {
        font-size: 12px;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        font-weight: 700;
        color: var(--color-text-muted);
      }

      .bottleneck-msg,
      .bottleneck-suggestion {
        margin: 5px 0 0;
        font-size: 12px;
        line-height: 1.5;
        color: var(--color-text-secondary);
      }

      .forecast-list {
        display: grid;
        gap: 10px;
      }

      .forecast-row {
        display: flex;
        align-items: stretch;
        justify-content: space-between;
        gap: 14px;
        flex-wrap: wrap;
        padding: 14px;
        border-radius: 14px;
        background: rgba(148, 163, 184, 0.05);
        border: 1px solid var(--glass-border);
      }

      .forecast-main {
        flex: 1 1 320px;
        min-width: 0;
      }

      .forecast-meta {
        margin: 0 0 5px;
        font-size: 12px;
        color: var(--color-text-muted);
        line-height: 1.5;
      }

      .forecast-meta strong {
        color: var(--color-text-primary);
      }

      .forecast-rec {
        margin: 0;
        font-size: 12px;
        line-height: 1.55;
        color: var(--color-text-secondary);
      }

      .forecast-numbers {
        display: grid;
        grid-template-columns: repeat(3, minmax(64px, auto));
        gap: 8px;
        margin: 0;
        align-content: start;
      }

      .forecast-numbers dt {
        font-size: 12px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--color-text-muted);
      }

      .forecast-numbers dd {
        margin: 2px 0 0;
        font-size: 14px;
        font-weight: 750;
        color: var(--color-text-primary);
        font-variant-numeric: tabular-nums;
      }

      .entity-list {
        display: grid;
        gap: 10px;
      }

      .entity-card,
      .entity-row {
        border-radius: 14px;
        border: 1px solid var(--glass-border);
        background: rgba(148, 163, 184, 0.05);
        min-width: 0;
      }

      .entity-card.is-done,
      .entity-row.is-done {
        opacity: 0.78;
      }

      .entity-summary,
      .item-summary {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        padding: 12px 14px;
        cursor: pointer;
        list-style-position: inside;
      }

      .entity-summary-main,
      .item-summary-main {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        min-width: 0;
        flex: 1 1 260px;
      }

      .entity-name {
        font-size: 14px;
        font-weight: 700;
        color: var(--color-text-primary);
        overflow-wrap: anywhere;
      }

      .entity-meta {
        font-size: 12px;
        color: var(--color-text-muted);
        line-height: 1.45;
        flex-basis: 100%;
      }

      .kind-badge {
        font-size: 12px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        padding: 2px 7px;
        border-radius: 6px;
        background: rgba(139, 92, 246, 0.16);
        color: var(--color-accent-primary);
        flex-shrink: 0;
      }

      .kind-badge[data-kind='milestone'] {
        background: rgba(6, 182, 212, 0.16);
        color: var(--color-accent-secondary);
      }

      .kind-badge[data-kind='task'] {
        background: rgba(52, 211, 153, 0.16);
        color: #34d399;
      }

      .kind-badge[data-kind='subtask'] {
        background: rgba(251, 191, 36, 0.16);
        color: #fbbf24;
      }

      .kind-badge[data-kind='action-block'] {
        background: rgba(139, 92, 246, 0.16);
      }

      .entity-body,
      .entity-row-body {
        padding: 0 14px 14px;
        border-top: 1px solid var(--glass-border);
      }

      .entity-body > .metric-grid,
      .entity-row-body > .metric-grid {
        margin-top: 12px;
      }

      .item-list {
        display: grid;
        gap: 8px;
      }

      .entity-row {
        background: rgba(15, 23, 42, 0.16);
      }

      .entity-row[data-depth='1'] {
        border-left: 3px solid rgba(6, 182, 212, 0.4);
      }

      .bucket-block {
        margin-top: 12px;
      }

      .bucket-title {
        margin: 14px 0 8px;
        font-size: 13px;
        font-weight: 700;
        color: var(--color-text-secondary);
        display: flex;
        align-items: baseline;
        gap: 8px;
        flex-wrap: wrap;
      }

      .bucket-bars {
        display: flex;
        align-items: flex-end;
        gap: 6px;
        height: 86px;
      }

      .bucket-bars.compact {
        height: 64px;
        gap: 4px;
      }

      .bucket-col {
        flex: 1;
        min-width: 0;
        height: 100%;
        display: flex;
        flex-direction: column;
        justify-content: flex-end;
        align-items: center;
        gap: 3px;
      }

      .bucket-fill {
        display: block;
        width: 100%;
        max-width: 26px;
        min-height: 2px;
        border-radius: 4px 4px 0 0;
        background: linear-gradient(to top, rgba(139, 92, 246, 0.35), rgba(6, 182, 212, 0.6));
      }

      .bucket-fill.month {
        background: linear-gradient(to top, rgba(52, 211, 153, 0.35), rgba(6, 182, 212, 0.55));
      }

      .bucket-label {
        font-size: 12px;
        color: var(--color-text-muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 100%;
      }

      .mini-buckets {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 14px;
        margin-top: 4px;
      }

      .mini-bucket-group {
        min-width: 0;
      }

      .mini-bucket-title {
        display: block;
        margin-bottom: 6px;
        font-size: 12px;
        font-weight: 650;
        color: var(--color-text-muted);
      }

      .checkin,
      .routine-step {
        display: flex;
        gap: 10px;
        padding: 10px 12px;
        border-radius: var(--radius-lg);
        border: 1px solid var(--glass-border);
        background: rgba(148, 163, 184, 0.05);
      }

      .checkin[data-tone='warning'] {
        border-color: rgba(251, 191, 36, 0.35);
        background: rgba(251, 191, 36, 0.08);
      }

      .checkin[data-tone='positive'] {
        border-color: rgba(52, 211, 153, 0.35);
        background: rgba(52, 211, 153, 0.08);
      }

      .checkin-kind {
        font-size: 12px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--color-text-muted);
        flex-shrink: 0;
        min-width: 92px;
      }

      .checkin-body {
        min-width: 0;
      }

      .checkin-body strong,
      .step-body strong {
        display: block;
        font-size: 13px;
        color: var(--color-text-primary);
      }

      .checkin-body p,
      .step-body p {
        margin: 3px 0 0;
        font-size: 12px;
        line-height: 1.5;
        color: var(--color-text-secondary);
      }

      .routine-list {
        counter-reset: step;
      }

      .step-time {
        font-family: var(--font-mono, monospace);
        font-size: 12px;
        font-weight: 700;
        color: var(--color-accent-secondary);
        min-width: 44px;
        flex-shrink: 0;
      }

      .routine-step[data-kind='focus'] {
        border-left: 3px solid rgba(139, 92, 246, 0.6);
      }

      .routine-step[data-kind='break'] {
        border-left: 3px solid rgba(52, 211, 153, 0.55);
      }

      .routine-step[data-kind='ritual'] {
        border-left: 3px solid rgba(6, 182, 212, 0.55);
      }

      .tip-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px;
      }

      .tip-card {
        padding: 14px;
        border-radius: 14px;
        background: rgba(148, 163, 184, 0.05);
        border: 1px solid var(--glass-border);
        min-width: 0;
      }

      .tip-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        margin-bottom: 6px;
      }

      .tip-category {
        font-size: 12px;
        font-weight: 700;
        color: var(--color-accent-primary);
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }

      .tip-score {
        font-size: 12px;
        color: var(--color-text-muted);
      }

      .tip-title {
        margin: 0 0 5px;
        font-size: 14px;
        font-weight: 750;
        color: var(--color-text-primary);
      }

      .tip-summary,
      .tip-reason,
      .tip-evidence,
      .tip-action {
        margin: 0 0 5px;
        font-size: 12px;
        line-height: 1.5;
        color: var(--color-text-secondary);
      }

      .tip-reason strong,
      .tip-evidence strong,
      .tip-action strong {
        color: var(--color-text-primary);
      }

      .form-grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 10px 12px;
        align-items: end;
        margin-bottom: 14px;
      }

      .compact-grid {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }

      .field {
        display: flex;
        flex-direction: column;
        gap: 4px;
        min-width: 0;
      }

      .field-wide {
        grid-column: span 2;
      }

      .field-label {
        font-size: 12px;
        font-weight: 650;
        color: var(--color-text-muted);
        letter-spacing: 0.03em;
      }

      .field input,
      .field select,
      .field textarea {
        width: 100%;
        padding: 8px 10px;
        border-radius: 9px;
        border: 1px solid var(--glass-border);
        background: rgba(148, 163, 184, 0.08);
        color: var(--color-text-primary);
        font: inherit;
        font-size: 13px;
        line-height: 1.4;
        box-sizing: border-box;
      }

      .field textarea {
        resize: vertical;
      }

      .field input:focus-visible,
      .field select:focus-visible,
      .field textarea:focus-visible {
        outline: 2px solid var(--color-accent-secondary);
        outline-offset: 1px;
      }

      .form-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        grid-column: 1 / -1;
      }

      .disruption-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        padding: 10px 12px;
        border-radius: var(--radius-lg);
        border: 1px solid var(--glass-border);
        background: rgba(148, 163, 184, 0.05);
      }

      .disruption-main {
        min-width: 0;
        flex: 1 1 240px;
      }

      .disruption-meta {
        display: block;
        margin-top: 2px;
        font-size: 12px;
        color: var(--color-text-muted);
        line-height: 1.45;
      }

      .proposal-list {
        display: grid;
        gap: 12px;
      }

      .proposal-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        margin-bottom: 8px;
      }

      .proposal-reasons {
        margin: 0 0 8px;
        padding-left: 18px;
        display: grid;
        gap: 3px;
        font-size: 12px;
        line-height: 1.5;
        color: var(--color-text-secondary);
      }

      .change-row {
        padding: 8px 10px;
        border-radius: var(--radius-md);
        background: rgba(148, 163, 184, 0.05);
        border: 1px solid var(--glass-border);
      }

      .change-main {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }

      .change-main strong {
        font-size: 13px;
        color: var(--color-text-primary);
      }

      .change-dates {
        font-size: 12px;
        color: var(--color-accent-secondary);
        font-variant-numeric: tabular-nums;
        line-height: 1.5;
      }

      .change-note {
        font-size: 12px;
        color: var(--color-text-muted);
        line-height: 1.5;
      }

      .milestone-shift {
        display: inline-block;
        margin-right: 8px;
      }

      .history-item {
        padding: 10px 12px;
        border-radius: var(--radius-lg);
        border: 1px solid var(--glass-border);
        background: rgba(148, 163, 184, 0.05);
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .history-item strong {
        font-size: 13px;
        color: var(--color-text-primary);
      }

      .history-detail {
        font-size: 12px;
        color: var(--color-text-secondary);
        line-height: 1.5;
      }

      .prefs-grid {
        margin-bottom: 8px;
      }

      .check-grid {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 14px;
        align-content: end;
      }

      .check-item {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 13px;
        color: var(--color-text-secondary);
        cursor: pointer;
      }

      .check-item input {
        accent-color: var(--color-accent-primary);
      }

      .tip-prefs {
        grid-column: 1 / -1;
        border: 0;
        margin: 0;
        padding: 0;
        min-width: 0;
      }

      .tip-prefs legend {
        margin-bottom: 6px;
        padding: 0;
      }

      .sub-panel {
        padding: 14px;
        border-radius: 14px;
        background: rgba(148, 163, 184, 0.05);
        border: 1px solid var(--glass-border);
        margin-top: 14px;
        min-width: 0;
      }

      .suggestion {
        padding: 12px;
        border-radius: var(--radius-lg);
        border: 1px solid var(--glass-border);
        background: rgba(148, 163, 184, 0.05);
      }

      .suggestion.is-applied {
        opacity: 0.72;
      }

      .suggestion-head {
        display: flex;
        gap: 6px;
        flex-wrap: wrap;
        margin-bottom: 5px;
      }

      .tag {
        font-size: 12px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        padding: 2px 7px;
        border-radius: 6px;
        background: rgba(139, 92, 246, 0.14);
        color: var(--color-accent-primary);
      }

      .suggestion strong {
        display: block;
        font-size: 13px;
        color: var(--color-text-primary);
      }

      .suggestion p {
        margin: 4px 0 0;
        font-size: 12px;
        line-height: 1.5;
        color: var(--color-text-secondary);
      }

      .suggestion-patch {
        font-family: var(--font-mono, monospace);
        color: var(--color-text-muted) !important;
      }

      .suggestion .btn {
        margin-top: 8px;
      }

      .feedback-form {
        margin-bottom: 12px;
      }

      .feedback-item {
        padding: 10px 12px;
        border-radius: var(--radius-lg);
        border: 1px solid var(--glass-border);
        background: rgba(148, 163, 184, 0.05);
        display: flex;
        flex-direction: column;
        gap: 5px;
        align-items: flex-start;
      }

      .feedback-head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        width: 100%;
        font-size: 13px;
        color: var(--color-text-primary);
      }

      .muted {
        font-size: 12px;
        color: var(--color-text-muted);
      }

      .feedback-message {
        margin: 0;
        font-size: 12px;
        line-height: 1.5;
        color: var(--color-text-secondary);
      }

      .refinement {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        width: 100%;
        padding: 7px 9px;
        border-radius: var(--radius-md);
        background: rgba(6, 182, 212, 0.08);
        border: 1px solid rgba(6, 182, 212, 0.25);
      }

      .refinement-title {
        font-size: 12px;
        color: var(--color-text-secondary);
        line-height: 1.45;
        flex: 1 1 200px;
      }

      .inline-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        margin-bottom: 10px;
      }

      .trigger-item {
        padding: 10px 12px;
        border-radius: var(--radius-lg);
        border: 1px solid var(--glass-border);
        background: rgba(148, 163, 184, 0.05);
      }

      .trigger-item[data-priority='high'] {
        border-color: rgba(251, 191, 36, 0.35);
      }

      .trigger-main {
        min-width: 0;
      }

      .trigger-head {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }

      .trigger-head strong {
        font-size: 13px;
        color: var(--color-text-primary);
      }

      .trigger-kind {
        font-size: 12px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--color-accent-secondary);
      }

      .due-badge,
      .scheduled-badge {
        font-size: 12px;
        padding: 2px 7px;
        border-radius: 999px;
        border: 1px solid var(--glass-border);
        color: var(--color-text-muted);
        white-space: nowrap;
      }

      .due-badge {
        color: #34d399;
        border-color: rgba(52, 211, 153, 0.35);
        background: rgba(52, 211, 153, 0.1);
        font-weight: 700;
      }

      .trigger-main p {
        margin: 5px 0 3px;
        font-size: 12px;
        line-height: 1.5;
        color: var(--color-text-secondary);
      }

      .trigger-meta {
        font-size: 12px;
        color: var(--color-text-muted);
        line-height: 1.45;
      }

      @media (max-width: 1100px) {
        .chart-grid,
        .kpi-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        .form-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }

      @media (max-width: 780px) {
        .two-col,
        .velocity-grid,
        .tip-grid,
        .metric-grid,
        .mini-buckets {
          grid-template-columns: 1fr;
        }
        .stat-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }

      @media (max-width: 560px) {
        .chart-grid,
        .kpi-grid,
        .form-grid,
        .compact-grid {
          grid-template-columns: 1fr;
        }
        .field-wide {
          grid-column: auto;
        }
        .bar-value {
          font-size: 12px;
        }
        .checkin,
        .routine-step {
          flex-direction: column;
          gap: 4px;
        }
        .checkin-kind {
          min-width: 0;
        }
      }

      @media (prefers-reduced-motion: reduce) {
        .donut-slice,
        .btn {
          transition: none;
        }
      }
    `,
  ],
})
export class ProgressComponent implements OnInit {
  private readonly db = inject(DbService);
  private readonly taskService = inject(TaskService);
  private readonly goalService = inject(GoalService);
  private readonly planState = inject(GoalPlanService);
  private readonly dailyState = inject(DailyBreakdownService);
  private readonly schedule = inject(ScheduleService);
  protected readonly progress = inject(ProgressService);
  protected readonly reminder = inject(ProgressReminderService);
  protected readonly i18n = inject(I18nService);

  protected readonly today = localDateKey();
  protected readonly loading = signal(true);
  protected readonly notice = signal('');
  private readonly sessions = signal<PomodoroSession[]>([]);
  private readonly now = signal(new Date());

  protected readonly goals = this.goalService.goals;
  protected readonly tasks = this.taskService.tasks;
  protected readonly preferences = this.progress.preferences;
  protected readonly disruptions = this.progress.disruptions;
  protected readonly feedback = this.progress.feedback;
  protected readonly appliedReschedules = this.progress.appliedReschedules;
  private readonly sentTriggerKeys = this.progress.sentTriggerKeys;
  protected readonly checkInLog = this.progress.checkInLog;

  protected readonly statusLegend = PROGRESS_STATUS_LEGEND;
  protected readonly disruptionKinds = DISRUPTION_KINDS;
  protected readonly tipCategories = TIP_CATEGORIES;
  protected readonly focusOptions = PROGRESS_FOCUS_OPTIONS;
  protected readonly breakOptions = PROGRESS_BREAK_OPTIONS;
  protected readonly leadOptions = PROGRESS_LEAD_OPTIONS;
  protected readonly energyOptions: readonly EnergyPeak[] = ['morning', 'afternoon', 'evening'];
  protected readonly intensityOptions: readonly PlanningIntensity[] = [
    'gentle',
    'balanced',
    'ambitious',
  ];
  protected readonly cadenceOptions: readonly CheckInCadence[] = ['daily', 'weekly', 'milestones'];
  protected readonly environmentOptions: ReadonlyArray<{ value: WorkEnvironment; label: string }> =
    [
      { value: 'quiet-room', label: 'Quiet room' },
      { value: 'home-office', label: 'Home office' },
      { value: 'shared-office', label: 'Shared office' },
      { value: 'cafe', label: 'Café' },
      { value: 'other', label: 'Other workspace' },
    ];
  protected readonly feedbackKinds: ReadonlyArray<{ value: FeedbackKind; label: string }> = [
    { value: 'worked-well', label: 'Worked well' },
    { value: 'adjust', label: 'Needs adjusting' },
    { value: 'blocker', label: 'Blocker' },
    { value: 'note', label: 'General note' },
  ];
  protected readonly feedbackTargets: ReadonlyArray<{ value: FeedbackTarget; label: string }> = [
    { value: 'schedule', label: 'Schedule & block length' },
    { value: 'energy', label: 'Energy & breaks' },
    { value: 'environment', label: 'Environment & focus setup' },
    { value: 'notifications', label: 'Notifications & reminders' },
    { value: 'breakdown', label: 'Task breakdown' },
    { value: 'routine', label: 'Daily routine' },
  ];
  protected readonly ratings = [1, 2, 3, 4, 5] as const;

  // Disruption form state.
  protected readonly disruptionKind = signal<DisruptionKind>('sickness');
  private readonly disruptionLabel = signal('');
  private readonly disruptionStart = signal(this.today);
  private readonly disruptionEnd = signal(this.today);
  protected readonly disruptionCapacity = signal(0);
  private readonly disruptionNotes = signal('');

  // Feedback form state.
  protected readonly feedbackKind = signal<FeedbackKind>('adjust');
  protected readonly feedbackTarget = signal<FeedbackTarget>('schedule');
  protected readonly feedbackRating = signal(4);
  protected readonly feedbackMessage = signal('');

  protected readonly formatDuration = formatProgressDuration;
  protected readonly formatDays = formatSignedDays;
  protected readonly formatDay = formatDayShort;
  protected readonly triggerKindLabel = (kind: ProgressTrigger['kind']) =>
    describeTriggerKind(kind, this.i18n.locale());

  protected readonly planResult = computed(() =>
    buildBreakdownPlans(this.goals(), this.schedule.plannedFocusBlocks(), {
      today: this.today,
      dayStartMin: this.schedule.prefs().dayStart,
      dayEndMin: this.schedule.prefs().dayEnd,
      focusMinutes: this.schedule.focusMinutes(),
      snapMinutes: 5,
      doneIds: this.planState.doneIds(),
      locale: this.i18n.locale(),
    }),
  );

  private readonly taskEstimates = computed<Record<string, number>>(() => {
    const focusMinutes = this.schedule.focusMinutes();
    const selectedToday = this.schedule.selectedDate() === this.today;
    const estimates: Record<string, number> = {};
    for (const task of this.tasks()) {
      const reserved = selectedToday ? this.schedule.pomodorosOf(task.id) : 1;
      const planned = reserved > 1 ? reserved * focusMinutes : 0;
      if (planned > 0) estimates[task.id] = planned;
    }
    return estimates;
  });

  protected readonly dashboard = computed(() =>
    buildProgressDashboard({
      today: this.today,
      goals: this.goals(),
      plan: this.planResult(),
      tasks: this.tasks(),
      sessions: this.sessions(),
      dailyRecords: this.dailyState.records(),
      disruptions: this.disruptions(),
      taskEstimates: this.taskEstimates(),
      appliedReschedules: this.appliedReschedules(),
      locale: this.i18n.locale(),
    }),
  );

  protected readonly macro = computed(() => this.dashboard().macro);
  protected readonly charts = computed(() => this.dashboard().charts);
  protected readonly bottlenecks = computed(() => this.dashboard().bottlenecks);

  protected readonly rescheduleProposals = computed<RescheduleProposal[]>(() =>
    buildRescheduleProposals({
      today: this.today,
      goals: this.goals(),
      plan: this.planResult(),
      disruptions: this.disruptions(),
      existingBlocks: this.schedule.plannedFocusBlocks(),
      dayStartMin: this.schedule.prefs().dayStart,
      dayEndMin: this.schedule.prefs().dayEnd,
      focusMinutes: this.schedule.focusMinutes(),
      snapMinutes: 5,
      doneIds: this.planState.doneIds(),
      appliedReschedules: this.appliedReschedules(),
      locale: this.i18n.locale(),
    }),
  );

  protected readonly taskDeadlineShifts = computed(() =>
    buildTaskDeadlineShifts(
      this.tasks(),
      this.disruptions(),
      this.today,
      this.appliedReschedules(),
      this.i18n.locale(),
    ),
  );

  private readonly coachInput = computed(() => ({
    today: this.today,
    now: this.now(),
    dashboard: this.dashboard(),
    plan: this.planResult(),
    goals: this.goals(),
    tasks: this.tasks(),
    disruptions: this.disruptions(),
    preferences: this.preferences(),
    feedback: this.feedback(),
    sentTriggerKeys: this.sentTriggerKeys(),
    appliedReschedules: this.appliedReschedules(),
    locale: this.i18n.locale(),
  }));

  protected readonly suggestions = computed(() => buildTailoredSuggestions(this.coachInput()));
  protected readonly routine = computed(() =>
    buildTailoredRoutine(this.preferences(), this.dashboard(), this.i18n.locale()),
  );
  protected readonly tips = computed(() =>
    selectProductivityTips(this.dashboard(), this.preferences(), this.i18n.locale()),
  );
  protected readonly checkIns = computed(() => buildCheckInFeed(this.coachInput()));
  protected readonly refinements = computed(() =>
    buildFeedbackRefinements(this.feedback(), this.preferences(), this.i18n.locale()),
  );

  private readonly triggers = computed(() => buildProactiveTriggers(this.coachInput()));

  protected readonly upcomingTriggers = computed(() => {
    const sent = this.sentTriggerKeys();
    return this.triggers().filter((trigger) => !sent.has(trigger.key));
  });

  protected readonly dueTriggers = computed(() => {
    const prefs = this.preferences();
    const now = this.now();
    return this.upcomingTriggers().filter((trigger) => isTriggerDue(trigger, prefs, now));
  });

  protected readonly quietNow = computed(() => inQuietHours(this.preferences(), this.now()));

  async ngOnInit(): Promise<void> {
    await this.db.init();
    await Promise.all([
      this.taskService.loadTasks(),
      this.goalService.loadGoals(),
      this.schedule.load(),
      this.planState.load(),
      this.dailyState.load(),
      this.progress.load(),
    ]);
    const sessions = await this.db.getAllSessions();
    this.sessions.set(sessions);
    this.now.set(new Date());
    this.loading.set(false);
  }

  protected jumpTo(id: string): void {
    const target = document.getElementById(id);
    if (!target) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  }

  // ── Display helpers ────────────────────────────────────────────────────

  protected bucketPercent(
    value: number,
    buckets: ReadonlyArray<{ cumulativeMinutes: number }>,
  ): number {
    const max = Math.max(1, ...buckets.map((bucket) => bucket.cumulativeMinutes));
    if (value <= 0) return 2;
    return Math.max(4, Math.round((value / max) * 100));
  }

  protected miniPercent(
    value: number,
    periods: ReadonlyArray<{ plannedUnits: number; completedUnits: number }>,
  ): number {
    const max = Math.max(
      1,
      ...periods.flatMap((period) => [period.plannedUnits, period.completedUnits]),
    );
    if (value <= 0) return 0;
    return Math.max(4, Math.round((value / max) * 100));
  }

  protected categoryLabel(category: TipCategory): string {
    return TIP_CATEGORIES.find((entry) => entry.key === category)?.label ?? category;
  }

  protected disruptionKindLabel(kind: DisruptionKind): string {
    return DISRUPTION_KINDS.find((entry) => entry.kind === kind)?.label ?? kind;
  }

  protected feedbackKindLabel(kind: FeedbackKind): string {
    return this.feedbackKinds.find((entry) => entry.value === kind)?.label ?? kind;
  }

  protected feedbackTargetLabel(target: FeedbackTarget): string {
    return this.feedbackTargets.find((entry) => entry.value === target)?.label ?? target;
  }

  protected itemKindLabel(kind: string): string {
    switch (kind) {
      case 'milestone':
        return 'Milestone';
      case 'subtask':
        return 'Subtask';
      case 'action-block':
        return 'Action block';
      case 'task':
        return 'Task';
      default:
        return 'Goal';
    }
  }

  protected patchSummary(patch: Partial<ProgressPreferences>): string {
    const parts: string[] = [];
    if (patch.focusBlockMinutes !== undefined)
      parts.push(`focus blocks ${patch.focusBlockMinutes} min`);
    if (patch.breakEveryMinutes !== undefined)
      parts.push(`break every ${patch.breakEveryMinutes} min`);
    if (patch.energyPeak) parts.push(`energy peak ${patch.energyPeak}`);
    if (patch.planningIntensity) parts.push(`plan ${patch.planningIntensity}`);
    if (patch.preferredStartTime) parts.push(`start ${patch.preferredStartTime}`);
    if (patch.checkInTime) parts.push(`check-in ${patch.checkInTime}`);
    if (patch.checkInCadence) parts.push(`check-ins ${patch.checkInCadence}`);
    if (patch.reminderLeadDays !== undefined)
      parts.push(`${patch.reminderLeadDays}-day reminder lead`);
    if (patch.notifySessionStart !== undefined) {
      parts.push(`session reminders ${patch.notifySessionStart ? 'on' : 'off'}`);
    }
    if (patch.notifyMilestoneCheckIn !== undefined) {
      parts.push(`milestone check-ins ${patch.notifyMilestoneCheckIn ? 'on' : 'off'}`);
    }
    if (patch.notifyDeadlineRisk !== undefined) {
      parts.push(`deadline risk alerts ${patch.notifyDeadlineRisk ? 'on' : 'off'}`);
    }
    if (patch.batchShallowWork !== undefined) {
      parts.push(`batch shallow work ${patch.batchShallowWork ? 'on' : 'off'}`);
    }
    if (patch.tipCategories) parts.push(`tips: ${patch.tipCategories.join(', ')}`);
    if (patch.workflowNotes !== undefined) parts.push('workflow notes');
    return parts.join(' · ') || 'No preference change';
  }

  protected refinementFor(feedbackId: string) {
    return this.refinements().find((entry) => entry.feedbackId === feedbackId) ?? null;
  }

  protected isDue(trigger: ProgressTrigger): boolean {
    return isTriggerDue(trigger, this.preferences(), this.now());
  }

  // ── Event helpers ──────────────────────────────────────────────────────

  private valueOf(event: Event): string {
    const target = event.target as
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null;
    return target?.value ?? '';
  }

  private checkedOf(event: Event): boolean {
    return (event.target as HTMLInputElement | null)?.checked ?? false;
  }

  protected onDisruptionKindInput(event: Event): void {
    const kind = this.valueOf(event) as DisruptionKind;
    this.disruptionKind.set(kind);
    const option = DISRUPTION_KINDS.find((entry) => entry.kind === kind);
    if (option) this.disruptionCapacity.set(option.defaultCapacityPercent);
  }

  protected onDisruptionLabelInput(event: Event): void {
    this.disruptionLabel.set(this.valueOf(event));
  }

  protected onDisruptionStartInput(event: Event): void {
    this.disruptionStart.set(this.valueOf(event));
  }

  protected onDisruptionEndInput(event: Event): void {
    this.disruptionEnd.set(this.valueOf(event));
  }

  protected onDisruptionCapacityInput(event: Event): void {
    const value = Number(this.valueOf(event));
    this.disruptionCapacity.set(Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0);
  }

  protected onDisruptionNotesInput(event: Event): void {
    this.disruptionNotes.set(this.valueOf(event));
  }

  protected async submitDisruption(event: Event): Promise<void> {
    event.preventDefault();
    const start = this.disruptionStart();
    const end = this.disruptionEnd();
    if (!isValidDayKey(start) || !isValidDayKey(end)) {
      this.notice.set('Pick valid start and end dates for the disruption.');
      return;
    }
    const record = await this.progress.addDisruption({
      kind: this.disruptionKind(),
      label: this.disruptionLabel(),
      startDate: start,
      endDate: end,
      capacityPercent: this.disruptionCapacity(),
      notes: this.disruptionNotes(),
    });
    if (!record) {
      this.notice.set('The disruption could not be saved — check the dates.');
      return;
    }
    this.disruptionLabel.set('');
    this.disruptionNotes.set('');
    this.now.set(new Date());
    this.notice.set(
      `Logged ${record.label} (${formatDayShort(record.startDate)} – ${formatDayShort(record.endDate)}). Reschedule proposals and check-ins refreshed.`,
    );
  }

  protected async removeDisruption(id: string): Promise<void> {
    await this.progress.removeDisruption(id);
    this.now.set(new Date());
    this.notice.set(
      'Disruption removed. Proposals and projections are back to the current schedule.',
    );
  }

  protected async applyProposal(proposal: RescheduleProposal): Promise<void> {
    const goal = this.goals().find((entry) => entry.id === proposal.goalId);
    if (!goal) {
      this.notice.set('That goal no longer exists — the proposal was discarded.');
      return;
    }
    await this.goalService.updateGoal(buildAdaptedGoal(goal, proposal));
    const appliedAt = new Date().toISOString();
    const record = buildAppliedRescheduleRecord([proposal], [], appliedAt);
    await this.progress.recordAppliedReschedule({ ...record, appliedAt });
    this.now.set(new Date());
    this.notice.set(
      `Adapted "${proposal.goalName}": target moved to ${proposal.newEndDate}, ${proposal.changes.length} plan item${proposal.changes.length === 1 ? '' : 's'} re-placed.`,
    );
  }

  protected async applyTaskDeadlineShifts(): Promise<void> {
    const shifts = this.taskDeadlineShifts();
    if (shifts.length === 0) return;
    for (const shift of shifts) {
      const task = this.tasks().find((entry) => entry.id === shift.taskId);
      if (!task) continue;
      await this.taskService.updateTask({ ...task, deadline: shift.newDeadline });
    }
    const record = buildAppliedRescheduleRecord([], shifts, new Date().toISOString());
    await this.progress.recordAppliedReschedule(record);
    this.now.set(new Date());
    this.notice.set(
      `Moved ${shifts.length} task deadline${shifts.length === 1 ? '' : 's'} around the disruption.`,
    );
  }

  protected async applyAllReschedules(): Promise<void> {
    const proposals = [...this.rescheduleProposals()];
    const shifts = [...this.taskDeadlineShifts()];
    if (proposals.length === 0 && shifts.length === 0) return;
    for (const proposal of proposals) {
      const goal = this.goals().find((entry) => entry.id === proposal.goalId);
      if (goal) await this.goalService.updateGoal(buildAdaptedGoal(goal, proposal));
    }
    for (const shift of shifts) {
      const task = this.tasks().find((entry) => entry.id === shift.taskId);
      if (task) await this.taskService.updateTask({ ...task, deadline: shift.newDeadline });
    }
    const record = buildAppliedRescheduleRecord(proposals, shifts, new Date().toISOString());
    await this.progress.recordAppliedReschedule(record);
    this.now.set(new Date());
    this.notice.set(`Applied adaptive rescheduling: ${record.summary}.`);
  }

  protected async applyPatch(patch: Partial<ProgressPreferences>, label: string): Promise<void> {
    if (Object.keys(patch).length === 0) {
      this.notice.set(`${label} — current settings already match.`);
      return;
    }
    await this.progress.updatePreferences(patch);
    this.now.set(new Date());
    this.notice.set(`Applied: ${label}. Routine, tips and check-ins refreshed.`);
  }

  protected async onPrefNumber(
    key: 'focusBlockMinutes' | 'breakEveryMinutes' | 'reminderLeadDays',
    event: Event,
  ): Promise<void> {
    const value = Number(this.valueOf(event));
    if (!Number.isFinite(value)) return;
    await this.progress.updatePreferences({ [key]: value } as Partial<ProgressPreferences>);
    this.now.set(new Date());
    this.notice.set('Preferences saved — routine, tips and triggers updated.');
  }

  protected async onPrefText(
    key:
      'preferredStartTime' | 'checkInTime' | 'quietHoursStart' | 'quietHoursEnd' | 'workflowNotes',
    event: Event,
  ): Promise<void> {
    const value = this.valueOf(event);
    if (key !== 'workflowNotes' && !/^\d{2}:\d{2}$/.test(value)) return;
    await this.progress.updatePreferences({ [key]: value } as Partial<ProgressPreferences>);
    this.now.set(new Date());
    this.notice.set(
      key === 'workflowNotes'
        ? 'Workflow notes saved — tailored suggestions refreshed.'
        : 'Preferences saved — routine, tips and triggers updated.',
    );
  }

  protected async onPrefSelect(
    key: 'energyPeak' | 'planningIntensity' | 'workEnvironment' | 'checkInCadence',
    event: Event,
  ): Promise<void> {
    const value = this.valueOf(event);
    await this.progress.updatePreferences({ [key]: value } as Partial<ProgressPreferences>);
    this.now.set(new Date());
    this.notice.set('Preferences saved — routine, tips and triggers updated.');
  }

  protected async onPrefToggle(
    key:
      'batchShallowWork' | 'notifySessionStart' | 'notifyMilestoneCheckIn' | 'notifyDeadlineRisk',
    event: Event,
  ): Promise<void> {
    await this.progress.updatePreferences({
      [key]: this.checkedOf(event),
    } as Partial<ProgressPreferences>);
    this.now.set(new Date());
    this.notice.set('Preferences saved — routine, tips and triggers updated.');
  }

  protected async onTipToggle(category: TipCategory, event: Event): Promise<void> {
    const checked = this.checkedOf(event);
    const current = new Set(this.preferences().tipCategories);
    if (checked) current.add(category);
    else current.delete(category);
    if (current.size === 0) {
      const input = event.target as HTMLInputElement | null;
      if (input) input.checked = true;
      this.notice.set('Keep at least one tip category enabled.');
      return;
    }
    const ordered = TIP_CATEGORIES.map((entry) => entry.key).filter((key) => current.has(key));
    await this.progress.updatePreferences({ tipCategories: ordered });
    this.now.set(new Date());
    this.notice.set('Tip categories saved.');
  }

  protected onFeedbackKindInput(event: Event): void {
    this.feedbackKind.set(this.valueOf(event) as FeedbackKind);
  }

  protected onFeedbackTargetInput(event: Event): void {
    this.feedbackTarget.set(this.valueOf(event) as FeedbackTarget);
  }

  protected onFeedbackRatingInput(event: Event): void {
    const value = Number(this.valueOf(event));
    this.feedbackRating.set(Number.isFinite(value) ? Math.max(1, Math.min(5, value)) : 3);
  }

  protected onFeedbackMessageInput(event: Event): void {
    this.feedbackMessage.set(this.valueOf(event));
  }

  protected async submitFeedback(event: Event): Promise<void> {
    event.preventDefault();
    const message = this.feedbackMessage().trim();
    if (!message) {
      this.notice.set('Write a short note before capturing feedback.');
      return;
    }
    const record: ProgressFeedback | null = await this.progress.addFeedback({
      kind: this.feedbackKind(),
      target: this.feedbackTarget(),
      rating: this.feedbackRating(),
      message,
    });
    if (!record) {
      this.notice.set('Feedback could not be saved.');
      return;
    }
    this.feedbackMessage.set('');
    this.now.set(new Date());
    this.notice.set('Feedback captured — tailored suggestions and refinement loop updated.');
  }

  protected async removeFeedback(id: string): Promise<void> {
    await this.progress.removeFeedback(id);
    this.now.set(new Date());
    this.notice.set('Feedback removed.');
  }

  protected async runCheckIn(): Promise<void> {
    const now = new Date();
    this.now.set(now);
    const fired = await this.reminder.tick(now);
    if (fired.length > 0) {
      this.notice.set(
        `Fired ${fired.length} proactive check-in${fired.length === 1 ? '' : 's'}: ${fired.map((entry) => entry.title).join('; ')}.`,
      );
    } else {
      this.notice.set(
        this.quietNow()
          ? 'Quiet hours are active — proactive check-ins are held until quiet hours end.'
          : 'No proactive check-ins are due right now (already sent today, toggled off, or scheduled later).',
      );
    }
  }

  protected async clearHistory(): Promise<void> {
    await this.progress.clearTriggerHistory();
    this.now.set(new Date());
    this.notice.set('Check-in history cleared — today’s pending triggers can fire again.');
  }
}
