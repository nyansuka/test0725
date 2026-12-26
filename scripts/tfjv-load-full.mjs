/**
 * TARGET 成績フルセットと本日集計ラップを Neon へ upsert する。
 * 週次 Race Results 用の tfjv:load とは別。そちらの表は触らない。
 *
 *   node scripts/tfjv-load-full.mjs
 *   node scripts/tfjv-load-full.mjs --dry-run
 *   node scripts/tfjv-load-full.mjs --env-file=C:/path/to/.env
 *
 * 既定の入力:
 *   C:/TFJV/TXT/seiseki-full*.csv
 *   C:/TFJV/TXT/lap/*.csv
 *
 * DATABASE_URL が拒否されるときは、同じ Neon に届く .env を --env-file で渡す。
 * パスワードはログに出さない。
 *
 *   --limit=N   各ファイルの先頭 N 行
 *   --batch=N   INSERT バッチ（既定 200）
 *   --truncate  tfjv_full_* と tfjv_race_laps だけ空にする
 *   --dry-run   DB に書かない
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve, basename } from "node:path";
import pg from "pg";
import {
  decodeTfjvText,
  parseCsvLine,
  parseFullResultRow,
  parseLapRow,
} from "./lib/tfjv-full-csv.mjs";
import { discoverTfjvFiles } from "./lib/tfjv-style.mjs";

const { Client } = pg;

function loadEnvFile(file, overrideKeys) {
  if (!existsSync(file)) {
    console.error("env file not found:", file);
    process.exit(1);
  }
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i < 0) continue;
    const key = t.slice(0, i).trim();
    let val = t.slice(i + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (overrideKeys?.includes(key) || !process.env[key]) process.env[key] = val;
  }
}

function flagNum(argv, name, fallback) {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  const n = Number(hit.split("=")[1]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function flagValue(argv, name) {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : "";
}

const argv = process.argv.slice(2);
loadEnvFile(resolve(process.cwd(), ".env.local"), []);
const envFile = flagValue(argv, "env-file");
if (envFile) loadEnvFile(resolve(envFile), ["DATABASE_URL"]);

const limit = flagNum(argv, "limit", 0);
const batchSize = flagNum(argv, "batch", 200);
const truncate = argv.includes("--truncate");
const dryRun = argv.includes("--dry-run");
const positional = argv.filter((a) => !a.startsWith("--")).map((p) => resolve(p));

const files = positional.length
  ? {
      full: positional.filter((p) => !/[/\\]lap[/\\]/i.test(p) && !/^lap-/i.test(basename(p))),
      laps: positional.filter((p) => /[/\\]lap[/\\]/i.test(p) || /^lap-/i.test(basename(p))),
    }
  : discoverTfjvFiles();

function readRows(file) {
  const text = decodeTfjvText(readFileSync(file));
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    rows.push(parseCsvLine(line));
  }
  return rows;
}

function insertSql(table, cols, rows, conflict) {
  const values = [];
  const params = [];
  let p = 1;
  for (const row of rows) {
    values.push(`(${cols.map(() => `$${p++}`).join(",")})`);
    for (const col of cols) params.push(row[col]);
  }
  return {
    text: `INSERT INTO ${table} (${cols.join(",")}) VALUES ${values.join(",")} ON CONFLICT ${conflict}`,
    params,
  };
}

const RACE_COLS = [
  "race_key",
  "race_date",
  "kai",
  "nichime",
  "venue",
  "race_no",
  "race_name",
  "class_code",
  "track",
  "track_code",
  "distance_m",
  "baba",
  "head_count",
  "jv_race_id",
  "source_file",
];

const ENTRY_COLS = [
  "race_key",
  "horse_number",
  "horse_name",
  "blood_id",
  "sex",
  "age",
  "jockey",
  "trainer",
  "affiliation",
  "weight_carried",
  "popularity",
  "finish_rank",
  "finish_line",
  "abnormal_code",
  "margin_sec",
  "time_sec",
  "corner_1",
  "corner_2",
  "corner_3",
  "corner_4",
  "last_3f",
  "horse_weight",
  "prize_10k",
  "owner",
  "breeder",
  "sire",
  "dam",
  "damsire",
  "coat",
  "birth_date",
  "pci",
];

const LAP_FIXED = [
  "race_key",
  "jv_race_id",
  "race_date",
  "venue_code",
  "venue",
  "kai",
  "nichime",
  "race_no",
  "distance_m",
  "surface_code",
  "jump_code",
  "baba_code",
];

function lapRow(parsed, source) {
  const row = { ...parsed.lap, source_file: source };
  parsed.lap.laps.forEach((value, i) => {
    row[`lap_${i + 1}`] = value;
  });
  delete row.laps;
  return row;
}

const LAP_COLS = [...LAP_FIXED, ...Array.from({ length: 20 }, (_, i) => `lap_${i + 1}`), "pace_front_sec", "source_file"];

async function flush(client, table, cols, rows, conflict) {
  if (!rows.length || !client) return;
  const q = insertSql(table, cols, rows, conflict);
  await client.query(q.text, q.params);
}

async function main() {
  console.log("full", files.full.map((p) => basename(p)));
  console.log("laps", files.laps.map((p) => basename(p)));
  if (!files.full.length && !files.laps.length) {
    console.error("no seiseki-full*.csv or lap/*.csv");
    process.exit(1);
  }

  const url = process.env.DATABASE_URL;
  if (!dryRun && !url) {
    console.error("DATABASE_URL is missing");
    process.exit(1);
  }

  let client = null;
  if (!dryRun) {
    client = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
    try {
      await client.connect();
    } catch (error) {
      console.error("Neon connection failed:", error.message);
      process.exit(1);
    }
    const ddl = readFileSync(resolve(process.cwd(), "scripts/sql/tfjv-full-schema.sql"), "utf8");
    try {
      await client.query(ddl);
    } catch (error) {
      if (error.code !== "42501") throw error;
      const ready = await client.query(
        `SELECT to_regclass('public.tfjv_full_races') AS races,
                to_regclass('public.tfjv_full_entries') AS entries,
                to_regclass('public.tfjv_race_laps') AS laps`,
      );
      const row = ready.rows[0];
      if (!row.races || !row.entries || !row.laps) throw error;
      console.log("schema already present; skip DDL");
    }
    if (truncate) {
      console.log("truncate tfjv_full_entries, tfjv_full_races, tfjv_race_laps");
      await client.query("TRUNCATE tfjv_full_entries, tfjv_full_races, tfjv_race_laps");
    }
  }

  const raceMap = new Map();
  let entryBuf = [];
  let lapBuf = [];
  let fullRows = 0;
  let fullParsed = 0;
  let fullSkipped = 0;
  let lapRows = 0;
  let lapParsed = 0;
  let withPass = 0;
  let dates = [];
  const t0 = Date.now();

  async function flushFull() {
    const races = [...raceMap.values()];
    raceMap.clear();
    const entries = entryBuf;
    entryBuf = [];
    if (dryRun) return;
    await flush(
      client,
      "tfjv_full_races",
      RACE_COLS,
      races,
      `(race_key) DO UPDATE SET
        race_date = EXCLUDED.race_date,
        kai = EXCLUDED.kai,
        nichime = EXCLUDED.nichime,
        venue = EXCLUDED.venue,
        race_no = EXCLUDED.race_no,
        race_name = EXCLUDED.race_name,
        class_code = EXCLUDED.class_code,
        track = EXCLUDED.track,
        track_code = EXCLUDED.track_code,
        distance_m = EXCLUDED.distance_m,
        baba = EXCLUDED.baba,
        head_count = EXCLUDED.head_count,
        jv_race_id = EXCLUDED.jv_race_id,
        source_file = EXCLUDED.source_file,
        updated_at = now()`,
    );
    await flush(
      client,
      "tfjv_full_entries",
      ENTRY_COLS,
      entries,
      `(race_key, horse_number) DO UPDATE SET
        horse_name = EXCLUDED.horse_name,
        blood_id = EXCLUDED.blood_id,
        sex = EXCLUDED.sex,
        age = EXCLUDED.age,
        jockey = EXCLUDED.jockey,
        trainer = EXCLUDED.trainer,
        affiliation = EXCLUDED.affiliation,
        weight_carried = EXCLUDED.weight_carried,
        popularity = EXCLUDED.popularity,
        finish_rank = EXCLUDED.finish_rank,
        finish_line = EXCLUDED.finish_line,
        abnormal_code = EXCLUDED.abnormal_code,
        margin_sec = EXCLUDED.margin_sec,
        time_sec = EXCLUDED.time_sec,
        corner_1 = EXCLUDED.corner_1,
        corner_2 = EXCLUDED.corner_2,
        corner_3 = EXCLUDED.corner_3,
        corner_4 = EXCLUDED.corner_4,
        last_3f = EXCLUDED.last_3f,
        horse_weight = EXCLUDED.horse_weight,
        prize_10k = EXCLUDED.prize_10k,
        owner = EXCLUDED.owner,
        breeder = EXCLUDED.breeder,
        sire = EXCLUDED.sire,
        dam = EXCLUDED.dam,
        damsire = EXCLUDED.damsire,
        coat = EXCLUDED.coat,
        birth_date = EXCLUDED.birth_date,
        pci = EXCLUDED.pci,
        updated_at = now()`,
    );
  }

  async function flushLaps() {
    const rows = lapBuf;
    lapBuf = [];
    if (dryRun) return;
    const updates = LAP_COLS.filter((c) => c !== "race_key")
      .map((c) => `${c} = EXCLUDED.${c}`)
      .join(",\n        ");
    await flush(
      client,
      "tfjv_race_laps",
      LAP_COLS,
      rows,
      `(race_key) DO UPDATE SET
        ${updates},
        updated_at = now()`,
    );
  }

  for (const file of files.full) {
    const source = basename(file);
    let n = 0;
    for (const cols of readRows(file)) {
      n += 1;
      if (limit && n > limit) break;
      fullRows += 1;
      const row = parseFullResultRow(cols);
      if (!row) {
        fullSkipped += 1;
        continue;
      }
      fullParsed += 1;
      if (row.entry.corner_1 || row.entry.corner_2 || row.entry.corner_3 || row.entry.corner_4) {
        withPass += 1;
      }
      dates.push(row.race.race_date);
      raceMap.set(row.raceKey, { ...row.race, source_file: source });
      entryBuf.push(row.entry);
      if (entryBuf.length >= batchSize) await flushFull();
    }
    await flushFull();
    console.log("parsed", source, { rows: limit ? Math.min(n, limit) : n });
  }

  for (const file of files.laps) {
    const source = basename(file);
    let n = 0;
    for (const cols of readRows(file)) {
      n += 1;
      if (limit && n > limit) break;
      lapRows += 1;
      const parsed = parseLapRow(cols);
      if (!parsed) continue;
      lapParsed += 1;
      lapBuf.push(lapRow(parsed, source));
      if (lapBuf.length >= batchSize) await flushLaps();
    }
    await flushLaps();
    console.log("parsed", source, { rows: limit ? Math.min(n, limit) : n });
  }

  let counts = null;
  if (!dryRun) {
    const races = await client.query("SELECT COUNT(*)::int AS n FROM tfjv_full_races");
    const entries = await client.query("SELECT COUNT(*)::int AS n FROM tfjv_full_entries");
    const pass = await client.query(
      `SELECT COUNT(*)::int AS n FROM tfjv_full_entries
       WHERE corner_1 IS NOT NULL OR corner_2 IS NOT NULL OR corner_3 IS NOT NULL OR corner_4 IS NOT NULL`,
    );
    const laps = await client.query(
      "SELECT COUNT(*)::int AS n, COUNT(pace_front_sec)::int AS pace FROM tfjv_race_laps",
    );
    const span = await client.query(
      "SELECT MIN(race_date)::text AS min, MAX(race_date)::text AS max FROM tfjv_full_races",
    );
    counts = {
      races: races.rows[0].n,
      entries: entries.rows[0].n,
      withPass: pass.rows[0].n,
      laps: laps.rows[0].n,
      pace: laps.rows[0].pace,
      dateMin: span.rows[0].min,
      dateMax: span.rows[0].max,
    };
    await client.end();
  }

  dates.sort();
  console.log({
    done: true,
    dryRun,
    fullRows,
    fullParsed,
    fullSkipped,
    withPass,
    lapRows,
    lapParsed,
    dateMin: dates[0] ?? null,
    dateMax: dates.at(-1) ?? null,
    elapsedSec: Number(((Date.now() - t0) / 1000).toFixed(1)),
    counts,
  });
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
