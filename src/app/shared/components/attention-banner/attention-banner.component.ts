import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { AttentionService } from '../../../core/services/attention.service';

/**
 * The one line that explains why nothing has interrupted the user.
 *
 * Two situations produce silence, and both are confusing without a sentence:
 * the user pressed **Pause** an hour ago and forgot, or their machine is in a
 * focus mode they left on. In the first case the app would otherwise look broken
 * and in the second it would look like it had stopped caring, so the banner says
 * which one it is, what is held, and — for a pause — offers the way out.
 *
 * It sits at the bottom-left, opposite the card, because it is an explanation
 * rather than an interruption and must never cover the message it explains.
 */
@Component({
  selector: 'app-attention-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './attention-banner.component.html',
  styleUrl: './attention-banner.component.css',
})
export class AttentionBannerComponent {
  protected readonly attention = inject(AttentionService);

  /**
   * What the banner says, or null when there is nothing to explain.
   *
   * Priority is deliberate: a pause is something the user did and can undo, so it
   * is what they most need to be reminded of; the desktop's quiet state is next;
   * and held reminders are the tail of either.
   */
  protected readonly notice = computed(() => {
    const attention = this.attention;

    if (attention.paused()) {
      const until = attention.pauseLabel();
      return {
        key: `paused:${until}`,
        text:
          until === 'until you resume'
            ? 'Reminders are paused until you resume. The timer is waiting too.'
            : `Reminders are paused until ${until}. Nothing will interrupt you.`,
        action: 'resume' as 'resume' | null,
      };
    }

    if (attention.quietNow()) {
      return {
        key: `quiet:${attention.quiet()}`,
        text: 'Focus mode is on: suggestion cards are held. Timer alerts still arrive, and Windows decides what to do with desktop notifications.',
        action: null as 'resume' | null,
      };
    }

    const held = attention.heldNudges();
    if (held > 0) {
      return {
        key: `held:${held}`,
        text: `${held} reminder${held === 1 ? '' : 's'} came round while reminders were paused. They will arrive again on the next one.`,
        action: null as 'resume' | null,
      };
    }

    return null;
  });

  /** A dismissal lasts until the banner has something different to say. */
  private readonly dismissedFor = signal<string | null>(null);

  protected readonly shown = computed(() => {
    const notice = this.notice();
    return notice !== null && this.dismissedFor() !== notice.key;
  });

  dismiss(): void {
    const notice = this.notice();
    if (!notice) return;
    this.dismissedFor.set(notice.key);
    // Dismissing the held count is the acknowledgement: the reminders it
    // mentions are not coming back as a burst, so keeping the tally would only
    // leave a number nobody can act on.
    if (notice.key.startsWith('held:')) this.attention.releaseHeld();
  }

  resume(): void {
    this.attention.resume();
  }
}
