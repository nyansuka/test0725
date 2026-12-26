/**
 * TARGET 馬データ検索CSV（タイトル付き・31列）。
 * 末尾に馬名リストが続く場合は、血統登録番号のある行だけ取る。
 */
import { toInt } from "./tfjv-csv.mjs";
import { decodeTfjvText, parseCsvLine } from "./tfjv-full-csv.mjs";

export { decodeTfjvText, parseCsvLine };

export const HORSE_HEADERS = [
  "馬名",
  "血統登録番号",
  "性別",
  "所属",
  "調教師名",
  "種牡馬名",
  "母名",
  "母の父名",
  "馬主名",
  "生産者名",
  "毛色",
  "生年月日",
  "本賞金",
  "収得賞金",
  "前走馬体重",
  "全成績1着数",
  "全成績2着数",
  "全成績3着数",
  "全成績着外数",
  "芝成績1着数",
  "芝成績2着数",
  "芝成績3着数",
  "芝成績着外数",
  "ダート成績1着数",
  "ダート成績2着数",
  "ダート成績3着数",
  "ダート成績着外数",
  "データ作成日",
  "抹消",
  "登録日",
  "抹消日",
];

function yymmdd(raw) {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (digits.length !== 6 || digits === "000000") return null;
  const y = 2000 + Number(digits.slice(0, 2));
  const m = Number(digits.slice(2, 4));
  const d = Number(digits.slice(4, 6));
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== iso) return null;
  return iso;
}

function bloodId(raw) {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (digits.length !== 8) return null;
  return digits;
}

export function parseHorseRow(headers, cols) {
  if (!headers?.length || !cols) return null;
  const get = (label) => {
    const i = headers.indexOf(label);
    return i >= 0 ? String(cols[i] ?? "").trim() : "";
  };
  const blood = bloodId(get("血統登録番号"));
  const name = get("馬名");
  if (!blood || !name) return null;
  return {
    blood_id: blood,
    horse_name: name,
    sex: get("性別") || null,
    affiliation: get("所属") || null,
    trainer: get("調教師名") || null,
    sire: get("種牡馬名") || null,
    dam: get("母名") || null,
    damsire: get("母の父名") || null,
    owner: get("馬主名") || null,
    breeder: get("生産者名") || null,
    coat: get("毛色") || null,
    birth_date: yymmdd(get("生年月日")),
    prize: toInt(get("本賞金")),
    earned_prize: toInt(get("収得賞金")),
    last_weight: toInt(get("前走馬体重")),
    wins: toInt(get("全成績1着数")),
    seconds: toInt(get("全成績2着数")),
    thirds: toInt(get("全成績3着数")),
    outs: toInt(get("全成績着外数")),
    turf_wins: toInt(get("芝成績1着数")),
    turf_seconds: toInt(get("芝成績2着数")),
    turf_thirds: toInt(get("芝成績3着数")),
    turf_outs: toInt(get("芝成績着外数")),
    dirt_wins: toInt(get("ダート成績1着数")),
    dirt_seconds: toInt(get("ダート成績2着数")),
    dirt_thirds: toInt(get("ダート成績3着数")),
    dirt_outs: toInt(get("ダート成績着外数")),
    data_created_on: yymmdd(get("データ作成日")),
    status: get("抹消") || null,
    registered_on: yymmdd(get("登録日")),
    retired_on: yymmdd(get("抹消日")),
  };
}

export function parseHorseCsv(text) {
  const lines = String(text)
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((line) => line.trim());
  if (!lines.length) {
    return { headers: [], rows: [], skipped: 0, skippedNonCsv: 0 };
  }
  const first = parseCsvLine(lines[0]);
  const headers =
    first.includes("馬名") && first.includes("血統登録番号") ? first : HORSE_HEADERS;
  const start = first.includes("馬名") && first.includes("血統登録番号") ? 1 : 0;
  const rows = [];
  let skipped = 0;
  let skippedNonCsv = 0;
  for (const line of lines.slice(start)) {
    const cols = parseCsvLine(line);
    if (cols[0] === "馬名" && cols.includes("血統登録番号")) continue;
    const row = parseHorseRow(headers, cols);
    if (row) {
      rows.push(row);
      continue;
    }
    if (cols.length >= 20) skipped += 1;
    else skippedNonCsv += 1;
  }
  return { headers, rows, skipped, skippedNonCsv };
}
