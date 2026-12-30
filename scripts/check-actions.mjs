#!/usr/bin/env node
/**
 * Keeps GitHub Actions supply-chain references immutable.
 *
 * A mutable tag such as `actions/checkout@v4` can be moved by whoever owns the
 * action repository; pinning `uses:` to a full 40-character commit SHA means
 * the workflow runs exactly the reviewed code until someone deliberately updates
 * the pin. Version comments (`# v4`) stay beside each pin for humans.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WORKFLOWS = join(ROOT, '.github', 'workflows');
const SHA = /^[0-9a-f]{40}$/;
const USES = /^\s*(?:-\s*)?uses:\s*([^\s#]+)/;

const problems = [];
let checked = 0;

for (const name of readdirSync(WORKFLOWS).filter((file) => /\.ya?ml$/i.test(file))) {
  const file = join(WORKFLOWS, name);
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, index) => {
    const match = USES.exec(line);
    if (!match) return;
    const reference = match[1];
    if (reference.startsWith('./') || reference.startsWith('docker://')) return;
    checked += 1;
    const separator = reference.lastIndexOf('@');
    const version = separator >= 0 ? reference.slice(separator + 1) : '';
    if (separator <= 0 || !SHA.test(version)) {
      problems.push(
        `${relative(ROOT, file).replace(/\\/g, '/')}:${index + 1}: ${reference} is not pinned to a 40-character commit SHA`,
      );
    }
  });
}

if (problems.length > 0) {
  console.error('Unpinned GitHub Actions references found:');
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}

console.log(`Every GitHub Actions reference is pinned to a commit SHA (${checked} checked).`);
