/**
 * TARGET 騎手データ CSV（見出し付き、または同じ45列の見出しなし）。
 * 成績フルセットとは別ファイル。コードは JRA-VAN の騎手コード。
 */
import { toInt, toNum } from "./tfjv-csv.mjs";
import { decodeTfjvText, parseCsvLine } from "./tfjv-full-csv.mjs";

export { decodeTfjvText, parseCsvLine };

const FIELDS = {
  順位: "rank_no",
  "名前(ターゲット内表記)": "name_short",
  "フルネーム(JRA-VANデータ内表記)": "name_full",
  "読み(半角仮名/欧字)": "reading",
  欧字表記名: "name_en",
  所属: "affiliation",
  年齢: "age",
  誕生日: "birthday",
  免許取得年: "license_year",
  キャリア: "career",
  "1着数": "wins",
  "2着数": "seconds",
  "3着数": "thirds",
  着外数: "outs",
  総数: "starts",
  勝率: "win_rate",
  連対率: "exacta_rate",
  複勝率: "place_rate",
  前年1着: "prev_wins",
  前年2着: "prev_seconds",
  前年3着: "prev_thirds",
  前年着外: "prev_outs",
  前年総数: "prev_starts",
  前年勝率: "prev_win_rate",
  前年連対率: "prev_exacta_rate",
  前年複勝率: "prev_place_rate",
  生涯1着: "career_wins",
  生涯2着: "career_seconds",
  生涯3着: "career_thirds",
  生涯着外: "career_outs",
  生涯総数: "career_starts",
  生涯勝率: "career_win_rate",
  生涯連対率: "career_exacta_rate",
  生涯複勝率: "career_place_rate",
  コード: "jockey_code",
  "現役・抹消": "status",
  チェック: "checked",
  勝数前年比: "win_yoy",
  総レース数前年比: "starts_yoy",
  コメント: "comment",
  "本年順位(平地)": "rank_flat",
  "前年順位(平地)": "rank_flat_prev",
};

const DEFAULT_HEADERS = [
  "順位",
  "名前(ターゲット内表記)",
  "フルネーム(JRA-VANデータ内表記)",
  "読み(半角仮名/欧字)",
  "欧字表記名",
  "所属",
  "年齢",
  "誕生日",
  "免許取得年",
  "キャリア",
  "本年着度数",
  "1着数",
  "2着数",
  "3着数",
  "着外数",
  "総数",
  "勝率",
  "連対率",
  "複勝率",
  "前年着度数",
  "前年1着",
  "前年2着",
  "前年3着",
  "前年着外",
  "前年総数",
  "前年勝率",
  "前年連対率",
  "前年複勝率",
  "生涯着度数",
  "生涯1着",
  "生涯2着",
  "生涯3着",
  "生涯着外",
  "生涯総数",
  "生涯勝率",
  "生涯連対率",
  "生涯複勝率",
  "コード",
  "現役・抹消",
  "チェック",
  "勝数前年比",
  "総レース数前年比",
  "コメント",
  "本年順位(平地)",
  "前年順位(平地)",
];

function looksLikeHeaderlessJockey(cols) {
  return (
    /^\d+$/.test(String(cols[0] ?? "").trim()) &&
    cols.length >= 38 &&
    /^\d{4,5}$/.test(String(cols[37] ?? "").replace(/\D/g, ""))
  );
}

const INTS = new Set([
  "rank_no",
  "age",
  "license_year",
  "career",
  "wins",
  "seconds",
  "thirds",
  "outs",
  "starts",
  "prev_wins",
  "prev_seconds",
  "prev_thirds",
  "prev_outs",
  "prev_starts",
  "career_wins",
  "career_seconds",
  "career_thirds",
  "career_outs",
  "career_starts",
  "checked",
  "rank_flat",
  "rank_flat_prev",
]);

const RATES = new Set([
  "win_rate",
  "exacta_rate",
  "place_rate",
  "prev_win_rate",
  "prev_exacta_rate",
  "prev_place_rate",
  "career_win_rate",
  "career_exacta_rate",
  "career_place_rate",
  "win_yoy",
  "starts_yoy",
]);

/** "1979. 5.20" / "1990. 3. 1" → ISO日付 */
export function parseJockeyBirthday(raw) {
  const m = String(raw ?? "")
    .trim()
    .match(/^(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})$/);
  if (!m) return null;
  const iso = `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== iso) return null;
  return iso;
}

export function parseJockeyRow(headers, cols) {
  if (!headers?.length || !cols) return null;
  const get = (label) => {
    const i = headers.indexOf(label);
    return i >= 0 ? String(cols[i] ?? "").trim() : "";
  };
  const code = get("コード").replace(/\D/g, "");
  const nameShort = get("名前(ターゲット内表記)");
  if (!code || !nameShort) return null;

  const row = { jockey_code: code };
  for (const [label, field] of Object.entries(FIELDS)) {
    if (field === "jockey_code") continue;
    const raw = get(label);
    if (field === "birthday") row[field] = parseJockeyBirthday(raw);
    else if (INTS.has(field)) row[field] = toInt(raw);
    else if (RATES.has(field)) row[field] = toNum(raw);
    else row[field] = raw || null;
  }
  row.name_short = nameShort;
  return row;
}

export function parseJockeyCsv(text) {
  const lines = String(text)
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((line) => line.trim());
  if (!lines.length) return { headers: [], rows: [], skipped: 0 };
  let headers = parseCsvLine(lines[0]);
  let start = 1;
  if (!headers.includes("コード") || !headers.includes("名前(ターゲット内表記)")) {
    if (!looksLikeHeaderlessJockey(headers)) {
      return { headers, rows: [], skipped: lines.length };
    }
    headers = DEFAULT_HEADERS;
    start = 0;
  }
  const rows = [];
  let skipped = 0;
  for (const line of lines.slice(start)) {
    const row = parseJockeyRow(headers, parseCsvLine(line));
    if (!row) skipped += 1;
    else rows.push(row);
  }
  return { headers, rows, skipped };
}
