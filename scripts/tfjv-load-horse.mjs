/**
 * TARGET 馬データ検索 CSV → Neon（upsert）。
 * 成績フルセット・週次 Race Results・騎手の表は触らない。
 *
 *   node scripts/tfjv-load-horse.mjs
 *   node scripts/tfjv-load-horse.mjs --dry-run
 *   node scripts/tfjv-load-horse.mjs --env-file=C:/path/to/.env
 *
 * 既定: C:/TFJV/TXT/all_hose.csv
 * パスワードはログに出さない。
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import pg from "pg";
import { decodeTfjvText, parseHorseCsv } from "./lib/tfjv-horse-csv.mjs";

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

function flagValue(argv, name) {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : "";
}

const COLS = [
  "blood_id",
  "horse_name",
  "sex",
  "affiliation",
  "trainer",
  "sire",
  "dam",
  "damsire",
  "owner",
  "breeder",
  "coat",
  "birth_date",
  "prize",
  "earned_prize",
  "last_weight",
  "wins",
  "seconds",
  "thirds",
  "outs",
  "turf_wins",
  "turf_seconds",
  "turf_thirds",
  "turf_outs",
  "dirt_wins",
  "dirt_seconds",
  "dirt_thirds",
  "dirt_outs",
  "data_created_on",
  "status",
  "registered_on",
  "retired_on",
  "source_file",
];

const argv = process.argv.slice(2);
loadEnvFile(resolve(process.cwd(), ".env.local"), []);
const envFile = flagValue(argv, "env-file");
if (envFile) loadEnvFile(resolve(envFile), ["DATABASE_URL"]);
const dryRun = argv.includes("--dry-run");
const positional = argv.find((a) => !a.startsWith("--"));
const csvPath = positional
  ? resolve(positional)
  : existsSync("C:/TFJV/TXT/all_hose.csv")
    ? "C:/TFJV/TXT/all_hose.csv"
    : "/tfjv/all_hose.csv";

if (!existsSync(csvPath)) {
  console.error("CSV not found:", csvPath);
  process.exit(1);
}

const parsed = parseHorseCsv(decodeTfjvText(readFileSync(csvPath)));
const source = basename(csvPath);
const byId = new Map();
let dup = 0;
for (const row of parsed.rows) {
  if (byId.has(row.blood_id)) dup += 1;
  byId.set(row.blood_id, { ...row, source_file: source });
}
const rows = [...byId.values()];
const statuses = {};
const birthYears = {};
for (const row of rows) {
  statuses[row.status ?? "(empty)"] = (statuses[row.status ?? "(empty)"] ?? 0) + 1;
  const year = row.birth_date ? row.birth_date.slice(0, 4) : "(empty)";
  birthYears[year] = (birthYears[year] ?? 0) + 1;
}
const created = rows
  .map((row) => row.data_created_on)
  .filter(Boolean)
  .sort();

console.log({
  file: source,
  parsed: parsed.rows.length,
  skipped: parsed.skipped,
  skippedNonCsv: parsed.skippedNonCsv,
  unique: rows.length,
  dup,
  statuses,
  birthYears,
  createdMin: created[0] ?? null,
  createdMax: created.at(-1) ?? null,
});

if (dryRun) {
  console.log({ done: true, dryRun: true });
  process.exit(0);
}

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is missing");
  process.exit(1);
}

const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
try {
  await client.connect();
} catch (error) {
  console.error("Neon connection failed:", error.message);
  process.exit(1);
}

const ddl = readFileSync(resolve(process.cwd(), "scripts/sql/tfjv-horse-schema.sql"), "utf8");
try {
  await client.query(ddl);
} catch (error) {
  if (error.code !== "42501") throw error;
  const ready = await client.query("SELECT to_regclass('public.tfjv_horses') AS horses");
  if (!ready.rows[0].horses) {
    console.error("tfjv_horses is missing and this role cannot CREATE TABLE");
    process.exit(1);
  }
  console.log("schema already present; skip DDL");
}

const updates = COLS.filter((c) => c !== "blood_id")
  .map((c) => `${c} = EXCLUDED.${c}`)
  .join(",\n        ");

const batchSize = 200;
for (let i = 0; i < rows.length; i += batchSize) {
  const chunk = rows.slice(i, i + batchSize);
  const values = [];
  const params = [];
  let p = 1;
  for (const row of chunk) {
    values.push(`(${COLS.map(() => `$${p++}`).join(",")})`);
    for (const col of COLS) params.push(row[col] ?? null);
  }
  await client.query(
    `INSERT INTO tfjv_horses (${COLS.join(",")})
     VALUES ${values.join(",")}
     ON CONFLICT (blood_id) DO UPDATE SET
        ${updates},
        updated_at = now()`,
    params,
  );
}

const counts = await client.query(
  `SELECT COUNT(*)::int AS n,
          COUNT(*) FILTER (WHERE status = '在厩')::int AS in_stable,
          COUNT(DISTINCT horse_name)::int AS names,
          MIN(birth_date)::text AS birth_min,
          MAX(birth_date)::text AS birth_max,
          MAX(data_created_on)::text AS created_max
     FROM tfjv_horses`,
);
const linked = await client.query(
  `SELECT COUNT(DISTINCT e.blood_id)::int AS entry_horses,
          COUNT(DISTINCT e.blood_id) FILTER (WHERE h.blood_id IS NOT NULL)::int AS matched
     FROM tfjv_full_entries e
     LEFT JOIN tfjv_horses h ON h.blood_id = e.blood_id
    WHERE e.blood_id IS NOT NULL`,
);
await client.end();
console.log({
  done: true,
  horses: counts.rows[0].n,
  inStable: counts.rows[0].in_stable,
  names: counts.rows[0].names,
  birthMin: counts.rows[0].birth_min,
  birthMax: counts.rows[0].birth_max,
  createdMax: counts.rows[0].created_max,
  fullEntryHorses: linked.rows[0].entry_horses,
  matchedFullEntries: linked.rows[0].matched,
});
