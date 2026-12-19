-- DeepWork: structured focus goals.
--
-- A goal is the bridge between the tasks, sessions and notes a user already
-- has and the focus blocks they protect for them. The structured fields are
-- stored as columns (name, dates, cadence, breakdown, parent, linked task ids,
-- alignment), while lists such as milestones, linked task ids and the cadence
-- object travel as JSON text, the same way tasks store tags and recurrence.
-- The table is additive: existing tasks, sessions and settings are untouched.
CREATE TABLE IF NOT EXISTS goals (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    why TEXT DEFAULT '',
    domain TEXT NOT NULL DEFAULT 'professional' CHECK (domain IN ('professional', 'personal')),
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    frequency TEXT NOT NULL DEFAULT '{}',
    breakdown_method TEXT NOT NULL DEFAULT 'milestones',
    breakdown_note TEXT DEFAULT '',
    milestones TEXT NOT NULL DEFAULT '[]',
    parent_id TEXT REFERENCES goals(id) ON DELETE SET NULL,
    linked_task_ids TEXT NOT NULL DEFAULT '[]',
    focus_alignment INTEGER NOT NULL DEFAULT 0,
    origin TEXT NOT NULL DEFAULT 'manual' CHECK (origin IN ('extracted', 'manual')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_goals_parent_id ON goals(parent_id);
CREATE INDEX IF NOT EXISTS idx_goals_end_date ON goals(end_date);
