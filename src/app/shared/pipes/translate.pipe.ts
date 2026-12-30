import { Pipe, PipeTransform, inject } from '@angular/core';
import { I18nService } from '../../core/services/i18n.service';
import type { IcuParams } from '../../core/utils/icu.util';

/**
 * Template helper for key-based translation:
 *
 *   {{ 'nav.items.settings' | t }}
 *   {{ 'common.minutes' | t: { count: minutes } }}
 *   {{ 'missing.key' | t: {}: 'Fallback text' }}
 *
 * The pipe is impure on purpose: the active locale is a signal read inside
 * `I18nService.t()`, so any template using the pipe re-evaluates as soon as the
 * language changes without a page reload.
 */
@Pipe({ name: 't', pure: false })
export class TranslatePipe implements PipeTransform {
  private readonly i18n = inject(I18nService);

  transform(key: string, paramsOrFallback?: IcuParams | string | null, fallback?: string): string {
    return this.i18n.t(key, paramsOrFallback, fallback);
  }
}
