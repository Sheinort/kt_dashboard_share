-- Lookup kinds share one registry; match triggers enforce each field's kind.
CREATE TABLE lookup_values (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
    kind TEXT NOT NULL CHECK (kind IN ('team', 'map', 'critOp', 'tacOp', 'primary')),
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    name_key TEXT NOT NULL CHECK (length(trim(name_key)) > 0),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    is_official INTEGER NOT NULL DEFAULT 0 CHECK (is_official IN (0, 1)),
    UNIQUE (kind, name_key),
    UNIQUE (id, kind),
    CHECK (kind <> 'primary' OR id IN ('critOp', 'tacOp', 'killOp'))
) STRICT;

CREATE TABLE lookup_aliases (
    kind TEXT NOT NULL,
    source_name TEXT NOT NULL CHECK (length(trim(source_name)) > 0),
    alias_key TEXT NOT NULL CHECK (length(trim(alias_key)) > 0),
    canonical_id TEXT NOT NULL,
    PRIMARY KEY (kind, alias_key),
    FOREIGN KEY (canonical_id, kind) REFERENCES lookup_values(id, kind) ON DELETE RESTRICT
) STRICT;
CREATE INDEX lookup_alias_target ON lookup_aliases(canonical_id, kind);

CREATE TRIGGER lookup_kind_immutable BEFORE UPDATE OF id, kind ON lookup_values
WHEN NEW.id <> OLD.id OR NEW.kind <> OLD.kind
BEGIN SELECT RAISE(ABORT, 'Lookup IDs and kinds cannot change.'); END;

CREATE TRIGGER alias_name_conflict_insert BEFORE INSERT ON lookup_aliases
WHEN EXISTS (SELECT 1 FROM lookup_values WHERE kind = NEW.kind AND name_key = NEW.alias_key AND id <> NEW.canonical_id)
BEGIN SELECT RAISE(ABORT, 'Alias conflicts with another canonical name.'); END;
CREATE TRIGGER alias_name_conflict_update BEFORE UPDATE ON lookup_aliases
WHEN EXISTS (SELECT 1 FROM lookup_values WHERE kind = NEW.kind AND name_key = NEW.alias_key AND id <> NEW.canonical_id)
BEGIN SELECT RAISE(ABORT, 'Alias conflicts with another canonical name.'); END;
CREATE TRIGGER canonical_name_conflict_insert BEFORE INSERT ON lookup_values
WHEN EXISTS (SELECT 1 FROM lookup_aliases WHERE kind = NEW.kind AND alias_key = NEW.name_key AND canonical_id <> NEW.id)
BEGIN SELECT RAISE(ABORT, 'Canonical name conflicts with another alias.'); END;
CREATE TRIGGER canonical_name_conflict_update BEFORE UPDATE OF name_key ON lookup_values
WHEN EXISTS (SELECT 1 FROM lookup_aliases WHERE kind = NEW.kind AND alias_key = NEW.name_key AND canonical_id <> NEW.id)
BEGIN SELECT RAISE(ABORT, 'Canonical name conflicts with another alias.'); END;

INSERT INTO lookup_values (id, kind, name, name_key, is_official) VALUES
('critOp', 'primary', 'Crit Op', 'crit op', 1),
('tacOp', 'primary', 'Tac Op', 'tac op', 1),
('killOp', 'primary', 'Kill Op', 'kill op', 1);

CREATE TABLE matches (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
    match_date TEXT CHECK (match_date IS NULL OR (
        length(match_date) = 10 AND substr(match_date, 1, 4) <> '0000'
        AND date(match_date, '+0 days') IS match_date
    )),
    your_team_id TEXT NOT NULL REFERENCES lookup_values(id) ON DELETE RESTRICT,
    opponent_team_id TEXT NOT NULL REFERENCES lookup_values(id) ON DELETE RESTRICT,
    opponent_name TEXT,
    map_id TEXT NOT NULL REFERENCES lookup_values(id) ON DELETE RESTRICT,
    opponent_score INTEGER NOT NULL CHECK (opponent_score BETWEEN 0 AND 21),
    crit_op_id TEXT NOT NULL REFERENCES lookup_values(id) ON DELETE RESTRICT,
    crit_op_score INTEGER NOT NULL CHECK (crit_op_score BETWEEN 0 AND 6),
    tac_op_id TEXT NOT NULL REFERENCES lookup_values(id) ON DELETE RESTRICT,
    tac_op_score INTEGER NOT NULL CHECK (tac_op_score BETWEEN 0 AND 6),
    kill_op_score INTEGER NOT NULL CHECK (kill_op_score BETWEEN 0 AND 6),
    primary_category TEXT NOT NULL REFERENCES lookup_values(id) ON DELETE RESTRICT
        CHECK (primary_category IN ('critOp', 'tacOp', 'killOp')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        CHECK (length(created_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS created_at),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        CHECK (length(updated_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS updated_at AND updated_at >= created_at)
) STRICT;
CREATE INDEX matches_history_order ON matches(COALESCE(match_date, substr(created_at, 1, 10)) DESC, created_at DESC, id);
CREATE INDEX matches_matchup ON matches(your_team_id, opponent_team_id);
CREATE INDEX matches_opponent ON matches(opponent_team_id);
CREATE INDEX matches_map ON matches(map_id);
CREATE INDEX matches_crit_op ON matches(crit_op_id);
CREATE INDEX matches_tac_op ON matches(tac_op_id);
CREATE INDEX matches_primary ON matches(primary_category);

CREATE TRIGGER match_identity_immutable BEFORE UPDATE OF id, created_at ON matches
WHEN NEW.id <> OLD.id OR NEW.created_at <> OLD.created_at
BEGIN SELECT RAISE(ABORT, 'Match ID and creation timestamp cannot change.'); END;

-- These checks are inside the write statement to avoid check-then-write races.
CREATE TRIGGER match_choices_insert BEFORE INSERT ON matches BEGIN
    SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.your_team_id AND kind = 'team' AND active = 1) THEN RAISE(ABORT, 'Your team must be an active team.') END;
    SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.opponent_team_id AND kind = 'team' AND active = 1) THEN RAISE(ABORT, 'Opponent team must be an active team.') END;
    SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.map_id AND kind = 'map' AND active = 1) THEN RAISE(ABORT, 'Map must be an active map.') END;
    SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.crit_op_id AND kind = 'critOp' AND active = 1) THEN RAISE(ABORT, 'Crit Op must be an active Crit Op.') END;
    SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.tac_op_id AND kind = 'tacOp' AND active = 1) THEN RAISE(ABORT, 'Tac Op must be an active Tac Op.') END;
    SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.primary_category AND kind = 'primary' AND active = 1) THEN RAISE(ABORT, 'Primary category must be active.') END;
END;

-- Unchanged retired choices are valid when editing historical games.
CREATE TRIGGER match_choices_update BEFORE UPDATE ON matches BEGIN
    SELECT CASE WHEN NEW.your_team_id <> OLD.your_team_id AND NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.your_team_id AND kind = 'team' AND active = 1) THEN RAISE(ABORT, 'Your team must be an active team.') END;
    SELECT CASE WHEN NEW.opponent_team_id <> OLD.opponent_team_id AND NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.opponent_team_id AND kind = 'team' AND active = 1) THEN RAISE(ABORT, 'Opponent team must be an active team.') END;
    SELECT CASE WHEN NEW.map_id <> OLD.map_id AND NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.map_id AND kind = 'map' AND active = 1) THEN RAISE(ABORT, 'Map must be an active map.') END;
    SELECT CASE WHEN NEW.crit_op_id <> OLD.crit_op_id AND NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.crit_op_id AND kind = 'critOp' AND active = 1) THEN RAISE(ABORT, 'Crit Op must be an active Crit Op.') END;
    SELECT CASE WHEN NEW.tac_op_id <> OLD.tac_op_id AND NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.tac_op_id AND kind = 'tacOp' AND active = 1) THEN RAISE(ABORT, 'Tac Op must be an active Tac Op.') END;
    SELECT CASE WHEN NEW.primary_category <> OLD.primary_category AND NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.primary_category AND kind = 'primary' AND active = 1) THEN RAISE(ABORT, 'Primary category must be active.') END;
END;

CREATE TABLE seed_batches (
    id TEXT PRIMARY KEY NOT NULL,
    source_label TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE TABLE match_sources (
    seed_batch_id TEXT NOT NULL REFERENCES seed_batches(id) ON DELETE RESTRICT,
    source_row INTEGER NOT NULL CHECK (source_row > 0),
    match_id TEXT UNIQUE REFERENCES matches(id) ON DELETE SET NULL,
    original_values TEXT NOT NULL CHECK (json_valid(original_values) AND json_type(original_values) = 'object'),
    PRIMARY KEY (seed_batch_id, source_row)
) STRICT;

CREATE TRIGGER match_source_immutable BEFORE UPDATE OF seed_batch_id, source_row, original_values ON match_sources
BEGIN SELECT RAISE(ABORT, 'Original source audit values cannot be changed.'); END;
