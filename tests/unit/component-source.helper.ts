import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { ɵresolveComponentResources as resolveComponentResources } from '@angular/core';

const root = resolve(__dirname, '../..');

/**
 * Reads a component's TypeScript source together with any extracted template
 * and stylesheet files that sit beside it, so source-text assertions keep
 * working after inline templates/styles move to `templateUrl`/`styleUrl`.
 */
export function readComponent(relativeTsPath: string): string {
  const absolute = resolve(root, relativeTsPath);
  const base = absolute.replace(/\.ts$/, '');
  const parts = [readFileSync(absolute, 'utf8')];
  for (const extension of ['.html', '.css']) {
    const path = `${base}${extension}`;
    if (existsSync(path)) parts.push(readFileSync(path, 'utf8'));
  }
  return parts.join('\n');
}

/**
 * Component templates and stylesheets live beside their `.ts` file once
 * extracted to `templateUrl`/`styleUrl`. Angular's JIT compiler under Vitest
 * cannot fetch them, so the global setup resolves pending component resources
 * from disk before each test. Every extracted file has a unique basename.
 */
const componentResources = new Map<string, string>();
function walkResources(directory: string): void {
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) walkResources(path);
    else if (/\.component\.(html|css)$/.test(entry)) componentResources.set(basename(path), path);
  }
}
walkResources(resolve(root, 'src/app'));

export async function resolveTestComponentResources(): Promise<void> {
  await resolveComponentResources(async (url) => {
    const path = componentResources.get(basename(url));
    if (!path) throw new Error(`Unknown component resource: ${url}`);
    return readFileSync(path, 'utf8');
  });
}
