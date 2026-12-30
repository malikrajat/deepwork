import {
  Component,
  input,
  computed,
  signal,
  OnInit,
  OnDestroy,
  AfterViewInit,
  ElementRef,
  ViewChild,
  inject,
  ChangeDetectionStrategy,
} from '@angular/core';
import { PomodoroSession } from '../../../core/models/session.model';
import { TooltipDirective } from '../../directives/tooltip.directive';
import { TaskService } from '../../../core/services/task.service';
import { TimerService } from '../../../core/services/timer.service';
import {
  HOUR_HEIGHT_PX,
  MIN_LABEL_HEIGHT_PX,
  TOTAL_HOURS,
  TimelineBlock,
  buildActiveBlock,
  buildSessionBlocks,
  timeToPixel,
} from '../../../core/utils/timeline.util';

/** How often the clock the timeline is drawn against is re-read. */
const UPDATE_INTERVAL_MS = 1000;

@Component({
  selector: 'app-timeline-bar',
  imports: [TooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './timeline-bar.component.html',
  styleUrl: './timeline-bar.component.css',
})
export class TimelineBarComponent implements OnInit, OnDestroy, AfterViewInit {
  // Inputs from parent
  sessions = input<PomodoroSession[]>([]);
  activeRunning = input<boolean>(false);
  activeType = input<string>('work');
  activeStartedAt = input<string | null>(null);
  activeElapsedSec = input<number>(0);

  @ViewChild('timelineScroll') private readonly scrollEl!: ElementRef<HTMLElement>;

  private readonly taskService = inject(TaskService);
  private readonly timerService = inject(TimerService);
  private tickTimer: ReturnType<typeof setInterval> | null = null;

  // Constants
  readonly hourHeight = HOUR_HEIGHT_PX;
  readonly canvasHeight = TOTAL_HOURS * HOUR_HEIGHT_PX;
  readonly hours = Array.from({ length: TOTAL_HOURS }, (_, i) => i);
  readonly minLabelHeightPx = MIN_LABEL_HEIGHT_PX;

  // Reactive clock signals (updated every second)
  readonly tick = signal(Date.now());
  readonly currentHour = computed(() => new Date(this.tick()).getHours());
  readonly nowOffsetPx = computed(() => timeToPixel(new Date(this.tick())));

  /** The day's finished sessions, as blocks. */
  readonly sessionBlocks = computed((): TimelineBlock[] => {
    // Read the clock so the blocks are recomputed as the day moves on.
    this.tick();
    return buildSessionBlocks(this.sessions(), this.taskService.tasks());
  });

  /**
   * The session running right now. It grows every second as the timer ticks,
   * and is drawn inside the span it was booked for.
   */
  readonly activeBlock = computed((): TimelineBlock | null => {
    if (!this.activeRunning()) return null;

    return buildActiveBlock(
      {
        type: this.activeType(),
        startedAt: this.activeStartedAt(),
        elapsedSec: this.activeElapsedSec(),
        plannedSec: this.timerService.totalDuration(),
        taskId: this.timerService.currentTaskId(),
      },
      this.taskService.tasks(),
      new Date(this.tick()),
    );
  });

  ngOnInit(): void {
    this.tickTimer = setInterval(() => {
      this.tick.set(Date.now());
    }, UPDATE_INTERVAL_MS);
  }

  ngAfterViewInit(): void {
    this.scrollToCurrentTime();
  }

  ngOnDestroy(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  formatHourLabel(hour: number): string {
    const h = hour % 12 || 12;
    const suffix = hour < 12 ? 'a' : 'p';
    return `${h}${suffix}`;
  }

  /** Scroll the timeline so the current time is visible in the upper third */
  private scrollToCurrentTime(): void {
    const el = this.scrollEl?.nativeElement;
    if (!el) return;
    const offset = this.nowOffsetPx();
    const viewH = el.clientHeight;
    el.scrollTop = Math.max(0, offset - viewH / 3);
  }
}
