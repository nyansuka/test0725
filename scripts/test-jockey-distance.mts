/**
 * 騎手×距離帯は短評だけ。スコアと枠点は変えない。
 *   npx tsx scripts/test-jockey-distance.mts
 */
import assert from "node:assert/strict";
import { readFileSync } from "fs";
import {
  distanceBand,
  jockeyDistancePhrase,
  resolveJockeyKey,
} from "../src/domain/scoring/jockeyDistance.mjs";
import { ruleBasedScorer } from "../src/domain/scoring/ruleBased.ts";
import type { Horse, Race } from "../src/domain/types.ts";

assert.equal(distanceBand(1400), "短");
assert.equal(distanceBand(1401), "マ");
assert.equal(distanceBand(1800), "マ");
assert.equal(distanceBand(1801), "中");
assert.equal(distanceBand(2200), "中");
assert.equal(distanceBand(2201), "長");
assert.equal(distanceBand(null), null);

const table = {
  minStarts: 80,
  priorStarts: 80,
  mentionPoints: 3,
  jockeys: {
    田辺裕信: {
      residual: 0,
      bands: { 中: { starts: 104, residual: -0.111 } },
    },
    原優介: { residual: 0, bands: {} },
    原田和真: {
      residual: 0,
      bands: { 短: { starts: 200, residual: 0.1 } },
    },
    ルメール: {
      residual: 0,
      bands: { 短: { starts: 400, residual: 0.08 } },
    },
    ルメート: { residual: 0, bands: {} },
    鮫島克駿: {
      residual: 0,
      bands: { マ: { starts: 500, residual: 0.05 } },
    },
    "Ｃ．デム": {
      residual: 0,
      bands: { 短: { starts: 100, residual: 0.06 } },
    },
    ヴェロン: { residual: 0, bands: {} },
    ヘルナン: { residual: 0, bands: {} },
    丹内祐次: { residual: 0, bands: {} },
    薄い: {
      residual: 0,
      bands: { 短: { starts: 79, residual: 0.2 } },
    },
    小さい差: {
      residual: 0,
      bands: { 短: { starts: 400, residual: 0.02 } },
    },
  },
};

assert.equal(
  jockeyDistancePhrase("田辺裕信", "芝2000m", table),
  "騎手の中距離は自分の基準より複勝が約6ポイント低い",
);
assert.equal(jockeyDistancePhrase("田辺裕信", 1200, table), null);
assert.equal(jockeyDistancePhrase("原", "ダート1200m", table), null);
assert.equal(jockeyDistancePhrase("▲井上", "芝1200m", table), null);
assert.equal(
  jockeyDistancePhrase("ルメー", "芝1200m", table),
  "騎手の短距離は自分の基準より複勝が約7ポイント高い",
);
assert.equal(jockeyDistancePhrase("ルメール", "芝1200m", table)?.includes("短距離"), true);
assert.equal(
  jockeyDistancePhrase("鮫島駿", "芝1600m", table),
  "騎手のマイルは自分の基準より複勝が約4ポイント高い",
);
assert.equal(jockeyDistancePhrase("Ｃデムーロ", "ダート1200m", table)?.startsWith("騎手の短距離"), true);
assert.equal(resolveJockeyKey("Ｍヴェロン", Object.keys(table.jockeys)), "ヴェロン");
assert.equal(resolveJockeyKey("Ｒヘル", Object.keys(table.jockeys)), "ヘルナン");
assert.equal(resolveJockeyKey("☆丹内", Object.keys(table.jockeys)), "丹内祐次");
assert.equal(jockeyDistancePhrase("薄い", "芝1200m", table), null);
assert.equal(jockeyDistancePhrase("小さい差", "芝1200m", table), null);
assert.equal(jockeyDistancePhrase("—", "芝1600m", table), null);

const keys = Object.keys(
  JSON.parse(readFileSync(new URL("../src/data/jockeyDistance.json", import.meta.url), "utf8")).jockeys,
);
for (const ambiguous of ["原", "石川", "吉村", "加藤", "井上", "松本"]) {
  assert.equal(resolveJockeyKey(ambiguous, keys), null, ambiguous);
}
assert.equal(resolveJockeyKey("丹内", keys), "丹内祐次");
assert.equal(resolveJockeyKey("ルメー", keys), "ルメール");
assert.equal(resolveJockeyKey("Ｃデムーロ", keys), "Ｃ．デム");
assert.equal(resolveJockeyKey("角田和", keys), "角田大和");

function horse(jockey: string): Horse {
  return {
    number: 1,
    bracket: 1,
    name: "テスト馬",
    jockey,
    oddsWin: 12,
    comment: "",
    factors: {
      courseFit: 60,
      paceFit: 60,
      conditionFit: 60,
      formSignal: 60,
      valueGap: 50,
      gateJockey: 50,
    },
  };
}

const race: Race = {
  id: "jockey-distance",
  authority: "JRA",
  raceDate: "2026-11-29",
  venue: "東京",
  raceNumber: 1,
  title: "テスト",
  distance: "芝2000m",
  track: "芝",
  startTime: "10:00",
  weather: "晴",
  condition: "良",
  horses: [horse("田辺裕信"), { ...horse("—"), number: 2, oddsWin: 3.2 }],
  oddsBoard: [],
};

const withNote = ruleBasedScorer.score(race.horses[0], race);
const plain = ruleBasedScorer.score({ ...race.horses[0], jockey: "—" }, race);
assert.equal(withNote.placePotential, plain.placePotential);
assert.equal(withNote.winPotential, plain.winPotential);
assert.equal(withNote.factors.gateJockey, plain.factors.gateJockey);
assert.match(withNote.rationale, /騎手の中距離は自分の基準より複勝が約\d+ポイント低い。$/);
assert.doesNotMatch(plain.rationale, /騎手の/);

console.log("OK jockey-distance");
