import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_VOCABULARY_TERMS,
  allVocabularyEntries,
  applyVocabularyCorrections,
  buildVocabularyBiasPrompt,
  buildVocabularyBiasTokens,
  builtInVocabularyEntries,
  extractVocabularySuggestions,
  sanitizeVocabulary,
  sanitizeVocabularyEntry,
} from '../../src/app/core/utils/voice-vocabulary.util';
import type { VoiceVocabularyEntry } from '../../src/app/core/models/voice.model';

function makeEntry(overrides: Partial<VoiceVocabularyEntry> = {}): VoiceVocabularyEntry {
  return {
    id: 'vocab:1',
    term: 'Kubernetes',
    weight: 7,
    kind: 'technical',
    language: 'en',
    variants: ['cooper netties', 'kuber netties'],
    builtIn: false,
    ...overrides,
  };
}

describe('custom vocabulary', () => {
  it('ships deterministic built-in DeepWork terms', () => {
    expect(BUILT_IN_VOCABULARY_TERMS.length).toBeGreaterThan(10);
    const first = builtInVocabularyEntries();
    const second = builtInVocabularyEntries();
    expect(first).toEqual(second);
    expect(first.every((entry) => entry.builtIn)).toBe(true);
    expect(first.map((entry) => entry.id)).toContain('builtin:deepwork');
    expect(new Set(first.map((entry) => entry.id)).size).toBe(first.length);
    expect(first.find((entry) => entry.term === 'DeepWork')?.variants).toContain('deep work');
  });

  it('sanitises one vocabulary entry with clamps and defaults', () => {
    expect(sanitizeVocabularyEntry(null)).toBeNull();
    expect(sanitizeVocabularyEntry({ term: '   ' })).toBeNull();
    expect(sanitizeVocabularyEntry({ term: 42 })).toBeNull();

    const entry = sanitizeVocabularyEntry(
      {
        term: '  Q3   Roadmap  ',
        weight: 99,
        kind: 'alien',
        language: 'xx',
        variants: [
          ' Q3 roadmap ',
          'q3 roadmap',
          'road map',
          '',
          42,
          'a',
          'b',
          'c',
          'd',
          'e',
          'f',
          'g',
          'h',
        ],
      },
      3,
    );
    expect(entry).toEqual({
      id: 'vocab:q3-roadmap:3',
      term: 'Q3 Roadmap',
      weight: 10,
      kind: 'custom',
      language: 'en',
      variants: ['road map', 'a', 'b', 'c', 'd', 'e', 'f', 'g'],
      builtIn: false,
    });

    const low = sanitizeVocabularyEntry(
      { id: '  x  ', term: 'A\uE000B', weight: -5, kind: 'person' },
      0,
      true,
    );
    expect(low).toEqual({
      id: 'x',
      term: 'AB',
      weight: 1,
      kind: 'person',
      language: 'en',
      variants: [],
      builtIn: true,
    });
    expect(
      sanitizeVocabularyEntry({ term: 'Term', weight: Number.NaN, variants: 'nope' }),
    ).toMatchObject({
      weight: 6,
      variants: [],
      id: 'vocab:term:0',
    });
  });

  it('sanitises arrays with deduplication, filtering and a cap', () => {
    expect(sanitizeVocabulary(null)).toEqual([]);
    expect(sanitizeVocabulary('bad')).toEqual([]);
    const raw = [
      { term: 'Kubernetes', weight: 7 },
      { term: 'kubernetes', weight: 3 },
      null,
      { term: '' },
      { term: 'Aurora', weight: 8 },
    ];
    expect(sanitizeVocabulary(raw).map((entry) => entry.term)).toEqual(['Kubernetes', 'Aurora']);

    const many = Array.from({ length: 230 }, (_, index) => ({ term: `term${index}` }));
    expect(sanitizeVocabulary(many)).toHaveLength(200);
  });

  it('merges built-ins with user entries, letting users override by term', () => {
    const user = [
      makeEntry({ term: 'deepwork', weight: 10, kind: 'custom', variants: ['deep work app'] }),
      makeEntry({ term: 'Aurora', weight: 8 }),
      makeEntry({ term: 'Ignored', builtIn: true }),
    ];
    const merged = allVocabularyEntries(user);
    const deepwork = merged.filter((entry) => entry.term.toLowerCase() === 'deepwork');
    expect(deepwork).toHaveLength(1);
    expect(deepwork[0]).toMatchObject({
      id: 'builtin:deepwork',
      weight: 10,
      kind: 'custom',
      builtIn: true,
    });
    expect(merged.some((entry) => entry.term === 'Aurora')).toBe(true);
    expect(merged.some((entry) => entry.term === 'Ignored')).toBe(false);
    expect(merged.some((entry) => entry.term === 'Pomodoro')).toBe(true);
  });

  it('applies whole-phrase corrections without cascading', () => {
    const entries = [
      makeEntry({ term: 'DeepWork', variants: ['deep work', 'deep-work'] }),
      makeEntry({ term: 'Eisenhower Matrix', variants: ['eisenhower'] }),
      makeEntry({ term: 'Kubernetes', variants: ['cooper netties'] }),
      makeEntry({ term: 'Ignored', variants: ['ignored', 'ignored'] }),
      makeEntry({ term: '', variants: ['x'] }),
    ];
    const result = applyVocabularyCorrections(
      'Deep work app: deep-work sessions, Eisenhower and cooper netties. deep work!',
      entries,
    );
    expect(result.text).toBe(
      'DeepWork app: DeepWork sessions, Eisenhower Matrix and Kubernetes. DeepWork!',
    );
    expect(result.corrections).toContain('deep work → DeepWork');

    expect(applyVocabularyCorrections('', entries)).toEqual({ text: '', corrections: [] });
    expect(applyVocabularyCorrections('plain text', [])).toEqual({
      text: 'plain text',
      corrections: [],
    });
    expect(applyVocabularyCorrections('no matches here', entries).corrections).toEqual([]);
    // Already-correct spelling is untouched.
    const already = applyVocabularyCorrections('DeepWork and Kubernetes', entries);
    expect(already.text).toBe('DeepWork and Kubernetes');
    expect(already.corrections).toEqual([]);
  });

  it('builds deduplicated, weighted bias tokens', () => {
    const tokens = buildVocabularyBiasTokens([
      makeEntry({ term: 'Kubernetes', weight: 9 }),
      makeEntry({ id: '2', term: 'kubernetes', weight: 2 }),
      makeEntry({ id: '3', term: 'Aurora', weight: 5 }),
      makeEntry({ id: '4', term: '   ', weight: 5 }),
    ]);
    expect(tokens).toEqual([
      { token: 'Kubernetes', weight: 9, kind: 'technical' },
      { token: 'Aurora', weight: 5, kind: 'technical' },
    ]);
    expect(buildVocabularyBiasTokens([])).toEqual([]);
  });

  it('builds a deterministic, length-capped vocabulary bias prompt', () => {
    const entries = [
      makeEntry({ term: 'Kubernetes', weight: 9 }),
      makeEntry({ id: '2', term: 'Aurora', weight: 5 }),
      makeEntry({ id: '3', term: 'DeepWork', weight: 10 }),
    ];
    expect(buildVocabularyBiasPrompt(entries)).toBe('DeepWork, Kubernetes, Aurora');
    expect(buildVocabularyBiasPrompt(entries, 20)).toBe('DeepWork, Kubernetes');
    expect(buildVocabularyBiasPrompt(entries, 8)).toBe('DeepWork');
    expect(buildVocabularyBiasPrompt(entries, 0)).toBe('');
    expect(buildVocabularyBiasPrompt(entries, Number.NaN)).toBe('');
    expect(buildVocabularyBiasPrompt([])).toBe('');
  });

  it('suggests project and technical vocabulary from tasks and goals', () => {
    const tasks = [
      { title: 'Ship Kubernetes cluster for Aurora launch' },
      { title: 'Aurora API rollout with Kubernetes' },
      { title: 'Review the report today' },
      { title: '12345 67' },
      { title: 'Weekly review and plan the week' },
    ];
    const goals = [{ name: 'Aurora public launch' }, { name: 'DeepWork 2027' }];
    const suggestions = extractVocabularySuggestions(tasks, goals, ['deepwork', 'aurora']);
    const terms = suggestions.map((entry) => entry.term.toLowerCase());
    expect(terms).toContain('kubernetes');
    expect(terms).toContain('api');
    expect(terms).not.toContain('aurora');
    expect(terms).not.toContain('review');
    expect(terms).not.toContain('12345');
    expect(suggestions.every((entry) => entry.weight >= 5 && entry.weight <= 8)).toBe(true);
    expect(suggestions.find((entry) => entry.term.toLowerCase() === 'api')?.kind).toBe('technical');
    expect(suggestions.find((entry) => entry.term.toLowerCase() === 'kubernetes')?.kind).toBe(
      'project',
    );
    expect(extractVocabularySuggestions([], [], [], 5)).toEqual([]);
    expect(extractVocabularySuggestions([{ title: 'Aurora Aurora' }], [], [], 0)).toEqual([]);
  });
});
