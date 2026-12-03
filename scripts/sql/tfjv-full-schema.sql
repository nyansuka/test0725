-- TARGET 成績フルセット（見出しなし52列）と本日集計のハロンラップ。
-- 週次 Race Results の tfjv_races / tfjv_entries とは別テーブル。
-- 適用: npm run tfjv:load-full（起動時に CREATE IF NOT EXISTS）

CREATE TABLE IF NOT EXISTS tfjv_full_races (
  race_key TEXT PRIMARY KEY,
  race_date DATE NOT NULL,
  kai SMALLINT,
  nichime SMALLINT,
  venue TEXT NOT NULL,
  race_no SMALLINT NOT NULL,
  race_name TEXT,
  class_code TEXT,
  track TEXT,
  track_code TEXT,
  distance_m INTEGER,
  baba TEXT,
  head_count SMALLINT,
  jv_race_id TEXT,
  source_file TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tfjv_full_entries (
  race_key TEXT NOT NULL REFERENCES tfjv_full_races (race_key) ON DELETE CASCADE,
  horse_number SMALLINT NOT NULL,
  horse_name TEXT,
  blood_id CHAR(8),
  sex TEXT,
  age SMALLINT,
  jockey TEXT,
  trainer TEXT,
  affiliation TEXT,
  weight_carried REAL,
  popularity SMALLINT,
  finish_rank SMALLINT,
  finish_line SMALLINT,
  abnormal_code TEXT,
  margin_sec REAL,
  time_sec REAL,
  corner_1 SMALLINT,
  corner_2 SMALLINT,
  corner_3 SMALLINT,
  corner_4 SMALLINT,
  last_3f REAL,
  horse_weight INTEGER,
  prize_10k INTEGER,
  owner TEXT,
  breeder TEXT,
  sire TEXT,
  dam TEXT,
  damsire TEXT,
  coat TEXT,
  birth_date DATE,
  pci REAL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (race_key, horse_number)
);

CREATE TABLE IF NOT EXISTS tfjv_race_laps (
  race_key TEXT PRIMARY KEY,
  jv_race_id CHAR(16) NOT NULL UNIQUE,
  race_date DATE NOT NULL,
  venue_code CHAR(2) NOT NULL,
  venue TEXT NOT NULL,
  kai SMALLINT,
  nichime SMALLINT,
  race_no SMALLINT NOT NULL,
  distance_m INTEGER,
  surface_code SMALLINT,
  jump_code SMALLINT,
  baba_code SMALLINT,
  lap_1 REAL, lap_2 REAL, lap_3 REAL, lap_4 REAL, lap_5 REAL,
  lap_6 REAL, lap_7 REAL, lap_8 REAL, lap_9 REAL, lap_10 REAL,
  lap_11 REAL, lap_12 REAL, lap_13 REAL, lap_14 REAL, lap_15 REAL,
  lap_16 REAL, lap_17 REAL, lap_18 REAL, lap_19 REAL, lap_20 REAL,
  pace_front_sec REAL,
  source_file TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS tfjv_full_races_date_idx ON tfjv_full_races (race_date);
CREATE INDEX IF NOT EXISTS tfjv_full_entries_blood_idx ON tfjv_full_entries (blood_id);
CREATE INDEX IF NOT EXISTS tfjv_race_laps_date_idx ON tfjv_race_laps (race_date);
