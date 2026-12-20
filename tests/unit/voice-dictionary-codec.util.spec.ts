import { describe, expect, it } from 'vitest';
import {
  decodeDictionaryBuffer,
  encodeDictionaryBuffer,
} from '../../src/app/core/utils/voice-dictionary-codec.util';
import { VOICE_DICTIONARY } from '../../src/app/core/utils/voice-dictionary.data';
import type { VoiceDictionaryEntry } from '../../src/app/core/models/voice.model';

const ENTRY: VoiceDictionaryEntry = {
  id: 'task',
  category: 'deepwork',
  translations: {
    en: 'task',
    hi: 'कार्य',
    es: 'tarea',
    fr: 'tâche',
    de: 'Aufgabe',
    pt: 'tarefa',
    ja: 'タスク',
    zh: '任务',
    ar: 'مهمة',
  },
};

function encodeRaw(
  entries: Array<{ id: string; category: number; values: string[] }>,
  options: {
    magic?: number[];
    version?: number;
    count?: number;
    trailing?: number[];
    rawUtf8?: boolean;
  } = {},
): Uint8Array {
  const bytes: number[] = [...(options.magic ?? [0x44, 0x57, 0x46, 0x31]), options.version ?? 1];
  const count = options.count ?? entries.length;
  bytes.push(count & 0xff, (count >> 8) & 0xff, (count >> 16) & 0xff, (count >> 24) & 0xff);
  const encoder = new TextEncoder();
  const write = (value: string): void => {
    const data = encoder.encode(value);
    bytes.push(data.length & 0xff, (data.length >> 8) & 0xff, ...data);
  };
  for (const entry of entries) {
    if (entry.id === '__RAW__') {
      // id length 1 + invalid UTF-8 byte.
      bytes.push(1, 0, 0xff);
    } else {
      write(entry.id);
    }
    bytes.push(entry.category);
    for (const value of entry.values) write(value);
  }
  if (options.trailing) bytes.push(...options.trailing);
  return new Uint8Array(bytes);
}

describe('DWF1 dictionary binary cache', () => {
  it('round-trips a single entry and the entire embedded dictionary', () => {
    const single = encodeDictionaryBuffer([ENTRY]);
    expect(String.fromCharCode(...single.slice(0, 4))).toBe('DWF1');
    expect(decodeDictionaryBuffer(single)).toEqual([ENTRY]);

    const full = encodeDictionaryBuffer(VOICE_DICTIONARY);
    expect(full.length).toBeGreaterThan(1000);
    expect(decodeDictionaryBuffer(full)).toEqual(VOICE_DICTIONARY);
    expect(decodeDictionaryBuffer(encodeDictionaryBuffer([]))).toEqual([]);
  });

  it('keeps missing translations as empty strings', () => {
    const entry = { ...ENTRY, id: 'sparse', translations: { ...ENTRY.translations, hi: '' } };
    expect(decodeDictionaryBuffer(encodeDictionaryBuffer([entry]))[0].translations.hi).toBe('');
  });

  it('rejects malformed headers, versions and counts', () => {
    expect(() => decodeDictionaryBuffer(new Uint8Array([1, 2, 3]))).toThrow(/too small/i);
    expect(() => decodeDictionaryBuffer(encodeRaw([], { magic: [1, 2, 3, 4] }))).toThrow(
      /unknown signature/i,
    );
    expect(() => decodeDictionaryBuffer(encodeRaw([], { version: 2 }))).toThrow(/version 2/i);
    expect(() => decodeDictionaryBuffer(encodeRaw([], { count: 200_000 }))).toThrow(
      /unreasonable entry count/i,
    );
  });

  it('rejects truncated strings and corrupted payloads', () => {
    const valid = encodeDictionaryBuffer([ENTRY]);
    expect(() => decodeDictionaryBuffer(valid.slice(0, 6))).toThrow(/too small/i);
    expect(() => decodeDictionaryBuffer(valid.slice(0, 12))).toThrow(/truncated/i);
    expect(() => decodeDictionaryBuffer(valid.slice(0, 20))).toThrow(/truncated/i);

    const invalidCategory = encodeRaw([{ id: 'x', category: 99, values: [''] }]);
    expect(() => decodeDictionaryBuffer(invalidCategory)).toThrow(/unknown category/i);

    const invalidUtf8 = encodeRaw([{ id: '__RAW__', category: 0, values: [] }]);
    expect(() => decodeDictionaryBuffer(invalidUtf8)).toThrow(/invalid UTF-8/i);

    const trailing = encodeRaw([], { trailing: [1] });
    expect(() => decodeDictionaryBuffer(trailing)).toThrow(/trailing bytes/i);
  });
});
