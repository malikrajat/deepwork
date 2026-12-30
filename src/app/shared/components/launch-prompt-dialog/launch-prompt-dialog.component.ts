import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { LaunchPromptService } from '../../../core/services/launch-prompt.service';
import { LAUNCH_DIALOG_COPY } from '../../../core/constants/nudge.constants';

/**
 * The first-run question: would you like DeepWork to start with the computer?
 *
 * A full dialog, once, and only ever on an install where the answer is not
 * already yes. It is deliberately not a toast: this is the one moment the app can
 * explain what starting with the computer is *for* before asking for it, and a
 * card in the corner would be read as an advertisement rather than as a setting.
 *
 * The wording follows the rule the rest of the reminders follow: one line of
 * benefit, then the switch. Everything longer than that lives in the footnote or
 * in Settings, where someone has chosen to read it.
 */
@Component({
  selector: 'app-launch-prompt-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'decline()',
  },
  templateUrl: './launch-prompt-dialog.component.html',
  styleUrl: './launch-prompt-dialog.component.css',
})
export class LaunchPromptDialogComponent {
  protected readonly launch = inject(LaunchPromptService);
  protected readonly copy = LAUNCH_DIALOG_COPY;

  /** True while the answer is being written to the OS. */
  protected readonly busy = signal(false);

  async accept(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.launch.acceptStartWithSystem();
    } finally {
      this.busy.set(false);
    }
  }

  onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) void this.decline();
  }

  async decline(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.launch.decline();
    } finally {
      this.busy.set(false);
    }
  }

  async neverRemind(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.launch.neverRemind();
    } finally {
      this.busy.set(false);
    }
  }
}
