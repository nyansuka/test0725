/**
 * 成績フルセットの通過順と、本日集計ラップの前3Fを StyleRun にする。
 * 脚質は passParts、paceFrontSec はこの前半ラップ。
 */
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import {
  bloodKeys,
  decodeTfjvText,
  parseCsvLine,
  parseFullResultRow,
  parseLapRow,
  styleRunFromFull,
} from "./tfjv-full-csv.mjs";

export function defaultTfjvTxt() {
  if (process.env.TFJV_TXT) return process.env.TFJV_TXT;
  if (existsSync("C:/TFJV/TXT")) return "C:/TFJV/TXT";
  if (existsSync("/tfjv")) return "/tfjv";
  return "C:/TFJV/TXT";
}

function listCsv(dir, pattern) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => pattern.test(name))
    .map((name) => path.join(dir, name))
    .sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs);
}

export function discoverTfjvFiles(txtDir = defaultTfjvTxt()) {
  return {
    full: listCsv(txtDir, /^seiseki-full.*\.csv$/i),
    laps: listCsv(path.join(txtDir, "lap"), /\.csv$/i),
  };
}

function readRows(file) {
  const text = decodeTfjvText(readFileSync(file));
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    rows.push(parseCsvLine(line));
  }
  return rows;
}

/**
 * 新しいファイルが同じ馬・同じ日を上書きする。
 * @returns {{ runsFor: (horseId: string) => object[], horseCount: number, runCount: number, lapCount: number }}
 */
export function loadTfjvStyleIndex(files = discoverTfjvFiles()) {
  /** @type {Map<string, number|null>} */
  const paceByRace = new Map();
  let lapCount = 0;
  for (const file of files.laps ?? []) {
    for (const cols of readRows(file)) {
      const parsed = parseLapRow(cols);
      if (!parsed) continue;
      lapCount += 1;
      paceByRace.set(parsed.raceKey, parsed.lap.pace_front_sec);
    }
  }

  /** @type {Map<string, Map<string, object>>} */
  const byBlood = new Map();
  let runCount = 0;
  for (const file of files.full ?? []) {
    for (const cols of readRows(file)) {
      const row = parseFullResultRow(cols);
      if (!row?.entry.blood_id) continue;
      const run = styleRunFromFull(row, paceByRace.get(row.raceKey) ?? null);
      if (!run) continue;
      let dates = byBlood.get(row.entry.blood_id);
      if (!dates) {
        dates = new Map();
        byBlood.set(row.entry.blood_id, dates);
      }
      const prev = dates.get(run.date);
      if (!prev) runCount += 1;
      dates.set(run.date, run);
    }
  }

  /** @type {Map<string, object[]>} */
  const byKey = new Map();
  for (const [blood, dates] of byBlood) {
    const runs = [...dates.values()];
    for (const key of bloodKeys(blood)) byKey.set(key, runs);
  }

  return {
    horseCount: byBlood.size,
    runCount,
    lapCount,
    runsFor(horseId) {
      const runs = byKey.get(String(horseId ?? "").trim());
      return runs ? runs.map((run) => ({ ...run, passParts: run.passParts ? [...run.passParts] : null })) : [];
    },
  };
}

/**
 * 同じ日はフルセットの通過を優先する。
 * ラップがまだ無い日は、キャッシュ側の paceFrontSec を残す。
 */
export function mergeStyleRuns(base, extra) {
  const byDate = new Map();
  for (const run of base ?? []) {
    if (run?.date) byDate.set(run.date, { ...run });
  }
  for (const run of extra ?? []) {
    if (!run?.date) continue;
    const prev = byDate.get(run.date);
    if (!prev) {
      byDate.set(run.date, { ...run });
      continue;
    }
    byDate.set(run.date, {
      ...prev,
      track: run.track || prev.track,
      venue: run.venue || prev.venue,
      distanceM: run.distanceM ?? prev.distanceM,
      fieldSize: run.fieldSize ?? prev.fieldSize,
      rank: run.rank ?? prev.rank,
      passFirst: run.passFirst ?? prev.passFirst,
      passLast: run.passLast ?? prev.passLast,
      passParts: run.passParts ?? prev.passParts,
      paceFrontSec: run.paceFrontSec ?? prev.paceFrontSec ?? null,
    });
  }
  return [...byDate.values()];
}
