-- Free Agents are player records without a current franchise assignment.
CREATE TABLE players_new (
  id TEXT PRIMARY KEY,
  team_id TEXT REFERENCES teams(id),
  display_name TEXT NOT NULL,
  first_name TEXT,
  last_name TEXT,
  position TEXT,
  jersey_number TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  image_data TEXT
);
INSERT INTO players_new (id,team_id,display_name,first_name,last_name,position,jersey_number,updated_at,image_data)
SELECT id,team_id,display_name,first_name,last_name,position,jersey_number,updated_at,image_data
FROM players;
DROP TABLE players;
ALTER TABLE players_new RENAME TO players;
CREATE INDEX IF NOT EXISTS idx_players_team ON players(team_id);
CREATE INDEX IF NOT EXISTS idx_players_name ON players(display_name COLLATE NOCASE);
