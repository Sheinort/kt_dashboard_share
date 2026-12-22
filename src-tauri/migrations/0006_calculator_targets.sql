CREATE TABLE calculator_targets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  name_key TEXT NOT NULL CHECK (length(trim(name_key)) > 0),
  target_health INTEGER NOT NULL CHECK (target_health BETWEEN 1 AND 25),
  profile_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (name_key)
);
