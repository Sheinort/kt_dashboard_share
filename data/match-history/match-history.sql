-- Sanitized actual match history. Match Notes are blank; other match fields are retained.

-- Fresh database only. Calculator tables have schema but contain no private calculator data.

PRAGMA foreign_keys=OFF;

BEGIN TRANSACTION;

CREATE TABLE _sqlx_migrations (
    version BIGINT PRIMARY KEY,
    description TEXT NOT NULL,
    installed_on TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    success BOOLEAN NOT NULL,
    checksum BLOB NOT NULL,
    execution_time BIGINT NOT NULL
);

CREATE TABLE app_metadata (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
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

CREATE TABLE calculator_weapons (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL CHECK (mode IN ('shoot', 'fight')),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  name_key TEXT NOT NULL CHECK (length(trim(name_key)) > 0),
  profile_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL, operative_health INTEGER CHECK (operative_health IS NULL OR operative_health BETWEEN 1 AND 25),
  UNIQUE (mode, name_key)
);

CREATE TABLE calculator_workspace (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  schema_version INTEGER NOT NULL CHECK (schema_version >= 1),
  workspace_json TEXT NOT NULL,
  pinned_panel_open INTEGER NOT NULL CHECK (pinned_panel_open IN (0, 1)),
  pinned_panel_width INTEGER NOT NULL CHECK (pinned_panel_width BETWEEN 180 AND 640),
  window_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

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

CREATE TABLE lookup_aliases (
    kind TEXT NOT NULL,
    source_name TEXT NOT NULL CHECK (length(trim(source_name)) > 0),
    alias_key TEXT NOT NULL CHECK (length(trim(alias_key)) > 0),
    canonical_id TEXT NOT NULL,
    PRIMARY KEY (kind, alias_key),
    FOREIGN KEY (canonical_id, kind) REFERENCES lookup_values(id, kind) ON DELETE RESTRICT
) STRICT;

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

CREATE TABLE match_sources (
    seed_batch_id TEXT NOT NULL REFERENCES seed_batches(id) ON DELETE RESTRICT,
    source_row INTEGER NOT NULL CHECK (source_row > 0),
    match_id TEXT UNIQUE REFERENCES matches(id) ON DELETE SET NULL,
    original_values TEXT NOT NULL CHECK (json_valid(original_values) AND json_type(original_values) = 'object'),
    PRIMARY KEY (seed_batch_id, source_row)
) STRICT;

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

CREATE TABLE seed_batches (
    id TEXT PRIMARY KEY NOT NULL,
    source_label TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

INSERT INTO "app_metadata" ("key","value") VALUES ('initialized_at','2026-09-11T19:32:31.925Z');

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('critOp','primary','Crit Op','crit op',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('critOp-data','critOp','Data','data',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('critOp-download','critOp','Download','download',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('critOp-energy-cells','critOp','Energy Cells','energy cells',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('critOp-loot','critOp','Loot','loot',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('critOp-orb','critOp','Orb','orb',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('critOp-reboot','critOp','Reboot','reboot',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('critOp-secure','critOp','Secure','secure',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('critOp-stake-claim','critOp','Stake Claim','stake claim',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('critOp-transmission','critOp','Transmission','transmission',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('killOp','primary','Kill Op','kill op',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('map-itd','map','ITD','itd',1,0);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('map-octarius','map','Octarius','octarius',1,0);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('map-tomb-world','map','Tomb World','tomb world',1,0);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('map-volkus','map','Volkus','volkus',1,0);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('map-wtc','map','WTC','wtc',1,0);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('map-wtc-itd','map','WTC ITD','wtc itd',1,0);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('tacOp','primary','Tac Op','tac op',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('tacOp-dominate','tacOp','Dominate','dominate',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('tacOp-envoy','tacOp','Envoy','envoy',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('tacOp-flank','tacOp','Flank','flank',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('tacOp-martyrs','tacOp','Martyrs','martyrs',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('tacOp-plant-banner','tacOp','Plant Banner','plant banner',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('tacOp-plant-devices','tacOp','Plant Devices','plant devices',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('tacOp-retrieval','tacOp','Retrieval','retrieval',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('tacOp-rout','tacOp','Rout','rout',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('tacOp-scout-enemy-movement','tacOp','Scout Enemy Movement','scout enemy movement',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('tacOp-steal-intelligence','tacOp','Steal Intelligence','steal intelligence',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('tacOp-surveillance','tacOp','Surveillance','surveillance',0,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('tacOp-sweep-clear','tacOp','Sweep & Clear','sweep & clear',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('tacOp-track-enemy-movement','tacOp','Track Enemy Movement','track enemy movement',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-angels-of-death','team','Angels of Death','angels of death',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-battleclade','team','Battleclade','battleclade',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-blades-of-khaine','team','Blades of Khaine','blades of khaine',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-blooded','team','Blooded','blooded',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-brood-brothers','team','Brood Brothers','brood brothers',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-celestian-insidiants','team','Celestian Insidiants','celestian insidiants',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-chaos-cult','team','Chaos Cult','chaos cult',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-corsair-voidscarred','team','Corsair Voidscarred','corsair voidscarred',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-death-korps','team','Death Korps','death korps',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-deathwatch','team','Deathwatch','deathwatch',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-elucidian-starstriders','team','Elucidian Starstriders','elucidian starstriders',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-exaction-squad','team','Exaction Squad','exaction squad',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-exodite-dragon-masters','team','Exodite Dragon Masters','exodite dragon masters',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-farstalker-kinband','team','Farstalker Kinband','farstalker kinband',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-fellgor-ravagers','team','Fellgor Ravagers','fellgor ravagers',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-gellerpox-infected','team','Gellerpox Infected','gellerpox infected',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-goremongers','team','Goremongers','goremongers',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-hand-of-the-archon','team','Hand of the Archon','hand of the archon',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-hearthkyn-salvagers','team','Hearthkyn Salvagers','hearthkyn salvagers',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-hernkyn-yaegirs','team','Hernkyn Yaegirs','hernkyn yaegirs',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-hierotek-circle','team','Hierotek Circle','hierotek circle',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-hunter-clade','team','Hunter Clade','hunter clade',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-imperial-navy-breachers','team','Imperial Navy Breachers','imperial navy breachers',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-inquisitorial-agents','team','Inquisitorial Agents','inquisitorial agents',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-kasrkin','team','Kasrkin','kasrkin',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-kommandos','team','Kommandos','kommandos',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-legionaries','team','Legionaries','legionaries',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-mandrakes','team','Mandrakes','mandrakes',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-nemesis-claw','team','Nemesis Claw','nemesis claw',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-novitiates','team','Novitiates','novitiates',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-pathfinders','team','Pathfinders','pathfinders',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-phobos-strike-team','team','Phobos Strike Team','phobos strike team',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-plague-marines','team','Plague Marines','plague marines',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-ratlings','team','Ratlings','ratlings',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-raveners','team','Raveners','raveners',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-sanctifiers','team','Sanctifiers','sanctifiers',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-scout-squad','team','Scout Squad','scout squad',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-spectre-squad','team','Spectre Squad','spectre squad',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-tempestus-aquilons','team','Tempestus Aquilons','tempestus aquilons',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-vespid-stingwings','team','Vespid Stingwings','vespid stingwings',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-void-dancer-troupe','team','Void-Dancer Troupe','void-dancer troupe',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-warpcoven','team','Warpcoven','warpcoven',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-wolf-scouts','team','Wolf Scouts','wolf scouts',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-wrecka-krew','team','Wrecka Krew','wrecka krew',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-wyrmblade','team','Wyrmblade','wyrmblade',1,1);

INSERT INTO "lookup_values" ("id","kind","name","name_key","active","is_official") VALUES ('team-xv26-stealth-battlesuits','team','XV26 Stealth Battlesuits','xv26 stealth battlesuits',1,1);

INSERT INTO "lookup_aliases" ("kind","source_name","alias_key","canonical_id") VALUES ('critOp','Transmition','transmition','critOp-transmission');

INSERT INTO "lookup_aliases" ("kind","source_name","alias_key","canonical_id") VALUES ('map','Volkuz','volkuz','map-volkus');

INSERT INTO "lookup_aliases" ("kind","source_name","alias_key","canonical_id") VALUES ('tacOp','Banner','banner','tacOp-plant-banner');

INSERT INTO "lookup_aliases" ("kind","source_name","alias_key","canonical_id") VALUES ('tacOp','Mortyras','mortyras','tacOp-martyrs');

INSERT INTO "lookup_aliases" ("kind","source_name","alias_key","canonical_id") VALUES ('tacOp','Retrival','retrival','tacOp-retrieval');

INSERT INTO "lookup_aliases" ("kind","source_name","alias_key","canonical_id") VALUES ('tacOp','Scout Enemy Movements','scout enemy movements','tacOp-scout-enemy-movement');

INSERT INTO "lookup_aliases" ("kind","source_name","alias_key","canonical_id") VALUES ('tacOp','Steal Inteligence','steal inteligence','tacOp-steal-intelligence');

INSERT INTO "lookup_aliases" ("kind","source_name","alias_key","canonical_id") VALUES ('tacOp','Sweep&Clear','sweep&clear','tacOp-sweep-clear');

INSERT INTO "lookup_aliases" ("kind","source_name","alias_key","canonical_id") VALUES ('team','Exodites','exodites','team-exodite-dragon-masters');

INSERT INTO "lookup_aliases" ("kind","source_name","alias_key","canonical_id") VALUES ('team','Hernkyn Yaegris','hernkyn yaegris','team-hernkyn-yaegirs');

INSERT INTO "lookup_aliases" ("kind","source_name","alias_key","canonical_id") VALUES ('team','Incidiants','incidiants','team-celestian-insidiants');

INSERT INTO "lookup_aliases" ("kind","source_name","alias_key","canonical_id") VALUES ('team','Ravenerers','ravenerers','team-raveners');

INSERT INTO "lookup_aliases" ("kind","source_name","alias_key","canonical_id") VALUES ('team','Spect Squad','spect squad','team-spectre-squad');

INSERT INTO "lookup_aliases" ("kind","source_name","alias_key","canonical_id") VALUES ('team','XV26 Stealth BattleSuits','xv26 stealth battlesuits','team-xv26-stealth-battlesuits');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('04fa59de-4cc0-4f6a-88bd-4232cafc4556','2026-09-15','team-sanctifiers','team-wyrmblade','Kandeed','map-tomb-world',4,'critOp-download',5,'tacOp-plant-banner',6,5,'killOp','','2026-09-15T22:17:28.248Z','2026-09-15T22:17:28.248Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('067d5748-a163-406c-95b2-536cba697ef1','2026-10-24','team-sanctifiers','team-chaos-cult','Himer','map-wtc',4,'critOp-secure',6,'tacOp-dominate',5,5,'tacOp','','2026-10-24T16:53:27.544Z','2026-10-24T16:53:27.544Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('1664559b-b5bd-4940-ab38-d7c545ec3bbe','2026-10-18','team-sanctifiers','team-sanctifiers','greeneggsnsam','map-volkus',10,'critOp-secure',5,'tacOp-plant-banner',6,5,'tacOp','','2026-10-19T21:53:34.699Z','2026-10-19T21:53:34.699Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('184819fb-0eff-4aaf-98ff-9b5c46fa1a7a','2026-10-02','team-sanctifiers','team-fellgor-ravagers','Mortivor','map-volkus',11,'critOp-secure',5,'tacOp-envoy',4,4,'tacOp','','2026-10-06T18:01:46.401Z','2026-10-06T18:01:46.401Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('1f19d973-ddc8-4022-bcdb-61dec1509c3b','2026-09-20','team-sanctifiers','team-plague-marines','Vermilion','map-volkus',12,'critOp-stake-claim',4,'tacOp-martyrs',4,2,'tacOp','','2026-09-20T15:23:40.722Z','2026-09-20T15:23:40.722Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('2a601f98-6205-4130-a32c-d6b240226738','2026-09-14','team-sanctifiers','team-angels-of-death','DMC','map-tomb-world',9,'critOp-reboot',6,'tacOp-martyrs',6,4,'tacOp','','2026-09-14T19:17:45.297Z','2026-09-14T19:17:45.297Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('2f7f41e1-fde9-41b6-8397-9729eb235ebf','2026-11-03','team-sanctifiers','team-scout-squad','ReiFosa','map-volkus',5,'critOp-stake-claim',6,'tacOp-envoy',6,5,'tacOp','','2026-11-03T19:55:49.065Z','2026-11-03T19:55:49.065Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('41532f37-b2ee-4d27-abfe-de3d42af74be','2026-09-19','team-sanctifiers','team-deathwatch','Roght','map-volkus',4,'critOp-stake-claim',4,'tacOp-martyrs',6,6,'killOp','','2026-09-19T16:21:46.310Z','2026-09-19T16:21:46.310Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('502bcec6-a701-4885-bbd6-cb2d3d427495','2026-09-13','team-sanctifiers','team-spectre-squad','Tomas','map-wtc-itd',9,'critOp-reboot',5,'tacOp-martyrs',4,4,'tacOp','','2026-09-14T03:34:18.163Z','2026-09-14T03:34:18.163Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('601e8d4b-e2aa-4c1e-a231-a3f4254cabcb','2026-09-12','team-sanctifiers','team-exodite-dragon-masters','Kandeed','map-volkus',18,'critOp-transmission',3,'tacOp-martyrs',6,4,'tacOp','','2026-09-12T23:10:07.996Z','2026-09-12T23:10:07.996Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('807a7a0e-2b2c-461b-a267-b16c8ef08f1a','2026-10-10','team-sanctifiers','team-corsair-voidscarred','PRORABO','map-wtc',9,'critOp-secure',5,'tacOp-martyrs',2,5,'tacOp','','2026-10-19T22:00:02.093Z','2026-10-19T22:00:02.093Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('8c7cabf8-ca8b-4254-b310-97f8901e49fc','2026-09-11','team-hernkyn-yaegirs','team-vespid-stingwings','DHK','map-volkus',18,'critOp-transmission',1,'tacOp-plant-devices',4,4,'tacOp','','2026-09-12T15:33:44.556Z','2026-09-12T15:33:44.556Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('9a3310be-aaa1-41f7-9850-2d30eb1eab46','2026-10-30','team-sanctifiers','team-hearthkyn-salvagers','AlAzif','map-volkus',6,'critOp-stake-claim',4,'tacOp-martyrs',4,5,'tacOp','','2026-10-30T22:28:03.035Z','2026-10-30T22:28:03.035Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('a74e9659-9ea8-4017-9aab-24a64b2ff380','2026-10-21','team-sanctifiers','team-ratlings','CyberBlaze','map-tomb-world',13,'critOp-orb',4,'tacOp-dominate',4,3,'killOp','','2026-10-22T02:21:23.125Z','2026-10-22T02:21:23.125Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('ad462d73-2fa0-4cd6-9288-88a64b7097dd','2026-10-08','team-sanctifiers','team-corsair-voidscarred','Александр Гладков','map-octarius',12,'critOp-secure',4,'tacOp-martyrs',6,4,'critOp','','2026-10-08T19:37:44.438Z','2026-10-08T19:37:44.438Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('aef8affe-bfbb-4b9f-8297-aa25b6176a36','2026-10-01','team-sanctifiers','team-elucidian-starstriders','Zlukva','map-volkus',7,'critOp-reboot',3,'tacOp-martyrs',2,3,'tacOp','','2026-10-06T18:00:24.189Z','2026-10-06T18:00:24.189Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('b0d57d87-8532-49cf-86a1-1b21c2387b5b','2026-10-29','team-sanctifiers','team-celestian-insidiants',NULL,'map-volkus',14,'critOp-download',0,'tacOp-envoy',6,3,'tacOp','','2026-10-30T22:29:24.172Z','2026-10-30T22:29:24.172Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('db73c112-97df-4b05-82f2-33e5b8beb93d','2026-09-13','team-sanctifiers','team-deathwatch',NULL,'map-wtc',11,'critOp-energy-cells',5,'tacOp-martyrs',2,2,'tacOp','','2026-09-14T03:46:52.136Z','2026-09-14T03:46:52.136Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('e1d56ead-47c5-4bea-9245-0116cf4acb5b','2026-10-07','team-sanctifiers','team-wrecka-krew','Garryguwop','map-tomb-world',14,'critOp-data',6,'tacOp-plant-banner',6,4,'critOp','','2026-10-08T02:40:05.004Z','2026-10-08T03:27:34.014Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('e722d1a4-d2ea-45a3-a1c5-4f89e4f4f701','2026-09-12','team-sanctifiers','team-tempestus-aquilons',NULL,'map-wtc-itd',4,'critOp-secure',6,'tacOp-martyrs',2,6,'killOp','','2026-09-12T19:12:00.439Z','2026-09-12T19:12:00.439Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('eaefe091-c231-4357-8ac5-32687700c986','2026-10-25','team-sanctifiers','team-chaos-cult','Dopio','map-wtc',17,'critOp-secure',4,'tacOp-plant-banner',4,3,'killOp','','2026-10-25T22:15:22.977Z','2026-10-25T22:15:22.977Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('fb2c583d-5b12-4201-91d9-f327a2b240db','2026-11-23','team-xv26-stealth-battlesuits','team-corsair-voidscarred','PRORABO','map-tomb-world',19,'critOp-transmission',1,'tacOp-steal-intelligence',1,2,'tacOp','','2026-11-23T19:56:36.234Z','2026-11-23T19:56:36.234Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('ffcdc83e-05e6-4560-b710-eb2d2603a4bd','2026-11-23','team-xv26-stealth-battlesuits','team-death-korps','Antizersky','map-tomb-world',11,'critOp-reboot',3,'tacOp-steal-intelligence',5,4,'tacOp','','2026-11-23T19:58:35.147Z','2026-11-23T19:58:35.147Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('workbook-v1-row-10',NULL,'team-sanctifiers','team-plague-marines',NULL,'map-tomb-world',13,'critOp-download',6,'tacOp-plant-banner',4,2,'tacOp','','2026-09-12T00:33:17.669Z','2026-09-12T05:00:23.071Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('workbook-v1-row-11',NULL,'team-sanctifiers','team-exodite-dragon-masters',NULL,'map-tomb-world',9,'critOp-transmission',4,'tacOp-martyrs',6,4,'tacOp','','2026-09-12T00:33:17.669Z','2026-09-12T00:33:17.669Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('workbook-v1-row-12',NULL,'team-xv26-stealth-battlesuits','team-wyrmblade',NULL,'map-volkus',16,'critOp-loot',2,'tacOp-steal-intelligence',5,3,'tacOp','','2026-09-12T00:33:17.669Z','2026-09-12T00:33:17.669Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('workbook-v1-row-2',NULL,'team-xv26-stealth-battlesuits','team-elucidian-starstriders',NULL,'map-tomb-world',16,'critOp-data',2,'tacOp-steal-intelligence',6,2,'tacOp','','2026-09-12T00:33:17.668Z','2026-09-12T00:33:17.668Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('workbook-v1-row-3',NULL,'team-xv26-stealth-battlesuits','team-celestian-insidiants',NULL,'map-tomb-world',9,'critOp-reboot',5,'tacOp-steal-intelligence',6,5,'killOp','','2026-09-12T00:33:17.668Z','2026-09-12T00:33:17.668Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('workbook-v1-row-4',NULL,'team-xv26-stealth-battlesuits','team-ratlings',NULL,'map-volkus',15,'critOp-secure',3,'tacOp-steal-intelligence',4,3,'tacOp','','2026-09-12T00:33:17.668Z','2026-09-12T00:33:17.668Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('workbook-v1-row-5',NULL,'team-sanctifiers','team-pathfinders',NULL,'map-tomb-world',15,'critOp-download',4,'tacOp-plant-banner',6,5,'tacOp','','2026-09-12T00:33:17.668Z','2026-09-12T00:33:17.668Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('workbook-v1-row-6',NULL,'team-sanctifiers','team-mandrakes',NULL,'map-wtc',9,'critOp-reboot',6,'tacOp-martyrs',6,4,'tacOp','','2026-09-12T00:33:17.669Z','2026-09-12T00:33:17.669Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('workbook-v1-row-7',NULL,'team-xv26-stealth-battlesuits','team-scout-squad',NULL,'map-wtc',10,'critOp-secure',5,'tacOp-steal-intelligence',6,4,'tacOp','','2026-09-12T00:33:17.669Z','2026-09-12T00:33:17.669Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('workbook-v1-row-8',NULL,'team-pathfinders','team-mandrakes',NULL,'map-volkus',20,'critOp-transmission',2,'tacOp-steal-intelligence',1,3,'killOp','','2026-09-12T00:33:17.669Z','2026-09-12T00:33:17.669Z');

INSERT INTO "matches" ("id","match_date","your_team_id","opponent_team_id","opponent_name","map_id","opponent_score","crit_op_id","crit_op_score","tac_op_id","tac_op_score","kill_op_score","primary_category","notes","created_at","updated_at") VALUES ('workbook-v1-row-9',NULL,'team-pathfinders','team-celestian-insidiants',NULL,'map-volkus',9,'critOp-data',2,'tacOp-steal-intelligence',5,5,'killOp','','2026-09-12T00:33:17.669Z','2026-09-12T00:33:17.669Z');

INSERT INTO "seed_batches" ("id","source_label","applied_at") VALUES ('workbook-v1','KillTeamS3 (1).xlsx','2026-09-12T00:33:17.662Z');

INSERT INTO "match_sources" ("seed_batch_id","source_row","match_id","original_values") VALUES ('workbook-v1',2,'workbook-v1-row-2','{"cells":{"A2":"=IF(D2=\"\",\"\",IF(D2>E2, \"WIN\", IF(D2=E2, \"DRAW\", \"LOSS\")))","B2":"XV26 Stealth BattleSuits","C2":"Elucidian Starstriders","D2":"=IF(B2<>\"\",G2+I2+J2+L2, \"\")","E2":16,"F2":"Data","G2":2,"H2":"Steal Inteligence","I2":6,"J2":2,"K2":"Tac Op","L2":"=IF(B2<>\"\",ROUNDUP(CHOOSE(MATCH(K2,Sheet2!$A$2:$A$4,0),G2,I2,J2)/2,0), \"\")"},"values":["LOSS","XV26 Stealth BattleSuits","Elucidian Starstriders",13,16,"Data",2,"Steal Inteligence",6,2,"Tac Op",3],"suppliedMap":"Tomb World","workbookSha256":"cff5f56e0d30e767772f1cce560587a8c2923da3052b67af657eabff0272f313"}');

INSERT INTO "match_sources" ("seed_batch_id","source_row","match_id","original_values") VALUES ('workbook-v1',3,'workbook-v1-row-3','{"cells":{"A3":"=IF(D3=\"\",\"\",IF(D3>E3, \"WIN\", IF(D3=E3, \"DRAW\", \"LOSS\")))","B3":"XV26 Stealth BattleSuits","C3":"Incidiants","D3":"=IF(B3<>\"\",G3+I3+J3+L3, \"\")","E3":9,"F3":"Reboot","G3":5,"H3":"Steal Inteligence","I3":6,"J3":5,"K3":"Kill Op","L3":"=IF(B3<>\"\",ROUNDUP(CHOOSE(MATCH(K3,Sheet2!$A$2:$A$4,0),G3,I3,J3)/2,0), \"\")"},"values":["WIN","XV26 Stealth BattleSuits","Incidiants",19,9,"Reboot",5,"Steal Inteligence",6,5,"Kill Op",3],"suppliedMap":"Tomb World","workbookSha256":"cff5f56e0d30e767772f1cce560587a8c2923da3052b67af657eabff0272f313"}');

INSERT INTO "match_sources" ("seed_batch_id","source_row","match_id","original_values") VALUES ('workbook-v1',4,'workbook-v1-row-4','{"cells":{"A4":"=IF(D4=\"\",\"\",IF(D4>E4, \"WIN\", IF(D4=E4, \"DRAW\", \"LOSS\")))","B4":"XV26 Stealth BattleSuits","C4":"Ratlings","D4":"=IF(B4<>\"\",G4+I4+J4+L4, \"\")","E4":15,"F4":"Secure","G4":3,"H4":"Steal Inteligence","I4":4,"J4":3,"K4":"Tac Op","L4":"=IF(B4<>\"\",ROUNDUP(CHOOSE(MATCH(K4,Sheet2!$A$2:$A$4,0),G4,I4,J4)/2,0), \"\")"},"values":["LOSS","XV26 Stealth BattleSuits","Ratlings",12,15,"Secure",3,"Steal Inteligence",4,3,"Tac Op",2],"suppliedMap":"Volkus","workbookSha256":"cff5f56e0d30e767772f1cce560587a8c2923da3052b67af657eabff0272f313"}');

INSERT INTO "match_sources" ("seed_batch_id","source_row","match_id","original_values") VALUES ('workbook-v1',5,'workbook-v1-row-5','{"cells":{"A5":"=IF(D5=\"\",\"\",IF(D5>E5, \"WIN\", IF(D5=E5, \"DRAW\", \"LOSS\")))","B5":"Sanctifiers","C5":"Pathfinders","D5":"=IF(B5<>\"\",G5+I5+J5+L5, \"\")","E5":15,"F5":"Download","G5":4,"H5":"Banner","I5":6,"J5":5,"K5":"Tac Op","L5":"=IF(B5<>\"\",ROUNDUP(CHOOSE(MATCH(K5,Sheet2!$A$2:$A$4,0),G5,I5,J5)/2,0), \"\")"},"values":["WIN","Sanctifiers","Pathfinders",18,15,"Download",4,"Banner",6,5,"Tac Op",3],"suppliedMap":"Tomb World","workbookSha256":"cff5f56e0d30e767772f1cce560587a8c2923da3052b67af657eabff0272f313"}');

INSERT INTO "match_sources" ("seed_batch_id","source_row","match_id","original_values") VALUES ('workbook-v1',6,'workbook-v1-row-6','{"cells":{"A6":"=IF(D6=\"\",\"\",IF(D6>E6, \"WIN\", IF(D6=E6, \"DRAW\", \"LOSS\")))","B6":"Sanctifiers","C6":"Mandrakes","D6":"=IF(B6<>\"\",G6+I6+J6+L6, \"\")","E6":9,"F6":"Reboot","G6":6,"H6":"Mortyras","I6":6,"J6":4,"K6":"Tac Op","L6":"=IF(B6<>\"\",ROUNDUP(CHOOSE(MATCH(K6,Sheet2!$A$2:$A$4,0),G6,I6,J6)/2,0), \"\")"},"values":["WIN","Sanctifiers","Mandrakes",19,9,"Reboot",6,"Mortyras",6,4,"Tac Op",3],"suppliedMap":"WTC","workbookSha256":"cff5f56e0d30e767772f1cce560587a8c2923da3052b67af657eabff0272f313"}');

INSERT INTO "match_sources" ("seed_batch_id","source_row","match_id","original_values") VALUES ('workbook-v1',7,'workbook-v1-row-7','{"cells":{"A7":"=IF(D7=\"\",\"\",IF(D7>E7, \"WIN\", IF(D7=E7, \"DRAW\", \"LOSS\")))","B7":"XV26 Stealth BattleSuits","C7":"Scout Squad","D7":"=IF(B7<>\"\",G7+I7+J7+L7, \"\")","E7":10,"F7":"Secure","G7":5,"H7":"Steal Inteligence","I7":6,"J7":4,"K7":"Tac Op","L7":"=IF(B7<>\"\",ROUNDUP(CHOOSE(MATCH(K7,Sheet2!$A$2:$A$4,0),G7,I7,J7)/2,0), \"\")"},"values":["WIN","XV26 Stealth BattleSuits","Scout Squad",18,10,"Secure",5,"Steal Inteligence",6,4,"Tac Op",3],"suppliedMap":"WTC","workbookSha256":"cff5f56e0d30e767772f1cce560587a8c2923da3052b67af657eabff0272f313"}');

INSERT INTO "match_sources" ("seed_batch_id","source_row","match_id","original_values") VALUES ('workbook-v1',8,'workbook-v1-row-8','{"cells":{"A8":"=IF(D8=\"\",\"\",IF(D8>E8, \"WIN\", IF(D8=E8, \"DRAW\", \"LOSS\")))","B8":"Pathfinders","C8":"Mandrakes","D8":"=IF(B8<>\"\",G8+I8+J8+L8, \"\")","E8":20,"F8":"Transmition","G8":2,"H8":"Steal Inteligence","I8":1,"J8":3,"K8":"Kill Op","L8":"=IF(B8<>\"\",ROUNDUP(CHOOSE(MATCH(K8,Sheet2!$A$2:$A$4,0),G8,I8,J8)/2,0), \"\")"},"values":["LOSS","Pathfinders","Mandrakes",8,20,"Transmition",2,"Steal Inteligence",1,3,"Kill Op",2],"suppliedMap":"Volkus","workbookSha256":"cff5f56e0d30e767772f1cce560587a8c2923da3052b67af657eabff0272f313"}');

INSERT INTO "match_sources" ("seed_batch_id","source_row","match_id","original_values") VALUES ('workbook-v1',9,'workbook-v1-row-9','{"cells":{"A9":"=IF(D9=\"\",\"\",IF(D9>E9, \"WIN\", IF(D9=E9, \"DRAW\", \"LOSS\")))","B9":"Pathfinders","C9":"Incidiants","D9":"=IF(B9<>\"\",G9+I9+J9+L9, \"\")","E9":9,"F9":"Data","G9":2,"H9":"Steal Inteligence","I9":5,"J9":5,"K9":"Kill Op","L9":"=IF(B9<>\"\",ROUNDUP(CHOOSE(MATCH(K9,Sheet2!$A$2:$A$4,0),G9,I9,J9)/2,0), \"\")"},"values":["WIN","Pathfinders","Incidiants",15,9,"Data",2,"Steal Inteligence",5,5,"Kill Op",3],"suppliedMap":"Volkus","workbookSha256":"cff5f56e0d30e767772f1cce560587a8c2923da3052b67af657eabff0272f313"}');

INSERT INTO "match_sources" ("seed_batch_id","source_row","match_id","original_values") VALUES ('workbook-v1',10,'workbook-v1-row-10','{"cells":{"A10":"=IF(D10=\"\",\"\",IF(D10>E10, \"WIN\", IF(D10=E10, \"DRAW\", \"LOSS\")))","B10":"Sanctifiers","C10":"Plague Marines","D10":"=IF(B10<>\"\",G10+I10+J10+L10, \"\")","E10":13,"F10":"Download","G10":6,"H10":"Banner","I10":4,"J10":2,"K10":"Tac Op","L10":"=IF(B10<>\"\",ROUNDUP(CHOOSE(MATCH(K10,Sheet2!$A$2:$A$4,0),G10,I10,J10)/2,0), \"\")"},"values":["WIN","Sanctifiers","Plague Marines",14,13,"Download",6,"Banner",4,2,"Tac Op",2],"suppliedMap":"Tomb World","workbookSha256":"cff5f56e0d30e767772f1cce560587a8c2923da3052b67af657eabff0272f313"}');

INSERT INTO "match_sources" ("seed_batch_id","source_row","match_id","original_values") VALUES ('workbook-v1',11,'workbook-v1-row-11','{"cells":{"A11":"=IF(D11=\"\",\"\",IF(D11>E11, \"WIN\", IF(D11=E11, \"DRAW\", \"LOSS\")))","B11":"Sanctifiers","C11":"Exodites","D11":"=IF(B11<>\"\",G11+I11+J11+L11, \"\")","E11":9,"F11":"Transmition","G11":4,"H11":"Mortyras","I11":6,"J11":4,"K11":"Tac Op","L11":"=IF(B11<>\"\",ROUNDUP(CHOOSE(MATCH(K11,Sheet2!$A$2:$A$4,0),G11,I11,J11)/2,0), \"\")"},"values":["WIN","Sanctifiers","Exodites",17,9,"Transmition",4,"Mortyras",6,4,"Tac Op",3],"suppliedMap":"Tomb World","workbookSha256":"cff5f56e0d30e767772f1cce560587a8c2923da3052b67af657eabff0272f313"}');

INSERT INTO "match_sources" ("seed_batch_id","source_row","match_id","original_values") VALUES ('workbook-v1',12,'workbook-v1-row-12','{"cells":{"A12":"=IF(D12=\"\",\"\",IF(D12>E12, \"WIN\", IF(D12=E12, \"DRAW\", \"LOSS\")))","B12":"XV26 Stealth BattleSuits","C12":"Wyrmblade","D12":"=IF(B12<>\"\",G12+I12+J12+L12, \"\")","E12":16,"F12":"Loot","G12":2,"H12":"Steal Inteligence","I12":5,"J12":3,"K12":"Tac Op","L12":"=IF(B12<>\"\",ROUNDUP(CHOOSE(MATCH(K12,Sheet2!$A$2:$A$4,0),G12,I12,J12)/2,0), \"\")"},"values":["LOSS","XV26 Stealth BattleSuits","Wyrmblade",13,16,"Loot",2,"Steal Inteligence",5,3,"Tac Op",3],"suppliedMap":"Volkus","workbookSha256":"cff5f56e0d30e767772f1cce560587a8c2923da3052b67af657eabff0272f313"}');

INSERT INTO "_sqlx_migrations" ("version","description","installed_on","success","checksum","execution_time") VALUES (1,'initialize_app_metadata','2026-09-11 19:32:31',1,X'926c53ffb655f56280cf511f65f32b09ecfae72bfe40280eb7c4bd4e9a16100865d2099525454e5aafb5ffc66f45c6a9',2622600);

INSERT INTO "_sqlx_migrations" ("version","description","installed_on","success","checksum","execution_time") VALUES (2,'create_matches_and_lookups','2026-09-12 00:33:17',1,X'842475a279ed3ab92deda3b02a49433f7a181fbb29eb80167e5a877d871c6d3a7f829d22845eb4b1e0171f22e6e70486',9708300);

INSERT INTO "_sqlx_migrations" ("version","description","installed_on","success","checksum","execution_time") VALUES (3,'seed_workbook','2026-09-12 00:33:17',1,X'155ffae3e45de359e18e9834a2b5f89a29e9f434cd670d24f73f241edc452c60bf458fda1174c6ec77144382d73ca92a',12558600);

INSERT INTO "_sqlx_migrations" ("version","description","installed_on","success","checksum","execution_time") VALUES (4,'add_deathwatch_team','2026-09-13 21:32:02',1,X'90c5a7da1517aa68d42db5c28e1c572908a26d590e18365fd3ba43ea9501bec10e89c1c2bbc13d309905c05a6d11b771',8991200);

INSERT INTO "_sqlx_migrations" ("version","description","installed_on","success","checksum","execution_time") VALUES (5,'create_calculator_storage','2026-09-14 19:38:59',1,X'63694d73067622465764135d8b60731037128414b4aa8c9bd67c2aea9d871c78e6d290a60ca5cb53a65a7ddfd01b8547',6422100);

INSERT INTO "_sqlx_migrations" ("version","description","installed_on","success","checksum","execution_time") VALUES (6,'create_calculator_targets','2026-09-14 22:50:17',1,X'a2471c00b24a8526fd8d838d542444862b99b1e0523a1748ecf31726a584cde3b3082765b4800eebff01197dd7c99d2d',2917000);

INSERT INTO "_sqlx_migrations" ("version","description","installed_on","success","checksum","execution_time") VALUES (7,'add_calculator_operative_health','2026-09-23 18:52:04',1,X'bd9c133c54b92b1f86bcfe37b760e89192bdd36a6d82ecfeb041526801f125e8c59731e087885cec7654c20485e61c15',10069900);

INSERT INTO "_sqlx_migrations" ("version","description","installed_on","success","checksum","execution_time") VALUES (8,'archive_calculator_workspace_before_reset','2026-10-06 17:59:21',1,X'ec170f7c345b8ce76b959af2a9d9059efd186020eb85ffef0d87379038c39a9b62e6d2d217ead47e4839a036f880b695',6103600);

INSERT INTO "_sqlx_migrations" ("version","description","installed_on","success","checksum","execution_time") VALUES (9,'add_battleclade_team','2026-10-24 23:02:26',1,X'92be371c43a2079a6902d93f60f2366766e3d07d0b64a0ff3e2ed38186ddbca990a76c2a912bb21d69ef2d04c810159c',10681700);

CREATE INDEX calculator_pins_position_idx ON calculator_pins(position, id);

CREATE INDEX calculator_recent_created_idx ON calculator_recent(created_at DESC, id DESC);

CREATE INDEX lookup_alias_target ON lookup_aliases(canonical_id, kind);

CREATE INDEX matches_crit_op ON matches(crit_op_id);

CREATE INDEX matches_history_order ON matches(COALESCE(match_date, substr(created_at, 1, 10)) DESC, created_at DESC, id);

CREATE INDEX matches_map ON matches(map_id);

CREATE INDEX matches_matchup ON matches(your_team_id, opponent_team_id);

CREATE INDEX matches_opponent ON matches(opponent_team_id);

CREATE INDEX matches_primary ON matches(primary_category);

CREATE INDEX matches_tac_op ON matches(tac_op_id);

CREATE TRIGGER alias_name_conflict_insert BEFORE INSERT ON lookup_aliases
WHEN EXISTS (SELECT 1 FROM lookup_values WHERE kind = NEW.kind AND name_key = NEW.alias_key AND id <> NEW.canonical_id)
BEGIN SELECT RAISE(ABORT, 'Alias conflicts with another canonical name.'); END;

CREATE TRIGGER alias_name_conflict_update BEFORE UPDATE ON lookup_aliases
WHEN EXISTS (SELECT 1 FROM lookup_values WHERE kind = NEW.kind AND name_key = NEW.alias_key AND id <> NEW.canonical_id)
BEGIN SELECT RAISE(ABORT, 'Alias conflicts with another canonical name.'); END;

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

CREATE TRIGGER calculator_workspace_archive_before_reset
BEFORE DELETE ON calculator_workspace
BEGIN
  INSERT INTO calculator_workspace_recovery (
    schema_version, workspace_json, pinned_panel_open, pinned_panel_width, window_json, updated_at
  ) VALUES (
    OLD.schema_version, OLD.workspace_json, OLD.pinned_panel_open, OLD.pinned_panel_width, OLD.window_json, OLD.updated_at
  );
END;

CREATE TRIGGER canonical_name_conflict_insert BEFORE INSERT ON lookup_values
WHEN EXISTS (SELECT 1 FROM lookup_aliases WHERE kind = NEW.kind AND alias_key = NEW.name_key AND canonical_id <> NEW.id)
BEGIN SELECT RAISE(ABORT, 'Canonical name conflicts with another alias.'); END;

CREATE TRIGGER canonical_name_conflict_update BEFORE UPDATE OF name_key ON lookup_values
WHEN EXISTS (SELECT 1 FROM lookup_aliases WHERE kind = NEW.kind AND alias_key = NEW.name_key AND canonical_id <> NEW.id)
BEGIN SELECT RAISE(ABORT, 'Canonical name conflicts with another alias.'); END;

CREATE TRIGGER lookup_kind_immutable BEFORE UPDATE OF id, kind ON lookup_values
WHEN NEW.id <> OLD.id OR NEW.kind <> OLD.kind
BEGIN SELECT RAISE(ABORT, 'Lookup IDs and kinds cannot change.'); END;

CREATE TRIGGER match_choices_insert BEFORE INSERT ON matches BEGIN
    SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.your_team_id AND kind = 'team' AND active = 1) THEN RAISE(ABORT, 'Your team must be an active team.') END;
    SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.opponent_team_id AND kind = 'team' AND active = 1) THEN RAISE(ABORT, 'Opponent team must be an active team.') END;
    SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.map_id AND kind = 'map' AND active = 1) THEN RAISE(ABORT, 'Map must be an active map.') END;
    SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.crit_op_id AND kind = 'critOp' AND active = 1) THEN RAISE(ABORT, 'Crit Op must be an active Crit Op.') END;
    SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.tac_op_id AND kind = 'tacOp' AND active = 1) THEN RAISE(ABORT, 'Tac Op must be an active Tac Op.') END;
    SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.primary_category AND kind = 'primary' AND active = 1) THEN RAISE(ABORT, 'Primary category must be active.') END;
END;

CREATE TRIGGER match_choices_update BEFORE UPDATE ON matches BEGIN
    SELECT CASE WHEN NEW.your_team_id <> OLD.your_team_id AND NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.your_team_id AND kind = 'team' AND active = 1) THEN RAISE(ABORT, 'Your team must be an active team.') END;
    SELECT CASE WHEN NEW.opponent_team_id <> OLD.opponent_team_id AND NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.opponent_team_id AND kind = 'team' AND active = 1) THEN RAISE(ABORT, 'Opponent team must be an active team.') END;
    SELECT CASE WHEN NEW.map_id <> OLD.map_id AND NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.map_id AND kind = 'map' AND active = 1) THEN RAISE(ABORT, 'Map must be an active map.') END;
    SELECT CASE WHEN NEW.crit_op_id <> OLD.crit_op_id AND NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.crit_op_id AND kind = 'critOp' AND active = 1) THEN RAISE(ABORT, 'Crit Op must be an active Crit Op.') END;
    SELECT CASE WHEN NEW.tac_op_id <> OLD.tac_op_id AND NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.tac_op_id AND kind = 'tacOp' AND active = 1) THEN RAISE(ABORT, 'Tac Op must be an active Tac Op.') END;
    SELECT CASE WHEN NEW.primary_category <> OLD.primary_category AND NOT EXISTS (SELECT 1 FROM lookup_values WHERE id = NEW.primary_category AND kind = 'primary' AND active = 1) THEN RAISE(ABORT, 'Primary category must be active.') END;
END;

CREATE TRIGGER match_identity_immutable BEFORE UPDATE OF id, created_at ON matches
WHEN NEW.id <> OLD.id OR NEW.created_at <> OLD.created_at
BEGIN SELECT RAISE(ABORT, 'Match ID and creation timestamp cannot change.'); END;

CREATE TRIGGER match_source_immutable BEFORE UPDATE OF seed_batch_id, source_row, original_values ON match_sources
BEGIN SELECT RAISE(ABORT, 'Original source audit values cannot be changed.'); END;

PRAGMA user_version=0;

PRAGMA application_id=0;

COMMIT;

PRAGMA foreign_keys=ON;

