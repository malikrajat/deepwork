import {
  Component,
  signal,
  inject,
  computed,
  ChangeDetectionStrategy,
  DestroyRef,
  OnInit,
} from '@angular/core';
import { Router, RouterOutlet, NavigationEnd } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { SidebarComponent } from './shared/components/sidebar/sidebar.component';
import { ToastComponent } from './shared/components/toast/toast.component';
import { DatabaseErrorComponent } from './shared/components/database-error/database-error.component';
import { InstallBannerComponent } from './shared/components/install-banner/install-banner.component';
import { WelcomePrefsDialogComponent } from './shared/components/welcome-prefs-dialog/welcome-prefs-dialog.component';
import { LaunchPromptDialogComponent } from './shared/components/launch-prompt-dialog/launch-prompt-dialog.component';
import { AttentionBannerComponent } from './shared/components/attention-banner/attention-banner.component';
import { MiniWidgetComponent } from './shared/components/mini-widget/mini-widget.component';
import { QuickAddComponent } from './shared/components/quick-add/quick-add.component';
import { TaskEditorPanelComponent } from './shared/components/task-editor-panel/task-editor-panel.component';
import { UpdatePromptComponent } from './shared/components/update-prompt/update-prompt.component';
import { WaterNudgeComponent } from './shared/components/water-nudge/water-nudge.component';
import { MovementNudgeComponent } from './shared/components/movement-nudge/movement-nudge.component';
import { ReminderCardComponent } from './shared/components/reminder-card/reminder-card.component';
import { VisitorStatsDialogComponent } from './shared/components/visitor-stats-dialog/visitor-stats-dialog.component';
import { QuietDialogComponent } from './shared/components/quiet-dialog/quiet-dialog.component';
import { ConfirmDialogComponent } from './shared/components/confirm-dialog/confirm-dialog.component';
import { InstallDialogComponent } from './shared/components/install-dialog/install-dialog.component';
import { CommandPaletteComponent } from './shared/components/command-palette/command-palette.component';
import { VoiceOverlayComponent } from './shared/components/voice-overlay/voice-overlay.component';
import { CommandPaletteService } from './core/services/command-palette.service';
import { VoiceService } from './core/services/voice.service';
import { SpeechService } from './core/services/speech.service';
import { TimerService } from './core/services/timer.service';
import { UiService } from './core/services/ui.service';
import { InstallService } from './core/services/install.service';
import { SettingsService } from './core/services/settings.service';
import { DbService } from './core/services/db.service';
import { UpdatePromptService } from './core/services/update-prompt.service';
import { NotificationService } from './core/services/notification.service';
import { LogService } from './core/services/log.service';
import { VisitorCounterService } from './core/services/visitor-counter.service';
import { QuietService } from './core/services/quiet.service';
import { I18nService } from './core/services/i18n.service';
import { VoiceFieldOverlayService } from './core/services/voice-field-overlay.service';

const PAGE_ROUTES = [
  '',
  'today',
  'matrix',
  'calendar',
  'tasks',
  'analytics',
  'time',
  'habits',
  'journal',
  'settings',
  'about',
  // Reminders, Goals, Breakdown, Progress and Voice have no digit: the number
  // keys keep the destinations they have always had, and a new page does not
  // get to move them.
  'reminders',
  'goals',
  'breakdown',
  'progress',
  'voice',
];

/**
 * The width below which the sidebar stops being a column and becomes a drawer.
 *
 * It is written here as well as in `styles.css` and `app.css` because a custom
 * property cannot be read from a media query condition, and JavaScript has to
 * agree with the CSS about when the shell has changed shape: it decides whether
 * the sidebar may render collapsed, whether the drawer is allowed to be open,
 * and whether the navigation behind it is inert.
 *
 * 900px is where a 240px sidebar stops being a side panel and starts being a
 * quarter of the window. The desktop app can be dragged down to its 800x600
 * minimum and does enter this layout there, which is intended: at that size the
 * user needs the width more than they need a permanently visible menu.
 */
const COMPACT_LAYOUT_QUERY = '(max-width: 900px)';

@Component({
  selector: 'app-root',
  imports: [
    RouterOutlet,
    SidebarComponent,
    ToastComponent,
    DatabaseErrorComponent,
    InstallBannerComponent,
    WelcomePrefsDialogComponent,
    LaunchPromptDialogComponent,
    AttentionBannerComponent,
    MiniWidgetComponent,
    QuickAddComponent,
    TaskEditorPanelComponent,
    UpdatePromptComponent,
    WaterNudgeComponent,
    MovementNudgeComponent,
    ReminderCardComponent,
    VisitorStatsDialogComponent,
    QuietDialogComponent,
    ConfirmDialogComponent,
    InstallDialogComponent,
    CommandPaletteComponent,
    VoiceOverlayComponent,
  ],
  templateUrl: './app.html',
  styleUrl: './app.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:keydown)': 'handleKeyboard($event)',
  },
})
export class App implements OnInit {
  private readonly router = inject(Router);
  private readonly timer = inject(TimerService);
  private readonly settingsService = inject(SettingsService);
  /**
   * Read by the shell's template as well as by this class: the error card is
   * rendered *instead of* the app when the database could not be opened, which is
   * a decision the template makes.
   */
  readonly db = inject(DbService);
  private readonly updatePrompt = inject(UpdatePromptService);
  private readonly notifications = inject(NotificationService);
  private readonly visitors = inject(VisitorCounterService);
  private readonly log = inject(LogService);
  ui = inject(UiService);
  /** Reactive locale state: templates call `i18n.t(...)` for every label. */
  readonly i18n = inject(I18nService);
  /**
   * Read by the template: the top bar's quiet button shows the state as a dot,
   * and the dialog it opens is the same component the sidebar and Settings use.
   */
  readonly quiet = inject(QuietService);
  /**
   * The shell's quick-jump, opened with Ctrl/Cmd+K from every page except the
   * dashboard, which has a richer palette of its own on the same shortcut.
   */
  private readonly palette = inject(CommandPaletteService);
  private readonly install = inject(InstallService);
  private readonly destroyRef = inject(DestroyRef);
  /** Shared offline voice state: the overlay reads it and Escape dismisses it. */
  private readonly voice = inject(VoiceService);
  /** The dictation session toggled by the global Ctrl/Cmd+Shift+V shortcut. */
  private readonly speech = inject(SpeechService);
  /** Adds the voice-typing microphone to every editable text field. */
  private readonly voiceFields = inject(VoiceFieldOverlayService);

  /**
   * True while the window is too narrow for the sidebar to sit beside the
   * content — see `COMPACT_LAYOUT_QUERY`.
   *
   * Kept as state rather than asked of the CSS alone because two decisions
   * cannot be expressed in a stylesheet: the sidebar's collapsed input has to be
   * ignored here (an icon rail inside a drawer is unusable), and the navigation
   * has to be taken out of the tab order and the accessibility tree while the
   * drawer is shut.
   */
  readonly isCompactLayout = signal(false);

  /** True while the mobile navigation drawer is open. */
  readonly mobileNavOpen = signal(false);

  /**
   * True while the navigation is present but not reachable.
   *
   * Below the breakpoint the drawer is a panel that has slid off the left edge
   * — technically still rendered, still focusable and still read out by a
   * screen reader. `inert` is what makes "off screen" mean "not there", and it
   * is only ever set in the compact layout: on the desktop the sidebar is the
   * primary navigation and must stay reachable.
   */
  readonly drawerIsInert = computed(() => this.isCompactLayout() && !this.mobileNavOpen());

  /**
   * True while the install banner is showing, so the shell can leave it room.
   *
   * The banner is not rendered at all while the window is the mini widget, so
   * neither is the gap.
   */
  readonly installBannerOpen = computed(
    () => !this.ui.isNativeWidget() && this.install.isVisible(),
  );

  sidebarCollapsed = signal(false);

  ngOnInit(): void {
    this.voiceFields.start();
    this.db.init().then(async () => {
      await this.settingsService.loadSettings();
      // The pages of the database itself, once it is open — the desktop-side
      // guard reads only its header (see `src-tauri/src/db_guard.rs`), so this is
      // where SQLite is asked to check its own work. A verdict that is not "ok"
      // goes to the log the user can hand over: the app is already running by
      // then, so the useful thing left to do is put it on the record.
      const damage = await this.db.verify();
      if (damage) this.log.warn('system', damage);
    });
    this.watchLayoutWidth();
    this.closeDrawerOnNavigate();
    // Counted from here rather than from a page, because a visit is a visit
    // wherever it lands; the service decides whether this build should count
    // anything at all (the desktop app does not) and whether the user asked not
    // to be. Not awaited: nothing on screen depends on it.
    this.visitors.start();
    // Asked for once, at the app's own startup rather than on one page's: a
    // finished session has to be able to reach the desktop from wherever the
    // user happens to be, and that includes the pages that never asked.
    // The install suggestion waits for this to settle: it is posted through the
    // same notification permission, and offering it before the answer is known
    // would either fail silently or be recorded as delivered when it was not.
    void this.notifications.init().then(() => {
      this.install.startSystemPrompt();
      // The installed web app asks once how to start at login — the one thing a
      // browser will not let it set for itself.
      this.install.maybeExplainStartup();
    });
    // Asks GitHub whether a newer release exists, once per check interval, and
    // tells the user if there is something to install. Not awaited: a slow
    // network must never hold up the window.
    void this.updatePrompt.start();
  }

  toggleSidebar() {
    this.sidebarCollapsed.update((v) => !v);
  }

  /** The mobile top bar's menu button. */
  toggleMobileNav() {
    this.mobileNavOpen.update((v) => !v);
  }

  closeMobileNav() {
    this.mobileNavOpen.set(false);
  }

  /**
   * Follows the window across the breakpoint, in both directions.
   *
   * Growing past it closes the drawer rather than leaving it open: in the wide
   * layout the sidebar is a column beside the content, so an open drawer would
   * be a panel sitting over the page with a backdrop and nothing obviously
   * wrong — a state the user never asked for and could only leave by closing a
   * menu they can see is already open.
   */
  private watchLayoutWidth(): void {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(COMPACT_LAYOUT_QUERY);
    const apply = (compact: boolean) => {
      this.isCompactLayout.set(compact);
      if (!compact) this.mobileNavOpen.set(false);
    };
    apply(query.matches);
    const onChange = (event: MediaQueryListEvent) => apply(event.matches);
    query.addEventListener('change', onChange);
    // The listener outlives nothing, but a subscription that is never removed
    // is the kind of thing that becomes a leak the day this component is not
    // the root any more.
    this.destroyRef.onDestroy(() => query.removeEventListener('change', onChange));
  }

  /**
   * Closes the drawer when the route changes underneath it.
   *
   * Tapping a nav link closes it directly (see the sidebar's `closeMobile`
   * output) because navigating to the page already open raises no navigation
   * event at all. This covers the other ways the page can change while the
   * drawer is up — the browser's own back and forward buttons, and any link
   * inside a page — so the drawer can never be left open over a page the user
   * did not choose from it.
   */
  private closeDrawerOnNavigate(): void {
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => this.mobileNavOpen.set(false));
  }

  handleKeyboard(event: KeyboardEvent) {
    // Another surface (the dashboard's command palette, a page's own shortcut)
    // has already answered this key: it does not also mean "start the timer".
    if (event.defaultPrevented) return;
    if (this.handleEscape(event)) return;
    if (this.handleCommandPalette(event)) return;
    if (this.handleVoiceShortcut(event)) return;
    if (this.handleQuietToggle(event)) return;
    if (this.handleFocusToggle(event)) return;
    if (this.handlePageNavigation(event)) return;
    this.handleSpaceTimer(event);
  }

  private handleEscape(event: KeyboardEvent): boolean {
    if (event.key !== 'Escape') return false;
    // Quick jump is a modal over the page, so it is the first thing Escape
    // should dismiss even if focus has wandered off its input.
    if (this.palette.open()) {
      event.preventDefault();
      this.palette.hide();
      return true;
    }
    // The quiet panel is the topmost layer — it is a modal over whatever page is
    // open — so Escape closes it before it reaches the drawer or Focus Mode
    // underneath. Without this, dismissing the panel would also leave a focus
    // session behind it.
    if (this.quiet.panelOpen()) {
      event.preventDefault();
      this.quiet.close();
      return true;
    }
    // The floating dictation overlay is one Escape away from being out of the
    // way: a live session stops first, then the overlay closes.
    if (this.voice.overlayVisible()) {
      event.preventDefault();
      if (this.speech.listening() || this.speech.starting()) this.speech.stop();
      this.voice.dismissOverlay();
      return true;
    }
    // The drawer is the topmost layer, so it is what Escape closes first —
    // otherwise dismissing it would also leave Focus Mode behind it.
    if (this.mobileNavOpen()) {
      event.preventDefault();
      this.mobileNavOpen.set(false);
      return true;
    }
    // The widget is reachable from every page — the system minimise button does
    // not care which route is open — so it has to answer to Esc from here.
    if (this.ui.isMiniMode()) {
      event.preventDefault();
      void this.ui.exitMiniMode();
      return true;
    }
    if (this.ui.focusMode()) {
      event.preventDefault();
      this.ui.exitFocusMode();
      return true;
    }
    return false;
  }

  /**
   * Ctrl/Cmd+K, everywhere but the dashboard.
   *
   * The dashboard already owns this shortcut for its own palette, which knows
   * about the timer and shortcuts; on every other page the shell's jump list is
   * the equivalent. Escape is handled above, so a palette opened here can always
   * be dismissed by the same key.
   */
  private handleCommandPalette(event: KeyboardEvent): boolean {
    if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.key.toLowerCase() !== 'k') {
      return false;
    }
    const path = this.router.url.split(/[?#]/)[0];
    if (path === '/' || path === '/dashboard') return false;
    event.preventDefault();
    this.palette.toggle();
    return true;
  }

  /**
   * Ctrl/Cmd+Shift+V: start or stop hands-free offline dictation from any page.
   *
   * The overlay shows what was heard and runs the same local pipeline as every
   * field microphone: hands-free task/goal phrases create records directly,
   * punctuation words become marks, and translation stays on-device.
   */
  private handleVoiceShortcut(event: KeyboardEvent): boolean {
    if (
      (event.ctrlKey || event.metaKey) &&
      event.shiftKey &&
      !event.altKey &&
      event.key.toLowerCase() === 'v'
    ) {
      event.preventDefault();
      if (
        this.speech.owner() === 'global-voice' &&
        (this.speech.listening() || this.speech.starting())
      ) {
        this.speech.stop();
      } else {
        void this.speech.toggle('global-voice');
      }
      return true;
    }
    return false;
  }

  private handleFocusToggle(event: KeyboardEvent): boolean {
    if (event.ctrlKey && event.shiftKey && event.key === 'F') {
      event.preventDefault();
      this.ui.toggleFocusMode();
      return true;
    }
    return false;
  }

  /**
   * The keyboard's way into the quiet panel.
   *
   * Pause, mute and focus are one shortcut away on every platform, including the
   * ones with no tray and no menu bar to find them in. `Q` for quiet, and
   * deliberately not a browser-reserved combination: Ctrl+Shift+Q is not used by
   * Chrome, Edge, Firefox or Safari.
   */
  private handleQuietToggle(event: KeyboardEvent): boolean {
    if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'q') {
      event.preventDefault();
      this.quiet.togglePanel();
      return true;
    }
    return false;
  }

  private handlePageNavigation(event: KeyboardEvent): boolean {
    if (event.ctrlKey && !event.shiftKey && !event.altKey) {
      const num = Number.parseInt(event.key);
      if (num >= 1 && num <= PAGE_ROUTES.length) {
        event.preventDefault();
        this.router.navigate(['/' + PAGE_ROUTES[num - 1]]);
        return true;
      }
    }
    return false;
  }

  private handleSpaceTimer(event: KeyboardEvent): void {
    if (event.code !== 'Space' || this.isInputFocused(event)) return;
    const url = this.router.url;
    if (url === '/' || url === '/dashboard' || url === '') {
      event.preventDefault();
      if (this.timer.isRunning()) {
        this.timer.pause();
      } else {
        this.timer.start();
      }
    }
  }

  /**
   * True while the key belongs to the control the user is standing on.
   *
   * Space is both the timer shortcut and the way a keyboard activates a button,
   * a link, a switch or a checkbox. Letting the timer take it from a focused
   * button made Space press two things at once — the button and the clock — so
   * every interactive element is treated as owning its own keys here.
   */
  private isInputFocused(event: KeyboardEvent): boolean {
    const target = event.target;
    if (!(target instanceof Element)) return false;
    return (
      target.closest(
        'button, a, input, textarea, select, [role="button"], [role="switch"], [role="checkbox"], [role="radio"], [role="tab"], [role="menuitem"], [contenteditable="true"]',
      ) !== null
    );
  }
}
