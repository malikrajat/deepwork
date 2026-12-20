import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { DbService } from '../../core/services/db.service';
import { TaskService } from '../../core/services/task.service';
import { GoalService } from '../../core/services/goal.service';
import { GoalPlanService } from '../../core/services/goal-plan.service';
import { ScheduleService } from '../../core/services/schedule.service';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { I18nService } from '../../core/services/i18n.service';
import { PomodoroSession } from '../../core/models/session.model';
import {
  GOAL_NAME_MAX_LENGTH,
  Goal,
  GoalBreakdownMethod,
  GoalCadence,
  GoalDomain,
  GoalFrequency,
  normalizeGoalName,
} from '../../core/models/goal.model';
import { journalText } from '../../core/utils/journal-content.util';
import {
  FocusBlockLike,
  GOAL_BREAKDOWN_LABELS,
  GOAL_BREAKDOWN_OPTIONS,
  GOAL_CADENCE_OPTIONS,
  GOAL_DOMAIN_LABELS,
  GOAL_STATUS_LEGEND,
  GoalCardView,
  WEEKDAY_LABELS,
  WEEKDAY_LONG,
  addDaysToKey,
  buildGoalViews,
  clamp,
  defaultMilestonesFor,
  descendantIds,
  estimateGoalAlignment,
  formatFrequency,
  isValidDayKey,
  localDateKey,
  orderGoalTree,
  shortGoalId,
  sortWeekdays,
} from '../../core/utils/goal.util';
import {
  ExtractionSession,
  buildSampleLog,
  extractGoals,
  parsePastedLog,
} from '../../core/utils/goal-extraction.util';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { IconComponent } from '../../shared/components/icon/icon.component';

interface GoalFormState {
  name: string;
  domain: GoalDomain;
  why: string;
  startDate: string;
  endDate: string;
  cadence: GoalCadence;
  interval: number;
  days: number[];
  customNote: string;
  breakdownMethod: GoalBreakdownMethod;
  parentId: string | null;
  linkedTaskIds: string[];
}

interface JournalRow {
  date: string;
  content: string;
}

interface HabitRow {
  name: string;
}

/**
 * Goals — goal extraction and structured focus tracking.
 *
 * The page is deliberately two surfaces in one place: an extraction workbench
 * that turns the records DeepWork already has (plus any pasted activity log)
 * into structured goal candidates, and a tracked-goal list whose cards use
 * progressive disclosure — summary first, sub-tasks and timeline validation
 * underneath — so a long list stays readable.
 *
 * Every status chip is computed live from the goal's dates, milestones,
 * hierarchy and the focus blocks already planned on the Calendar. Nothing here
 * calls a model or a network: extraction is deterministic arithmetic over the
 * user's own records, on their own machine.
 */
@Component({
  selector: 'app-goals',
  imports: [PageHeaderComponent, IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [eyebrow]="i18n.t('pages.goals.eyebrow', 'DeepWork focus')"
      [title]="i18n.t('pages.goals.title', 'Goals')"
      [subtitle]="
        i18n.t(
          'pages.goals.subtitle',
          'Extract core professional and personal goals from your activities, notes and task logs — then structure them into protected, uninterrupted focus.'
        )
      "
    >
      <div class="header-stats">
        <div class="stat-pill">
          <span class="stat-value">{{ headerAlignment() }}%</span>
          <span class="stat-label">focus alignment</span>
        </div>
        <div class="stat-pill">
          <span class="stat-value">{{ activeCount() }}</span>
          <span class="stat-label">active goals</span>
        </div>
        <div class="stat-pill">
          <span class="stat-value">{{ attentionCount() }}</span>
          <span class="stat-label">need attention</span>
        </div>
        <a class="btn" routerLink="/breakdown">
          <app-icon name="tasks" [size]="15" />
          Breakdown
        </a>
        <button type="button" class="btn btn-primary" (click)="openCreateGoal()">
          <app-icon name="plus" [size]="15" />
          New goal
        </button>
      </div>
    </app-page-header>

    <section class="legend animate-fade-in" aria-label="Goal status chips">
      <span class="legend-title">Status chips</span>
      <ul class="legend-list">
        @for (entry of statusLegend; track entry.key) {
          <li>
            <span [class]="'goal-chip status-' + entry.key">
              <span class="chip-dot" aria-hidden="true"></span>{{ entry.label }}
            </span>
          </li>
        }
      </ul>
    </section>

    @if (notice()) {
      <p class="notice" role="status">{{ notice() }}</p>
    }

    <!-- ── Goal form (create / edit) ─────────────────────────────────────── -->
    @if (formOpen()) {
      <section class="panel form-panel" aria-labelledby="goal-form-title">
        <div class="panel-head">
          <div>
            <h2 id="goal-form-title" class="panel-title">
              {{ editingId() ? 'Edit goal' : 'New goal' }}
            </h2>
            <p class="panel-note">
              Every structured field is kept: dates, cadence, breakdown method, parent link and
              timeline rules.
            </p>
          </div>
          <button
            type="button"
            class="icon-btn"
            (click)="cancelForm()"
            aria-label="Close goal form"
          >
            <app-icon name="x" [size]="16" />
          </button>
        </div>

        <form class="goal-form" (submit)="saveForm($event)" novalidate>
          <div class="form-grid">
            <div class="field field-wide">
              <label class="field-label" for="goal-name">Task Name</label>
              <input
                #goalNameInput
                id="goal-name"
                class="field-input"
                type="text"
                [attr.maxlength]="maxNameLength"
                placeholder="e.g. Ship the next product milestone"
                [value]="form().name"
                (input)="onTextInput('name', $event)"
                autocomplete="off"
                required
              />
            </div>

            <div class="field">
              <label class="field-label" for="goal-domain">Domain</label>
              <select
                id="goal-domain"
                class="field-input"
                [value]="form().domain"
                (change)="onDomainChange($event)"
              >
                @for (option of domainOptions; track option.value) {
                  <option [value]="option.value" [selected]="option.value === form().domain">
                    {{ option.label }}
                  </option>
                }
              </select>
            </div>

            <div class="field">
              <label class="field-label" for="goal-breakdown">Breakdown Method</label>
              <select
                id="goal-breakdown"
                class="field-input"
                [value]="form().breakdownMethod"
                (change)="onBreakdownChange($event)"
              >
                @for (option of breakdownOptions; track option.value) {
                  <option
                    [value]="option.value"
                    [selected]="option.value === form().breakdownMethod"
                  >
                    {{ option.label }}
                  </option>
                }
              </select>
            </div>

            <div class="field">
              <label class="field-label" for="goal-start">Start Date</label>
              <input
                id="goal-start"
                class="field-input mono"
                type="date"
                [value]="form().startDate"
                (input)="onDateInput('startDate', $event)"
                required
              />
            </div>

            <div class="field">
              <label class="field-label" for="goal-end">End Date</label>
              <input
                id="goal-end"
                class="field-input mono"
                type="date"
                [value]="form().endDate"
                (input)="onDateInput('endDate', $event)"
                required
              />
            </div>

            <div class="field">
              <label class="field-label" for="goal-cadence">Frequency</label>
              <select
                id="goal-cadence"
                class="field-input"
                [value]="form().cadence"
                (change)="onCadenceChange($event)"
              >
                @for (option of cadenceOptions; track option.value) {
                  <option [value]="option.value" [selected]="option.value === form().cadence">
                    {{ option.label }}
                  </option>
                }
              </select>
            </div>

            <div class="field">
              <label class="field-label" for="goal-interval">Repeat every</label>
              <div class="interval-row">
                <input
                  id="goal-interval"
                  class="field-input mono"
                  type="number"
                  min="1"
                  max="52"
                  [value]="form().interval"
                  (input)="onIntervalInput($event)"
                />
                <span class="field-suffix">{{ intervalSuffix() }}</span>
              </div>
            </div>

            @if (form().cadence === 'weekly') {
              <fieldset class="field field-wide weekday-field">
                <legend class="field-label">Weekly focus days</legend>
                <div class="weekday-row">
                  @for (day of weekdayOptions; track day.value) {
                    <button
                      type="button"
                      class="weekday-chip"
                      [class.active]="form().days.includes(day.value)"
                      [attr.aria-pressed]="form().days.includes(day.value)"
                      [attr.aria-label]="day.long"
                      (click)="toggleWeekday(day.value)"
                    >
                      {{ day.label }}
                    </button>
                  }
                </div>
              </fieldset>
            }

            <div class="field">
              <label class="field-label" for="goal-note">
                Cadence detail <span class="optional">optional</span>
              </label>
              <input
                id="goal-note"
                class="field-input"
                type="text"
                maxlength="80"
                [placeholder]="cadenceNotePlaceholder()"
                [value]="form().customNote"
                (input)="onTextInput('customNote', $event)"
                autocomplete="off"
              />
            </div>

            <div class="field">
              <label class="field-label" for="goal-parent">Relational Parent ID</label>
              <select
                id="goal-parent"
                class="field-input"
                [value]="form().parentId ?? ''"
                (change)="onParentChange($event)"
              >
                <option value="" [selected]="form().parentId === null">
                  null — top-level goal
                </option>
                @for (option of parentOptions(); track option.id) {
                  <option [value]="option.id" [selected]="option.id === form().parentId">
                    {{ option.name }} ({{ option.id }})
                  </option>
                }
              </select>
            </div>

            <div class="field field-wide">
              <label class="field-label" for="goal-why">
                Why it matters <span class="optional">optional</span>
              </label>
              <textarea
                id="goal-why"
                class="field-input"
                rows="2"
                maxlength="500"
                placeholder="The outcome or evidence that makes this a focus priority"
                [value]="form().why"
                (input)="onTextInput('why', $event)"
              ></textarea>
            </div>

            <details class="field-wide task-picker">
              <summary>
                Link DeepWork tasks for timeline checks ({{ form().linkedTaskIds.length }} selected)
              </summary>
              <div class="task-picker-body">
                @if (linkedTaskList().length === 0) {
                  <p class="field-hint">
                    No DeepWork tasks exist yet. Linked tasks let the validator spot scheduled focus
                    blocks that fall outside this goal’s dates or collide with another goal.
                  </p>
                } @else {
                  <ul class="task-options">
                    @for (task of linkedTaskList(); track task.id) {
                      <li>
                        <label class="task-option">
                          <input
                            type="checkbox"
                            [checked]="form().linkedTaskIds.includes(task.id)"
                            (change)="toggleLinkedTask(task.id, $event)"
                          />
                          <span>{{ task.title }}</span>
                          @if (task.status === 'done') {
                            <span class="task-state">Done</span>
                          }
                        </label>
                      </li>
                    }
                  </ul>
                }
              </div>
            </details>
          </div>

          @if (formError()) {
            <p class="form-error" role="alert">{{ formError() }}</p>
          }

          <div class="form-actions">
            <button type="submit" class="btn btn-primary">
              {{ editingId() ? 'Save changes' : 'Create goal' }}
            </button>
            <button type="button" class="btn" (click)="cancelForm()">Cancel</button>
          </div>
        </form>
      </section>
    }

    <!-- ── Extraction workbench ──────────────────────────────────────────── -->
    <section class="panel extractor animate-fade-in-delay-1" aria-labelledby="extract-title">
      <div class="panel-head">
        <div>
          <h2 id="extract-title" class="panel-title">Goal extraction</h2>
          <p class="panel-note">
            Reads tasks, focus sessions, journal notes, habits and planned blocks — on this machine,
            with rules and no model.
          </p>
        </div>
        <span class="offline-pill">
          <app-icon name="sparkles" [size]="13" />
          Offline rules
        </span>
      </div>

      <div class="extract-grid">
        <div class="extract-input">
          <label class="field-label" for="goal-log">
            Paste notes, activity logs or task logs <span class="optional">optional</span>
          </label>
          <textarea
            id="goal-log"
            class="field-input log-area"
            rows="7"
            placeholder="[ ] Ship goal extraction beta !important due 2026-12-24&#10;45m deep work: architecture notes&#10;Journal: I want to publish the launch essay before 2026-12-30."
            [value]="pastedText()"
            (input)="onPastedInput($event)"
          ></textarea>
          <p class="field-hint">
            Task lines: <code>[ ] …</code>, <code>TODO: …</code>, <code>#tag</code>,
            <code>!important</code>, <code>due YYYY-MM-DD</code>. Activity lines:
            <code>45m deep work: …</code>, <code>2 pomodoros coding …</code>. Other lines are read
            as notes.
          </p>

          <div class="extract-controls">
            <label class="check-line">
              <input
                type="checkbox"
                [checked]="includeRecords()"
                (change)="onIncludeRecords($event)"
              />
              <span>
                Include my DeepWork records
                <span class="count-note">({{ localRecordCount() }} signals on this device)</span>
              </span>
            </label>
          </div>

          <div class="extract-actions">
            <button type="button" class="btn btn-primary" (click)="runExtraction()">
              <app-icon name="sparkles" [size]="15" />
              Extract goals
            </button>
            <button type="button" class="btn" (click)="useExample()">Use an example</button>
            @if (extraction()) {
              <button type="button" class="btn ghost" (click)="clearExtraction()">
                Clear results
              </button>
            }
          </div>

          @if (extractionStale()) {
            <p class="stale-note" role="status">
              Sources changed — extract again to refresh the suggestions.
            </p>
          }
        </div>

        <aside class="extract-side" aria-label="Local records available to extraction">
          <h3 class="side-title">In your DeepWork records</h3>
          <ul class="source-list">
            <li>
              <span class="source-count">{{ taskService.tasks().length }}</span>
              <span>
                <strong>Task logs</strong> — deadlines, priority, quadrants, recurrence and tags.
              </span>
            </li>
            <li>
              <span class="source-count">{{ sessions().length }}</span>
              <span>
                <strong>Activities</strong> — work sessions, interruptions and planned DeepWork
                blocks.
              </span>
            </li>
            <li>
              <span class="source-count">{{ journal().length + habits().length }}</span>
              <span>
                <strong>Notes &amp; rituals</strong> — journal sentences and habit names.
              </span>
            </li>
          </ul>
          <p class="side-foot">
            Nothing is uploaded. Extraction is arithmetic over these records and any text you paste.
          </p>
        </aside>
      </div>

      @if (extraction(); as result) {
        <div class="result-block" aria-live="polite">
          <div class="result-head">
            <div class="alignment-block">
              <div class="alignment-top">
                <span class="result-label">Focus alignment</span>
                <span class="alignment-grade">{{ result.alignmentGrade }}</span>
              </div>
              <div class="alignment-figure">{{ result.focusAlignment }}<span>%</span></div>
              <div
                class="meter"
                role="img"
                [attr.aria-label]="
                  'Focus alignment ' + result.focusAlignment + ' percent, ' + result.alignmentGrade
                "
              >
                <span class="meter-fill" [style.width.%]="result.focusAlignment"></span>
              </div>
              <p class="alignment-reading">{{ result.alignmentReading }}</p>
            </div>

            <div class="source-summary">
              <span class="summary-chip">
                {{ result.sourceSummary.tasks }}
                {{ result.sourceSummary.tasks === 1 ? 'task' : 'tasks' }} ({{
                  result.sourceSummary.openTasks
                }}
                open)
              </span>
              <span class="summary-chip">
                {{ result.sourceSummary.sessions }}
                {{ result.sourceSummary.sessions === 1 ? 'session' : 'sessions' }} ·
                {{ result.sourceSummary.focusMinutes }} min
              </span>
              <span class="summary-chip">
                {{ result.sourceSummary.notes }}
                {{ result.sourceSummary.notes === 1 ? 'note' : 'notes' }}
              </span>
              @if (result.sourceSummary.habits > 0) {
                <span class="summary-chip">
                  {{ result.sourceSummary.habits }}
                  {{ result.sourceSummary.habits === 1 ? 'habit' : 'habits' }}
                </span>
              }
              @if (result.sourceSummary.focusBlocks > 0) {
                <span class="summary-chip">
                  {{ result.sourceSummary.focusBlocks }}
                  {{ result.sourceSummary.focusBlocks === 1 ? 'planned block' : 'planned blocks' }}
                </span>
              }
            </div>
          </div>

          @if (result.immediatePriorities.length > 0) {
            <section class="priorities" aria-labelledby="priorities-title">
              <div class="result-heading-row">
                <h3 id="priorities-title" class="sub-title">Immediate priorities</h3>
                <span class="result-hint">
                  Ranked by deadline, leverage, alignment and timeline risk
                </span>
              </div>
              <ol class="priority-list">
                @for (priority of result.immediatePriorities; track priority.goalId) {
                  <li class="priority-item">
                    <span class="priority-rank" aria-hidden="true">{{ priority.rank }}</span>
                    <div class="priority-main">
                      <span class="priority-name">{{ priority.name }}</span>
                      <span class="priority-reason">{{ priority.reason }}</span>
                    </div>
                    <span class="domain-badge" [attr.data-domain]="priority.domain">
                      {{ domainLabels[priority.domain] }}
                    </span>
                    <span class="priority-score" aria-label="Priority score">
                      {{ priority.score }}
                    </span>
                  </li>
                }
              </ol>
            </section>
          }

          @if (result.candidates.length === 0) {
            <div class="empty">
              <h3>No clear goal signals yet</h3>
              <p>
                Add a task, finish a focus session, write a journal note or paste an activity log
                with a few lines. Focus goals need at least one strong signal.
              </p>
            </div>
          }
        </div>
      }
    </section>

    <!-- ── Suggested goals ───────────────────────────────────────────────── -->
    @if (candidateViews().length > 0) {
      <section class="section animate-fade-in-delay-1" aria-labelledby="suggested-title">
        <div class="section-head">
          <div>
            <h2 id="suggested-title" class="section-title">
              Suggested goals
              <span class="count">{{ candidateViews().length }}</span>
            </h2>
            <p class="section-note">
              Structured preview. Track the ones worth protecting, then expand any card for
              sub-tasks, auto-validation rules and evidence.
            </p>
          </div>
          @if (untrackedCandidates().length > 0) {
            <button type="button" class="btn btn-primary" (click)="trackAll()">
              <app-icon name="plus" [size]="15" />
              Track all ({{ untrackedCandidates().length }})
            </button>
          }
        </div>

        <div class="suggested-grid">
          @for (view of candidateViews(); track view.goal.id) {
            <article
              class="goal-card suggested"
              [attr.aria-labelledby]="'suggested-' + view.goal.id"
            >
              <header class="goal-head">
                <div class="goal-heading">
                  <div class="badge-row">
                    <span [class]="'goal-chip status-' + view.chip.key">
                      <span class="chip-dot" aria-hidden="true"></span>{{ view.chip.label }}
                    </span>
                    <span class="domain-badge" [attr.data-domain]="view.goal.domain">
                      {{ domainLabels[view.goal.domain] }}
                    </span>
                    <span class="origin-badge">Extracted</span>
                  </div>
                  <h3 class="goal-name" [id]="'suggested-' + view.goal.id">
                    {{ view.goal.name }}
                  </h3>
                  <p class="chip-desc">{{ view.chip.description }}</p>
                </div>
                <div
                  class="goal-score"
                  [attr.aria-label]="'Focus alignment ' + view.goal.focusAlignment + ' percent'"
                >
                  <span class="score-value">{{ view.goal.focusAlignment }}%</span>
                  <span class="score-label">alignment · {{ view.alignmentGrade }}</span>
                </div>
              </header>

              <dl class="goal-meta">
                <div class="meta-item">
                  <dt>Start Date</dt>
                  <dd>{{ view.goal.startDate }}</dd>
                </div>
                <div class="meta-item">
                  <dt>End Date</dt>
                  <dd>{{ view.goal.endDate }}</dd>
                </div>
                <div class="meta-item">
                  <dt>Frequency</dt>
                  <dd>{{ frequencyLabel(view.goal.frequency) }}</dd>
                </div>
                <div class="meta-item">
                  <dt>Breakdown Method</dt>
                  <dd>{{ breakdownLabels[view.goal.breakdownMethod] }}</dd>
                </div>
                <div class="meta-item meta-wide">
                  <dt>Relational Parent ID</dt>
                  <dd><code>null</code><span class="meta-note">Top-level</span></dd>
                </div>
              </dl>

              <details class="disclosure">
                <summary>
                  <span class="disclosure-title">
                    Sub-tasks, auto-validation rules &amp; evidence
                  </span>
                  <span class="disclosure-meta">
                    {{ view.goal.milestones.length }} milestones ·
                    {{ issueSummary(view) }}
                  </span>
                </summary>
                <div class="disclosure-body">
                  <p class="breakdown-note">{{ view.goal.breakdownNote }}</p>

                  <h4 class="detail-title">Sub-tasks &amp; milestones</h4>
                  <ul class="milestone-list">
                    @for (milestone of view.goal.milestones; track milestone.id) {
                      <li class="milestone">
                        <span class="milestone-dot" aria-hidden="true"></span>
                        <span class="milestone-title">{{ milestone.title }}</span>
                        @if (milestone.targetDate) {
                          <span class="milestone-date">{{ milestone.targetDate }}</span>
                        }
                      </li>
                    }
                  </ul>

                  <h4 class="detail-title">Auto-Validation Rules (Timeline Overlaps)</h4>
                  @if (view.validation.issues.length === 0) {
                    <p class="validation-ok">
                      <app-icon name="check" [size]="14" />
                      <span>
                        Start Date ≤ End Date. No overlapping DeepWork blocks, parent-range
                        conflicts or sibling overlaps.
                      </span>
                    </p>
                  } @else {
                    <ul class="issue-list">
                      @for (issue of view.validation.issues; track issue.code + issue.message) {
                        <li class="issue" [attr.data-severity]="issue.severity">
                          <span class="issue-kind">
                            {{ issue.severity === 'error' ? 'Blocking' : 'Warning' }}
                          </span>
                          <p class="issue-message">{{ issue.message }}</p>
                          <p class="issue-suggestion">
                            <strong>Suggestion:</strong> {{ issue.suggestion }}
                          </p>
                        </li>
                      }
                    </ul>
                  }

                  <h4 class="detail-title">Why this goal</h4>
                  <p class="why-text">{{ view.goal.why }}</p>

                  @if (view.linkedTasks.length > 0) {
                    <p class="linked-line">
                      <strong>Linked tasks:</strong> {{ linkedTaskNames(view) }}
                    </p>
                  }
                </div>
              </details>

              <footer class="card-actions">
                @if (isTracked(view.goal.id)) {
                  <span class="tracked-state">
                    <app-icon name="check" [size]="14" />
                    Tracked in your goals
                  </span>
                } @else {
                  <button
                    type="button"
                    class="btn btn-primary"
                    [attr.aria-label]="'Track goal: ' + view.goal.name"
                    (click)="trackCandidate(view.goal)"
                  >
                    <app-icon name="plus" [size]="15" />
                    Track goal
                  </button>
                }
              </footer>
            </article>
          }
        </div>
      </section>
    }

    <!-- ── Tracked goals ─────────────────────────────────────────────────── -->
    <section class="section" aria-labelledby="tracked-title">
      <div class="section-head">
        <div>
          <h2 id="tracked-title" class="section-title">
            Tracked goals
            <span class="count">{{ goals().length }}</span>
          </h2>
          <p class="section-note">
            Summary first. Expand any goal for sub-tasks, auto-validation rules and focus evidence.
          </p>
        </div>
      </div>

      @if (goalRows().length === 0) {
        <div class="empty animate-fade-in-delay-1">
          <span class="empty-icon" aria-hidden="true">
            <app-icon name="target" [size]="30" />
          </span>
          <h3>No goals tracked yet</h3>
          <p>
            Extract goals from your records above, or write one by hand. Every goal gets dates,
            frequency, a breakdown method, a parent link and live timeline validation.
          </p>
          <div class="empty-actions">
            <button type="button" class="btn btn-primary" (click)="openCreateGoal()">
              <app-icon name="plus" [size]="15" />
              New goal
            </button>
          </div>
        </div>
      } @else {
        <div class="goal-list">
          @for (row of goalRows(); track row.view.goal.id) {
            <article
              class="goal-card tracked"
              [class.child-goal]="row.depth > 0"
              [style.--goal-depth]="row.depth"
              [attr.aria-labelledby]="'goal-' + row.view.goal.id"
            >
              <header class="goal-head">
                <div class="goal-heading">
                  <div class="badge-row">
                    <span [class]="'goal-chip status-' + row.view.chip.key">
                      <span class="chip-dot" aria-hidden="true"></span>{{ row.view.chip.label }}
                    </span>
                    <span class="domain-badge" [attr.data-domain]="row.view.goal.domain">
                      {{ domainLabels[row.view.goal.domain] }}
                    </span>
                    <span class="origin-badge">
                      {{ row.view.goal.origin === 'extracted' ? 'Extracted' : 'Manual' }}
                    </span>
                    @if (row.depth > 0) {
                      <span class="hierarchy-badge">Child goal</span>
                    }
                    @if (priorityRank(row.view.goal.id); as rank) {
                      <span class="priority-badge">Priority {{ rank }}</span>
                    }
                  </div>
                  <h3 class="goal-name" [id]="'goal-' + row.view.goal.id">
                    {{ row.view.goal.name }}
                  </h3>
                  <p class="chip-desc">{{ row.view.chip.description }}</p>
                </div>
                <div
                  class="goal-score"
                  [attr.aria-label]="'Focus alignment ' + row.view.goal.focusAlignment + ' percent'"
                >
                  <span class="score-value">{{ row.view.goal.focusAlignment }}%</span>
                  <span class="score-label">alignment · {{ row.view.alignmentGrade }}</span>
                </div>
              </header>

              <dl class="goal-meta">
                <div class="meta-item">
                  <dt>Start Date</dt>
                  <dd>{{ row.view.goal.startDate }}</dd>
                </div>
                <div class="meta-item">
                  <dt>End Date</dt>
                  <dd>{{ row.view.goal.endDate }}</dd>
                </div>
                <div class="meta-item">
                  <dt>Frequency</dt>
                  <dd>{{ frequencyLabel(row.view.goal.frequency) }}</dd>
                </div>
                <div class="meta-item">
                  <dt>Breakdown Method</dt>
                  <dd>{{ breakdownLabels[row.view.goal.breakdownMethod] }}</dd>
                </div>
                <div class="meta-item meta-wide">
                  <dt>Relational Parent ID</dt>
                  <dd>
                    @if (row.view.goal.parentId) {
                      <code>{{ shortId(row.view.goal.parentId) }}</code>
                      @if (row.view.parentName) {
                        <span class="meta-note">{{ row.view.parentName }}</span>
                      }
                    } @else {
                      <code>null</code><span class="meta-note">Top-level</span>
                    }
                  </dd>
                </div>
              </dl>

              <div class="progress-row">
                <div class="progress-label">
                  <span>
                    Milestones {{ doneMilestones(row.view.goal) }}/{{
                      row.view.goal.milestones.length
                    }}
                  </span>
                  <span>
                    {{ row.view.progressPercent }}% complete · {{ row.view.expectedPercent }}% of
                    timeline elapsed
                  </span>
                </div>
                <div
                  class="progress-track"
                  role="progressbar"
                  aria-valuemin="0"
                  aria-valuemax="100"
                  [attr.aria-valuenow]="row.view.progressPercent"
                  [attr.aria-label]="row.view.goal.name + ' milestone progress'"
                >
                  <span class="progress-fill" [style.width.%]="row.view.progressPercent"></span>
                </div>
              </div>

              <details class="disclosure">
                <summary>
                  <span class="disclosure-title">
                    Sub-tasks, auto-validation rules &amp; focus evidence
                  </span>
                  <span class="disclosure-meta">
                    {{ row.view.goal.milestones.length }} milestones ·
                    {{ issueSummary(row.view) }}
                    @if (row.view.childCount > 0) {
                      · {{ row.view.childCount }} child goal{{
                        row.view.childCount === 1 ? '' : 's'
                      }}
                    }
                  </span>
                </summary>
                <div class="disclosure-body">
                  <p class="breakdown-note">{{ row.view.goal.breakdownNote }}</p>

                  <h4 class="detail-title">Sub-tasks &amp; milestones</h4>
                  @if (row.view.goal.milestones.length > 0) {
                    <ul class="milestone-list">
                      @for (milestone of row.view.goal.milestones; track milestone.id) {
                        <li class="milestone" [class.done]="milestone.done">
                          <label class="milestone-check">
                            <input
                              type="checkbox"
                              [checked]="milestone.done"
                              (change)="toggleMilestone(row.view.goal.id, milestone.id)"
                            />
                            <span class="milestone-title">{{ milestone.title }}</span>
                          </label>
                          @if (milestone.targetDate) {
                            <span class="milestone-date">{{ milestone.targetDate }}</span>
                          }
                        </li>
                      }
                    </ul>
                  } @else {
                    <p class="milestone-empty">
                      No milestones yet. Edit the goal or choose a breakdown method to rebuild its
                      sub-tasks.
                    </p>
                  }

                  <h4 class="detail-title">Auto-Validation Rules (Timeline Overlaps)</h4>
                  @if (row.view.validation.issues.length === 0) {
                    <p class="validation-ok">
                      <app-icon name="check" [size]="14" />
                      <span>
                        Start Date ≤ End Date. No overlapping DeepWork blocks, parent-range
                        conflicts or sibling overlaps.
                      </span>
                    </p>
                  } @else {
                    <ul class="issue-list">
                      @for (issue of row.view.validation.issues; track issue.code + issue.message) {
                        <li class="issue" [attr.data-severity]="issue.severity">
                          <span class="issue-kind">
                            {{ issue.severity === 'error' ? 'Blocking' : 'Warning' }}
                          </span>
                          <p class="issue-message">{{ issue.message }}</p>
                          <p class="issue-suggestion">
                            <strong>Suggestion:</strong> {{ issue.suggestion }}
                          </p>
                        </li>
                      }
                    </ul>
                  }

                  <h4 class="detail-title">Why this goal</h4>
                  <p class="why-text">
                    {{ row.view.goal.why || 'Written by hand to protect a focus priority.' }}
                  </p>

                  @if (row.view.linkedTasks.length > 0) {
                    <p class="linked-line">
                      <strong>Linked tasks:</strong> {{ linkedTaskNames(row.view) }}
                    </p>
                  }
                  @if (row.view.parentName) {
                    <p class="linked-line">
                      <strong>Parent goal:</strong> {{ row.view.parentName }}
                    </p>
                  }
                </div>
              </details>

              <footer class="card-actions">
                @if (row.view.goal.completedAt) {
                  <button
                    type="button"
                    class="btn"
                    [attr.aria-label]="'Reopen goal: ' + row.view.goal.name"
                    (click)="setCompleted(row.view.goal, false)"
                  >
                    Reopen
                  </button>
                } @else {
                  <button
                    type="button"
                    class="btn btn-primary"
                    [attr.aria-label]="'Mark goal complete: ' + row.view.goal.name"
                    (click)="setCompleted(row.view.goal, true)"
                  >
                    <app-icon name="check" [size]="15" />
                    Mark complete
                  </button>
                }
                <button
                  type="button"
                  class="btn"
                  [attr.aria-label]="'Edit goal: ' + row.view.goal.name"
                  (click)="openEditGoal(row.view.goal)"
                >
                  <app-icon name="edit" [size]="14" />
                  Edit
                </button>
                <button
                  type="button"
                  class="btn btn-danger"
                  [attr.aria-label]="'Delete goal: ' + row.view.goal.name"
                  (click)="deleteGoal(row.view.goal)"
                >
                  Delete
                </button>
              </footer>
            </article>
          }
        </div>
      }
    </section>

    <!-- ── Methodology and legend ────────────────────────────────────────── -->
    <section class="panel method" aria-labelledby="method-title">
      <div class="panel-head">
        <h2 id="method-title" class="panel-title">How alignment is measured</h2>
        <span class="panel-note">Deterministic rules · same records, same answer</span>
      </div>
      <div class="method-grid">
        <div class="method-item">
          <strong>40%</strong><span>Deep-work ratio — uninterrupted focus sessions</span>
        </div>
        <div class="method-item">
          <strong>30%</strong><span>Task leverage — important / urgent quadrants and priority</span>
        </div>
        <div class="method-item">
          <strong>15%</strong><span>Consistency — active and planned focus days</span>
        </div>
        <div class="method-item">
          <strong>15%</strong><span>Shallow-load control — batching and fewer interruptions</span>
        </div>
      </div>
      <p class="method-foot">
        Status chips update live: overdue and invalid timelines turn red, overlap or parent/sibling
        conflicts turn amber, a future kickoff is blue, and completed goals turn gray.
      </p>
    </section>
  `,
  styles: [
    `
      :host {
        display: block;
        --goal-info: #60a5fa;
        --goal-info-bg: rgba(96, 165, 250, 0.14);
        --goal-info-border: rgba(96, 165, 250, 0.38);
      }

      :host-context(html[data-theme='light']),
      :host-context(html.theme-light) {
        --goal-info: #2563eb;
        --goal-info-bg: rgba(37, 99, 235, 0.1);
        --goal-info-border: rgba(37, 99, 235, 0.34);
      }

      @media (prefers-color-scheme: light) {
        :host-context(html[data-theme='auto']) {
          --goal-info: #2563eb;
          --goal-info-bg: rgba(37, 99, 235, 0.1);
          --goal-info-border: rgba(37, 99, 235, 0.34);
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
        min-width: 92px;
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

      .goal-chip {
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

      .chip-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: currentColor;
        flex-shrink: 0;
      }

      .goal-chip.status-on-track {
        color: var(--color-success);
        background: rgba(52, 211, 153, 0.12);
        border-color: rgba(52, 211, 153, 0.38);
      }

      .goal-chip.status-at-risk {
        color: var(--color-warning);
        background: rgba(251, 191, 36, 0.12);
        border-color: rgba(251, 191, 36, 0.38);
      }

      .goal-chip.status-blocked {
        color: var(--color-danger);
        background: rgba(248, 113, 113, 0.12);
        border-color: rgba(248, 113, 113, 0.38);
      }

      .goal-chip.status-planned {
        color: var(--goal-info);
        background: var(--goal-info-bg);
        border-color: var(--goal-info-border);
      }

      .goal-chip.status-completed {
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
        padding: 20px;
        margin-bottom: var(--space-lg);
        border-radius: var(--radius-xl);
        background: var(--glass-bg);
        border: 1px solid var(--glass-border);
        backdrop-filter: blur(var(--glass-blur));
        box-shadow: var(--glass-shadow);
      }

      .panel-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 16px;
      }

      .panel-title {
        margin: 0;
        font-size: 17px;
        font-weight: 750;
        color: var(--color-text-primary);
      }

      .panel-note {
        margin: 5px 0 0;
        max-width: 78ch;
        font-size: 12px;
        line-height: 1.5;
        color: var(--color-text-muted);
      }

      .icon-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 32px;
        flex-shrink: 0;
        border-radius: var(--radius-sm);
        border: 1px solid var(--glass-border);
        background: transparent;
        color: var(--color-text-muted);
        cursor: pointer;
        transition:
          background 0.2s,
          color 0.2s;
      }

      .icon-btn:hover {
        background: var(--glass-bg-hover);
        color: var(--color-text-primary);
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

      .btn.ghost {
        border-style: dashed;
        background: transparent;
        color: var(--color-text-muted);
      }

      .btn-danger {
        border-color: rgba(248, 113, 113, 0.3);
        color: var(--color-danger);
      }

      .btn-danger:hover:not(:disabled) {
        border-color: rgba(248, 113, 113, 0.5);
        background: rgba(248, 113, 113, 0.1);
        color: var(--color-danger);
      }

      .form-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px 14px;
      }

      .field {
        display: flex;
        flex-direction: column;
        gap: 6px;
        min-width: 0;
      }

      .field-wide {
        grid-column: 1 / -1;
      }

      .field-label {
        font-size: 12px;
        font-weight: 650;
        letter-spacing: 0.02em;
        color: var(--color-text-secondary);
      }

      .optional {
        font-weight: 500;
        color: var(--color-text-muted);
      }

      .field-input {
        width: 100%;
        min-height: 38px;
        padding: 8px 10px;
        border-radius: 9px;
        border: 1px solid var(--glass-border);
        background: var(--control-bg);
        color: var(--color-text-primary);
        font: inherit;
        font-size: 14px;
        outline: none;
        transition:
          border-color 0.2s,
          box-shadow 0.2s;
      }

      textarea.field-input {
        resize: vertical;
        line-height: 1.5;
      }

      .field-input::placeholder {
        color: var(--color-text-muted);
      }

      .field-input:focus {
        border-color: var(--glass-border-accent);
        box-shadow: 0 0 0 3px rgba(139, 92, 246, 0.16);
      }

      .mono {
        font-family: var(--font-mono);
        font-size: 13px;
      }

      .interval-row {
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .interval-row .field-input {
        width: 88px;
        flex-shrink: 0;
      }

      .field-suffix {
        font-size: 13px;
        color: var(--color-text-muted);
      }

      .weekday-field {
        margin: 0;
        padding: 0;
        border: 0;
      }

      .weekday-row {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }

      .weekday-chip {
        min-height: 32px;
        padding: 5px 11px;
        border-radius: var(--radius-pill);
        border: 1px solid var(--glass-border);
        background: transparent;
        color: var(--color-text-secondary);
        font: 650 12px var(--font-sans);
        cursor: pointer;
        transition:
          background 0.18s,
          border-color 0.18s,
          color 0.18s;
      }

      .weekday-chip:hover {
        background: var(--glass-bg-hover);
        color: var(--color-text-primary);
      }

      .weekday-chip.active {
        border-color: var(--glass-border-accent);
        background: var(--glass-bg-active);
        color: var(--color-text-primary);
      }

      .task-picker {
        border: 1px solid var(--glass-border);
        border-radius: var(--radius-md);
        background: var(--control-bg);
      }

      .task-picker > summary {
        cursor: pointer;
        padding: 10px 12px;
        font-size: 12px;
        font-weight: 650;
        color: var(--color-text-secondary);
      }

      .task-picker[open] > summary {
        border-bottom: 1px solid var(--glass-border);
        color: var(--color-text-primary);
      }

      .task-picker-body {
        max-height: 190px;
        overflow-y: auto;
        padding: 10px 12px;
      }

      .task-options {
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin: 0;
        padding: 0;
        list-style: none;
      }

      .task-option {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        font-size: 13px;
        line-height: 1.45;
        color: var(--color-text-secondary);
        cursor: pointer;
      }

      .task-option input {
        margin-top: 3px;
        accent-color: var(--color-accent-primary);
        flex-shrink: 0;
      }

      .task-state {
        margin-left: auto;
        flex-shrink: 0;
        font-size: 12px;
        color: var(--color-text-muted);
      }

      .field-hint {
        margin: 0;
        font-size: 12px;
        line-height: 1.55;
        color: var(--color-text-muted);
      }

      .field-hint code {
        padding: 1px 4px;
        border-radius: 4px;
        background: var(--control-bg);
        color: var(--color-text-secondary);
        font-family: var(--font-mono);
        font-size: 12px;
      }

      .form-error {
        margin: 12px 0 0;
        padding: 9px 11px;
        border-radius: 9px;
        border: 1px solid rgba(248, 113, 113, 0.36);
        background: rgba(248, 113, 113, 0.1);
        color: var(--color-text-primary);
        font-size: 13px;
        line-height: 1.5;
      }

      .form-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 16px;
      }

      .offline-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
        padding: 5px 10px;
        border-radius: var(--radius-pill);
        border: 1px solid var(--glass-border-accent);
        background: var(--glass-bg-active);
        color: var(--color-text-secondary);
        font-size: 12px;
        font-weight: 650;
        white-space: nowrap;
      }

      .extract-grid {
        display: grid;
        grid-template-columns: minmax(0, 1.35fr) minmax(0, 0.65fr);
        gap: var(--space-lg);
        align-items: start;
      }

      .extract-input {
        display: flex;
        flex-direction: column;
        gap: 8px;
        min-width: 0;
      }

      .log-area {
        min-height: 150px;
        font-family: var(--font-mono);
        font-size: 13px;
        line-height: 1.55;
      }

      .extract-controls {
        margin-top: 2px;
      }

      .check-line {
        display: inline-flex;
        align-items: flex-start;
        gap: 8px;
        font-size: 13px;
        color: var(--color-text-secondary);
        cursor: pointer;
      }

      .check-line input {
        margin-top: 3px;
        accent-color: var(--color-accent-primary);
        flex-shrink: 0;
      }

      .count-note {
        color: var(--color-text-muted);
      }

      .extract-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 2px;
      }

      .stale-note {
        margin: 0;
        font-size: 12px;
        font-weight: 600;
        color: var(--color-warning);
      }

      .extract-side {
        padding: 14px;
        border-radius: var(--radius-lg);
        background: var(--control-bg);
        border: 1px solid var(--glass-border);
      }

      .side-title {
        margin: 0 0 10px;
        font-size: 13px;
        font-weight: 750;
        color: var(--color-text-primary);
      }

      .source-list {
        display: flex;
        flex-direction: column;
        gap: 10px;
        margin: 0;
        padding: 0;
        list-style: none;
      }

      .source-list li {
        display: flex;
        align-items: flex-start;
        gap: 9px;
        font-size: 12px;
        line-height: 1.5;
        color: var(--color-text-secondary);
      }

      .source-list strong {
        color: var(--color-text-primary);
      }

      .source-count {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 28px;
        height: 24px;
        padding: 0 7px;
        flex-shrink: 0;
        border-radius: 7px;
        border: 1px solid var(--glass-border);
        background: var(--glass-bg-active);
        color: var(--color-accent-secondary);
        font-family: var(--font-mono);
        font-size: 12px;
        font-weight: 700;
      }

      .side-foot {
        margin: 12px 0 0;
        padding-top: 10px;
        border-top: 1px solid var(--glass-border);
        font-size: 12px;
        line-height: 1.5;
        color: var(--color-text-muted);
      }

      .result-block {
        display: flex;
        flex-direction: column;
        gap: 16px;
        margin-top: 18px;
        padding-top: 18px;
        border-top: 1px solid var(--glass-border);
      }

      .result-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 20px;
        flex-wrap: wrap;
      }

      .alignment-block {
        flex: 1 1 320px;
        max-width: 580px;
        min-width: 0;
      }

      .alignment-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }

      .result-label {
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: var(--color-accent-secondary);
      }

      .alignment-grade {
        padding: 3px 8px;
        border-radius: var(--radius-pill);
        border: 1px solid var(--glass-border-accent);
        background: var(--glass-bg-active);
        font-size: 12px;
        font-weight: 700;
        color: var(--color-text-primary);
      }

      .alignment-figure {
        margin: 6px 0 8px;
        font-size: 38px;
        font-weight: 800;
        line-height: 1.1;
        letter-spacing: -0.03em;
        color: var(--color-text-primary);
        font-variant-numeric: tabular-nums;
      }

      .alignment-figure span {
        margin-left: 2px;
        font-size: 18px;
        font-weight: 700;
        color: var(--color-text-secondary);
      }

      .meter {
        height: 8px;
        border-radius: var(--radius-pill);
        background: var(--control-bg);
        border: 1px solid var(--glass-border);
        overflow: hidden;
      }

      .meter-fill {
        display: block;
        height: 100%;
        border-radius: inherit;
        background: var(--color-accent-gradient);
        transition: width 0.35s ease;
      }

      .alignment-reading {
        margin: 9px 0 0;
        max-width: 72ch;
        font-size: 13px;
        line-height: 1.55;
        color: var(--color-text-secondary);
      }

      .source-summary {
        display: flex;
        flex: 1 1 240px;
        flex-wrap: wrap;
        justify-content: flex-end;
        align-content: flex-start;
        gap: 6px;
      }

      .summary-chip {
        display: inline-flex;
        padding: 5px 9px;
        border-radius: var(--radius-pill);
        border: 1px solid var(--glass-border);
        background: var(--control-bg);
        color: var(--color-text-secondary);
        font-size: 12px;
        font-weight: 600;
        white-space: nowrap;
      }

      .priorities {
        padding: 14px;
        border-radius: var(--radius-lg);
        border: 1px solid var(--glass-border);
        background: var(--control-bg);
      }

      .result-heading-row {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
        margin-bottom: 10px;
      }

      .sub-title {
        margin: 0;
        font-size: 13px;
        font-weight: 750;
        color: var(--color-text-primary);
      }

      .result-hint {
        font-size: 12px;
        color: var(--color-text-muted);
      }

      .priority-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
        margin: 0;
        padding: 0;
        list-style: none;
      }

      .priority-item {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        padding: 9px 10px;
        border-radius: 9px;
        border: 1px solid var(--glass-border);
        background: var(--glass-bg);
      }

      .priority-rank {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        flex-shrink: 0;
        border-radius: 50%;
        border: 1px solid var(--glass-border-accent);
        background: var(--glass-bg-active);
        color: var(--color-text-primary);
        font-size: 12px;
        font-weight: 800;
      }

      .priority-main {
        display: flex;
        flex: 1 1 220px;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }

      .priority-name {
        font-size: 13px;
        font-weight: 700;
        color: var(--color-text-primary);
        overflow-wrap: anywhere;
      }

      .priority-reason {
        font-size: 12px;
        line-height: 1.4;
        color: var(--color-text-muted);
        overflow-wrap: anywhere;
      }

      .priority-score {
        min-width: 32px;
        text-align: right;
        font-family: var(--font-mono);
        font-size: 13px;
        font-weight: 700;
        color: var(--color-accent-secondary);
      }

      .section {
        margin-bottom: var(--space-lg);
      }

      .section-head {
        display: flex;
        align-items: flex-end;
        justify-content: space-between;
        gap: 14px;
        flex-wrap: wrap;
        margin-bottom: 14px;
      }

      .section-title {
        display: flex;
        align-items: center;
        gap: 8px;
        margin: 0;
        font-size: 19px;
        font-weight: 780;
        letter-spacing: -0.02em;
        color: var(--color-text-primary);
      }

      .count {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 24px;
        height: 22px;
        padding: 0 7px;
        border-radius: var(--radius-pill);
        border: 1px solid var(--glass-border);
        background: var(--control-bg);
        color: var(--color-accent-secondary);
        font-family: var(--font-mono);
        font-size: 12px;
        font-weight: 700;
      }

      .section-note {
        margin: 5px 0 0;
        max-width: 82ch;
        font-size: 13px;
        line-height: 1.5;
        color: var(--color-text-muted);
      }

      .suggested-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 390px), 1fr));
        gap: 16px;
        align-items: start;
      }

      .goal-list {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .goal-card {
        display: flex;
        flex-direction: column;
        gap: 14px;
        min-width: 0;
        padding: 18px;
        border-radius: var(--radius-xl);
        border: 1px solid var(--glass-border);
        background: var(--glass-bg);
        backdrop-filter: blur(var(--glass-blur));
        box-shadow: var(--glass-shadow);
      }

      .goal-card.tracked:hover {
        border-color: var(--glass-border-accent);
      }

      .goal-card.child-goal {
        margin-left: calc(var(--goal-depth, 0) * 22px);
        border-left: 3px solid var(--glass-border-accent);
      }

      .goal-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 14px;
        flex-wrap: wrap;
      }

      .goal-heading {
        flex: 1 1 260px;
        min-width: 0;
      }

      .badge-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
      }

      .domain-badge,
      .origin-badge,
      .priority-badge,
      .hierarchy-badge {
        display: inline-flex;
        align-items: center;
        padding: 4px 8px;
        border-radius: var(--radius-pill);
        border: 1px solid var(--glass-border);
        font-size: 12px;
        font-weight: 650;
        line-height: 1.25;
        white-space: nowrap;
      }

      .domain-badge {
        border-color: rgba(139, 92, 246, 0.32);
        background: rgba(139, 92, 246, 0.12);
        color: var(--color-text-secondary);
      }

      .domain-badge[data-domain='personal'] {
        border-color: rgba(6, 182, 212, 0.34);
        background: rgba(6, 182, 212, 0.11);
      }

      .origin-badge {
        color: var(--color-text-muted);
      }

      .hierarchy-badge {
        border-style: dashed;
        color: var(--color-text-muted);
      }

      .priority-badge {
        border-color: rgba(251, 191, 36, 0.36);
        background: rgba(251, 191, 36, 0.12);
        color: var(--color-warning);
      }

      .goal-name {
        margin: 9px 0 5px;
        font-size: 17px;
        font-weight: 750;
        line-height: 1.3;
        letter-spacing: -0.01em;
        color: var(--color-text-primary);
        overflow-wrap: anywhere;
      }

      .chip-desc {
        margin: 0;
        font-size: 12px;
        line-height: 1.5;
        color: var(--color-text-muted);
        overflow-wrap: anywhere;
      }

      .goal-score {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 2px;
        flex-shrink: 0;
        padding: 8px 11px;
        border-radius: var(--radius-md);
        border: 1px solid var(--glass-border);
        background: var(--control-bg);
      }

      .score-value {
        font-size: 19px;
        font-weight: 800;
        line-height: 1.1;
        color: var(--color-accent-secondary);
        font-variant-numeric: tabular-nums;
      }

      .score-label {
        font-size: 12px;
        font-weight: 600;
        color: var(--color-text-muted);
        white-space: nowrap;
      }

      .goal-meta {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(125px, 1fr));
        gap: 10px;
        margin: 0;
        padding: 12px;
        border-radius: var(--radius-lg);
        border: 1px solid var(--glass-border);
        background: var(--control-bg);
      }

      .meta-item {
        min-width: 0;
      }

      .meta-item.meta-wide {
        grid-column: 1 / -1;
      }

      .meta-item dt {
        margin: 0 0 3px;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: var(--color-text-muted);
      }

      .meta-item dd {
        margin: 0;
        font-size: 13px;
        font-weight: 600;
        line-height: 1.45;
        color: var(--color-text-secondary);
        overflow-wrap: anywhere;
      }

      .meta-item code {
        font-family: var(--font-mono);
        font-size: 12px;
        color: var(--color-text-primary);
        overflow-wrap: anywhere;
      }

      .meta-note {
        display: inline-block;
        margin-left: 6px;
        font-size: 12px;
        font-weight: 500;
        color: var(--color-text-muted);
        overflow-wrap: anywhere;
      }

      .progress-row {
        display: flex;
        flex-direction: column;
        gap: 5px;
      }

      .progress-label {
        display: flex;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        font-size: 12px;
        font-weight: 600;
        color: var(--color-text-muted);
      }

      .progress-track {
        height: 6px;
        border-radius: var(--radius-pill);
        background: var(--control-bg);
        border: 1px solid var(--glass-border);
        overflow: hidden;
      }

      .progress-fill {
        display: block;
        height: 100%;
        border-radius: inherit;
        background: var(--color-accent-gradient);
      }

      .disclosure {
        border: 1px solid var(--glass-border);
        border-radius: var(--radius-lg);
        background: var(--control-bg);
        overflow: hidden;
      }

      .disclosure > summary {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        padding: 10px 12px;
        list-style: none;
        cursor: pointer;
      }

      .disclosure > summary::-webkit-details-marker {
        display: none;
      }

      .disclosure > summary::after {
        content: '';
        width: 7px;
        height: 7px;
        flex-shrink: 0;
        border-right: 1.5px solid currentColor;
        border-bottom: 1.5px solid currentColor;
        transform: rotate(45deg);
        transition: transform 0.2s ease;
        color: var(--color-text-muted);
      }

      .disclosure[open] > summary::after {
        transform: rotate(225deg);
      }

      .disclosure-title {
        font-size: 12px;
        font-weight: 700;
        color: var(--color-text-secondary);
      }

      .disclosure-meta {
        margin-left: auto;
        font-size: 12px;
        color: var(--color-text-muted);
        text-align: right;
      }

      .disclosure-body {
        display: flex;
        flex-direction: column;
        gap: 9px;
        padding: 4px 12px 13px;
        border-top: 1px solid var(--glass-border);
      }

      .breakdown-note {
        margin: 10px 0 0;
        font-size: 12px;
        line-height: 1.55;
        color: var(--color-text-secondary);
      }

      .detail-title {
        margin: 4px 0 0;
        font-size: 12px;
        font-weight: 750;
        letter-spacing: 0.03em;
        text-transform: uppercase;
        color: var(--color-accent-secondary);
      }

      .milestone-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin: 0;
        padding: 0;
        list-style: none;
      }

      .milestone {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        font-size: 13px;
        line-height: 1.45;
        color: var(--color-text-secondary);
      }

      .milestone-dot {
        width: 6px;
        height: 6px;
        margin-top: 6px;
        flex-shrink: 0;
        border-radius: 50%;
        background: var(--color-accent-secondary);
      }

      .milestone-check {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        flex: 1 1 160px;
        min-width: 0;
        cursor: pointer;
      }

      .milestone-check input {
        margin-top: 3px;
        flex-shrink: 0;
        accent-color: var(--color-accent-primary);
      }

      .milestone-title {
        flex: 1 1 160px;
        min-width: 0;
        overflow-wrap: anywhere;
      }

      .milestone.done .milestone-title {
        color: var(--color-text-muted);
        text-decoration: line-through;
      }

      .milestone-date {
        flex-shrink: 0;
        font-family: var(--font-mono);
        font-size: 12px;
        color: var(--color-text-muted);
      }

      .milestone-empty {
        margin: 0;
        font-size: 12px;
        line-height: 1.5;
        color: var(--color-text-muted);
      }

      .validation-ok {
        display: flex;
        align-items: flex-start;
        gap: 6px;
        margin: 0;
        font-size: 12px;
        line-height: 1.55;
        color: var(--color-success);
      }

      .issue-list {
        display: flex;
        flex-direction: column;
        gap: 7px;
        margin: 0;
        padding: 0;
        list-style: none;
      }

      .issue {
        padding: 9px 10px;
        border-radius: 9px;
        border: 1px solid var(--glass-border);
        background: var(--glass-bg);
      }

      .issue[data-severity='error'] {
        border-color: rgba(248, 113, 113, 0.35);
        background: rgba(248, 113, 113, 0.08);
      }

      .issue[data-severity='warning'] {
        border-color: rgba(251, 191, 36, 0.32);
        background: rgba(251, 191, 36, 0.07);
      }

      .issue-kind {
        display: inline-block;
        margin-bottom: 3px;
        font-size: 12px;
        font-weight: 750;
        letter-spacing: 0.05em;
        text-transform: uppercase;
      }

      .issue[data-severity='error'] .issue-kind {
        color: var(--color-danger);
      }

      .issue[data-severity='warning'] .issue-kind {
        color: var(--color-warning);
      }

      .issue-message {
        margin: 0;
        font-size: 13px;
        line-height: 1.5;
        color: var(--color-text-primary);
        overflow-wrap: anywhere;
      }

      .issue-suggestion {
        margin: 4px 0 0;
        font-size: 12px;
        line-height: 1.5;
        color: var(--color-text-secondary);
        overflow-wrap: anywhere;
      }

      .issue-suggestion strong {
        color: var(--color-text-primary);
      }

      .why-text {
        margin: 0;
        font-size: 12px;
        line-height: 1.6;
        color: var(--color-text-secondary);
        overflow-wrap: anywhere;
      }

      .linked-line {
        margin: 0;
        font-size: 12px;
        line-height: 1.55;
        color: var(--color-text-muted);
        overflow-wrap: anywhere;
      }

      .linked-line strong {
        color: var(--color-text-secondary);
      }

      .card-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        margin-top: auto;
      }

      .tracked-state {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        font-weight: 650;
        color: var(--color-success);
      }

      .empty {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 8px;
        padding: 36px 20px;
        border-radius: var(--radius-xl);
        border: 1px dashed var(--glass-border);
        background: var(--glass-bg);
        text-align: center;
      }

      .empty-icon {
        display: inline-flex;
        line-height: 0;
        color: var(--color-accent-secondary);
      }

      .empty h3 {
        margin: 0;
        font-size: 16px;
        color: var(--color-text-primary);
      }

      .empty p {
        margin: 0;
        max-width: 62ch;
        font-size: 13px;
        line-height: 1.6;
        color: var(--color-text-secondary);
      }

      .empty-actions {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: 8px;
        margin-top: 4px;
      }

      .method-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
        gap: 10px;
      }

      .method-item {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        padding: 10px 11px;
        border-radius: var(--radius-md);
        border: 1px solid var(--glass-border);
        background: var(--control-bg);
        font-size: 12px;
        line-height: 1.5;
        color: var(--color-text-secondary);
      }

      .method-item strong {
        flex-shrink: 0;
        font-family: var(--font-mono);
        font-size: 13px;
        color: var(--color-accent-secondary);
      }

      .method-foot {
        margin: 11px 0 0;
        max-width: 88ch;
        font-size: 12px;
        line-height: 1.55;
        color: var(--color-text-muted);
      }

      @media (max-width: 860px) {
        .extract-grid {
          grid-template-columns: 1fr;
        }
      }

      @media (max-width: 640px) {
        .header-stats {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          width: 100%;
        }

        .stat-pill {
          min-width: 0;
          padding: 8px 10px;
        }

        .header-stats .btn {
          grid-column: 1 / -1;
          min-height: 42px;
        }

        .form-grid {
          grid-template-columns: 1fr;
        }

        .panel {
          padding: 15px;
        }

        .goal-card {
          padding: 15px;
        }

        .goal-card.child-goal {
          margin-left: calc(min(var(--goal-depth, 0), 2) * 12px);
        }

        .goal-head {
          gap: 10px;
        }

        .goal-score {
          align-items: flex-start;
          padding: 6px 9px;
        }

        .goal-meta {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }

        .extract-actions .btn,
        .card-actions .btn,
        .form-actions .btn,
        .empty-actions .btn {
          min-height: 42px;
        }

        .priority-item {
          align-items: flex-start;
        }
      }

      @media (prefers-reduced-motion: reduce) {
        .btn,
        .weekday-chip,
        .disclosure > summary::after,
        .meter-fill {
          transition: none;
        }
      }
    `,
  ],
})
export class GoalsComponent implements OnInit {
  private readonly db = inject(DbService);
  protected readonly taskService = inject(TaskService);
  private readonly scheduleService = inject(ScheduleService);
  private readonly goalService = inject(GoalService);
  private readonly goalPlanService = inject(GoalPlanService);
  private readonly confirmDialog = inject(ConfirmDialogService);
  protected readonly i18n = inject(I18nService);

  /** Re-run an existing extraction when the active language changes. */
  private readonly localeSync = effect(() => {
    const locale = this.i18n.locale();
    untracked(() => {
      if (locale && this.extraction()) this.runExtraction(false);
    });
  });

  /** Local day key at page load; the page's deterministic "today". */
  protected readonly today = localDateKey();

  protected readonly maxNameLength = GOAL_NAME_MAX_LENGTH;
  protected readonly statusLegend = GOAL_STATUS_LEGEND;
  protected readonly domainLabels = GOAL_DOMAIN_LABELS;
  protected readonly breakdownLabels = GOAL_BREAKDOWN_LABELS;
  protected readonly breakdownOptions = GOAL_BREAKDOWN_OPTIONS;
  protected readonly cadenceOptions = GOAL_CADENCE_OPTIONS;
  protected readonly domainOptions: ReadonlyArray<{ value: GoalDomain; label: string }> = [
    { value: 'professional', label: 'Professional' },
    { value: 'personal', label: 'Personal' },
  ];
  protected readonly weekdayOptions = [1, 2, 3, 4, 5, 6, 0].map((value) => ({
    value,
    label: WEEKDAY_LABELS[value],
    long: WEEKDAY_LONG[value],
  }));
  protected readonly frequencyLabel = formatFrequency;
  protected readonly shortId = shortGoalId;

  protected readonly goals = this.goalService.goals;

  protected readonly sessions = signal<PomodoroSession[]>([]);
  protected readonly journal = signal<JournalRow[]>([]);
  protected readonly habits = signal<HabitRow[]>([]);

  protected readonly extraction = signal<ReturnType<typeof extractGoals> | null>(null);
  protected readonly pastedText = signal('');
  protected readonly includeRecords = signal(true);
  protected readonly extractionStale = signal(false);
  protected readonly notice = signal('');

  protected readonly formOpen = signal(false);
  protected readonly editingId = signal<string | null>(null);
  protected readonly formError = signal('');
  protected readonly form = signal<GoalFormState>(this.blankForm());

  private readonly formNameInput = viewChild<ElementRef<HTMLInputElement>>('goalNameInput');

  private readonly blocks = computed<FocusBlockLike[]>(() =>
    this.scheduleService.plannedFocusBlocks(),
  );

  protected readonly localRecordCount = computed(
    () =>
      this.taskService.tasks().length +
      this.sessions().length +
      this.journal().length +
      this.habits().length +
      this.blocks().length,
  );

  protected readonly savedViews = computed(() =>
    buildGoalViews(this.goals(), this.blocks(), this.taskService.tasks(), this.today),
  );

  protected readonly goalRows = computed(() => orderGoalTree(this.savedViews()));

  protected readonly trackedIds = computed(() => new Set(this.goals().map((goal) => goal.id)));

  protected readonly candidateGoals = computed(() => this.extraction()?.candidates ?? []);

  /**
   * Candidate cards are validated against the tracked goals (and vice versa) so
   * a suggested goal that would overlap a tracked one shows the warning before
   * it is added.
   */
  protected readonly candidateViews = computed<GoalCardView[]>(() => {
    const candidates = this.candidateGoals();
    if (candidates.length === 0) return [];
    const candidateIds = new Set(candidates.map((goal) => goal.id));
    const combined = [...this.goals().filter((goal) => !candidateIds.has(goal.id)), ...candidates];
    const views = buildGoalViews(combined, this.blocks(), this.taskService.tasks(), this.today);
    const byId = new Map(views.map((view) => [view.goal.id, view]));
    return candidates
      .map((goal) => byId.get(goal.id))
      .filter((view): view is GoalCardView => view !== undefined);
  });

  protected readonly untrackedCandidates = computed(() =>
    this.candidateViews().filter((view) => !this.trackedIds().has(view.goal.id)),
  );

  protected readonly activeCount = computed(
    () => this.savedViews().filter((view) => !view.goal.completedAt).length,
  );

  protected readonly attentionCount = computed(
    () =>
      this.savedViews().filter(
        (view) =>
          !view.goal.completedAt && (view.chip.key === 'at-risk' || view.chip.key === 'blocked'),
      ).length,
  );

  protected readonly headerAlignment = computed(() => {
    const views = this.savedViews();
    const active = views.filter((view) => !view.goal.completedAt);
    const pool = active.length > 0 ? active : views;
    if (pool.length > 0) {
      return Math.round(
        pool.reduce((sum, view) => sum + view.goal.focusAlignment, 0) / pool.length,
      );
    }
    return this.extraction()?.focusAlignment ?? 0;
  });

  /** Priority 1–3 among tracked active goals, shown as a badge. */
  private readonly priorityRanks = computed(() => {
    const ranks = new Map<string, number>();
    this.savedViews()
      .filter((view) => !view.goal.completedAt)
      .toSorted(
        (a, b) =>
          b.priorityScore - a.priorityScore ||
          a.goal.endDate.localeCompare(b.goal.endDate) ||
          a.goal.name.localeCompare(b.goal.name),
      )
      .slice(0, 3)
      .forEach((view, index) => ranks.set(view.goal.id, index + 1));
    return ranks;
  });

  protected readonly parentOptions = computed(() => {
    const editing = this.editingId();
    const blocked = editing ? descendantIds(this.goals(), editing) : new Set<string>();
    if (editing) blocked.add(editing);
    return this.goals()
      .filter((goal) => !blocked.has(goal.id))
      .toSorted((a, b) => a.name.localeCompare(b.name));
  });

  protected readonly linkedTaskList = computed(() =>
    this.taskService
      .tasks()
      .toSorted(
        (a, b) =>
          Number(a.status === 'done') - Number(b.status === 'done') ||
          a.title.localeCompare(b.title),
      ),
  );

  protected readonly intervalSuffix = computed(() => {
    const cadence = this.form().cadence;
    if (cadence === 'daily') return this.form().interval === 1 ? 'day' : 'days';
    if (cadence === 'weekly') return this.form().interval === 1 ? 'week' : 'weeks';
    return this.form().interval === 1 ? 'cycle' : 'cycles';
  });

  protected readonly cadenceNotePlaceholder = computed(() => {
    const cadence = this.form().cadence;
    if (cadence === 'daily') return 'e.g. Every morning before opening inbox';
    if (cadence === 'weekly') return 'e.g. 3 deep-work blocks per week';
    return 'e.g. Every other Saturday morning';
  });

  async ngOnInit(): Promise<void> {
    await this.db.init();
    await this.taskService.loadTasks();
    await this.taskService.runDailyUpkeep();
    await Promise.all([this.goalService.loadGoals(), this.scheduleService.load()]);
    const [sessions, journal, habits] = await Promise.all([
      this.db.getAllSessions(),
      this.db.getJournalEntries(),
      this.db.getHabits(),
    ]);
    this.sessions.set(sessions);
    this.journal.set(journal.map((entry) => ({ date: entry.date, content: entry.content })));
    this.habits.set(habits.map((habit) => ({ name: habit.name })));

    // Opening the page with existing records should show something useful
    // immediately; a fresh install waits for pasted notes or an example.
    if (this.localRecordCount() > 0) this.runExtraction(false);
  }

  // ── Form ─────────────────────────────────────────────────────────────────

  private blankForm(): GoalFormState {
    return {
      name: '',
      domain: 'professional',
      why: '',
      startDate: this.today,
      endDate: addDaysToKey(this.today, 21),
      cadence: 'weekly',
      interval: 1,
      days: [1, 3, 5],
      customNote: '',
      breakdownMethod: 'weekly-sprints',
      parentId: null,
      linkedTaskIds: [],
    };
  }

  private patchForm(patch: Partial<GoalFormState>): void {
    this.form.update((current) => ({ ...current, ...patch }));
  }

  protected openCreateGoal(): void {
    this.editingId.set(null);
    this.formError.set('');
    this.form.set(this.blankForm());
    this.formOpen.set(true);
    setTimeout(() => this.formNameInput()?.nativeElement.focus());
  }

  protected openEditGoal(goal: Goal): void {
    this.editingId.set(goal.id);
    this.formError.set('');
    this.form.set({
      name: goal.name,
      domain: goal.domain,
      why: goal.why,
      startDate: goal.startDate,
      endDate: goal.endDate,
      cadence: goal.frequency.cadence,
      interval: goal.frequency.interval,
      days: [...goal.frequency.days],
      customNote: goal.frequency.note,
      breakdownMethod: goal.breakdownMethod,
      parentId: goal.parentId,
      linkedTaskIds: [...goal.linkedTaskIds],
    });
    this.formOpen.set(true);
    setTimeout(() => this.formNameInput()?.nativeElement.focus());
  }

  protected cancelForm(): void {
    this.formOpen.set(false);
    this.editingId.set(null);
    this.formError.set('');
  }

  protected onTextInput(field: 'name' | 'why' | 'customNote', event: Event): void {
    const value = (event.target as HTMLInputElement | HTMLTextAreaElement).value;
    this.patchForm({ [field]: value } as Partial<GoalFormState>);
  }

  protected onDateInput(field: 'startDate' | 'endDate', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.patchForm({ [field]: value } as Partial<GoalFormState>);
    if (this.formError()) this.formError.set('');
  }

  protected onDomainChange(event: Event): void {
    this.patchForm({ domain: (event.target as HTMLSelectElement).value as GoalDomain });
  }

  protected onBreakdownChange(event: Event): void {
    this.patchForm({
      breakdownMethod: (event.target as HTMLSelectElement).value as GoalBreakdownMethod,
    });
  }

  protected onCadenceChange(event: Event): void {
    this.patchForm({ cadence: (event.target as HTMLSelectElement).value as GoalCadence });
  }

  protected onIntervalInput(event: Event): void {
    const raw = Number((event.target as HTMLInputElement).value);
    this.patchForm({ interval: Number.isFinite(raw) ? clamp(Math.round(raw), 1, 52) : 1 });
  }

  protected onParentChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.patchForm({ parentId: value || null });
  }

  protected toggleWeekday(day: number): void {
    const selected = this.form().days.includes(day)
      ? this.form().days.filter((item) => item !== day)
      : [...this.form().days, day];
    this.patchForm({ days: sortWeekdays(selected) });
  }

  protected toggleLinkedTask(taskId: string, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    const selected = checked
      ? [...this.form().linkedTaskIds, taskId]
      : this.form().linkedTaskIds.filter((id) => id !== taskId);
    this.patchForm({ linkedTaskIds: [...new Set(selected)] });
  }

  protected async saveForm(event: Event): Promise<void> {
    event.preventDefault();
    const values = this.form();
    const name = normalizeGoalName(values.name);

    if (!name) {
      this.formError.set('Task Name is required. Name the objective as an action.');
      this.formNameInput()?.nativeElement.focus();
      return;
    }
    if (!isValidDayKey(values.startDate) || !isValidDayKey(values.endDate)) {
      this.formError.set('Start Date and End Date must be real calendar days.');
      return;
    }
    if (values.startDate > values.endDate) {
      this.formError.set(
        `End Date (${values.endDate}) is before Start Date (${values.startDate}). Move End Date to ${values.startDate} or later, or move Start Date to ${values.endDate} or earlier.`,
      );
      return;
    }

    const days = values.cadence === 'weekly' ? sortWeekdays(values.days) : [];
    const frequency: GoalFrequency = {
      cadence: values.cadence,
      interval: clamp(Math.round(values.interval || 1), 1, 52),
      days,
      sessionsPerWeek: values.cadence === 'weekly' && days.length > 0 ? days.length : null,
      note: values.customNote.trim(),
    };
    const linkedIds = [...new Set(values.linkedTaskIds)];
    const linkedTasks = this.taskService.tasks().filter((task) => linkedIds.includes(task.id));
    const existing = this.editingId()
      ? this.goals().find((goal) => goal.id === this.editingId())
      : undefined;
    const now = new Date().toISOString();
    const hint =
      GOAL_BREAKDOWN_OPTIONS.find((option) => option.value === values.breakdownMethod)?.hint ?? '';

    let goal: Goal;
    if (existing) {
      goal = {
        ...existing,
        name,
        domain: values.domain,
        why: values.why.trim(),
        startDate: values.startDate,
        endDate: values.endDate,
        frequency,
        breakdownMethod: values.breakdownMethod,
        breakdownNote:
          existing.breakdownMethod === values.breakdownMethod && existing.breakdownNote
            ? existing.breakdownNote
            : hint,
        parentId: values.parentId,
        linkedTaskIds: linkedIds,
        updatedAt: now,
      };
      goal.focusAlignment = estimateGoalAlignment(goal, linkedTasks, this.blocks());
      await this.goalService.updateGoal(goal);
      this.notice.set(`Goal updated: ${name}`);
    } else {
      const milestones = defaultMilestonesFor({
        name,
        startDate: values.startDate,
        endDate: values.endDate,
        breakdownMethod: values.breakdownMethod,
      });
      goal = {
        id: crypto.randomUUID(),
        name,
        why: values.why.trim(),
        domain: values.domain,
        startDate: values.startDate,
        endDate: values.endDate,
        frequency,
        breakdownMethod: values.breakdownMethod,
        breakdownNote: hint,
        milestones,
        parentId: values.parentId,
        linkedTaskIds: linkedIds,
        focusAlignment: 0,
        origin: 'manual',
        createdAt: now,
        updatedAt: now,
        completedAt: null,
      };
      goal.focusAlignment = estimateGoalAlignment(goal, linkedTasks, this.blocks());
      await this.goalService.createGoal(goal);
      this.notice.set(`Goal added: ${name}`);
    }

    this.formOpen.set(false);
    this.editingId.set(null);
    this.formError.set('');
  }

  // ── Extraction ───────────────────────────────────────────────────────────

  protected onPastedInput(event: Event): void {
    this.pastedText.set((event.target as HTMLTextAreaElement).value);
    if (this.extraction()) this.extractionStale.set(true);
  }

  protected onIncludeRecords(event: Event): void {
    this.includeRecords.set((event.target as HTMLInputElement).checked);
    if (this.extraction()) this.extractionStale.set(true);
  }

  protected useExample(): void {
    this.pastedText.set(buildSampleLog(new Date()));
    this.includeRecords.set(false);
    this.runExtraction();
  }

  protected runExtraction(announce = true): void {
    const now = new Date();
    const parsed = parsePastedLog(this.pastedText(), now);
    const include = this.includeRecords();
    const localTasks = include ? this.taskService.tasks() : [];
    const localSessions: ExtractionSession[] = include ? this.sessions() : [];
    const localNotes = include
      ? this.journal()
          .map((entry) => ({ date: entry.date, content: journalText(entry.content) }))
          .filter((entry) => entry.content.trim().length > 0)
      : [];
    const localHabits = include ? this.habits() : [];
    const localBlocks = include ? this.blocks() : [];

    const result = extractGoals({
      tasks: [...localTasks, ...parsed.tasks],
      sessions: [...localSessions, ...parsed.sessions],
      notes: [...localNotes, ...parsed.notes],
      habits: [...localHabits],
      blocks: [...localBlocks],
      now,
      maxGoals: 6,
      locale: this.i18n.locale(),
    });
    this.extraction.set(result);
    this.goalPlanService.setExtractedCandidates(result.candidates);
    this.extractionStale.set(false);
    if (announce) {
      this.notice.set(
        result.candidates.length > 0
          ? `Extracted ${result.candidates.length} goal${result.candidates.length === 1 ? '' : 's'} from your signals.`
          : 'No clear goal signals found yet — add a task, session or note line.',
      );
    }
  }

  protected clearExtraction(): void {
    this.extraction.set(null);
    this.goalPlanService.setExtractedCandidates([]);
    this.extractionStale.set(false);
    this.notice.set('');
  }

  protected async trackCandidate(goal: Goal): Promise<void> {
    if (this.trackedIds().has(goal.id)) return;
    await this.goalService.createGoal(goal);
    this.notice.set(`Tracking goal: ${goal.name}`);
  }

  protected async trackAll(): Promise<void> {
    const untracked = this.untrackedCandidates().map((view) => view.goal);
    for (const goal of untracked) {
      await this.goalService.createGoal(goal);
    }
    if (untracked.length > 0) {
      this.notice.set(
        `Tracking ${untracked.length} goal${untracked.length === 1 ? '' : 's'} from the suggestions.`,
      );
    }
  }

  protected isTracked(goalId: string): boolean {
    return this.trackedIds().has(goalId);
  }

  // ── Tracked goals ────────────────────────────────────────────────────────

  protected async toggleMilestone(goalId: string, milestoneId: string): Promise<void> {
    await this.goalService.toggleMilestone(goalId, milestoneId);
  }

  protected async setCompleted(goal: Goal, complete: boolean): Promise<void> {
    await this.goalService.setCompleted(goal.id, complete);
    this.notice.set(complete ? `Goal completed: ${goal.name}` : `Goal reopened: ${goal.name}`);
  }

  protected async deleteGoal(goal: Goal): Promise<void> {
    const confirmed = await this.confirmDialog.confirm({
      title: 'Delete this goal?',
      message: `“${goal.name}” will be removed. Child goals become top-level, and your linked tasks and focus sessions are not deleted.`,
      confirmLabel: 'Delete goal',
      tone: 'danger',
      icon: 'warning',
    });
    if (!confirmed) return;
    await this.goalService.deleteGoal(goal.id);
    this.notice.set(`Goal deleted: ${goal.name}`);
  }

  protected priorityRank(goalId: string): number | null {
    return this.priorityRanks().get(goalId) ?? null;
  }

  // ── Template helpers ─────────────────────────────────────────────────────

  protected doneMilestones(goal: Goal): number {
    return goal.milestones.filter((milestone) => milestone.done).length;
  }

  protected issueSummary(view: GoalCardView): string {
    const { errors, warnings } = view.validation;
    if (errors.length > 0)
      return `${errors.length} blocking issue${errors.length === 1 ? '' : 's'}`;
    if (warnings.length > 0) return `${warnings.length} warning${warnings.length === 1 ? '' : 's'}`;
    return 'No conflicts';
  }

  protected linkedTaskNames(view: GoalCardView): string {
    return view.linkedTasks.map((task) => task.title).join(', ');
  }
}
