import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { UpdatePromptService } from '../../src/app/core/services/update-prompt.service';
import { UpdateService } from '../../src/app/core/services/update.service';
import { NotificationService } from '../../src/app/core/services/notification.service';
import type { ReleaseInfo, UpdateStatus } from '../../src/app/core/models/update.model';

/**
 * The update prompt is the half of the update check the user meets: a system
 * notification that a release exists, and a button that installs it. Everything
 * here runs without a network and without Tauri — the two things it talks to are
 * the update answer and the OS.
 */

const invoke = vi.fn();
let progressHandler: ((event: { payload: [number, number] }) => void) | null = null;
const listen = vi.fn(
  async (_event: string, handler: (event: { payload: [number, number] }) => void) => {
    progressHandler = handler;
    return () => {
      progressHandler = null;
    };
  },
);

vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen }));

/** A release shaped like the ones the app publishes, with every platform's file. */
function release(overrides: Partial<ReleaseInfo> = {}): ReleaseInfo {
  return {
    version: '2.1.0',
    tag: 'v2.1.0',
    name: 'Deep Work v2.1.0',
    notes: 'A newer build.',
    publishedAt: '2026-06-01T10:00:00Z',
    url: 'https://github.com/malikrajat/deepwork/releases/tag/v2.1.0',
    prerelease: false,
    assets: [
      {
        name: 'DeepWork_2.1.0_x64-setup.exe',
        size: 2_072_863,
        downloadUrl: 'https://github.com/malikrajat/deepwork/releases/download/v2.1.0/setup.exe',
        digest: `sha256:${'b'.repeat(64)}`,
      },
      {
        name: 'DeepWork_2.1.0_amd64.deb',
        size: 3_221_236,
        downloadUrl: 'https://github.com/malikrajat/deepwork/releases/download/v2.1.0/app.deb',
        digest: `sha256:${'b'.repeat(64)}`,
      },
      {
        name: 'DeepWork_2.1.0_x64.AppImage',
        size: 3_221_236,
        downloadUrl: 'https://github.com/malikrajat/deepwork/releases/download/v2.1.0/app.AppImage',
        digest: `sha256:${'b'.repeat(64)}`,
      },
    ],
    ...overrides,
  };
}

/** The update answer, as signals so the prompt's computed values stay live. */
function fakeUpdates(platform = 'windows', status: UpdateStatus = 'update-available') {
  return {
    status: signal<UpdateStatus>(status),
    latest: signal<ReleaseInfo | null>(release()),
    latestVersion: signal<string | null>('v2.1.0'),
    platform,
    error: signal<string | null>(null),
    start: vi.fn().mockResolvedValue(undefined),
    check: vi.fn().mockResolvedValue(undefined),
  };
}

function fakeNotifications() {
  return {
    announce: vi.fn().mockResolvedValue(undefined),
    nextQuote: vi.fn(() => 'a line for a newer build'),
    init: vi.fn(),
  };
}

describe('UpdatePromptService', () => {
  let updates: ReturnType<typeof fakeUpdates>;
  let notifications: ReturnType<typeof fakeNotifications>;
  let service: UpdatePromptService;

  function build(platform = 'windows', status: UpdateStatus = 'update-available') {
    return buildWith(fakeUpdates(platform, status));
  }

  /** The same, for a test that needs to hand the service a release of its own. */
  function buildWith(updatesFor: ReturnType<typeof fakeUpdates>) {
    updates = updatesFor;
    notifications = fakeNotifications();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        UpdatePromptService,
        { provide: UpdateService, useValue: updates },
        { provide: NotificationService, useValue: notifications },
      ],
    });
    service = TestBed.inject(UpdatePromptService);
    return service;
  }

  beforeEach(() => {
    localStorage.clear();
    invoke.mockReset();
    listen.mockClear();
    progressHandler = null;
  });

  afterEach(() => {
    delete (globalThis as Record<string, unknown>)['__TAURI_INTERNALS__'];
    TestBed.resetTestingModule();
  });

  /** Removes the "running inside the app" flag the browser path is built on. */
  function asBrowser(): void {
    delete (globalThis as Record<string, unknown>)['__TAURI_INTERNALS__'];
  }

  function asDesktop(): void {
    (globalThis as Record<string, unknown>)['__TAURI_INTERNALS__'] = {};
  }

  describe('telling the user', () => {
    it('announces a newer release once, with the version in the title', async () => {
      const prompt = build();

      await prompt.start();

      expect(updates.start).toHaveBeenCalled();
      expect(notifications.announce).toHaveBeenCalledTimes(1);
      expect(notifications.announce.mock.calls[0][0]).toContain('v2.1.0');
    });

    it('stays quiet for a version it has already announced', async () => {
      await build().start();
      notifications.announce.mockClear();

      // A second launch of the same build: a fresh service, the same storage.
      const relaunched = build();
      await relaunched.start();

      expect(notifications.announce).not.toHaveBeenCalled();
    });

    it('announces a different version again', async () => {
      await build().start();
      notifications.announce.mockClear();

      const next = build();
      updates.latest.set(release({ version: '2.2.0', tag: 'v2.2.0' }));
      updates.latestVersion.set('v2.2.0');
      await next.start();

      expect(notifications.announce).toHaveBeenCalledTimes(1);
    });

    it('says nothing when this build is already the latest release', async () => {
      const prompt = build('windows', 'up-to-date');

      await prompt.start();

      expect(notifications.announce).not.toHaveBeenCalled();
      expect(prompt.visible()).toBe(false);
    });

    it('shows the prompt while a newer release is on offer', () => {
      const prompt = build();
      expect(prompt.visible()).toBe(true);
      expect(prompt.version()).toBe('v2.1.0');
    });

    it('stays out of the way once the user has asked to be reminded later', () => {
      const prompt = build();

      prompt.dismiss();
      expect(prompt.visible()).toBe(false);

      // A newer release is a new question, so it is asked again.
      updates.latest.set(release({ version: '2.2.0', tag: 'v2.2.0' }));
      expect(prompt.visible()).toBe(true);
    });

    it('remembers a snooze across launches while it is still running', () => {
      build().dismiss();

      const relaunched = build();
      expect(relaunched.visible()).toBe(false);
    });

    it('brings the prompt back once the snooze has run out', () => {
      build().dismiss();

      // The same version, half a day later: the card is worth showing again,
      // because the sidebar pill has been sitting there unexplained since.
      const stored = JSON.parse(localStorage.getItem('deepwork.update.prompt.v1') ?? '{}');
      stored.dismissedAt = new Date(Date.now() - 13 * 60 * 60 * 1000).toISOString();
      localStorage.setItem('deepwork.update.prompt.v1', JSON.stringify(stored));

      expect(build().visible()).toBe(true);
    });

    it('treats a dismissal an older build wrote as already expired', () => {
      // No `dismissedAt` at all: the version was stored by a build that meant
      // "never ask again", and the user it silenced is the one who needs it.
      localStorage.setItem(
        'deepwork.update.prompt.v1',
        JSON.stringify({ announced: null, dismissed: '2.1.0' }),
      );

      expect(build().visible()).toBe(true);
    });

    it('survives an unreadable history', () => {
      localStorage.setItem('deepwork.update.prompt.v1', '{ not json');

      const prompt = build();
      expect(prompt.visible()).toBe(true);
    });

    it('never offers a version the user has skipped', () => {
      const prompt = build();

      prompt.skip();
      expect(prompt.visible()).toBe(false);

      // A newer release is a new question, so it is asked even though an older
      // one was turned down for good.
      updates.latest.set(release({ version: '2.2.0', tag: 'v2.2.0' }));
      expect(prompt.visible()).toBe(true);
    });

    it('remembers a skipped version across launches, unlike a snooze', () => {
      build().skip();

      // Half a day later — well past the snooze — the skipped version is still
      // not offered, because that answer was not a deferral.
      const stored = JSON.parse(localStorage.getItem('deepwork.update.prompt.v1') ?? '{}');
      stored.dismissedAt = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
      localStorage.setItem('deepwork.update.prompt.v1', JSON.stringify(stored));

      expect(build().visible()).toBe(false);
    });

    it('does not notify about a version the user has skipped', async () => {
      localStorage.setItem(
        'deepwork.update.prompt.v1',
        JSON.stringify({ announced: null, dismissed: null, dismissedAt: null, skipped: '2.1.0' }),
      );

      await build().start();

      expect(notifications.announce).not.toHaveBeenCalled();
    });
  });

  describe('the file it would fetch', () => {
    it('picks the setup the platform can actually install', () => {
      expect(build('windows').installAsset()?.name).toBe('DeepWork_2.1.0_x64-setup.exe');
    });

    it('prefers a package over a portable file on Linux', () => {
      expect(build('linux').installAsset()?.name).toBe('DeepWork_2.1.0_amd64.deb');
    });

    it('offers nothing to install when the release carries nothing for this machine', () => {
      const prompt = build('macos');
      expect(prompt.installAsset()).toBeNull();
    });

    it('offers a portable build as a download, and never as an install', () => {
      // A release with no setup in it: the Windows file is a `.zip`, which is a
      // real download and not something the OS can be asked to run.
      const portable = release({
        assets: [
          {
            name: 'deepwork-windows-x64.zip',
            size: 9_341_896,
            downloadUrl:
              'https://github.com/malikrajat/deepwork/releases/download/v2.1.0/deepwork-windows-x64.zip',
          },
        ],
      });

      const updates = fakeUpdates('windows', 'update-available');
      updates.latest.set(portable);
      const prompt = buildWith(updates);

      expect(prompt.installAsset()).toBeNull();
      expect(prompt.downloadAsset()?.name).toBe('deepwork-windows-x64.zip');
    });

    it('refuses a zip even when the release also carries other platforms', () => {
      // The real v2.0.17 release, in miniature: three portable archives and the
      // two macOS disk images. Windows has no installer among them.
      const mixed = release({
        assets: [
          {
            name: 'deepwork-linux-x64.zip',
            size: 89_016_521,
            downloadUrl: 'https://example.com/deepwork-linux-x64.zip',
          },
          {
            name: 'deepwork-macos-arm64.zip',
            size: 3_819_619,
            downloadUrl: 'https://example.com/deepwork-macos-arm64.zip',
          },
          {
            name: 'deepwork-macos-x64.zip',
            size: 3_959_196,
            downloadUrl: 'https://example.com/deepwork-macos-x64.zip',
          },
          {
            name: 'deepwork-windows-x64.zip',
            size: 9_341_896,
            downloadUrl: 'https://example.com/deepwork-windows-x64.zip',
          },
          {
            name: 'DeepWork_2.1.0_aarch64.dmg',
            size: 3_828_837,
            downloadUrl: 'https://example.com/aarch64.dmg',
          },
          {
            name: 'DeepWork_2.1.0_x64.dmg',
            size: 3_967_742,
            downloadUrl: 'https://example.com/x64.dmg',
          },
        ],
      });

      const windows = fakeUpdates('windows', 'update-available');
      windows.latest.set(mixed);
      const prompt = buildWith(windows);

      // Not the Linux archive, not a Mac one, and not an Update button.
      expect(prompt.downloadAsset()?.name).toBe('deepwork-windows-x64.zip');
      expect(prompt.installAsset()).toBeNull();
    });

    it('explains itself instead of starting a file the OS cannot run', async () => {
      asDesktop();
      const portable = release({
        assets: [
          {
            name: 'deepwork-windows-x64.zip',
            size: 9_341_896,
            downloadUrl: 'https://example.com/deepwork-windows-x64.zip',
          },
        ],
      });
      const updates = fakeUpdates('windows', 'update-available');
      updates.latest.set(portable);
      const prompt = buildWith(updates);

      await prompt.install();

      expect(prompt.state()).toBe('error');
      expect(prompt.error()).toContain('no installer');
      expect(invoke).not.toHaveBeenCalled();
    });

    it('never auto-installs an installer missing its size or SHA-256 digest', async () => {
      asDesktop();
      const unverified = release({
        assets: [
          {
            name: 'DeepWork_2.1.0_x64-setup.exe',
            size: 2_072_863,
            downloadUrl: 'https://example.com/setup.exe',
            digest: null,
          },
        ],
      });
      const updates = fakeUpdates('windows', 'update-available');
      updates.latest.set(unverified);
      const prompt = buildWith(updates);

      expect(prompt.installAsset()).toBeNull();
      expect(prompt.downloadAsset()?.name).toBe('DeepWork_2.1.0_x64-setup.exe');

      await prompt.install();

      expect(prompt.state()).toBe('error');
      expect(prompt.error()).toContain('verify');
      expect(prompt.error()).toContain('SHA-256');
      expect(invoke).not.toHaveBeenCalled();
    });
  });

  describe('installing', () => {
    it('handles the download to the browser outside the desktop app', async () => {
      asBrowser();
      const open = vi.fn();
      const originalOpen = globalThis.open;
      globalThis.open = open as unknown as typeof globalThis.open;
      try {
        const prompt = build();

        await prompt.install();

        expect(open).toHaveBeenCalledWith(
          'https://github.com/malikrajat/deepwork/releases/download/v2.1.0/setup.exe',
          '_blank',
          'noopener,noreferrer',
        );
        expect(invoke).not.toHaveBeenCalled();
      } finally {
        globalThis.open = originalOpen;
      }
    });

    it('explains a release with no installer for this machine', async () => {
      asDesktop();
      const prompt = build('macos');

      await prompt.install();

      expect(prompt.state()).toBe('error');
      expect(prompt.error()).toContain('release page');
    });

    it('downloads the installer and starts it', async () => {
      asDesktop();
      const prompt = build();
      let finishDownload: (path: string) => void = () => undefined;
      invoke.mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            finishDownload = resolve;
          }),
      );
      invoke.mockResolvedValueOnce('The installer is running.');

      const pending = prompt.install();
      // The bytes are reported while the download is still running, so the
      // listener has to be in place before the download can be allowed to end.
      await vi.waitFor(() => expect(progressHandler).not.toBeNull());
      progressHandler?.({ payload: [1_036_431, 2_072_863] });
      expect(prompt.percent()).toBe(50);

      finishDownload('C:\\Temp\\deepwork-update\\DeepWork_2.1.0_x64-setup.exe');
      await pending;

      expect(invoke).toHaveBeenNthCalledWith(1, 'update_download', {
        url: 'https://github.com/malikrajat/deepwork/releases/download/v2.1.0/setup.exe',
        fileName: 'DeepWork_2.1.0_x64-setup.exe',
        expectedBytes: 2_072_863,
        expectedSha256: `sha256:${'b'.repeat(64)}`,
      });
      expect(invoke).toHaveBeenNthCalledWith(2, 'update_install', {
        path: 'C:\\Temp\\deepwork-update\\DeepWork_2.1.0_x64-setup.exe',
      });
      expect(prompt.state()).toBe('started');
      expect(prompt.note()).toBe('The installer is running.');
      expect(prompt.busy()).toBe(false);
    });

    it('becomes a sentence, not a crash, when the download fails', async () => {
      asDesktop();
      const prompt = build();
      invoke.mockRejectedValueOnce('No connection to GitHub.');

      await prompt.install();

      expect(prompt.state()).toBe('error');
      expect(prompt.error()).toBe('No connection to GitHub.');
    });

    it('ignores a second click while it is already working', async () => {
      asDesktop();
      const prompt = build();
      let finishDownload: (path: string) => void = () => undefined;
      invoke.mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            finishDownload = resolve;
          }),
      );
      invoke.mockResolvedValueOnce('started');

      const pending = prompt.install();
      expect(prompt.state()).toBe('downloading');

      // The second click while the first download is still running.
      await prompt.install();

      await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
      finishDownload('path');
      await pending;

      // One download and one install: the second click started nothing.
      expect(invoke).toHaveBeenCalledTimes(2);
    });
  });
});
