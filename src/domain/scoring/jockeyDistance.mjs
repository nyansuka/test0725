/**
 * 騎手×距離帯の複勝残差。短評だけに使い、placePotential / winPotential / 枠点には足さない。
 * 残差は単勝人気ごとの複勝率を引いたあと、その騎手の全鞍との差。
 * 縮小は n/(n+80)。80鞍未満、縮小後の四捨五入が3ポイント未満は書かない。
 */
import { parseDistanceMeters } from "../courseNotes.mjs";
import { JOCKEY_NAME_ALIASES } from "./jockeyNameAliases.mjs";

export const JOCKEY_DISTANCE_PRIOR = 80;
export const JOCKEY_DISTANCE_MIN_STARTS = 80;
export const JOCKEY_DISTANCE_MENTION_POINTS = 3;

const BAND_LABEL = {
  短: "短距離",
  マ: "マイル",
  中: "中距離",
  長: "長距離",
};

const MARKS = /[☆▲△◇★※]/g;

export function normalizeJockeyName(name) {
  return String(name ?? "")
    .replace(MARKS, "")
    .replace(/[\s\u3000．.・]/g, "")
    .normalize("NFKC")
    .trim();
}

/** 短≤1400 / マイル≤1800 / 中≤2200 / それ以上は長 */
export function distanceBand(meters) {
  if (meters == null || !Number.isFinite(Number(meters))) return null;
  const n = Number(meters);
  if (n <= 1400) return "短";
  if (n <= 1800) return "マ";
  if (n <= 2200) return "中";
  return "長";
}

function unique(list) {
  if (list.length === 1) return list[0];
  return null;
}

function prefixHits(norm, keys) {
  return keys.filter((key) => {
    const kn = normalizeJockeyName(key);
    return kn === norm || kn.startsWith(norm) || norm.startsWith(kn);
  });
}

/**
 * 成績側の騎手名へ寄せる。先頭一致が複数なら null（原・石川・吉村・加藤など）。
 * @param {string | null | undefined} displayName
 * @param {Iterable<string>} keys
 */
export function resolveJockeyKey(displayName, keys) {
  const keyList = [...keys];
  const norm = normalizeJockeyName(displayName);
  if (!norm || norm === "—" || norm === "-") return null;

  const alias = JOCKEY_NAME_ALIASES[norm];
  if (alias) {
    return keyList.find((key) => key === alias || normalizeJockeyName(key) === normalizeJockeyName(alias)) ?? null;
  }

  const exact = keyList.filter((key) => normalizeJockeyName(key) === norm);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;

  const pref = unique(prefixHits(norm, keyList));
  if (pref) return pref;
  if (prefixHits(norm, keyList).length > 1) return null;

  const stripped = norm.replace(/^[A-Za-z]/, "");
  if (stripped.length >= 2 && stripped !== norm) {
    return unique(prefixHits(stripped, keyList));
  }
  return null;
}

/**
 * @param {string | null | undefined} jockey
 * @param {string | number | null | undefined} distance
 * @param {{ minStarts?: number, priorStarts?: number, mentionPoints?: number, jockeys: Record<string, { residual: number | null, bands?: Record<string, { starts: number, residual: number | null }> }> }} table
 */
export function jockeyDistancePhrase(jockey, distance, table) {
  const meters = typeof distance === "number" ? distance : parseDistanceMeters(distance);
  const band = distanceBand(meters);
  if (!band || !table?.jockeys) return null;

  const key = resolveJockeyKey(jockey, Object.keys(table.jockeys));
  const row = key ? table.jockeys[key] : null;
  const cell = row?.bands?.[band];
  const minStarts = table.minStarts ?? JOCKEY_DISTANCE_MIN_STARTS;
  const prior = table.priorStarts ?? JOCKEY_DISTANCE_PRIOR;
  const mention = table.mentionPoints ?? JOCKEY_DISTANCE_MENTION_POINTS;
  if (!cell || cell.starts < minStarts || cell.residual == null || row.residual == null) return null;

  const shrunk = (cell.residual - row.residual) * (cell.starts / (cell.starts + prior));
  const points = Math.round(Math.abs(shrunk) * 100);
  if (points < mention) return null;

  const dir = shrunk > 0 ? "高い" : "低い";
  return `騎手の${BAND_LABEL[band]}は自分の基準より複勝が約${points}ポイント${dir}`;
}
