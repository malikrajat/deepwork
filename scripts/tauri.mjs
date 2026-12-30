#!/usr/bin/env node
/**
 * Runs the local Tauri CLI with the embedded whisper.cpp build dependency ready.
 *
 * whisper-rs-sys compiles whisper.cpp with CMake during `cargo build`. Visual
 * Studio Build Tools install CMake outside PATH, so this wrapper locates that
 * copy (or a CMAKE env override) and only then starts Tauri. Every argument is
 * passed through to `tauri` unchanged.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function cmakeOnPath() {
  const probe = spawnSync('cmake', ['--version'], { stdio: 'ignore' });
  return probe.status === 0;
}

function visualStudioCmakeCandidates() {
  if (process.platform !== 'win32') return [];

  const candidates = [];
  const vswhere = path.join(
    process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)',
    'Microsoft Visual Studio',
    'Installer',
    'vswhere.exe',
  );
  if (existsSync(vswhere)) {
    const found = spawnSync(
      vswhere,
      ['-latest', '-products', '*', '-property', 'installationPath'],
      {
        encoding: 'utf8',
      },
    );
    for (const line of (found.stdout ?? '').split(/\r?\n/)) {
      const installed = line.trim();
      if (!installed) continue;
      candidates.push(
        path.join(
          installed,
          'Common7',
          'IDE',
          'CommonExtensions',
          'Microsoft',
          'CMake',
          'CMake',
          'bin',
          'cmake.exe',
        ),
      );
    }
  }

  for (const programFiles of [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]) {
    if (!programFiles) continue;
    for (const year of ['2022', '2026']) {
      for (const edition of ['BuildTools', 'Community', 'Professional', 'Enterprise']) {
        candidates.push(
          path.join(
            programFiles,
            'Microsoft Visual Studio',
            year,
            edition,
            'Common7',
            'IDE',
            'CommonExtensions',
            'Microsoft',
            'CMake',
            'CMake',
            'bin',
            'cmake.exe',
          ),
        );
      }
    }
  }
  return candidates;
}

function findCmake() {
  const candidates = [
    ...visualStudioCmakeCandidates(),
    '/opt/homebrew/bin/cmake',
    '/usr/local/bin/cmake',
    '/Applications/CMake.app/Contents/bin/cmake',
  ];
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

const env = { ...process.env };
const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path') ?? 'PATH';
const configured = env.CMAKE && existsSync(env.CMAKE) ? env.CMAKE : null;
if (!configured) delete env.CMAKE;

const cmake = configured ?? (cmakeOnPath() ? null : findCmake());
if (!cmake && !env.CMAKE && !cmakeOnPath()) {
  console.error(
    'CMake 3.22+ is required to build the embedded whisper.cpp speech engine. Install CMake or set CMAKE to its executable, then run this command again.',
  );
  process.exit(1);
}
if (cmake) {
  env.CMAKE = cmake;
  env[pathKey] = `${path.dirname(cmake)}${path.delimiter}${env[pathKey] ?? ''}`;
}

// Packaging bundles the ~181 MB speech model, which is not committed to git.
// Fetch and verify it before a build so a fresh checkout or CI runner cannot
// produce an installer without offline dictation. `tauri dev` stays offline and
// only uses the model if it is already present (`npm run voice:model` to add it).
if (process.argv.slice(2).includes('build')) {
  const fetchModel = spawnSync(
    process.execPath,
    [path.join(ROOT, 'scripts', 'fetch-voice-model.mjs')],
    { cwd: ROOT, env, stdio: 'inherit' },
  );
  if (fetchModel.error) {
    console.error(`Could not fetch the bundled voice model: ${fetchModel.error.message}`);
    process.exit(1);
  }
  if (fetchModel.status !== 0) {
    console.error(
      'The bundled voice model is required for a Tauri build. Run `npm run voice:model` or see SETUP.md.',
    );
    process.exit(fetchModel.status ?? 1);
  }
}

const cli = path.join(ROOT, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
const child = spawn(process.execPath, [cli, ...process.argv.slice(2)], {
  cwd: process.cwd(),
  env,
  stdio: 'inherit',
});

child.on('error', (error) => {
  console.error(`Could not start the Tauri CLI: ${error.message}`);
  process.exit(1);
});
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
