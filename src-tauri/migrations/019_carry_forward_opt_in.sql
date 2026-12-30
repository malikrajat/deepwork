-- DeepWork: make "Carry forward unfinished tasks" an explicit opt-in.
--
-- Migration 010 added `carry_forward_tasks` with DEFAULT 1, and earlier builds
-- treated that stored default as if the user had chosen carry-forward even when
-- they never opened Settings. The app now defaults the switch to off and only
-- turns it on when the user enables it. This one-time correction clears the old
-- stored default on existing databases; the Settings switch writes and persists
-- the user's explicit choice afterwards.
UPDATE settings SET carry_forward_tasks = 0 WHERE id = 1;
