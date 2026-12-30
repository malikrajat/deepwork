import { Component, ChangeDetectionStrategy, input } from '@angular/core';
import { FieldState } from '@angular/forms/signals';

/**
 * Reusable form field wrapper that handles:
 * - Label display
 * - Error messages (only shown when touched)
 * - Consistent styling across the app
 * - Accessibility (aria attributes)
 *
 * Usage:
 * <app-form-field label="Email" [fieldState]="myForm.email()">
 *   <input type="email" [formField]="myForm.email" />
 * </app-form-field>
 */
@Component({
  selector: 'app-form-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './form-field-wrapper.component.html',
  styleUrl: './form-field-wrapper.component.css',
})
export class FormFieldWrapperComponent {
  readonly label = input<string>('');
  readonly hint = input<string>('');
  readonly fieldState = input<FieldState<unknown> | null>(null);

  showError(): boolean {
    const state = this.fieldState();
    if (!state) return false;
    return state.touched() && state.errors().length > 0;
  }
}
