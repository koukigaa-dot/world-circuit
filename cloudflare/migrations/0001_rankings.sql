CREATE TABLE IF NOT EXISTS best_laps (
  course INTEGER NOT NULL,
  weather TEXT NOT NULL,
  rule TEXT NOT NULL,
  player TEXT NOT NULL,
  name TEXT NOT NULL,
  car TEXT NOT NULL,
  ms INTEGER NOT NULL CHECK(ms BETWEEN 5000 AND 3600000),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(course,weather,rule,player)
);
CREATE INDEX IF NOT EXISTS best_laps_order ON best_laps(course,weather,rule,ms,updated_at,player);
