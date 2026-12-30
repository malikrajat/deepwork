import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readComponent } from './component-source.helper';

/**
 * The crispness pass, pinned down.
 *
 * Every rule below comes from feedback that parts of the app looked soft: the
 * minimised widget's countdown ring was blurred and sat inside a square box, and
 * small labels were hard to read. Each one is invisible in a code review — a
 * class name, a filter, a font size with a fraction in it — and only shows up on
 * screen as a smudged or boxed pixel, so they are asserted against the sources.
 */
const read = (relative: string): string =>
  readFileSync(resolve(__dirname, '../../', relative), 'utf8');

const WIDGET = 'src/app/shared/components/mini-widget/mini-widget.component.ts';
const CLOCK = 'src/app/shared/components/animated-clock/animated-clock.component.ts';
const UI_SERVICE = 'src/app/core/services/ui.service.ts';

const widget = readComponent(WIDGET);
const clock = readComponent(CLOCK);
const uiService = read(UI_SERVICE);
const styles = read('src/styles.css');
const libRs = read('src-tauri/src/lib.rs');

/** Every TypeScript, template and CSS file under `src/`, so the checks cover all of them. */
function sourceFiles(): string[] {
  const root = resolve(__dirname, '../../src');
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (entry.endsWith('.ts') || entry.endsWith('.html') || entry.endsWith('.css')) {
        files.push(full);
      }
    }
  };
  walk(root);
  return files;
}

describe('Shapes are drawn, not blurred', () => {
  it('draws the widget ring with strokes instead of a Gaussian blur', () => {
    expect(widget).not.toMatch(/<feGaussianBlur/);
    expect(widget).not.toMatch(/filter="url\(#/);
  });

  it('draws the clock arc and needle without blur filters either', () => {
    expect(clock).not.toMatch(/<feGaussianBlur/);
    expect(clock).not.toMatch(/filter="url\(#/);
  });

  it('sizes the widget ring so it is never resampled', () => {
    // A 60px SVG with a 60-unit viewBox is one unit per pixel; drawing it in a
    // 100-unit box and scaling it down makes the browser refilter the circle.
    expect(widget).toContain('const RING_SIZE = 60');
    expect(widget).toContain('const RING_RADIUS = 24');
    expect(widget).toContain('[attr.viewBox]="viewBox"');
  });

  it('keeps the widget text a whole pixel with tabular figures', () => {
    expect(widget).toContain('font-size: 13px');
    expect(widget).toContain('font-variant-numeric: tabular-nums');
  });

  it('gives the floating panel the same size as the widget window', () => {
    // The window is sized in `UiService` and the browser build's floating panel
    // in CSS, and nothing else ties the two together: a widget that grew a
    // control in one and not the other is a clipped button on screen.
    //
    // They are also the same size for a second reason: the card fills its window
    // edge to edge, because a window with room to spare around the card is a
    // window that will paint, outline or shadow that room — which is a larger
    // rectangle around a rounded widget.
    const windowSize = /const WIDGET_SIZE = \{ width: (\d+), height: (\d+) \}/.exec(uiService);
    const panelSize = /\.mini-widget\.floating \{[^}]*width: (\d+)px;[^}]*height: (\d+)px;/s.exec(
      widget,
    );
    const cardInset = /\.mini-widget \{[^}]*inset: (\d+)(?:px)?;/.exec(widget);

    expect(windowSize, 'WIDGET_SIZE not found in ui.service.ts').not.toBeNull();
    expect(panelSize, '.mini-widget.floating size not found in the widget').not.toBeNull();
    expect([panelSize![1], panelSize![2]]).toEqual([windowSize![1], windowSize![2]]);
    // The card has no inset of its own: it is the window.
    expect(cardInset, 'the card inset not found in the widget').not.toBeNull();
    expect(cardInset![1]).toBe('0');
  });
});

describe('No square box around the widget', () => {
  /**
   * Tailwind's `ring` utility is exactly one 1px `currentColor` box-shadow, and
   * Tailwind reads bare class names out of the source — which is how the
   * countdown circle grew a pale square outline the size of its own SVG box.
   */
  const TAILWIND_UTILITIES = new Set([
    'block',
    'inline',
    'inline-block',
    'inline-flex',
    'flex',
    'grid',
    'contents',
    'hidden',
    'table',
    'flow-root',
    'list-item',
    'static',
    'fixed',
    'absolute',
    'relative',
    'sticky',
    'visible',
    'invisible',
    'collapse',
    'isolate',
    'container',
    'border',
    'ring',
    'shadow',
    'blur',
    'filter',
    'transform',
    'transition',
    'resize',
    'truncate',
    'underline',
    'overline',
    'italic',
    'not-italic',
    'uppercase',
    'lowercase',
    'capitalize',
    'grow',
    'shrink',
    'antialiased',
    'subpixel-antialiased',
    'sr-only',
  ]);

  it('never hands an element a class name Tailwind would claim', () => {
    for (const file of sourceFiles()) {
      for (const attribute of read(file).matchAll(/class="([^"]*)"/g)) {
        for (const token of attribute[1].split(/\s+/).filter(Boolean)) {
          expect(
            TAILWIND_UTILITIES.has(token),
            `"${token}" in ${file} collides with a Tailwind utility`,
          ).toBe(false);
        }
      }
    }
  });

  it('switches Tailwind content detection off, so custom names stay custom', () => {
    // Which quote the import wears is Prettier's to decide (`.prettierrc` asks
    // for single); what this pins is the import and `source(none)` on it.
    expect(styles).toMatch(/@import ['"]tailwindcss['"] source\(none\);/);
  });

  it('rounds the widget frame itself, in both builds', () => {
    // The native widget *is* its window, and the window is transparent with the
    // page behind it cleared while the widget is up (see below), so a rounded
    // surface leaves the desktop at the four corners exactly as the browser
    // build's floating panel does. The radius belongs to the surface and to
    // nothing inside it: `overflow: hidden` is what clips the ring, the bell and
    // the four buttons to the rounded frame instead of rounding four separate
    // things, which is the difference between a rounded widget and rounded
    // controls in a square box.
    expect(widget).toMatch(/\.mini-widget\s*{[^}]*box-shadow:[^;]*inset 0 0 0 1px/s);
    expect(widget).toMatch(/\.mini-widget\s*{[^}]*border-radius: 18px;/);
    expect(widget).toMatch(/\.mini-widget\s*{[^}]*overflow: hidden;/);
    // ...and the browser build's panel does not carry a second radius of its own:
    // the two builds are meant to be the same object seen in two places.
    expect(widget).not.toMatch(/\.mini-widget\.floating \{[^}]*border-radius/);
    expect(widget).not.toMatch(/\.mini-widget\s*{[^}]*\n\s*border:\s/);
  });

  it('removes the window corners instead of painting them over', () => {
    // Three separate things used to draw a second, larger rectangle around a
    // round-cornered card. Two are taken away, and the third is removed outright:
    //
    // - the frame fill, which came from extending the frame into the client area
    //   and showed through the card's four corners as white wedges;
    expect(libRs).not.toMatch(/DwmExtendFrameIntoClientArea\s*\(/);
    // - the hairline border Windows draws around every top-level window;
    expect(libRs).toMatch(/DWMWA_BORDER_COLOR/);
    // - and the corners themselves: the window is clipped to the card's own
    //   rounded shape, so there is no pixel outside the card for a frame, a
    //   background or a shadow to be drawn in.
    expect(libRs).toMatch(/CreateRoundRectRgn/);
    expect(libRs).toMatch(/SetWindowRgn/);
    // Non-client rendering stays ON. Disabling it takes DWM's composition with
    // it, the window falls back to its white background, and the four corners
    // come back white — which is exactly what it looked like the once it was
    // tried.
    expect(libRs).not.toMatch(/DWMNCRP_DISABLED/);
    // The card itself draws no outer shadow: it fills the window edge to edge, so
    // an outer shadow could only be clipped into a hard line.
    expect(widget).not.toMatch(/\.mini-widget\s*{[^}]*box-shadow:[^;]*rgba\(0, 0, 0, 0\.55\)/s);
  });

  it('asks for a transparent window, no window shadow, and clears the page behind it', () => {
    const config = JSON.parse(read('src-tauri/tauri.conf.json')) as {
      app: { windows: Array<{ transparent?: boolean; shadow?: boolean }> };
    };
    expect(config.app.windows[0].transparent).toBe(true);
    // A decorated window keeps its shadow whatever this says; it is here so the
    // *undecorated* widget never gets one, and so it is set at creation rather
    // than re-applied at runtime — a runtime change recomputes the window styles
    // and puts the title bar back.
    expect(config.app.windows[0].shadow).toBe(false);
    // The class is what makes the rounded corners empty rather than painted, and
    // it is claimed only while the widget is open and only where transparency
    // actually works — which is why the toggle is called with an explicit force
    // flag rather than as a bare flip.
    expect(uiService).toMatch(
      /classList\.toggle\(\s*'widget-transparent',\s*transparent && this\.widgetWindowIsTransparent/,
    );
    expect(styles).toContain('html.widget-transparent');
    expect(styles).toContain('widget-transparent body::before');
  });
});

describe('Whole-pixel type scale', () => {
  it('has no fractional font sizes left anywhere in the app', () => {
    const offenders = sourceFiles().filter((file) =>
      /font(?:-size)?\s*:\s*[^;{}]*\d+\.\d+(rem|em|px)/.test(read(file)),
    );
    expect(offenders).toEqual([]);
  });

  it('keeps every font size a whole pixel of at least 12px', () => {
    for (const file of sourceFiles()) {
      for (const match of read(file).matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) {
        const size = Number(match[1]);
        expect(Number.isInteger(size), `${file} uses ${match[1]}px`).toBe(true);
        expect(size, `${file} uses a ${match[1]}px label`).toBeGreaterThanOrEqual(12);
      }
    }
  });

  it('publishes the scale and the radius ladder as design tokens', () => {
    for (const token of ['--text-2xs: 12px', '--text-base: 14px', '--text-5xl: 25px']) {
      expect(styles).toContain(token);
    }
    for (const token of ['--radius-sm: 8px', '--radius-lg: 12px', '--radius-2xl: 20px']) {
      expect(styles).toContain(token);
    }
  });
});

describe('White-on-action gradients stay at AA in both themes', () => {
  function luminance(hex: string): number {
    const channels = hex
      .replace('#', '')
      .match(/../g)!
      .map((part) => parseInt(part, 16) / 255)
      .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  }

  function contrast(a: string, b: string): number {
    const first = luminance(a);
    const second = luminance(b);
    return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
  }

  it('keeps both stops of the action and hover gradients above 4.5:1 against white', () => {
    for (const token of ['--color-action-gradient', '--color-action-gradient-hover']) {
      const gradient =
        new RegExp(`${token}:\\s*linear-gradient\\([^;]*\\)`).exec(styles)?.[0] ?? '';
      const stops = [...gradient.matchAll(/#[0-9a-fA-F]{6}/g)].map((match) => match[0]);
      expect(stops, `${token} should declare two colour stops`).toHaveLength(2);
      for (const stop of stops) {
        expect(contrast(stop, '#ffffff'), `${stop} against white`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe('Edges and text are legible on the dark surfaces', () => {
  it('keeps the muted text above the contrast floor for small type', () => {
    // About 8:1 against #080613, where the old #5c5878 managed about 3.4:1 and
    // the previous #8b87ab managed 5.5:1.
    expect(styles).toContain('--color-text-muted: #aaa6c4');
    expect(styles).toContain('--color-text-secondary: #cfcbe6');
  });

  it('defines the widget edge with a hairline that follows its radius', () => {
    expect(widget).toContain('inset 0 0 0 1px rgba(255, 255, 255, 0.07)');
  });

  it('themes the platform sliders and checkboxes instead of leaving them default', () => {
    // The attribute selector's quotes are Prettier's; the rule is the assertion.
    expect(styles).toMatch(/input\[type=['"]range['"]\]::-webkit-slider-runnable-track/);
    expect(styles).toContain('accent-color: var(--color-accent-primary)');
  });
});
