import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { LogsPanelComponent } from '../../src/app/shared/components/logs-panel/logs-panel.component';
import { LogService } from '../../src/app/core/services/log.service';
import { SoftwareGcService, type GcStats } from '../../src/app/core/services/software-gc.service';
import { ExternalLinkService } from '../../src/app/core/services/external-link.service';

const EMPTY_STATS: GcStats = {
  runs: 0,
  lastRunAt: null,
  lastReason: null,
  releasedItems: 0,
  releasedBytes: 0,
  tasks: 0,
  activeScopes: 0,
  heapUsedBytes: null,
  heapLimitBytes: null,
};

describe('LogsPanelComponent', () => {
  let gcStats: ReturnType<typeof signal<GcStats>>;

  function mount() {
    gcStats = signal<GcStats>({ ...EMPTY_STATS });
    TestBed.configureTestingModule({
      imports: [LogsPanelComponent],
      providers: [
        {
          provide: LogService,
          useValue: {
            folderPath: signal('C:\\Users\\Ada\\AppData\\Local\\DeepWork\\logs'),
            busy: signal(false),
            lastError: signal(''),
            lastAction: signal(''),
            isDesktopApp: true,
            openFolder: vi.fn(),
            copyDiagnostics: vi.fn(),
          },
        },
        { provide: SoftwareGcService, useValue: { stats: gcStats } },
        {
          provide: ExternalLinkService,
          useValue: { isDesktopApp: false, open: vi.fn() },
        },
      ],
    });
    const fixture = TestBed.createComponent(LogsPanelComponent);
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => TestBed.resetTestingModule());
  afterEach(() => TestBed.resetTestingModule());

  it('shows the memory-maintenance state from SoftwareGcService', () => {
    const fixture = mount();
    const element = fixture.nativeElement as HTMLElement;

    expect(element.textContent).toContain('Memory maintenance');
    expect(element.querySelector('.memory-value')?.textContent).toContain(
      'No maintenance pass yet',
    );
    expect(element.querySelector('.memory-value')?.textContent).toContain('0 cleanup tasks');
    expect(element.querySelector('.memory-value')?.textContent).toContain('0 active scopes');
  });

  it('updates the visible summary after a maintenance pass and reads heap pressure hints', () => {
    const fixture = mount();
    gcStats.set({
      runs: 2,
      lastRunAt: new Date(2026, 9, 19, 10, 5).toISOString(),
      lastReason: 'hidden',
      releasedItems: 1,
      releasedBytes: 1536,
      tasks: 2,
      activeScopes: 1,
      heapUsedBytes: 1536,
      heapLimitBytes: 4096,
    });
    fixture.detectChanges();

    const summary = (fixture.nativeElement as HTMLElement).querySelector(
      '.memory-value',
    )?.textContent;
    expect(summary).toContain('Last hidden pass at');
    expect(summary).toContain('released 1 cached item (1.5 KB)');
    expect(summary).toContain('2 cleanup tasks');
    expect(summary).toContain('1 active scope');
    expect(summary).toContain('JS heap 1.5 KB of 4 KB');
  });

  it('pluralises multiple cached items and scopes correctly', () => {
    const fixture = mount();
    gcStats.set({
      ...EMPTY_STATS,
      runs: 1,
      lastRunAt: new Date(2026, 9, 19, 10, 5).toISOString(),
      lastReason: 'interval',
      releasedItems: 3,
      releasedBytes: 0,
      tasks: 1,
      activeScopes: 2,
    });
    fixture.detectChanges();

    const summary = (fixture.nativeElement as HTMLElement).querySelector(
      '.memory-value',
    )?.textContent;
    expect(summary).toContain('released 3 cached items (0 B)');
    expect(summary).toContain('1 cleanup task');
    expect(summary).toContain('2 active scopes');
    expect(summary).not.toContain('JS heap');
  });
});
