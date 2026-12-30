#!/usr/bin/env node
/**
 * Generates a CycloneDX 1.4 SBOM for a DeepWork release.
 *
 * The inventory is read from the two lockfiles that govern what ships:
 * `package-lock.json` (production npm packages; dev-only packages are omitted)
 * and `src-tauri/Cargo.lock` (all Rust crates in the desktop build closure,
 * including the vendored `whisper-rs-sys`). The bundled speech model is recorded
 * in `metadata.properties` with the same pinned SHA-256 the build verifier uses.
 *
 * Usage:
 *
 *   node scripts/generate-sbom.mjs --output installers/sbom.cdx.json
 *   node scripts/generate-sbom.mjs            # JSON on stdout
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BUNDLED_VOICE_MODEL = {
  file: 'ggml-small-q5_1.bin',
  bytes: 190_085_487,
  sha256: 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb',
};
const INTEGRITY_ALGORITHMS = { sha512: 'SHA-512', sha256: 'SHA-256', sha1: 'SHA-1' };

function npmPurl(name, version) {
  const encodedName = name.startsWith('@')
    ? `%40${name.slice(1).split('/').map(encodeURIComponent).join('/')}`
    : encodeURIComponent(name);
  return `pkg:npm/${encodedName}@${encodeURIComponent(version)}`;
}

function cargoPurl(name, version) {
  return `pkg:cargo/${encodeURIComponent(name)}@${encodeURIComponent(version)}`;
}

function npmPackageName(lockPath) {
  const marker = 'node_modules/';
  const relativePath = lockPath.slice(lockPath.lastIndexOf(marker) + marker.length);
  const parts = relativePath.split('/');
  return relativePath.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

function hashesFromIntegrity(integrity) {
  if (typeof integrity !== 'string') return undefined;
  for (const token of integrity.trim().split(/\s+/)) {
    const match = /^(sha512|sha256|sha1)-(.+)$/.exec(token);
    if (!match) continue;
    const algorithm = INTEGRITY_ALGORITHMS[match[1]];
    try {
      const content = Buffer.from(match[2], 'base64').toString('hex');
      if (content) return [{ alg: algorithm, content }];
    } catch {
      // Ignore a malformed integrity entry; the package is still inventoried.
    }
  }
  return undefined;
}

function npmComponents(packageLock) {
  const components = new Map();
  for (const [lockPath, entry] of Object.entries(packageLock.packages ?? {})) {
    if (!lockPath.includes('node_modules/') || typeof entry?.version !== 'string') continue;
    if (entry.dev === true || entry.link === true) continue;
    const name = npmPackageName(lockPath);
    const purl = npmPurl(name, entry.version);
    if (components.has(purl)) continue;
    const component = {
      type: 'library',
      'bom-ref': purl,
      name,
      version: entry.version,
      purl,
      scope: entry.optional === true ? 'optional' : 'required',
      properties: [{ name: 'deepwork:ecosystem', value: 'npm' }],
    };
    if (typeof entry.license === 'string' && entry.license.trim()) {
      component.licenses = [{ license: { id: entry.license.trim() } }];
    }
    const hashes = hashesFromIntegrity(entry.integrity);
    if (hashes) component.hashes = hashes;
    components.set(purl, component);
  }
  return components;
}

function parseCargoLock(text) {
  const packages = [];
  let current = null;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '[[package]]') {
      current = {};
      packages.push(current);
      continue;
    }
    if (line.startsWith('[')) {
      current = null;
      continue;
    }
    if (!current) continue;
    const match = /^([a-z_]+)\s*=\s*"([^"]*)"$/.exec(line);
    if (match) current[match[1]] = match[2];
  }
  return packages.filter((entry) => entry.name && entry.version);
}

function cargoComponents(cargoLockText) {
  const components = new Map();
  for (const entry of parseCargoLock(cargoLockText)) {
    // The workspace package itself is the application component in metadata.
    if (entry.name === 'deepwork' && !entry.source) continue;
    const purl = cargoPurl(entry.name, entry.version);
    if (components.has(purl)) continue;
    const component = {
      type: 'library',
      'bom-ref': purl,
      name: entry.name,
      version: entry.version,
      purl,
      scope: 'required',
      properties: [{ name: 'deepwork:ecosystem', value: 'cargo' }],
    };
    if (typeof entry.source === 'string' && entry.source) {
      component.properties.push({ name: 'deepwork:cargoSource', value: entry.source });
    }
    if (/^[0-9a-f]{64}$/i.test(entry.checksum ?? '')) {
      component.hashes = [{ alg: 'SHA-256', content: entry.checksum.toLowerCase() }];
    }
    components.set(purl, component);
  }
  return components;
}

export function generateSbom(options = {}) {
  const root = options.root ?? ROOT;
  const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const npmLock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
  const cargoLock = readFileSync(join(root, 'src-tauri', 'Cargo.lock'), 'utf8');

  const npm = npmComponents(npmLock);
  const cargo = cargoComponents(cargoLock);
  const components = [...npm.values(), ...cargo.values()].sort(
    (left, right) =>
      left.name.localeCompare(right.name) || left.version.localeCompare(right.version),
  );
  const seed = createHash('sha256')
    .update(`${packageJson.name}@${packageJson.version}\n`)
    .update(components.map((component) => component['bom-ref']).join('\n'))
    .digest('hex');
  const serialNumber = `urn:uuid:${seed.slice(0, 8)}-${seed.slice(8, 12)}-4${seed.slice(13, 16)}-8${seed.slice(17, 20)}-${seed.slice(20, 32)}`;

  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.4',
    serialNumber,
    version: 1,
    metadata: {
      timestamp: options.timestamp ?? new Date().toISOString(),
      tools: [{ vendor: 'DeepWork', name: 'generate-sbom', version: '1.0.0' }],
      component: {
        type: 'application',
        name: 'DeepWork',
        version: packageJson.version,
      },
      properties: [
        {
          name: 'deepwork:repository',
          value: packageJson.repository?.url ?? 'https://github.com/malikrajat/deepwork',
        },
        {
          name: 'deepwork:bundledVoiceModel',
          value: `${BUNDLED_VOICE_MODEL.file}@sha256:${BUNDLED_VOICE_MODEL.sha256} (${BUNDLED_VOICE_MODEL.bytes} bytes)`,
        },
      ],
    },
    components,
    _counts: { npm: npm.size, cargo: cargo.size },
  };
}

function main() {
  const args = process.argv.slice(2);
  const outputIndex = args.indexOf('--output');
  const output = outputIndex >= 0 ? args[outputIndex + 1] : null;
  if (outputIndex >= 0 && !output) {
    console.error('--output requires a path');
    process.exit(1);
  }

  const sbom = generateSbom();
  const counts = sbom._counts;
  delete sbom._counts;
  const json = `${JSON.stringify(sbom, null, 2)}\n`;

  if (output) {
    const target = resolve(output);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, json, 'utf8');
    console.log(
      `Wrote SBOM to ${output} (${counts.npm} npm, ${counts.cargo} cargo components, ${json.length} bytes)`,
    );
  } else {
    process.stdout.write(json);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
