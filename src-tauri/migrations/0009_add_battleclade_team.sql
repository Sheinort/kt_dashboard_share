INSERT INTO lookup_values (id, kind, name, name_key, active, is_official)
VALUES ('team-battleclade', 'team', 'Battleclade', 'battleclade', 1, 1)
ON CONFLICT (kind, name_key) DO UPDATE SET
    name = excluded.name,
    active = 1,
    is_official = 1;
