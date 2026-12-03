/**
 * 成績フルセットから騎手×距離帯の複勝残差を作る。
 *   node scripts/build-jockey-distance.mjs
 *   node scripts/build-jockey-distance.mjs C:/TFJV/TXT/seiseki-full-ALL25-26.csv
 *
 * 人気ごとの複勝率を引いた残差と、騎手自身の全鞍残差との差。
 * 80鞍未満の距離帯は出さない。スコアには足さず、短評用。
 */
import { readFileSync, writeFileSync, existsSync } from "fs";
import { resolve } from "path";
import { decodeTfjvText, parseCsvLine, parseFullResultRow } from "./lib/tfjv-full-csv.mjs";
import {
  JOCKEY_DISTANCE_MIN_STARTS,
  JOCKEY_DISTANCE_MENTION_POINTS,
  JOCKEY_DISTANCE_PRIOR,
  distanceBand,
} from "../src/domain/scoring/jockeyDistance.mjs";

const csvPath = resolve(
  process.argv[2] ||
    (existsSync("C:/TFJV/TXT/seiseki-full-ALL25-26.csv")
      ? "C:/TFJV/TXT/seiseki-full-ALL25-26.csv"
      : "/tfjv/seiseki-full-ALL25-26.csv"),
);
const outPath = resolve(process.cwd(), "src/data/jockeyDistance.json");

if (!existsSync(csvPath)) {
  console.error(`missing ${csvPath}`);
  process.exit(1);
}

const text = decodeTfjvText(readFileSync(csvPath));
const popPlace = new Map();
const rides = [];
let minD = "9999";
let maxD = "0000";

for (const line of text.split(/\r?\n/)) {
  if (!line.trim()) continue;
  const parsed = parseFullResultRow(parseCsvLine(line));
  if (!parsed) continue;
  const entry = parsed.entry;
  const race = parsed.race;
  if (race.track === "障害" || entry.finish_rank == null || !entry.jockey) continue;
  const band = distanceBand(race.distance_m);
  if (!band) continue;
  if (race.race_date < minD) minD = race.race_date;
  if (race.race_date > maxD) maxD = race.race_date;
  const place = entry.finish_rank <= 3 ? 1 : 0;
  const pop = entry.popularity;
  if (pop != null && pop >= 1 && pop <= 18) {
    const cur = popPlace.get(pop) ?? [0, 0];
    cur[0] += place;
    cur[1] += 1;
    popPlace.set(pop, cur);
  }
  rides.push({ jockey: entry.jockey, band, pop, place });
}

const expected = new Map([...popPlace].map(([pop, [places, n]]) => [pop, places / n]));

function blank() {
  return { starts: 0, resSum: 0, resN: 0 };
}

const byJockey = new Map();
const byBand = new Map();
for (const ride of rides) {
  const exp = ride.pop != null ? expected.get(ride.pop) : undefined;
  const add = (rec) => {
    rec.starts += 1;
    if (exp != null) {
      rec.resSum += ride.place - exp;
      rec.resN += 1;
    }
  };
  let whole = byJockey.get(ride.jockey);
  if (!whole) {
    whole = blank();
    byJockey.set(ride.jockey, whole);
  }
  add(whole);
  const key = `${ride.jockey}|${ride.band}`;
  let cell = byBand.get(key);
  if (!cell) {
    cell = blank();
    byBand.set(key, cell);
  }
  add(cell);
}

function residualOf(rec) {
  if (!rec || rec.resN === 0) return null;
  return Math.round((rec.resSum / rec.resN) * 100000) / 100000;
}

const bandOrder = ["短", "マ", "中", "長"];
const jockeys = {};
for (const name of [...byJockey.keys()].sort((a, b) => a.localeCompare(b, "ja"))) {
  const whole = byJockey.get(name);
  const bands = {};
  for (const band of bandOrder) {
    const cell = byBand.get(`${name}|${band}`);
    if (!cell || cell.starts < JOCKEY_DISTANCE_MIN_STARTS) continue;
    const residual = residualOf(cell);
    if (residual == null) continue;
    bands[band] = { starts: cell.starts, residual };
  }
  jockeys[name] = {
    starts: whole.starts,
    residual: residualOf(whole),
    bands,
  };
}

const table = {
  builtFrom: csvPath.replace(/\\/g, "/").split("/").pop(),
  from: minD,
  to: maxD,
  rides: rides.length,
  priorStarts: JOCKEY_DISTANCE_PRIOR,
  minStarts: JOCKEY_DISTANCE_MIN_STARTS,
  mentionPoints: JOCKEY_DISTANCE_MENTION_POINTS,
  jockeys,
};

writeFileSync(outPath, `${JSON.stringify(table, null, 2)}\n`);
const withBand = Object.values(jockeys).filter((row) => Object.keys(row.bands).length > 0).length;
console.log(
  `jockeyDistance ${outPath} jockeys=${Object.keys(jockeys).length} withBand=${withBand} rides=${rides.length} ${minD}..${maxD}`,
);
