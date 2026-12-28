PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  abbr TEXT NOT NULL,
  logo_code TEXT NOT NULL,
  hoopland_tid TEXT,
  conference TEXT,
  division TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS league_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  league_name TEXT NOT NULL,
  season_key TEXT NOT NULL,
  season_year INTEGER,
  current_day INTEGER NOT NULL DEFAULT 0,
  league_type INTEGER,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  team_id TEXT NOT NULL REFERENCES teams(id),
  display_name TEXT NOT NULL,
  first_name TEXT,
  last_name TEXT,
  position TEXT,
  jersey_number TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_players_team ON players(team_id);

CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY,
  source_game_id TEXT,
  season_key TEXT NOT NULL,
  game_day INTEGER NOT NULL,
  game_date TEXT,
  home_team_id TEXT NOT NULL REFERENCES teams(id),
  away_team_id TEXT NOT NULL REFERENCES teams(id),
  home_score INTEGER,
  away_score INTEGER,
  status TEXT NOT NULL DEFAULT 'final' CHECK(status IN ('scheduled','final')),
  source_hash TEXT NOT NULL,
  raw_json TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK(home_team_id <> away_team_id),
  CHECK((status='scheduled' AND home_score IS NULL AND away_score IS NULL) OR (status='final' AND home_score IS NOT NULL AND away_score IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_games_day ON games(season_key, game_day);
CREATE INDEX IF NOT EXISTS idx_games_home ON games(home_team_id);
CREATE INDEX IF NOT EXISTS idx_games_away ON games(away_team_id);

CREATE TABLE IF NOT EXISTS player_game_stats (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL,
  player_name TEXT NOT NULL,
  team_id TEXT NOT NULL REFERENCES teams(id),
  minutes REAL NOT NULL DEFAULT 0,
  points INTEGER NOT NULL DEFAULT 0,
  rebounds INTEGER NOT NULL DEFAULT 0,
  assists INTEGER NOT NULL DEFAULT 0,
  steals INTEGER NOT NULL DEFAULT 0,
  blocks INTEGER NOT NULL DEFAULT 0,
  turnovers INTEGER NOT NULL DEFAULT 0,
  fouls INTEGER NOT NULL DEFAULT 0,
  fgm INTEGER NOT NULL DEFAULT 0,
  fga INTEGER NOT NULL DEFAULT 0,
  tpm INTEGER NOT NULL DEFAULT 0,
  tpa INTEGER NOT NULL DEFAULT 0,
  ftm INTEGER NOT NULL DEFAULT 0,
  fta INTEGER NOT NULL DEFAULT 0,
  double_double INTEGER NOT NULL DEFAULT 0,
  triple_double INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (game_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_pgs_player ON player_game_stats(player_id);
CREATE INDEX IF NOT EXISTS idx_pgs_team ON player_game_stats(team_id);

CREATE TABLE IF NOT EXISTS imports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_hash TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  season_key TEXT NOT NULL,
  season_day INTEGER NOT NULL,
  status TEXT NOT NULL,
  message TEXT NOT NULL,
  games_added INTEGER NOT NULL DEFAULT 0,
  games_updated INTEGER NOT NULL DEFAULT 0,
  players_updated INTEGER NOT NULL DEFAULT 0,
  imported_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS login_attempts (
  ip_hash TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL,
  blocked_until INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS import_stage_games (
  import_hash TEXT NOT NULL,
  game_id TEXT NOT NULL,
  source_game_id TEXT,
  season_key TEXT NOT NULL,
  game_day INTEGER NOT NULL,
  game_date TEXT,
  home_team_id TEXT NOT NULL,
  away_team_id TEXT NOT NULL,
  home_score INTEGER,
  away_score INTEGER,
  status TEXT NOT NULL,
  source_hash TEXT NOT NULL,
  PRIMARY KEY(import_hash,game_id)
);

CREATE TABLE IF NOT EXISTS import_stage_stats (
  import_hash TEXT NOT NULL,
  game_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  player_name TEXT NOT NULL,
  team_id TEXT NOT NULL,
  minutes REAL NOT NULL DEFAULT 0,
  points INTEGER NOT NULL DEFAULT 0,
  rebounds INTEGER NOT NULL DEFAULT 0,
  assists INTEGER NOT NULL DEFAULT 0,
  steals INTEGER NOT NULL DEFAULT 0,
  blocks INTEGER NOT NULL DEFAULT 0,
  turnovers INTEGER NOT NULL DEFAULT 0,
  fouls INTEGER NOT NULL DEFAULT 0,
  fgm INTEGER NOT NULL DEFAULT 0,
  fga INTEGER NOT NULL DEFAULT 0,
  tpm INTEGER NOT NULL DEFAULT 0,
  tpa INTEGER NOT NULL DEFAULT 0,
  ftm INTEGER NOT NULL DEFAULT 0,
  fta INTEGER NOT NULL DEFAULT 0,
  double_double INTEGER NOT NULL DEFAULT 0,
  triple_double INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(import_hash,game_id,player_id)
);

CREATE TABLE IF NOT EXISTS import_stage_players (
  import_hash TEXT NOT NULL,
  player_id TEXT NOT NULL,
  team_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  first_name TEXT,
  last_name TEXT,
  position TEXT,
  jersey_number TEXT,
  PRIMARY KEY(import_hash,player_id)
);


INSERT OR IGNORE INTO teams (id,name,abbr,logo_code) VALUES
('atlanta-hawks','Atlanta Hawks','ATL','atl'),
('boston-celtics','Boston Celtics','BOS','bos'),
('chicago-bulls','Chicago Bulls','CHI','chi'),
('cleveland-cavaliers','Cleveland Cavaliers','CLE','cle'),
('dallas-mavericks','Dallas Mavericks','DAL','dal'),
('denver-nuggets','Denver Nuggets','DEN','den'),
('golden-state-warriors','Golden State Warriors','GSW','gs'),
('houston-rockets','Houston Rockets','HOU','hou'),
('indiana-pacers','Indiana Pacers','IND','ind'),
('los-angeles-lakers','Los Angeles Lakers','LAL','lal'),
('miami-heat','Miami Heat','MIA','mia'),
('minnesota-timberwolves','Minnesota Timberwolves','MIN','min'),
('new-york-knicks','New York Knicks','NYK','ny'),
('orlando-magic','Orlando Magic','ORL','orl'),
('philadelphia-76ers','Philadelphia 76ers','PHI','phi'),
('phoenix-suns','Phoenix Suns','PHX','phx');


CREATE TABLE IF NOT EXISTS commissioner_auth (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  iterations INTEGER NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS commissioner_sessions (
  token_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_commissioner_sessions_expiry
ON commissioner_sessions(expires_at);
