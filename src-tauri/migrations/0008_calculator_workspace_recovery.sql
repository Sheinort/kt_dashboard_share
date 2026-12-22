-- Recovery must preserve the original bytes, even when JSON cannot be parsed.
CREATE TABLE calculator_workspace_recovery (
  id INTEGER PRIMARY KEY,
  schema_version INTEGER NOT NULL,
  workspace_json TEXT NOT NULL,
  pinned_panel_open INTEGER NOT NULL,
  pinned_panel_width INTEGER NOT NULL,
  window_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- A reset is one DELETE statement: archive and deletion succeed or fail together.
-- Ordinary autosaves do not create archives.
CREATE TRIGGER calculator_workspace_archive_before_reset
BEFORE DELETE ON calculator_workspace
BEGIN
  INSERT INTO calculator_workspace_recovery (
    schema_version, workspace_json, pinned_panel_open, pinned_panel_width, window_json, updated_at
  ) VALUES (
    OLD.schema_version, OLD.workspace_json, OLD.pinned_panel_open, OLD.pinned_panel_width, OLD.window_json, OLD.updated_at
  );
END;
