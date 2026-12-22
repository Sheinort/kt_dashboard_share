-- Test-only data. Never included in a release migration.
INSERT INTO lookup_values (id,kind,name,name_key,active,is_official) VALUES
('team-sanctifiers','team','Sanctifiers','sanctifiers',1,1),
('team-pathfinders','team','Pathfinders','pathfinders',1,1),
('team-spectre','team','Spectre Squad','spectre squad',1,1),
('map-volkus','map','Volkus','volkus',1,1),
('map-itd','map','ITD','itd',1,1),
('crit-loot','critOp','Loot','loot',1,1),
('tac-retrieval','tacOp','Retrieval','retrieval',1,1),
('tac-legacy','tacOp','Surveillance','surveillance',0,0);
INSERT INTO lookup_aliases (kind,source_name,alias_key,canonical_id) VALUES
('team','Spect Squad','spect squad','team-spectre'),
('map','Volkuz','volkuz','map-volkus'),
('tacOp','Retrival','retrival','tac-retrieval');
