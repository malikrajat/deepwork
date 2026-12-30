-- DeepWork: remove the unused localised AI payload cache.
--
-- Migration 017 reserved `localized_outputs` for a persisted cache, but no
-- production page or service ever wrote to it. Generated goals, plans and
-- progress readouts are localised live in memory from the source records, so
-- the always-empty cache table is removed rather than kept as dead schema.
-- Nothing else in migration 017 changes: `settings.locale` stays.
DROP TABLE IF EXISTS localized_outputs;
