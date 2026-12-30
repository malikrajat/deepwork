import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DEFAULT_SETTINGS } from '../../src/app/core/models/settings.model';

const { invokeMock, listenMock, handlers } = vi.hoisted(() => {
  (globalThis as unknown as Record<string, unknown>)['__TAURI_INTERNALS__'] = {};
  return {
    invokeMock: vi.fn(),
    listenMock: vi.fn(),
    handlers: new Map<string, (event: { payload: unknown }) => void>(),
  };
});

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));
vi.mock('@tauri-apps/api/event', () => ({
  listen: (...args: unknown[]) => listenMock(...args),
}));

import { I18nService } from '../../src/app/core/services/i18n.service';
import { SettingsService } from '../../src/app/core/services/settings.service';

function makeSettings(locale: 'system' | 'en-US' | 'de-DE' | 'fr-FR') {
  return {
    settings: signal({ ...DEFAULT_SETTINGS, locale }),
    updateField: vi.fn().mockResolvedValue(undefined),
  };
}

describe('I18nService Tauri synchronisation', () => {
  let unlisten: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    TestBed.resetTestingModule();
    handlers.clear();
    unlisten = vi.fn();
    invokeMock.mockReset();
    listenMock.mockReset();
    invokeMock.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
      if (command === 'locale_system') return 'de-AT';
      if (command === 'locale_set')
        return { locale: args?.['locale'], preference: args?.['preference'] };
      return null;
    });
    listenMock.mockImplementation(
      async (event: string, handler: (event: { payload: unknown }) => void) => {
        handlers.set(event, handler);
        return unlisten;
      },
    );
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    (globalThis as unknown as Record<string, unknown>)['__TAURI_INTERNALS__'] = {};
  });

  it('detects the OS locale through the native command, maps it and emits locale events', async () => {
    const settings = makeSettings('system');
    TestBed.configureTestingModule({
      providers: [I18nService, { provide: SettingsService, useValue: settings }],
    });
    const service = TestBed.inject(I18nService);
    await service.init();

    expect(invokeMock).toHaveBeenCalledWith('locale_system');
    expect(service.systemLocale()).toBe('de-AT');
    expect(service.detectedLocale()).toBe('de-DE');
    expect(service.locale()).toBe('de-DE');
    expect(service.t('native.tray.settings')).toBe('Einstellungen');
    expect(invokeMock).toHaveBeenCalledWith('locale_set', {
      locale: 'de-DE',
      preference: 'system',
    });
    expect(listenMock).toHaveBeenCalledWith('deepwork:locale', expect.any(Function));

    await service.setLocale('fr-FR');
    expect(invokeMock).toHaveBeenLastCalledWith('locale_set', {
      locale: 'fr-FR',
      preference: 'fr-FR',
    });
    expect(settings.updateField).toHaveBeenCalledWith('locale', 'fr-FR');

    // Native-side locale broadcast updates the Angular signals without echoing back.
    const callsBefore = invokeMock.mock.calls.length;
    handlers.get('deepwork:locale')?.({ payload: { locale: 'de-DE', preference: 'de-DE' } });
    await Promise.resolve();
    await Promise.resolve();
    expect(service.locale()).toBe('de-DE');
    expect(service.preference()).toBe('de-DE');
    expect(settings.updateField).toHaveBeenCalledWith('locale', 'de-DE');
    expect(invokeMock.mock.calls.length).toBe(callsBefore);

    // Echo of the current state is ignored.
    handlers.get('deepwork:locale')?.({ payload: { locale: 'de-DE', preference: 'de-DE' } });
    // Unknown payloads are ignored safely.
    handlers.get('deepwork:locale')?.({ payload: null });
    handlers.get('deepwork:locale')?.({ payload: { locale: 'xx-YY' } });

    // Bare string broadcasts only affect system-controlled installs.
    await service.setLocale('system');
    handlers.get('deepwork:locale')?.({ payload: 'fr-FR' });
    await Promise.resolve();
    expect(service.locale()).toBe('fr-FR');
    await service.setLocale('en-US');
    handlers.get('deepwork:locale')?.({ payload: 'de-DE' });
    await Promise.resolve();
    expect(service.locale()).toBe('en-US');

    service.ngOnDestroy();
    expect(unlisten).toHaveBeenCalled();
  });

  it('falls back to navigator detection when the native locale command fails', async () => {
    invokeMock.mockImplementation(async (command: string) => {
      if (command === 'locale_system') throw new Error('unavailable');
      return null;
    });
    const settings = makeSettings('en-US');
    TestBed.configureTestingModule({
      providers: [I18nService, { provide: SettingsService, useValue: settings }],
    });
    const service = TestBed.inject(I18nService);
    await service.init();
    expect(service.locale()).toBe('en-US');
    expect(service.initialized()).toBe(true);
  });
});
