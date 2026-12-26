/**
 * TARGET 騎手データ CSV → Neon（upsert）。
 * 成績フルセット・週次 Race Results の表は触らない。
 *
 *   node scripts/tfjv-load-jockey.mjs
 *   node scripts/tfjv-load-jockey.mjs --env-file=C:/path/to/.env
 *   node scripts/tfjv-load-jockey.mjs --dry-run
 *
 * 既定: C:/TFJV/TXT/jockey_data.csv
 * パスワードはログに出さない。
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import pg from "pg";
import { decodeTfjvText, parseJockeyCsv } from "./lib/tfjv-jockey-csv.mjs";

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
  "jockey_code",
  "rank_no",
  "name_short",
  "name_full",
  "reading",
  "name_en",
  "affiliation",
  "age",
  "birthday",
  "license_year",
  "career",
  "wins",
  "seconds",
  "thirds",
  "outs",
  "starts",
  "win_rate",
  "exacta_rate",
  "place_rate",
  "prev_wins",
  "prev_seconds",
  "prev_thirds",
  "prev_outs",
  "prev_starts",
  "prev_win_rate",
  "prev_exacta_rate",
  "prev_place_rate",
  "career_wins",
  "career_seconds",
  "career_thirds",
  "career_outs",
  "career_starts",
  "career_win_rate",
  "career_exacta_rate",
  "career_place_rate",
  "status",
  "checked",
  "win_yoy",
  "starts_yoy",
  "comment",
  "rank_flat",
  "rank_flat_prev",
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
  : existsSync("C:/TFJV/TXT/jockey_data.csv")
    ? "C:/TFJV/TXT/jockey_data.csv"
    : "/tfjv/jockey_data.csv";

if (!existsSync(csvPath)) {
  console.error("CSV not found:", csvPath);
  process.exit(1);
}

const parsed = parseJockeyCsv(decodeTfjvText(readFileSync(csvPath)));
const source = basename(csvPath);
const byCode = new Map();
let dup = 0;
for (const row of parsed.rows) {
  if (byCode.has(row.jockey_code)) dup += 1;
  byCode.set(row.jockey_code, { ...row, source_file: source });
}
const rows = [...byCode.values()];
const affiliations = {};
const statuses = {};
for (const row of rows) {
  affiliations[row.affiliation ?? "(empty)"] = (affiliations[row.affiliation ?? "(empty)"] ?? 0) + 1;
  statuses[row.status ?? "(empty)"] = (statuses[row.status ?? "(empty)"] ?? 0) + 1;
}
const noBirth = rows.filter((row) => !row.birthday).length;

console.log({
  file: source,
  parsed: parsed.rows.length,
  skipped: parsed.skipped,
  unique: rows.length,
  dup,
  noBirth,
  affiliations,
  statuses,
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

const ddl = readFileSync(resolve(process.cwd(), "scripts/sql/tfjv-jockey-schema.sql"), "utf8");
try {
  await client.query(ddl);
} catch (error) {
  if (error.code !== "42501") throw error;
  const ready = await client.query("SELECT to_regclass('public.tfjv_jockeys') AS jockeys");
  if (!ready.rows[0].jockeys) throw error;
  console.log("schema already present; skip DDL");
}

const updates = COLS.filter((c) => c !== "jockey_code")
  .map((c) => `${c} = EXCLUDED.${c}`)
  .join(",\n        ");
const values = [];
const params = [];
let p = 1;
for (const row of rows) {
  values.push(`(${COLS.map(() => `$${p++}`).join(",")})`);
  for (const col of COLS) params.push(row[col] ?? null);
}
if (rows.length) {
  await client.query(
    `INSERT INTO tfjv_jockeys (${COLS.join(",")})
     VALUES ${values.join(",")}
     ON CONFLICT (jockey_code) DO UPDATE SET
        ${updates},
        updated_at = now()`,
    params,
  );
}

const counts = await client.query(
  `SELECT COUNT(*)::int AS n,
          COUNT(*) FILTER (WHERE status = '現役')::int AS active,
          COUNT(DISTINCT name_short)::int AS names
   FROM tfjv_jockeys`,
);
const linked = await client.query(
  `SELECT COUNT(DISTINCT e.jockey)::int AS entry_names,
          COUNT(DISTINCT e.jockey) FILTER (WHERE j.jockey_code IS NOT NULL)::int AS matched
   FROM tfjv_full_entries e
   LEFT JOIN tfjv_jockeys j ON j.name_short = e.jockey`,
);
await client.end();
console.log({
  done: true,
  jockeys: counts.rows[0].n,
  active: counts.rows[0].active,
  names: counts.rows[0].names,
  entryNames: linked.rows[0].entry_names,
  matchedEntryNames: linked.rows[0].matched,
});
