import { Injectable, inject, signal } from '@angular/core';
import { DbService } from './db.service';
import {
  AppliedReschedule,
  DEFAULT_PROGRESS_PREFERENCES,
  DISRUPTION_KINDS,
  Disruption,
  DisruptionDraft,
  DisruptionKind,
  FeedbackDraft,
  ProgressCheckInLogEntry,
  ProgressFeedback,
  ProgressPreferences,
  ProgressTrigger,
  StoredProgressState,
  TIP_CATEGORIES,
  TipCategory,
} from '../models/progress.model';
import { isValidDayKey } from '../utils/goal.util';
import { normalizeCapacityPercent } from '../utils/progress.util';

export const PROGRESS_STATE_KEY = 'progress_state';

const ENERGY_VALUES = new Set(['morning', 'afternoon', 'evening']);
const INTENSITY_VALUES = new Set(['gentle', 'balanced', 'ambitious']);
const CADENCE_VALUES = new Set(['daily', 'weekly', 'milestones']);
const ENVIRONMENT_VALUES = new Set(['quiet-room', 'home-office', 'shared-office', 'cafe', 'other']);
const FEEDBACK_KIND_VALUES = new Set(['worked-well', 'adjust', 'blocker', 'note']);
const FEEDBACK_TARGET_VALUES = new Set([
  'schedule',
  'energy',
  'environment',
  'notifications',
  'breakdown',
  'routine',
]);
const TRIGGER_KIND_VALUES = new Set(['session-start', 'milestone-checkin', 'deadline-risk']);
const TIP_CATEGORY_VALUES = new Set<TipCategory>(TIP_CATEGORIES.map((entry) => entry.key));

function defaultPreferences(): ProgressPreferences {
  return {
    ...DEFAULT_PROGRESS_PREFERENCES,
    tipCategories: [...DEFAULT_PROGRESS_PREFERENCES.tipCategories],
  };
}

function defaultState(): StoredProgressState {
  return {
    preferences: defaultPreferences(),
    disruptions: [],
    feedback: [],
    appliedReschedules: [],
    sentTriggerKeys: [],
    checkInLog: [],
  };
}

function isClock(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return false;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59;
}

function normalizeClock(value: unknown, fallback: string): string {
  if (!isClock(value)) return fallback;
  const [hours, minutes] = value.trim().split(':').map(Number);
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function sanitizeProgressPreferences(raw: unknown): ProgressPreferences {
  const defaults = defaultPreferences();
  if (!raw || typeof raw !== 'object') return defaults;
  const candidate = raw as Partial<ProgressPreferences>;
  const focus = clampNumber(candidate.focusBlockMinutes, 5, 240, defaults.focusBlockMinutes);
  const breakEvery = clampNumber(candidate.breakEveryMinutes, 5, 180, defaults.breakEveryMinutes);
  const lead = clampNumber(candidate.reminderLeadDays, 1, 30, defaults.reminderLeadDays);
  const categories = Array.isArray(candidate.tipCategories)
    ? [
        ...new Set(
          candidate.tipCategories.filter((value): value is TipCategory =>
            TIP_CATEGORY_VALUES.has(value as TipCategory),
          ),
        ),
      ]
    : [];
  return {
    focusBlockMinutes: focus,
    preferredStartTime: normalizeClock(candidate.preferredStartTime, defaults.preferredStartTime),
    energyPeak: ENERGY_VALUES.has(candidate.energyPeak as string)
      ? (candidate.energyPeak as ProgressPreferences['energyPeak'])
      : defaults.energyPeak,
    planningIntensity: INTENSITY_VALUES.has(candidate.planningIntensity as string)
      ? (candidate.planningIntensity as ProgressPreferences['planningIntensity'])
      : defaults.planningIntensity,
    workEnvironment: ENVIRONMENT_VALUES.has(candidate.workEnvironment as string)
      ? (candidate.workEnvironment as ProgressPreferences['workEnvironment'])
      : defaults.workEnvironment,
    batchShallowWork:
      typeof candidate.batchShallowWork === 'boolean'
        ? candidate.batchShallowWork
        : defaults.batchShallowWork,
    breakEveryMinutes: breakEvery,
    reminderLeadDays: lead,
    checkInTime: normalizeClock(candidate.checkInTime, defaults.checkInTime),
    checkInCadence: CADENCE_VALUES.has(candidate.checkInCadence as string)
      ? (candidate.checkInCadence as ProgressPreferences['checkInCadence'])
      : defaults.checkInCadence,
    notifySessionStart:
      typeof candidate.notifySessionStart === 'boolean'
        ? candidate.notifySessionStart
        : defaults.notifySessionStart,
    notifyMilestoneCheckIn:
      typeof candidate.notifyMilestoneCheckIn === 'boolean'
        ? candidate.notifyMilestoneCheckIn
        : defaults.notifyMilestoneCheckIn,
    notifyDeadlineRisk:
      typeof candidate.notifyDeadlineRisk === 'boolean'
        ? candidate.notifyDeadlineRisk
        : defaults.notifyDeadlineRisk,
    quietHoursStart: normalizeClock(candidate.quietHoursStart, defaults.quietHoursStart),
    quietHoursEnd: normalizeClock(candidate.quietHoursEnd, defaults.quietHoursEnd),
    tipCategories: categories.length > 0 ? categories : [...defaults.tipCategories],
    workflowNotes:
      typeof candidate.workflowNotes === 'string'
        ? candidate.workflowNotes.slice(0, 2000)
        : defaults.workflowNotes,
  };
}

function normalizeKind(value: unknown): DisruptionKind {
  return DISRUPTION_KINDS.some((entry) => entry.kind === value)
    ? (value as DisruptionKind)
    : 'other';
}

function kindLabel(kind: DisruptionKind): string {
  return DISRUPTION_KINDS.find((entry) => entry.kind === kind)?.label ?? 'Disruption';
}

function sanitizeDisruptions(raw: unknown): Disruption[] {
  if (!Array.isArray(raw)) return [];
  const result: Disruption[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const candidate = entry as Partial<Disruption>;
    if (
      !isValidDayKey(candidate.startDate as string) ||
      !isValidDayKey(candidate.endDate as string)
    ) {
      continue;
    }
    const kind = normalizeKind(candidate.kind);
    let startDate = candidate.startDate as string;
    let endDate = candidate.endDate as string;
    if (endDate < startDate) [startDate, endDate] = [endDate, startDate];
    const id =
      typeof candidate.id === 'string' && candidate.id.trim()
        ? candidate.id.trim()
        : `disruption:${kind}:${startDate}:${endDate}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const label =
      typeof candidate.label === 'string' && candidate.label.trim()
        ? candidate.label.trim().slice(0, 120)
        : kindLabel(kind);
    result.push({
      id,
      kind,
      label,
      startDate,
      endDate,
      capacityPercent: normalizeCapacityPercent(candidate.capacityPercent),
      notes: typeof candidate.notes === 'string' ? candidate.notes.slice(0, 500) : '',
      createdAt: typeof candidate.createdAt === 'string' ? candidate.createdAt : '',
    });
  }
  return result.toSorted(
    (a, b) => b.startDate.localeCompare(a.startDate) || a.id.localeCompare(b.id),
  );
}

function sanitizeFeedback(raw: unknown): ProgressFeedback[] {
  if (!Array.isArray(raw)) return [];
  const result: ProgressFeedback[] = [];
  const seen = new Set<string>();
  raw.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') return;
    const candidate = entry as Partial<ProgressFeedback>;
    const message =
      typeof candidate.message === 'string' ? candidate.message.trim().slice(0, 2000) : '';
    if (!message) return;
    const id =
      typeof candidate.id === 'string' && candidate.id.trim()
        ? candidate.id.trim()
        : `feedback:${index}`;
    if (seen.has(id)) return;
    seen.add(id);
    result.push({
      id,
      createdAt:
        typeof candidate.createdAt === 'string' && candidate.createdAt ? candidate.createdAt : '',
      kind: FEEDBACK_KIND_VALUES.has(candidate.kind as string)
        ? (candidate.kind as ProgressFeedback['kind'])
        : 'note',
      target: FEEDBACK_TARGET_VALUES.has(candidate.target as string)
        ? (candidate.target as ProgressFeedback['target'])
        : 'routine',
      rating: clampNumber(candidate.rating, 1, 5, 3),
      message,
    });
  });
  return result;
}

function sanitizeApplied(raw: unknown): AppliedReschedule[] {
  if (!Array.isArray(raw)) return [];
  const result: AppliedReschedule[] = [];
  raw.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') return;
    const candidate = entry as Partial<AppliedReschedule>;
    const goalAdjustments = Array.isArray(candidate.goalAdjustments)
      ? candidate.goalAdjustments
          .filter((item) => item && typeof item === 'object' && typeof item.goalId === 'string')
          .map((item) => ({
            goalId: String(item.goalId),
            goalName: typeof item.goalName === 'string' ? item.goalName : 'Goal',
            previousEndDate: typeof item.previousEndDate === 'string' ? item.previousEndDate : '',
            newEndDate: typeof item.newEndDate === 'string' ? item.newEndDate : '',
            slipDays:
              typeof item.slipDays === 'number' && Number.isFinite(item.slipDays)
                ? item.slipDays
                : 0,
          }))
      : [];
    const taskAdjustments = Array.isArray(candidate.taskAdjustments)
      ? candidate.taskAdjustments
          .filter((item) => item && typeof item === 'object' && typeof item.taskId === 'string')
          .map((item) => ({
            taskId: String(item.taskId),
            title: typeof item.title === 'string' ? item.title : 'Task',
            previousDeadline:
              typeof item.previousDeadline === 'string' ? item.previousDeadline : '',
            newDeadline: typeof item.newDeadline === 'string' ? item.newDeadline : '',
            shiftDays:
              typeof item.shiftDays === 'number' && Number.isFinite(item.shiftDays)
                ? item.shiftDays
                : 0,
          }))
      : [];
    result.push({
      id:
        typeof candidate.id === 'string' && candidate.id.trim()
          ? candidate.id.trim()
          : `applied:${index}`,
      appliedAt: typeof candidate.appliedAt === 'string' ? candidate.appliedAt : '',
      disruptionIds: Array.isArray(candidate.disruptionIds)
        ? candidate.disruptionIds.filter((id): id is string => typeof id === 'string')
        : [],
      goalAdjustments,
      taskAdjustments,
      summary: typeof candidate.summary === 'string' ? candidate.summary : 'Schedule adapted',
    });
  });
  return result;
}

function sanitizeCheckInLog(raw: unknown): ProgressCheckInLogEntry[] {
  if (!Array.isArray(raw)) return [];
  const result: ProgressCheckInLogEntry[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const candidate = entry as Partial<ProgressCheckInLogEntry>;
    if (!TRIGGER_KIND_VALUES.has(candidate.kind as string)) continue;
    if (typeof candidate.triggerKey !== 'string' || !candidate.triggerKey) continue;
    result.push({
      id: typeof candidate.id === 'string' && candidate.id ? candidate.id : candidate.triggerKey,
      triggerKey: candidate.triggerKey,
      kind: candidate.kind as ProgressCheckInLogEntry['kind'],
      title: typeof candidate.title === 'string' ? candidate.title : '',
      body: typeof candidate.body === 'string' ? candidate.body : '',
      entityId: typeof candidate.entityId === 'string' ? candidate.entityId : null,
      entityName: typeof candidate.entityName === 'string' ? candidate.entityName : null,
      firedAt: typeof candidate.firedAt === 'string' ? candidate.firedAt : '',
    });
  }
  return result.slice(0, 200);
}

/**
 * Persists progress preferences, disruptions, feedback, applied reschedules
 * and proactive check-in history under the app-state store (`progress_state`).
 * The analytics themselves are rebuilt deterministically from goals, plan and
 * focus records; only user decisions and the check-in log live here.
 */
@Injectable({ providedIn: 'root' })
export class ProgressService {
  private readonly db = inject(DbService);
  private loaded = false;

  readonly preferences = signal<ProgressPreferences>(defaultPreferences());
  readonly disruptions = signal<Disruption[]>([]);
  readonly feedback = signal<ProgressFeedback[]>([]);
  readonly appliedReschedules = signal<AppliedReschedule[]>([]);
  readonly sentTriggerKeys = signal<ReadonlySet<string>>(new Set());
  readonly checkInLog = signal<ProgressCheckInLogEntry[]>([]);

  async load(force = false): Promise<void> {
    if (this.loaded && !force) return;
    const stored = await this.db.getAppState<Partial<StoredProgressState> | null>(
      PROGRESS_STATE_KEY,
      null,
    );
    this.hydrate(stored);
    this.loaded = true;
  }

  /** Mutations always read the stored state first, so a change is never based on defaults. */
  private async ensureLoaded(): Promise<void> {
    if (!this.loaded) await this.load();
  }

  async updatePreferences(patch: Partial<ProgressPreferences>): Promise<ProgressPreferences> {
    await this.ensureLoaded();
    const next = sanitizeProgressPreferences({ ...this.preferences(), ...patch });
    this.preferences.set(next);
    await this.persist();
    return next;
  }

  async addDisruption(draft: DisruptionDraft): Promise<Disruption | null> {
    await this.ensureLoaded();
    if (!draft || !isValidDayKey(draft.startDate) || !isValidDayKey(draft.endDate)) return null;
    const kind = normalizeKind(draft.kind);
    let startDate = draft.startDate;
    let endDate = draft.endDate;
    if (endDate < startDate) [startDate, endDate] = [endDate, startDate];
    const id =
      typeof draft.id === 'string' && draft.id.trim()
        ? draft.id.trim()
        : `disruption:${crypto.randomUUID()}`;
    const record: Disruption = {
      id,
      kind,
      label:
        typeof draft.label === 'string' && draft.label.trim()
          ? draft.label.trim().slice(0, 120)
          : kindLabel(kind),
      startDate,
      endDate,
      capacityPercent: normalizeCapacityPercent(draft.capacityPercent),
      notes: typeof draft.notes === 'string' ? draft.notes.trim().slice(0, 500) : '',
      createdAt: draft.createdAt ?? new Date().toISOString(),
    };
    const next = [record, ...this.disruptions().filter((entry) => entry.id !== record.id)].toSorted(
      (a, b) => b.startDate.localeCompare(a.startDate) || a.id.localeCompare(b.id),
    );
    this.disruptions.set(next);
    await this.persist();
    return record;
  }

  async removeDisruption(id: string): Promise<void> {
    await this.ensureLoaded();
    const next = this.disruptions().filter((entry) => entry.id !== id);
    if (next.length === this.disruptions().length) return;
    this.disruptions.set(next);
    await this.persist();
  }

  async addFeedback(draft: FeedbackDraft): Promise<ProgressFeedback | null> {
    await this.ensureLoaded();
    const message = typeof draft?.message === 'string' ? draft.message.trim().slice(0, 2000) : '';
    if (!message) return null;
    const record: ProgressFeedback = {
      id:
        typeof draft.id === 'string' && draft.id.trim()
          ? draft.id.trim()
          : `feedback:${crypto.randomUUID()}`,
      createdAt: draft.createdAt ?? new Date().toISOString(),
      kind: FEEDBACK_KIND_VALUES.has(draft.kind) ? draft.kind : 'note',
      target: FEEDBACK_TARGET_VALUES.has(draft.target) ? draft.target : 'routine',
      rating: clampNumber(draft.rating, 1, 5, 3),
      message,
    };
    this.feedback.set([record, ...this.feedback().filter((entry) => entry.id !== record.id)]);
    await this.persist();
    return record;
  }

  async removeFeedback(id: string): Promise<void> {
    await this.ensureLoaded();
    const next = this.feedback().filter((entry) => entry.id !== id);
    if (next.length === this.feedback().length) return;
    this.feedback.set(next);
    await this.persist();
  }

  async recordAppliedReschedule(
    input: Omit<AppliedReschedule, 'id' | 'appliedAt'> &
      Partial<Pick<AppliedReschedule, 'id' | 'appliedAt'>>,
  ): Promise<AppliedReschedule> {
    await this.ensureLoaded();
    const record: AppliedReschedule = {
      id: input.id ?? `applied:${crypto.randomUUID()}`,
      appliedAt: input.appliedAt ?? new Date().toISOString(),
      disruptionIds: [...(input.disruptionIds ?? [])],
      goalAdjustments: (input.goalAdjustments ?? []).map((entry) => ({ ...entry })),
      taskAdjustments: (input.taskAdjustments ?? []).map((entry) => ({ ...entry })),
      summary: input.summary ?? 'Schedule adapted',
    };
    this.appliedReschedules.set([record, ...this.appliedReschedules()]);
    await this.persist();
    return record;
  }

  /** Records a proactive trigger as fired so it is not repeated, and logs it. */
  async recordTriggerFired(
    trigger: ProgressTrigger,
    firedAt: string = new Date().toISOString(),
  ): Promise<ProgressCheckInLogEntry> {
    await this.ensureLoaded();
    const entry: ProgressCheckInLogEntry = {
      id: `log:${trigger.key}:${firedAt}`,
      triggerKey: trigger.key,
      kind: trigger.kind,
      title: trigger.title,
      body: trigger.body,
      entityId: trigger.entityId,
      entityName: trigger.entityName,
      firedAt,
    };
    const keys = new Set(this.sentTriggerKeys());
    keys.add(trigger.key);
    const limited = [...keys].toSorted().slice(-300);
    this.sentTriggerKeys.set(new Set(limited));
    this.checkInLog.set(
      [entry, ...this.checkInLog().filter((existing) => existing.id !== entry.id)].slice(0, 200),
    );
    await this.persist();
    return entry;
  }

  isTriggerSent(key: string): boolean {
    return this.sentTriggerKeys().has(key);
  }

  async clearTriggerHistory(): Promise<void> {
    await this.ensureLoaded();
    this.sentTriggerKeys.set(new Set());
    this.checkInLog.set([]);
    await this.persist();
  }

  private hydrate(stored: Partial<StoredProgressState> | null | undefined): void {
    const safe = stored && typeof stored === 'object' ? stored : {};
    this.preferences.set(sanitizeProgressPreferences(safe.preferences));
    this.disruptions.set(sanitizeDisruptions(safe.disruptions));
    this.feedback.set(sanitizeFeedback(safe.feedback));
    this.appliedReschedules.set(sanitizeApplied(safe.appliedReschedules));
    const keys = Array.isArray(safe.sentTriggerKeys)
      ? [
          ...new Set(
            safe.sentTriggerKeys.filter(
              (key): key is string => typeof key === 'string' && key.length > 0,
            ),
          ),
        ].toSorted()
      : [];
    this.sentTriggerKeys.set(new Set(keys));
    this.checkInLog.set(sanitizeCheckInLog(safe.checkInLog));
  }

  private async persist(): Promise<void> {
    const payload: StoredProgressState = {
      preferences: { ...this.preferences(), tipCategories: [...this.preferences().tipCategories] },
      disruptions: this.disruptions().map((entry) => ({ ...entry })),
      feedback: this.feedback().map((entry) => ({ ...entry })),
      appliedReschedules: this.appliedReschedules().map((entry) => ({
        ...entry,
        disruptionIds: [...entry.disruptionIds],
        goalAdjustments: entry.goalAdjustments.map((item) => ({ ...item })),
        taskAdjustments: entry.taskAdjustments.map((item) => ({ ...item })),
      })),
      sentTriggerKeys: [...this.sentTriggerKeys()].toSorted(),
      checkInLog: this.checkInLog().map((entry) => ({ ...entry })),
    };
    await this.db.setAppState(PROGRESS_STATE_KEY, payload);
  }
}

export { defaultState as defaultProgressState };
