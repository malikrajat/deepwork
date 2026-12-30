import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nService } from '../../src/app/core/services/i18n.service';
import { SpeechService } from '../../src/app/core/services/speech.service';
import { VoiceFieldOverlayService } from '../../src/app/core/services/voice-field-overlay.service';

describe('VoiceFieldOverlayService', () => {
  let speech: {
    available: boolean;
    owner: ReturnType<typeof signal<string | null>>;
    listening: ReturnType<typeof signal<boolean>>;
    starting: ReturnType<typeof signal<boolean>>;
    permission: ReturnType<typeof signal<'unknown'>>;
    finalChunk: ReturnType<typeof signal<{ id: number; text: string; owner: string } | null>>;
    toggle: ReturnType<typeof vi.fn>;
  };
  let service: VoiceFieldOverlayService;
  const originalRaf = globalThis.requestAnimationFrame;

  beforeEach(() => {
    document.body.innerHTML = '';
    speech = {
      available: true,
      owner: signal<string | null>(null),
      listening: signal(false),
      starting: signal(false),
      permission: signal('unknown'),
      finalChunk: signal(null),
      toggle: vi.fn().mockResolvedValue(undefined),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: SpeechService, useValue: speech },
        {
          provide: I18nService,
          useValue: { locale: signal('en-US'), t: vi.fn((key: string) => key) },
        },
      ],
    });
    service = TestBed.runInInjectionContext(() => new VoiceFieldOverlayService());
    globalThis.requestAnimationFrame = ((callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    }) as typeof requestAnimationFrame;
  });

  afterEach(() => {
    service.start();
    TestBed.resetTestingModule();
    globalThis.requestAnimationFrame = originalRaf;
    document.body.innerHTML = '';
  });

  it('adds one microphone to every editable text field without duplicating existing ones', () => {
    document.body.innerHTML = [
      '<div><input id="title" type="text"><button class="mic"></button></div>',
      '<div><input id="plain" type="text"></div>',
      '<div><textarea id="notes"></textarea></div>',
      '<div><input id="email" type="email"></div>',
      '<div><input id="disabled" type="text" disabled></div>',
      '<div><input id="date" type="date"></div>',
      '<div><input id="count" type="number"></div>',
      '<div class="search-box"><input id="search" type="search"></div>',
      '<div><input id="jump" type="text" role="combobox"></div>',
      '<div data-no-dictation><input id="excluded" type="text"></div>',
      '<div><textarea id="g-recaptcha-response-hidden"></textarea></div>',
    ].join('');

    service.start();

    expect(document.querySelectorAll('.voice-field-mic')).toHaveLength(5);
    expect(
      document.querySelector('#title')!.parentElement!.querySelectorAll('.voice-field-mic'),
    ).toHaveLength(0);
    for (const id of ['plain', 'notes', 'email', 'search', 'jump']) {
      const input = document.getElementById(id)!;
      expect(input.parentElement!.querySelector('.voice-field-mic'), id).not.toBeNull();
      expect(input.style.getPropertyValue('padding-inline-end')).toBe('40px');
    }
    for (const id of ['disabled', 'date', 'count', 'excluded', 'g-recaptcha-response-hidden']) {
      const input = document.getElementById(id)!;
      expect(input.parentElement!.querySelector('.voice-field-mic'), id).toBeNull();
    }
  });

  it('starts the field’s voice session and inserts the finished phrase at its caret', () => {
    document.body.innerHTML = '<div><input id="plain" type="text" value="Review"></div>';
    const input = document.getElementById('plain') as HTMLInputElement;
    const inputEvent = vi.fn();
    input.addEventListener('input', inputEvent);

    service.start();
    const button = input.parentElement!.querySelector('.voice-field-mic') as HTMLButtonElement;
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(speech.toggle).toHaveBeenCalledTimes(1);
    const owner = speech.toggle.mock.calls[0][0] as string;
    expect(owner).toMatch(/^inline-voice-/);

    speech.owner.set(owner);
    speech.listening.set(true);
    speech.finalChunk.set({ id: 1, text: 'the report', owner });
    TestBed.tick();

    expect(input.value).toContain('Review the report');
    expect(inputEvent).toHaveBeenCalledTimes(1);
    expect(button.classList.contains('is-active')).toBe(true);
  });
});
