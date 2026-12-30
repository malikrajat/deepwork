import { Injectable, OnDestroy, inject, effect, signal } from '@angular/core';
import { SettingsService } from './settings.service';
import { ThemePreference } from '../models/settings.model';

export type EffectiveTheme = 'light' | 'dark';

/**
 * Resolves and applies the effective theme (system / light / dark) to the
 * document root. When set to `system`, follows the OS preference live.
 *
 * The resolved theme is also published as a signal. A component that renders
 * something with its own idea of light and dark — the journal's rich text
 * editor, which themes itself from a config object rather than from this
 * document's classes — has to be told which one is in force, and it has to be
 * told again when the user switches.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService implements OnDestroy {
  private readonly settings = inject(SettingsService);

  /** The theme actually in force, after `system` has been resolved. */
  readonly effective = signal<EffectiveTheme>('dark');

  private readonly media: MediaQueryList | null =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

  private readonly handleSchemeChange = (): void => this.apply();

  constructor() {
    this.apply();
    effect(() => this.apply());
    this.media?.addEventListener?.('change', this.handleSchemeChange);
  }

  ngOnDestroy(): void {
    this.media?.removeEventListener?.('change', this.handleSchemeChange);
  }

  apply(): void {
    if (typeof document === 'undefined') return;

    const choice: ThemePreference = this.settings.settings().theme;
    const effective: EffectiveTheme =
      choice === 'light' || choice === 'dark' ? choice : this.media?.matches ? 'dark' : 'light';

    this.effective.set(effective);

    const root = document.documentElement;
    // The palette selectors in styles.css read `data-theme`; keep it in step
    // with the preference (spelled `auto` for the system default).
    root.dataset['theme'] = choice === 'system' ? 'auto' : choice;
    root.classList.toggle('theme-light', effective === 'light');
    root.classList.toggle('theme-dark', effective === 'dark');
    root.style.colorScheme = effective;

    // Native widgets (form controls, scrollbars, the canvas behind the app)
    // paint from `<meta name="color-scheme">`, not from the CSS custom
    // properties below it. Keeping it on the same resolved value as the
    // palette means a date picker or scrollbar never disagrees with the page.
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta instanceof HTMLMetaElement) meta.content = effective;
  }
}
