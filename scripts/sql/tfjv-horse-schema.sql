-- TARGET 馬データ検索CSV（タイトル付き）。成績の馬行とは別。
-- 適用: npm run tfjv:load-horse

CREATE TABLE IF NOT EXISTS tfjv_horses (
  blood_id CHAR(8) PRIMARY KEY,
  horse_name TEXT NOT NULL,
  sex TEXT,
  affiliation TEXT,
  trainer TEXT,
  sire TEXT,
  dam TEXT,
  damsire TEXT,
  owner TEXT,
  breeder TEXT,
  coat TEXT,
  birth_date DATE,
  prize INTEGER,
  earned_prize INTEGER,
  last_weight INTEGER,
  wins INTEGER,
  seconds INTEGER,
  thirds INTEGER,
  outs INTEGER,
  turf_wins INTEGER,
  turf_seconds INTEGER,
  turf_thirds INTEGER,
  turf_outs INTEGER,
  dirt_wins INTEGER,
  dirt_seconds INTEGER,
  dirt_thirds INTEGER,
  dirt_outs INTEGER,
  data_created_on DATE,
  status TEXT,
  registered_on DATE,
  retired_on DATE,
  source_file TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS tfjv_horses_name_idx ON tfjv_horses (horse_name);
CREATE INDEX IF NOT EXISTS tfjv_horses_sire_idx ON tfjv_horses (sire);
CREATE INDEX IF NOT EXISTS tfjv_horses_trainer_idx ON tfjv_horses (trainer);
