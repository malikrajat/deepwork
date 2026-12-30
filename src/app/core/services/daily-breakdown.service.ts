import { Injectable, inject, signal } from '@angular/core';
import { DbService } from './db.service';
import {
  DailySessionRecord,
  DailySessionStatus,
  StoredDailyBreakdownState,
} from '../models/daily-breakdown.model';
import { normalizeDailyStatus } from '../utils/daily-breakdown.util';

export const DAILY_BREAKDOWN_STATE_KEY = 'daily_breakdown';

/**
 * Persists Pomodoro status and estimated-versus-actual tracking per Session ID.
 *
 * The daily rhythm itself is deterministic and rebuilt from tasks, goals and
 * the clock on every render; only the user's status chips and actual minutes
 * have to survive a reload. It uses the same app-state store as the goal plan,
 * so the browser and desktop builds behave identically without a migration.
 */
@Injectable({ providedIn: 'root' })
export class DailyBreakdownService {
  private readonly db = inject(DbService);
  private loaded = false;

  /** Persisted per-session records keyed by Session ID. */
  readonly records = signal<Readonly<Record<string, DailySessionRecord>>>({});

  async load(force = false): Promise<void> {
    if (this.loaded && !force) return;
    const stored = await this.db.getAppState<StoredDailyBreakdownState | null>(
      DAILY_BREAKDOWN_STATE_KEY,
      null,
    );
    this.records.set(this.sanitize(stored));
    this.loaded = true;
  }

  /**
   * Moves a session to a status chip. Completing a session without an explicit
   * actual duration falls back to the estimate so Actual never stays empty.
   */
  async setStatus(
    sessionId: string,
    status: DailySessionStatus,
    options: { actualMinutes?: number; fallbackActualMinutes?: number } = {},
  ): Promise<void> {
    if (!sessionId) return;
    const current = this.records();
    const nextStatus = normalizeDailyStatus(status);
    const existing = current[sessionId];
    const actualInput =
      options.actualMinutes !== undefined
        ? options.actualMinutes
        : nextStatus === 'COMPLETED'
          ? (options.fallbackActualMinutes ?? existing?.actualMinutes ?? 0)
          : (existing?.actualMinutes ?? 0);
    const record: DailySessionRecord = {
      status: nextStatus,
      actualMinutes: this.normalizeActual(actualInput),
    };
    await this.write({ ...current, [sessionId]: record });
  }

  /** Logs actual minutes against a Session ID without changing its status. */
  async setActualMinutes(sessionId: string, actualMinutes: number): Promise<void> {
    if (!sessionId) return;
    const current = this.records();
    const existing = current[sessionId];
    const record: DailySessionRecord = {
      status: existing?.status ?? 'TODO',
      actualMinutes: this.normalizeActual(actualMinutes),
    };
    await this.write({ ...current, [sessionId]: record });
  }

  /** Clears a step back to `[TODO]` with no actual minutes logged. */
  async resetSession(sessionId: string): Promise<void> {
    if (!sessionId) return;
    const next = { ...this.records() };
    delete next[sessionId];
    await this.write(next);
  }

  private normalizeActual(value: number): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(24 * 60, Math.round(value)));
  }

  private sanitize(stored: unknown): Record<string, DailySessionRecord> {
    const result: Record<string, DailySessionRecord> = {};
    if (!stored || typeof stored !== 'object') return result;
    const raw = (stored as Partial<StoredDailyBreakdownState>).sessions;
    if (!raw || typeof raw !== 'object') return result;
    for (const [sessionId, entry] of Object.entries(raw)) {
      if (!sessionId || !entry || typeof entry !== 'object') continue;
      const candidate = entry as Partial<DailySessionRecord>;
      result[sessionId] = {
        status: normalizeDailyStatus(candidate.status, 'TODO'),
        actualMinutes: this.normalizeActual(candidate.actualMinutes as number),
      };
    }
    return result;
  }

  private async write(next: Record<string, DailySessionRecord>): Promise<void> {
    const sorted: Record<string, DailySessionRecord> = {};
    for (const sessionId of Object.keys(next).toSorted()) {
      const record = next[sessionId];
      if (!record) continue;
      sorted[sessionId] = { status: record.status, actualMinutes: record.actualMinutes };
    }
    this.records.set(sorted);
    const payload: StoredDailyBreakdownState = { sessions: sorted };
    await this.db.setAppState(DAILY_BREAKDOWN_STATE_KEY, payload);
  }
}
