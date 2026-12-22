-- Foundation only. Match tables and the workbook seed arrive in later migrations.
CREATE TABLE app_metadata (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
);

INSERT INTO app_metadata (key, value)
VALUES ('initialized_at', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
