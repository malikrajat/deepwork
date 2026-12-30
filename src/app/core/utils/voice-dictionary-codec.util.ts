import {
  VOICE_LANGUAGE_CODES,
  type VoiceDictionaryCategory,
  type VoiceDictionaryEntry,
  type VoiceLanguageCode,
} from '../models/voice.model';

/**
 * Compact binary dictionary cache (FlatBuffers-style length-prefixed layout).
 *
 * Layout (little-endian):
 *   0..4   magic "DWF1"
 *   4      format version (1)
 *   5..9   entry count (uint32)
 *   each entry:
 *     id        length-prefixed string (uint16 length + UTF-8 bytes)
 *     category  uint8 index into DICTIONARY_CATEGORIES
 *     values    one length-prefixed UTF-8 string per language in VOICE_LANGUAGE_CODES order
 *
 * The codec is deliberately dependency-free so dictionary packs can be cached
 * or exported locally as a small binary blob with zero network access.
 */
const MAGIC = [0x44, 0x57, 0x46, 0x31] as const;
const FORMAT_VERSION = 1;
const DICTIONARY_CATEGORIES: ReadonlyArray<VoiceDictionaryCategory> = [
  'core',
  'deepwork',
  'phrases',
  'dates',
  'commands',
];
const textEncoder = new TextEncoder();

function writeString(bytes: number[], value: string): void {
  const encoded = textEncoder.encode(value);
  if (encoded.length > 0xffff) throw new Error('Dictionary text is too long for one entry.');
  bytes.push(encoded.length & 0xff, (encoded.length >> 8) & 0xff);
  for (const byte of encoded) bytes.push(byte);
}

/** Encode dictionary entries into the compact local binary cache format. */
export function encodeDictionaryBuffer(entries: ReadonlyArray<VoiceDictionaryEntry>): Uint8Array {
  const bytes: number[] = [...MAGIC, FORMAT_VERSION];
  bytes.push(
    entries.length & 0xff,
    (entries.length >> 8) & 0xff,
    (entries.length >> 16) & 0xff,
    (entries.length >> 24) & 0xff,
  );
  for (const entry of entries) {
    writeString(bytes, entry.id);
    const categoryIndex = DICTIONARY_CATEGORIES.indexOf(entry.category);
    bytes.push(categoryIndex < 0 ? 0 : categoryIndex);
    for (const language of VOICE_LANGUAGE_CODES) {
      writeString(bytes, entry.translations[language] ?? '');
    }
  }
  return new Uint8Array(bytes);
}

class ByteReader {
  private offset = 0;
  private readonly view: DataView;

  constructor(
    private readonly bytes: Uint8Array,
    private readonly decoder: TextDecoder,
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get remaining(): number {
    return this.bytes.length - this.offset;
  }

  byte(): number {
    if (this.remaining < 1) throw new Error('Dictionary cache is truncated.');
    return this.bytes[this.offset++];
  }

  uint32(): number {
    if (this.remaining < 4) throw new Error('Dictionary cache is truncated.');
    const value = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return value;
  }

  string(): string {
    if (this.remaining < 2) throw new Error('Dictionary cache is truncated.');
    const length = this.bytes[this.offset] | (this.bytes[this.offset + 1] << 8);
    this.offset += 2;
    if (this.remaining < length) throw new Error('Dictionary cache is truncated.');
    const slice = this.bytes.subarray(this.offset, this.offset + length);
    this.offset += length;
    try {
      return this.decoder.decode(slice);
    } catch {
      throw new Error('Dictionary cache contains invalid UTF-8 text.');
    }
  }

  onlyRemainingWhitespace(): boolean {
    return this.remaining === 0;
  }
}

/** Decode a local binary dictionary buffer, rejecting malformed or truncated data. */
export function decodeDictionaryBuffer(buffer: Uint8Array): VoiceDictionaryEntry[] {
  if (buffer.length < 9) throw new Error('Dictionary cache is too small to contain a header.');
  for (let i = 0; i < MAGIC.length; i++) {
    if (buffer[i] !== MAGIC[i]) throw new Error('Dictionary cache has an unknown signature.');
  }
  const reader = new ByteReader(buffer.subarray(4), new TextDecoder('utf-8', { fatal: true }));
  const version = reader.byte();
  if (version !== FORMAT_VERSION) {
    throw new Error(`Unsupported dictionary cache version ${version}.`);
  }
  const count = reader.uint32();
  if (count > 100_000) throw new Error('Dictionary cache declares an unreasonable entry count.');
  const entries: VoiceDictionaryEntry[] = [];
  for (let index = 0; index < count; index++) {
    const id = reader.string();
    const category = DICTIONARY_CATEGORIES[reader.byte()];
    if (!category) throw new Error('Dictionary cache contains an unknown category.');
    const translations = {} as Record<VoiceLanguageCode, string>;
    for (const language of VOICE_LANGUAGE_CODES) {
      translations[language] = reader.string();
    }
    entries.push({ id, category, translations });
  }
  if (!reader.onlyRemainingWhitespace()) {
    throw new Error('Dictionary cache has trailing bytes.');
  }
  return entries;
}
