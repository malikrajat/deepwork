import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  effect,
  inject,
  viewChild,
} from '@angular/core';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';

/**
 * The app's own confirmation card, replacing the browser's native `confirm`.
 *
 * It is mounted once in the shell rather than by each page, because the question
 * can be asked from anywhere and a page that navigated away mid-question must
 * not take the dialog with it. The card matches the rest of DeepWork's dialogs:
 * the floating surface, the violet accent, the same two answers, and Escape and
 * a click beside the card both mean **no**.
 *
 * The safe answer is focused when it opens. A confirmation asks whether work in
 * progress should be interrupted; making **keep going** the default is what
 * stops a stray Enter from ending a session.
 */
@Component({
  selector: 'app-confirm-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'answer(false)',
  },
  templateUrl: './confirm-dialog.component.html',
  styleUrl: './confirm-dialog.component.css',
})
export class ConfirmDialogComponent {
  protected readonly dialog = inject(ConfirmDialogService);

  /** The **no** answer: the one Enter lands on when the question opens. */
  private readonly cancelButton = viewChild<ElementRef<HTMLButtonElement>>('cancelButton');

  constructor() {
    effect(() => {
      if (!this.dialog.request()) return;
      this.cancelButton()?.nativeElement.focus();
    });
  }

  onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.answer(false);
  }

  answer(confirmed: boolean): void {
    this.dialog.answer(confirmed);
  }
}
