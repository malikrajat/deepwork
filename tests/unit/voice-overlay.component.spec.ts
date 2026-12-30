import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { VoiceOverlayComponent } from '../../src/app/shared/components/voice-overlay/voice-overlay.component';
import { VoiceService } from '../../src/app/core/services/voice.service';
import { SpeechService } from '../../src/app/core/services/speech.service';
import { DbService } from '../../src/app/core/services/db.service';
import { VoiceBridgeService } from '../../src/app/core/services/voice-bridge.service';
import { VoiceCaptureService } from '../../src/app/core/services/voice-capture.service';
import { NotificationService } from '../../src/app/core/services/notification.service';
import { TaskService } from '../../src/app/core/services/task.service';
import { GoalService } from '../../src/app/core/services/goal.service';

describe('VoiceOverlayComponent', () => {
  let fixture: ComponentFixture<VoiceOverlayComponent>;
  let voice: VoiceService;
  let component: VoiceOverlayComponent;

  beforeEach(async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [VoiceOverlayComponent],
      providers: [
        provideRouter([]),
        VoiceService,
        SpeechService,
        {
          provide: DbService,
          useValue: {
            getAppState: vi.fn().mockResolvedValue(null),
            setAppState: vi.fn().mockResolvedValue(undefined),
            replaceVoiceVocabulary: vi.fn().mockResolvedValue(undefined),
            seedVoiceDictionaryCache: vi.fn(async (rows: unknown[]) => rows.length),
            countVoiceDictionaryCache: vi.fn().mockResolvedValue(0),
            clearVoiceDictionaryCache: vi.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: VoiceBridgeService,
          useValue: {
            isNative: false,
            status: vi.fn().mockResolvedValue(null),
            start: vi.fn(),
            stop: vi.fn(),
            transcribe: vi.fn(),
            listen: vi.fn().mockResolvedValue(() => undefined),
            cacheAudio: vi.fn(),
            cacheRead: vi.fn(),
            cacheClear: vi.fn(),
            cacheStats: vi.fn(),
          },
        },
        {
          provide: VoiceCaptureService,
          useValue: { active: signal(false), start: vi.fn(), stop: vi.fn() },
        },
        { provide: NotificationService, useValue: { showToastMessage: vi.fn() } },
        {
          provide: TaskService,
          useValue: {
            tasks: signal([]),
            loadTasks: vi.fn(),
            createTask: vi.fn(),
            addToToday: vi.fn(),
          },
        },
        {
          provide: GoalService,
          useValue: { goals: signal([]), loadGoals: vi.fn(), createGoal: vi.fn() },
        },
      ],
    });
    voice = TestBed.inject(VoiceService);
    fixture = TestBed.createComponent(VoiceOverlayComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    delete (navigator as unknown as Record<string, unknown>)['clipboard'];
    vi.restoreAllMocks();
  });

  function element<T extends Element = HTMLElement>(selector: string): T | null {
    return fixture.nativeElement.querySelector(selector) as T | null;
  }

  it('stays hidden while idle and appears while listening with a fallback waveform', () => {
    expect(element('.voice-overlay')).toBeNull();
    voice.beginSession('en');
    fixture.detectChanges();

    const overlay = element('.voice-overlay');
    expect(overlay).not.toBeNull();
    expect(overlay?.className).toContain('state-listening');
    expect(element('.overlay-state-label')?.textContent).toContain('Listening');
    expect(element('.overlay-meta')?.textContent).toContain('On-device only');
    expect(element('.overlay-lang')?.textContent).toContain('English');
    expect(element('.overlay-preview')?.textContent).toContain('Listening locally');
    expect(fixture.nativeElement.querySelectorAll('.wave-bar')).toHaveLength(24);
    expect(element('.overlay-actions')?.textContent).toContain('Stop');
    expect(element('.overlay-actions')?.textContent).toContain('Voice studio');
    expect(component.barHeight(0.5)).toBe(50);
    expect(component.barHeight(0)).toBe(12);
    expect(component.barHeight(3)).toBe(100);
  });

  it('shows interim, translated preview, intent, latency and completed actions', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    voice.beginSession('en');
    await voice.updatePreferences({ translationEnabled: true, translationTarget: 'es' });
    voice.setInterim('hola');
    fixture.detectChanges();
    expect(element('.overlay-preview')?.className).toContain('is-interim');
    expect(element('.overlay-preview')?.textContent).toContain('hola');

    voice.feedAudio(new Float32Array(320).fill(0.2), 16_000);
    fixture.detectChanges();
    expect(component.bars().length).toBe(24);

    voice.processFinalText('Review the report tomorrow', { owner: 'global-voice' });
    voice.lastIntent.set({ kind: 'start-focus', title: 'Write' });
    fixture.detectChanges();

    expect(element('.overlay-state-label')?.textContent).toContain('Completed');
    expect(element('.overlay-translation')?.textContent).toContain('Revisar el informe mañana');
    expect(element('.overlay-intent')?.textContent).toContain('Start focus: Write');
    expect(element('.overlay-lang')?.textContent).toContain('English');
    expect(element('.overlay-lang')?.textContent).toContain('Spanish');
    expect(element('.overlay-latency')?.textContent).toContain('ms');

    component.copy();
    expect(writeText).toHaveBeenCalledWith('Revisar el informe mañana');

    element<HTMLButtonElement>('.overlay-close')?.click();
    fixture.detectChanges();
    expect(element('.voice-overlay')).toBeNull();
  });

  it('closes itself shortly after a completed dictation without another click', () => {
    vi.useFakeTimers();
    try {
      voice.beginSession('en');
      fixture.detectChanges();
      voice.processFinalText('Review the report tomorrow', { owner: 'global-voice' });
      fixture.detectChanges();
      expect(element('.voice-overlay')).not.toBeNull();

      vi.advanceTimersByTime(1600);
      fixture.detectChanges();
      expect(element('.voice-overlay')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the error state with the failure message and lets the overlay be dismissed', () => {
    voice.beginSession('en');
    fixture.detectChanges();
    voice.failSession('No local model pack is installed.');
    fixture.detectChanges();

    expect(element('.voice-overlay')?.className).toContain('state-error');
    expect(element('.overlay-state-label')?.textContent).toContain('Error');
    expect(element('.overlay-error')?.textContent).toContain('No local model pack is installed.');
    expect(element('.overlay-preview')?.textContent).toContain('Dictation stopped');

    voice.dismissOverlay();
    fixture.detectChanges();
    expect(element('.voice-overlay')).toBeNull();
  });

  it('shows the processing state while a local transcription is running', () => {
    voice.beginSession('en');
    voice.setSessionState('processing');
    fixture.detectChanges();
    expect(element('.voice-overlay')?.className).toContain('state-processing');
    expect(element('.overlay-preview')?.textContent).toContain('Transcribing on this device');
  });
});
