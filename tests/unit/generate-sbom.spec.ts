import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');
const SCRIPT = resolve(ROOT, 'scripts/generate-sbom.mjs');

describe('generate-sbom script', () => {
  it('emits a CycloneDX SBOM covering npm production dependencies and Cargo crates', () => {
    const dir = mkdtempSync(join(tmpdir(), 'deepwork-sbom-'));
    const output = join(dir, 'nested', 'sbom.cdx.json');
    try {
      execFileSync(process.execPath, [SCRIPT, '--output', output], {
        cwd: ROOT,
        encoding: 'utf8',
      });
      const sbom = JSON.parse(readFileSync(output, 'utf8')) as {
        bomFormat: string;
        specVersion: string;
        serialNumber: string;
        metadata: { component: { name: string; version: string }; properties: unknown[] };
        components: Array<{ name: string; version: string; purl: string; type: string }>;
      };
      const appVersion = (
        JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
          version: string;
        }
      ).version;

      expect(sbom.bomFormat).toBe('CycloneDX');
      expect(sbom.specVersion).toBe('1.4');
      expect(sbom.serialNumber).toMatch(
        /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      expect(sbom.metadata.component).toMatchObject({ name: 'DeepWork', version: appVersion });
      expect(sbom.metadata.properties.length).toBeGreaterThanOrEqual(2);

      const names = new Set(sbom.components.map((component) => component.name));
      expect(names.has('@angular/core')).toBe(true);
      expect(names.has('@tauri-apps/api')).toBe(true);
      expect(names.has('serde')).toBe(true);
      expect(names.has('whisper-rs-sys')).toBe(true);
      // Dev-only test tooling is not part of the shipped runtime inventory.
      expect(names.has('vitest')).toBe(false);
      // The workspace crate itself is represented by metadata.component, not a duplicate.
      expect(names.has('deepwork')).toBe(false);

      const refs = sbom.components.map((component) => component.purl);
      expect(new Set(refs).size).toBe(refs.length);
      expect(sbom.components.every((component) => component.type === 'library')).toBe(true);
      expect(sbom.components.some((component) => component.purl.startsWith('pkg:cargo/'))).toBe(
        true,
      );
      expect(sbom.components.some((component) => component.purl.startsWith('pkg:npm/'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
