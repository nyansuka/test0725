/**
 * 成績フルセットと本日集計ラップの列解釈。
 *   node scripts/test-tfjv-full.mjs
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  bloodKeys,
  decodeTfjvText,
  paceFrontSecFromLaps,
  parseCsvLine,
  parseFullResultRow,
  parseLapRow,
  passFromCorners,
  styleRunFromFull,
  trackFromCodes,
} from "./lib/tfjv-full-csv.mjs";
import { loadTfjvStyleIndex, mergeStyleRuns } from "./lib/tfjv-style.mjs";

assert.deepEqual(passFromCorners(0, 0, 10, 10), {
  passFirst: 10,
  passLast: 10,
  passParts: [10, 10],
});
assert.deepEqual(passFromCorners(5, 5, 7, 6).passParts, [5, 5, 7, 6]);
assert.equal(passFromCorners(null, null, null, null).passParts, null);

assert.equal(trackFromCodes("芝", "0", "未勝利"), "芝");
assert.equal(trackFromCodes("芝", "8", "赤松賞"), "芝");
assert.equal(trackFromCodes("ダ", "1", "未勝利"), "ダート");
assert.equal(trackFromCodes("芝", "2", "東京ハイJG2"), "障害");
assert.equal(trackFromCodes("ダ", "3", "障害未勝利"), "障害");

assert.equal(paceFrontSecFromLaps(1200, [12.0, 10.6, 11.2, 12.2, 12.9, 13.8]), 33.8);
assert.equal(paceFrontSecFromLaps(1600, [12.5, 11.0, 11.8, 12.0, 12.1, 11.9, 12.2, 12.4]), 35.3);
assert.equal(paceFrontSecFromLaps(3000, []), null);
assert.equal(paceFrontSecFromLaps(1700, [6.5, 11.0, 11.2, 11.5, 12.0, 12.1, 12.2, 12.4, 12.6]), 34.5);

const cols = Array(52).fill("");
cols[0] = "26";
cols[1] = "10";
cols[2] = "10";
cols[3] = "4";
cols[4] = "東京";
cols[5] = "4";
cols[6] = "09";
cols[7] = "アルゼンチン共和国杯";
cols[8] = "5";
cols[9] = "芝";
cols[10] = "0";
cols[11] = "2400";
cols[12] = "良";
cols[13] = "リュクスパトロール  ";
cols[14] = "牡";
cols[15] = "3";
cols[16] = "横山武史";
cols[17] = "55.0";
cols[18] = "14";
cols[19] = "07";
cols[20] = "4";
cols[21] = "4";
cols[22] = "0";
cols[23] = "0.3";
cols[24] = "6";
cols[25] = "144.9";
cols[26] = "2249";
cols[28] = "5";
cols[29] = "5";
cols[30] = "7";
cols[31] = "6";
cols[32] = "35.5";
cols[33] = "430";
cols[34] = "木村哲也";
cols[35] = "美";
cols[36] = "150";
cols[37] = "23105259";
cols[40] = "0526440907";
cols[43] = "ビーチパトロール";
cols[44] = "レイトブルーマー";
cols[45] = "ジャングルポケット";
cols[47] = "230401";
cols[51] = "52.7";

const row = parseFullResultRow(cols);
assert.equal(row.raceKey, "2026-10-10|東京|9");
assert.equal(row.race.track, "芝");
assert.equal(row.race.distance_m, 2400);
assert.equal(row.entry.horse_name, "リュクスパトロール");
assert.equal(row.entry.blood_id, "23105259");
assert.equal(row.entry.corner_1, 5);
assert.equal(row.entry.corner_4, 6);
assert.equal(row.entry.sire, "ビーチパトロール");
assert.equal(row.entry.damsire, "ジャングルポケット");
assert.equal(row.entry.birth_date, "2023-04-01");
assert.equal(row.entry.pci, 52.7);
assert.equal(row.race.jv_race_id, "05264409");
assert.deepEqual(styleRunFromFull(row, 35.3), {
  date: "2026-10-10",
  track: "芝",
  venue: "東京",
  distanceM: 2400,
  passFirst: 5,
  passLast: 6,
  passParts: [5, 5, 7, 6],
  fieldSize: 14,
  paceFrontSec: 35.3,
  rank: 4,
});
assert.equal(styleRunFromFull({ ...row, race: { ...row.race, track: "障害" } }, 35.3), null);
assert.deepEqual(bloodKeys("23105259"), ["23105259", "2023105259"]);
assert.equal(parseFullResultRow(["日付", "開催"]), null);

const lapCols = Array(174).fill("");
lapCols[0] = "2026010406010101";
lapCols[4] = "1";
lapCols[5] = "0";
lapCols[6] = "1200";
lapCols[152] = "12.0";
lapCols[153] = "10.6";
lapCols[154] = "11.2";
lapCols[155] = "12.2";
lapCols[156] = "12.9";
lapCols[157] = "13.8";
const lap = parseLapRow(lapCols);
assert.equal(lap.raceKey, "2026-01-04|中山|1");
assert.equal(lap.lap.venue, "中山");
assert.equal(lap.lap.pace_front_sec, 33.8);
assert.equal(parseLapRow(["2026010406010101", "1005"]), null);

const merged = mergeStyleRuns(
  [
    {
      date: "2026-10-10",
      track: "芝",
      passFirst: 1,
      passLast: 2,
      passParts: [1, 2],
      paceFrontSec: 34.8,
      fieldSize: 16,
    },
    { date: "2026-09-01", track: "芝", passFirst: 3, passLast: 4, paceFrontSec: 36.1 },
  ],
  [
    {
      date: "2026-10-10",
      track: "芝",
      venue: "東京",
      passFirst: 5,
      passLast: 6,
      passParts: [5, 5, 7, 6],
      paceFrontSec: null,
      fieldSize: 14,
      rank: 4,
    },
  ],
);
assert.equal(merged.find((run) => run.date === "2026-10-10").passFirst, 5);
assert.deepEqual(merged.find((run) => run.date === "2026-10-10").passParts, [5, 5, 7, 6]);
assert.equal(merged.find((run) => run.date === "2026-10-10").paceFrontSec, 34.8);
assert.equal(merged.find((run) => run.date === "2026-09-01").passFirst, 3);

if (existsSync("C:/TFJV/TXT/seiseki-full-ALL25-26.csv")) {
  const index = loadTfjvStyleIndex();
  const runs = index.runsFor("2023105259");
  const hit = runs.find((run) => run.date === "2026-10-10" && run.venue === "東京" && run.distanceM === 2400);
  assert.ok(hit, "リュクスパトロールのフルセット通過");
  assert.deepEqual(hit.passParts, [5, 5, 7, 6]);
  assert.equal(index.lapCount >= 24, true);
  const text = decodeTfjvText(readFileSync("C:/TFJV/TXT/seiseki-full-ALL25-26.csv"));
  let paced = null;
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith("26,") || !line.includes(",中山,")) continue;
    const sample = parseFullResultRow(parseCsvLine(line));
    if (!sample || sample.race.race_date !== "2026-01-04" || sample.race.race_no !== 1) continue;
    const past = index.runsFor(bloodKeys(sample.entry.blood_id)[1]);
    paced = past.find((run) => run.date === "2026-01-04" && run.venue === "中山");
    if (paced) break;
  }
  assert.ok(paced, "2026-01-04 中山1Rの通過");
  assert.equal(paced.paceFrontSec, 33.8);
  console.log("index", { horses: index.horseCount, runs: index.runCount, laps: index.lapCount });
}

assert.equal(parseCsvLine('a,"b,c",d').length, 3);
console.log("OK tfjv-full");
