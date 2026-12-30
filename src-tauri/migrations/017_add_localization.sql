-- DeepWork: offline localisation preference and localised AI payload cache.
--
-- `settings.locale` stores `system`, `en-US`, `de-DE` or `fr-FR`; `system`
-- follows the host OS at each launch while an explicit value is the user's
-- manual override. The localised payload table keeps translated structured AI
-- outputs (goals, breakdowns, progress roll-ups, rescheduling notices) inside
-- the device's local database — never in a cloud store.
ALTER TABLE settings ADD COLUMN locale TEXT NOT NULL DEFAULT 'system';

CREATE TABLE IF NOT EXISTS localized_outputs (
    id TEXT PRIMARY KEY,
    locale TEXT NOT NULL CHECK (locale IN ('en-US', 'de-DE', 'fr-FR')),
    kind TEXT NOT NULL,
    source_id TEXT,
    payload TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_localized_outputs_locale_kind
    ON localized_outputs(locale, kind);
