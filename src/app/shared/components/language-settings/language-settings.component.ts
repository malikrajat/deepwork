import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { I18nService } from '../../../core/services/i18n.service';
import type { LocalePreference, SupportedLocale } from '../../../core/models/i18n.model';
import { TranslatePipe } from '../../pipes/translate.pipe';

/**
 * Language & region settings card.
 *
 * - Reactive dropdown bound to the `I18nService` signal store; changing it
 *   re-renders every `t()` consumer immediately without a reload.
 * - `System default` follows the OS locale detected at startup (mapped to the
 *   closest bundled pack with en-US fallback); explicit choices are persisted
 *   locally and restored on future launches.
 * - Includes the missing-language prompt that sends the user to the Contact Us
 *   form with a guaranteed two-day turnaround for new language requests.
 * - Shows a live Intl formatting preview (date, time, number, percentage,
 *   calendar week) for the active locale.
 * - Flex/grid layout wraps and grows for 20–35 % longer German/French strings.
 */
@Component({
  selector: 'app-language-settings',
  imports: [RouterLink, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './language-settings.component.html',
  styleUrl: './language-settings.component.css',
})
export class LanguageSettingsComponent {
  readonly i18n = inject(I18nService);
  private readonly router = inject(Router);

  /** Live Intl formatting preview for the active locale. */
  readonly preview = computed(() => {
    // Read the locale signal so the preview recomputes on every switch.
    const locale = this.i18n.locale();
    const sample = new Date(2026, 11, 17, 14, 5, 0);
    return {
      locale,
      date: this.i18n.formatDate(sample),
      time: this.i18n.formatTime(sample),
      number: this.i18n.formatNumber(1234.5),
      percent: this.i18n.formatPercent(0.42),
      week: this.i18n.formatCalendarWeek(sample),
    };
  });

  async onLanguageChange(event: Event): Promise<void> {
    const select = event.target as HTMLSelectElement | null;
    const value = select?.value ?? '';
    if (value === '__request__') {
      // Restore the select to the real preference before leaving for Contact.
      if (select) select.value = this.i18n.preference();
      await this.requestNewLanguage();
      return;
    }
    const preference: LocalePreference = value === 'system' ? 'system' : (value as SupportedLocale);
    await this.i18n.setLocale(preference);
  }

  /** Open the Contact Us form pre-addressed with the missing language request. */
  async requestNewLanguage(): Promise<void> {
    await this.router.navigate(['/contact'], {
      queryParams: { request: 'language', locale: this.i18n.systemLocale() },
    });
  }
}
