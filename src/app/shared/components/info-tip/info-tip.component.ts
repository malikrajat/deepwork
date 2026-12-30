import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  signal,
} from '@angular/core';

/**
 * A small "i" button that explains a feature in plain language.
 *
 * Built for the desktop preferences, where the concepts are genuinely unclear to
 * most people: what "always on top" does, what a startup entry means, and what
 * happens when the app turns into a mini widget.
 *
 * Accessible by mouse and keyboard: the trigger is a real button with
 * `aria-expanded`, the popover is labelled, and it closes on Escape or on a click
 * anywhere outside.
 */
@Component({
  selector: 'app-info-tip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown.escape)': 'close()',
  },
  templateUrl: './info-tip.component.html',
  styleUrl: './info-tip.component.css',
})
export class InfoTipComponent {
  /** Short title of the concept being explained. */
  readonly heading = input.required<string>();
  /** One or two sentences of plain-language explanation. */
  readonly body = input.required<string>();
  /** Optional actionable follow-up line. */
  readonly hint = input<string>('');

  readonly open = signal(false);

  private readonly host = inject(ElementRef<HTMLElement>);

  toggle(): void {
    this.open.update((value) => !value);
  }

  close(): void {
    if (this.open()) this.open.set(false);
  }

  onDocumentClick(event: MouseEvent): void {
    if (!this.open()) return;
    const target = event.target as Node | null;
    if (target && !this.host.nativeElement.contains(target)) {
      this.close();
    }
  }
}
