#!/usr/bin/env node
/**
 * Fetches and verifies the bundled Whisper.cpp speech model.
 *
 * The ~181 MB GGML model is too large for git (GitHub rejects files over
 * 100 MB), so a fresh checkout does not contain it. Packaging without it would
 * either fail at bundling or ship an installer whose offline dictation cannot
 * work, so the model is downloaded from its pinned upstream location and
 * checked against the SHA-256 recorded here before it is written to
 * `src-tauri/resources/voice/models/ggml-small-q5_1.bin`.
 *
 * Usage:
 *
 *   npm run voice:model          # download if missing or mismatched
 *   npm run voice:model:check    # verify an existing file, no network
 *
 * `npm run tauri:build` and the installer CI job run this automatically.
 * A manually supplied file at the same path is accepted only when its size and
 * SHA-256 match the pin; otherwise it is replaced by the verified download (or
 * reported by `--check`).
 */
import { createHash } from 'node:crypto';
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = join(ROOT, 'src-tauri', 'resources', 'voice', 'models', 'ggml-small-q5_1.bin');
const TEMP = `${TARGET}.download`;
const SOURCE_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin';
const EXPECTED_SHA256 = 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb';
const EXPECTED_BYTES = 190_085_487;
const TIMEOUT_MS = 20 * 60 * 1000;
const displayPath = relative(ROOT, TARGET).replace(/\\/g, '/');
const checkOnly = process.argv.includes('--check');

async function sha256File(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

async function main() {
  if (existsSync(TARGET)) {
    const size = statSync(TARGET).size;
    const digest = await sha256File(TARGET);
    if (size === EXPECTED_BYTES && digest === EXPECTED_SHA256) {
      console.log(`Voice model ready: ${displayPath} (${size} bytes, sha256 ${digest})`);
      return;
    }
    const detail = `${displayPath} has ${size} bytes and sha256 ${digest}, expected ${EXPECTED_BYTES} bytes and sha256 ${EXPECTED_SHA256}`;
    if (checkOnly) {
      console.error(`Voice model mismatch: ${detail}`);
      process.exit(1);
    }
    console.warn(`Voice model mismatch (${detail}); downloading the pinned copy.`);
  } else if (checkOnly) {
    console.error(`Voice model missing: ${displayPath}. Run \`npm run voice:model\` first.`);
    process.exit(1);
  }

  mkdirSync(dirname(TARGET), { recursive: true });
  rmSync(TEMP, { force: true });

  console.log(`Downloading ${SOURCE_URL} (~181 MB)...`);
  const response = await fetch(SOURCE_URL, {
    redirect: 'follow',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok || !response.body) {
    throw new Error(`upstream answered HTTP ${response.status}`);
  }

  const hash = createHash('sha256');
  let bytes = 0;
  const meter = new Transform({
    transform(chunk, _encoding, callback) {
      hash.update(chunk);
      bytes += chunk.length;
      callback(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body), meter, createWriteStream(TEMP));

  const digest = hash.digest('hex');
  if (bytes !== EXPECTED_BYTES || digest !== EXPECTED_SHA256) {
    rmSync(TEMP, { force: true });
    throw new Error(
      `downloaded file failed verification: got ${bytes} bytes and sha256 ${digest}, expected ${EXPECTED_BYTES} bytes and sha256 ${EXPECTED_SHA256}`,
    );
  }

  // Replace only after the temporary copy is verified, so a failed download
  // never deletes a previously working model.
  rmSync(TARGET, { force: true });
  renameSync(TEMP, TARGET);
  console.log(`Voice model saved: ${displayPath} (${bytes} bytes, sha256 ${digest})`);
}

try {
  await main();
} catch (error) {
  rmSync(TEMP, { force: true });
  console.error(
    `Voice model fetch failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  console.error(
    'Place a valid ggml-small-q5_1.bin at ' +
      `${displayPath} manually or retry with network access (see SETUP.md).`,
  );
  process.exit(1);
}
