import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const SOURCE = readFileSync(resolve(__dirname, '../../public/sw.js'), 'utf8');
const ORIGIN = 'https://app.deepwork.test';
const SHELL = `${ORIGIN}/`;

interface FakeResponse {
  ok: boolean;
  status: number;
  type: string;
  body: string;
  clone: () => FakeResponse;
}

function fakeResponse(status = 200, body = 'ok'): FakeResponse {
  const response: FakeResponse = {
    ok: status >= 200 && status < 300,
    status,
    type: 'basic',
    body,
    clone: () => ({ ...response }),
  };
  return response;
}

function loadWorker() {
  const listeners = new Map<string, (event: unknown) => void>();
  const store = new Map<string, FakeResponse>();
  let precached: string[] = [];

  const keyOf = (request: string | { url: string }): string =>
    typeof request === 'string' ? request : request.url;

  const cache = {
    async addAll(urls: string[]) {
      precached = [...urls];
      for (const url of urls) store.set(url, fakeResponse());
    },
    async put(request: string | { url: string }, response: FakeResponse) {
      store.set(keyOf(request), response);
    },
  };

  const caches = {
    async open() {
      return cache;
    },
    async keys() {
      return ['deepwork-v4', 'old-cache'];
    },
    async delete(name: string) {
      return name !== 'deepwork-v4';
    },
    async match(request: string | { url: string }) {
      return store.get(keyOf(request));
    },
  };

  const context = {
    self: {
      location: { href: `${ORIGIN}/sw.js`, origin: ORIGIN },
      addEventListener(type: string, handler: (event: unknown) => void) {
        listeners.set(type, handler);
      },
      skipWaiting: vi.fn(async () => undefined),
      clients: { claim: vi.fn(async () => undefined) },
    },
    caches,
    URL,
    Response: { error: () => fakeResponse(0, '') },
    fetch: vi.fn(async () => fakeResponse()),
    Promise,
  };

  vm.runInNewContext(SOURCE, context);

  return {
    listeners,
    store,
    fetchMock: context.fetch as unknown as ReturnType<typeof vi.fn>,
    precached: () => precached,
    context,
  };
}

describe('public/sw.js', () => {
  it('pre-caches the app shell and manifest, and removes old caches on activate', async () => {
    const worker = loadWorker();
    const waits: Promise<unknown>[] = [];

    worker.listeners.get('install')?.({
      waitUntil: (promise: Promise<unknown>) => waits.push(promise),
    });
    worker.listeners.get('activate')?.({
      waitUntil: (promise: Promise<unknown>) => waits.push(promise),
    });
    await Promise.all(waits);

    expect(worker.precached()).toEqual([SHELL, `${ORIGIN}/manifest.webmanifest`]);
    expect(
      (worker.context.self as { skipWaiting: ReturnType<typeof vi.fn> }).skipWaiting,
    ).toHaveBeenCalled();
    expect(
      (worker.context.self as { clients: { claim: ReturnType<typeof vi.fn> } }).clients.claim,
    ).toHaveBeenCalled();
  });

  it('leaves third-party requests to the network so update checks and stats stay live', () => {
    const worker = loadWorker();

    for (const url of [
      'https://api.github.com/repos/malikrajat/deepwork/releases?per_page=10',
      'https://app-deepwork.goatcounter.com/api/v0/stats/total',
      'https://www.googletagmanager.com/gtag/js?id=G-TEST',
      'https://js.hcaptcha.com/1/api.js',
    ]) {
      const respondWith = vi.fn();
      worker.listeners.get('fetch')?.({
        request: { method: 'GET', url, mode: 'cors' },
        respondWith,
      });
      expect(respondWith, url).not.toHaveBeenCalled();
    }
    expect(worker.fetchMock).not.toHaveBeenCalled();
  });

  it('serves same-origin static assets cache-first and stores successful responses', async () => {
    const worker = loadWorker();
    const request = { method: 'GET', url: `${ORIGIN}/main-abc123.js`, mode: 'same-origin' };
    const respondWith = vi.fn();
    worker.listeners.get('fetch')?.({ request, respondWith });

    expect(respondWith).toHaveBeenCalledTimes(1);
    const response = (await respondWith.mock.calls[0][0]) as FakeResponse;
    expect(response.body).toBe('ok');
    expect(response.status).toBe(200);
    expect(worker.fetchMock).toHaveBeenCalledWith(request);
    await Promise.resolve();
    expect(worker.store.get(request.url)?.body).toBe('ok');
  });

  it('keeps navigation network-first and falls back to the cached shell when offline', async () => {
    const worker = loadWorker();
    worker.store.set(SHELL, fakeResponse(200, 'cached shell'));

    const request = { method: 'GET', url: `${ORIGIN}/tasks`, mode: 'navigate' };
    const respondWith = vi.fn();
    worker.fetchMock.mockRejectedValueOnce(new Error('offline'));
    worker.listeners.get('fetch')?.({ request, respondWith });

    const response = (await respondWith.mock.calls[0][0]) as FakeResponse;
    expect(response.body).toBe('cached shell');
  });

  it('ignores non-GET requests', () => {
    const worker = loadWorker();
    const respondWith = vi.fn();
    worker.listeners.get('fetch')?.({
      request: { method: 'POST', url: `${ORIGIN}/submit`, mode: 'cors' },
      respondWith,
    });
    expect(respondWith).not.toHaveBeenCalled();
  });
});

// Keep the source check honest if the header comment is ever rewritten.
describe('service worker cache policy', () => {
  it('documents the same-origin-only policy next to the cache name', () => {
    expect(SOURCE).toContain("const CACHE = 'deepwork-v4'");
    expect(SOURCE).toContain('url.origin !== self.location.origin');
  });
});
