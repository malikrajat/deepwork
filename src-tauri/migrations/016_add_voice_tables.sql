-- DeepWork: offline voice vocabulary and local translation dictionary cache.
--
-- Both tables are additive and local-only: no audio payloads, transcripts or
-- dictionary rows ever leave the device. Temporary audio cache files live under
-- the app data `voice/cache` directory, encrypted with a device-local key.
CREATE TABLE IF NOT EXISTS voice_vocabulary (
    id TEXT PRIMARY KEY,
    term TEXT NOT NULL,
    weight INTEGER NOT NULL DEFAULT 6 CHECK (weight >= 1 AND weight <= 10),
    kind TEXT NOT NULL DEFAULT 'custom'
        CHECK (kind IN ('deepwork', 'project', 'technical', 'person', 'custom')),
    language TEXT NOT NULL DEFAULT 'en',
    variants TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_voice_vocabulary_term ON voice_vocabulary(term);

CREATE TABLE IF NOT EXISTS voice_dictionary_cache (
    id TEXT PRIMARY KEY,
    source_lang TEXT NOT NULL,
    target_lang TEXT NOT NULL,
    phrase TEXT NOT NULL,
    translation TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'core',
    updated_at TEXT NOT NULL,
    UNIQUE (source_lang, target_lang, phrase)
);

CREATE INDEX IF NOT EXISTS idx_voice_dictionary_pair
    ON voice_dictionary_cache(source_lang, target_lang);
