#!/usr/bin/env node
/**
 * Builds every Linux installer DeepWork ships — the Debian package, the RPM and
 * the portable AppImage — from one command, with the mistakes that cost a build
 * caught first.
 *
 * `tauri build` alone will happily start a three-minute Rust compile before it
 * discovers that Node is a patch too old, or that the machine is missing
 * WebKitGTK, and then stop halfway through bundling because GitHub timed out
 * downloading an AppImage tool. The flags are also easy to misremember:
 * `--bundles deb,appimage` is a list, not three arguments, and `--target` is
 * only needed for the artefact path the docs describe. This script owns all of
 * that, so the command is `npm run build:linux` and nothing else.
 *
 * It also refuses to run anywhere but Linux: Tauri does not cross-compile, and
 * a Windows shell that reaches this script is a mistake worth naming.
 *
 * Usage:
 *
 *   npm run build:linux                  # .deb, .rpm and .AppImage
 *   npm run build:linux -- --debug       # the same, unoptimised
 *   npm run build:linux -- --bundles deb # a narrower list, passed through
 *
 * Extra arguments after `--` go to `tauri build` unchanged. Passing `--bundles`
 * yourself replaces the default list rather than duplicating it.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The triple the other build scripts and the release CI use. Native builds do
 * not strictly need it, but keeping it means `npm run build:linux` and
 * `npm run tauri:build -- --target x86_64-unknown-linux-gnu` write to the same
 * directory, which is the one the README and the update notes describe.
 */
const DEFAULT_TARGET = 'x86_64-unknown-linux-gnu';

/** The three formats this repository publishes for Linux, in the order shown. */
const BUNDLES = ['deb', 'rpm', 'appimage'];

/**
 * Each pkg-config module Tauri links against, with the Debian/Ubuntu package
 * that provides it. `patchelf` is a program rather than a module, so it is
 * checked separately.
 *
 * `libfuse2` is deliberately absent: the bundler runs `linuxdeploy` with
 * `--appimage-extract-and-run`, so an AppImage can be built on a machine with
 * no FUSE at all. Only *running* an AppImage wants FUSE.
 */
const PACKAGES = [
  { module: 'webkit2gtk-4.1', package: 'libwebkit2gtk-4.1-dev' },
  { module: 'gtk+-3.0', package: 'libgtk-3-dev' },
  { module: 'librsvg-2.0', package: 'librsvg2-dev' },
  { module: 'ayatana-appindicator3-0.1', package: 'libayatana-appindicator3-dev' },
];

const extras = process.argv.slice(2);

if (extras.includes('--help') || extras.includes('-h')) {
  console.log('Usage: npm run build:linux [-- <tauri build arguments>]');
  console.log('');
  console.log(`Builds ${BUNDLES.join(', ')} for ${DEFAULT_TARGET}.`);
  process.exit(0);
}

failOnWrongPlatform();
const target = optionValue('--target') ?? DEFAULT_TARGET;
const profile = extras.includes('--debug') ? 'debug' : 'release';
const bundleRoot = join(ROOT, 'src-tauri', 'target', target, profile, 'bundle');

failOnUnsupportedNode();
failOnMissingTools();
failOnMissingPackages();

const args = ['run', 'tauri:build', '--'];

// `--target` and `--bundles` in the extra arguments are the user's choice; not
// adding a second copy keeps clap from seeing the flag twice and guessing.
if (!hasOption('--target')) args.push('--target', target);
if (!hasOption('--bundles') && !hasOption('-b')) args.push('--bundles', BUNDLES.join(','));
args.push(...extras);

console.log(`Building ${BUNDLES.join(', ')} for ${target} (${profile})…\n`);
const build = spawnSync('npm', args, { cwd: ROOT, stdio: 'inherit', env: process.env });

if (build.error) {
  console.error(`Could not start npm: ${build.error.message}`);
  process.exit(1);
}
if (build.status !== 0) {
  console.error('');
  console.error('The build failed. Its own message above says why; if it mentions a');
  console.error('download timeout for AppRun or linuxdeploy, rerun the same command —');
  console.error('Tauri caches those tools in ~/.cache/tauri once one download succeeds.');
  process.exit(build.status ?? 1);
}

if (extras.includes('--no-bundle')) {
  process.exit(0);
}
report();
process.exit(0);

/** Tauri compiles for the host only; another operating system is the wrong machine. */
function failOnWrongPlatform() {
  if (process.platform === 'linux') return;
  console.error('This builds Linux installers, so it has to run on Linux.');
  console.error('On Windows that means WSL, for example:');
  console.error(
    '  wsl -d Ubuntu-24.04 -- bash -lc "cd ~/projects/deepwork && npm run build:linux"',
  );
  process.exit(1);
}

/**
 * The Angular CLI refuses to build below the range `package.json` states, and
 * that refusal arrives after the Rust side may already have started. Parsing
 * the same `engines.node` string keeps this check and the real requirement from
 * drifting apart.
 */
function failOnUnsupportedNode() {
  const engines = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).engines?.node;
  const current = process.versions.node;
  if (!engines || satisfies(current, engines)) return;

  console.error(`Node ${current} is outside the range this project supports: ${engines}.`);
  console.error('If nvm is installed, this picks the version the repository pins:');
  console.error('  nvm install && nvm use');
  process.exit(1);
}

/** Rust and the two small programs the bundler shells out to. */
function failOnMissingTools() {
  const tools = [
    { program: 'cargo', hint: 'install Rust from https://rustup.rs' },
    { program: 'pkg-config', apt: 'pkg-config' },
    { program: 'patchelf', apt: 'patchelf' },
  ];
  const missing = tools.filter(({ program }) => !hasProgram(program));

  if (missing.length === 0) return;

  console.error('Missing build tools:');
  for (const { program, hint, apt } of missing) {
    console.error(`  ${program} — ${hint ?? `install ${apt}`}`);
  }

  const packages = missing.flatMap(({ apt }) => (apt ? [apt] : []));
  if (packages.length > 0) {
    console.error('');
    console.error('On Debian/Ubuntu:');
    console.error(`  sudo apt install -y ${packages.join(' ')}`);
  }
  process.exit(1);
}

/**
 * The libraries Tauri links against. Checking them here turns a linker error
 * deep in the compile into a list of packages to install, and a package that is
 * present but from the wrong ABI — webkit2gtk 4.0 instead of 4.1 — is named the
 * same way.
 */
function failOnMissingPackages() {
  const missing = PACKAGES.filter(({ module }) => !pkgConfigHas(module));

  if (missing.length === 0) return;

  console.error('Missing Linux build libraries:');
  for (const { module, package: name } of missing) console.error(`  ${module} — ${name}`);
  console.error('');
  console.error('On Debian/Ubuntu:');
  console.error(`  sudo apt install -y ${missing.map(({ package: name }) => name).join(' ')}`);
  process.exit(1);
}

/** Prints the files this run produced, and how to reach them from Windows. */
function report() {
  if (!existsSync(bundleRoot)) {
    console.log(`No bundle directory at ${relative(ROOT, bundleRoot)} — nothing to list.`);
    return;
  }

  const found = [];
  for (const bundle of BUNDLES) {
    const directory = join(bundleRoot, bundle);
    if (!existsSync(directory)) continue;
    for (const entry of readdirSync(directory)) {
      const file = join(directory, entry);
      const details = statSync(file);
      if (details.isFile()) {
        found.push({ bundle, file, size: details.size });
      }
    }
  }

  console.log('');
  if (found.length === 0) {
    console.log('The build finished but produced no installer files.');
    return;
  }

  console.log(`Built ${found.length} installer${found.length === 1 ? '' : 's'}:`);
  for (const { bundle, file, size } of found) {
    console.log(`  ${bundle.padEnd(9)} ${humanSize(size).padStart(9)}  ${relative(ROOT, file)}`);
  }

  // WSL exposes the Linux filesystem under \\wsl.localhost; printing it saves
  // guessing at the distro name and the share path when copying an installer out.
  const distro = process.env['WSL_DISTRO_NAME'];
  if (distro) {
    const windowsPath = `\\\\wsl.localhost\\${distro}${bundleRoot.replaceAll('/', '\\')}`;
    console.log('');
    console.log('From Windows:');
    console.log(`  ${windowsPath}`);
  }
}

/** Whether `version` satisfies a range made of `||`, `^`, `~` and comparisons. */
function satisfies(version, range) {
  const current = version.split('.').map(Number);
  return range.split('||').some((part) =>
    part
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .every((clause) => satisfiesClause(current, clause)),
  );
}

function satisfiesClause(current, clause) {
  const match = /^(>=|<=|>|<|=|\^|~)?(\d+\.\d+\.\d+)$/.exec(clause);
  if (!match) return true;

  const [, operator = '=', raw] = match;
  const wanted = raw.split('.').map(Number);
  const order = compare(current, wanted);

  switch (operator) {
    case '>=':
      return order >= 0;
    case '>':
      return order > 0;
    case '<=':
      return order <= 0;
    case '<':
      return order < 0;
    case '^':
      return order >= 0 && current[0] === wanted[0];
    case '~':
      return order >= 0 && current[0] === wanted[0] && current[1] === wanted[1];
    default:
      return order === 0;
  }
}

function compare(left, right) {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return 0;
}

function hasProgram(program) {
  return spawnSync('which', [program], { stdio: 'ignore' }).status === 0;
}

function pkgConfigHas(module) {
  return spawnSync('pkg-config', ['--exists', module], { stdio: 'ignore' }).status === 0;
}

function hasOption(flag) {
  return extras.some((argument) => argument === flag || argument.startsWith(`${flag}=`));
}

function optionValue(flag) {
  const inline = extras.find((argument) => argument.startsWith(`${flag}=`));
  if (inline) return inline.slice(flag.length + 1);
  const index = extras.lastIndexOf(flag);
  return index === -1 ? undefined : extras[index + 1];
}

function humanSize(bytes) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}
