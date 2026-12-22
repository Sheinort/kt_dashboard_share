CREATE TABLE calculator_workspace (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  schema_version INTEGER NOT NULL CHECK (schema_version >= 1),
  workspace_json TEXT NOT NULL,
  pinned_panel_open INTEGER NOT NULL CHECK (pinned_panel_open IN (0, 1)),
  pinned_panel_width INTEGER NOT NULL CHECK (pinned_panel_width BETWEEN 180 AND 640),
  window_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE calculator_pins (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  position INTEGER NOT NULL CHECK (position >= 0),
  input_json TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE calculator_recent (
  id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL,
  input_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE calculator_weapons (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL CHECK (mode IN ('shoot', 'fight')),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  name_key TEXT NOT NULL CHECK (length(trim(name_key)) > 0),
  profile_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (mode, name_key)
);

CREATE INDEX calculator_pins_position_idx ON calculator_pins(position, id);
CREATE INDEX calculator_recent_created_idx ON calculator_recent(created_at DESC, id DESC);

CREATE TRIGGER calculator_recent_keep_ten
AFTER INSERT ON calculator_recent
BEGIN
  DELETE FROM calculator_recent
  WHERE id IN (
    SELECT id FROM calculator_recent
    ORDER BY created_at DESC, id DESC
    LIMIT -1 OFFSET 10
  );
END;
