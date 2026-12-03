/**
 * TARGET 成績フルセット（見出しなし）と本日集計CSV。
 * 列順は TARGET frontier JV の固定仕様。
 * 週次 Race Results（見出し付き）は読まない。
 */
import { parseCsvLine, toInt, toNum } from "./tfjv-csv.mjs";

export { parseCsvLine };

/** JRA-VAN 場所コード（本日集計のレースID） */
export const VENUE_BY_CODE = {
  "01": "札幌",
  "02": "函館",
  "03": "福島",
  "04": "新潟",
  "05": "東京",
  "06": "中山",
  "07": "中京",
  "08": "京都",
  "09": "阪神",
  "10": "小倉",
};

export function decodeTfjvText(buf) {
  const bytes = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  const sj = new TextDecoder("shift_jis").decode(bytes);
  const utf = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  const score = (text) => (text.match(/[ぁ-んァ-ン一-龯]/g) ?? []).length;
  const text = score(utf) > score(sj) ? utf : sj;
  return text.replace(/^\uFEFF/, "");
}

export function fullRaceKey(date, venue, raceNo) {
  return `${date}|${venue}|${raceNo}`;
}

function isoFromParts(year2, month, day) {
  const y = Number(year2);
  const m = Number(month);
  const d = Number(day);
  if (!Number.isInteger(y) || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const iso = `${2000 + y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== iso) return null;
  return iso;
}

function isoFromYyyymmdd(raw) {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (digits.length !== 8) return null;
  return isoFromParts(digits.slice(2, 4), digits.slice(4, 6), digits.slice(6, 8));
}

/** トラックコード 2/3 は障害。0 は芝、1 はダート、8 は芝の別コース。 */
export function trackFromCodes(surface, trackCode, raceName) {
  const code = String(trackCode ?? "").trim();
  if (code === "2" || code === "3" || /障害/.test(String(raceName ?? ""))) return "障害";
  if (String(surface ?? "").trim() === "ダ") return "ダート";
  if (String(surface ?? "").trim() === "芝") return "芝";
  return null;
}

/** 0 は「その角が無い」。通過として残すのは 1 以上だけ。 */
export function passFromCorners(c1, c2, c3, c4) {
  const parts = [c1, c2, c3, c4].filter((pos) => pos != null && pos >= 1);
  if (!parts.length) return { passFirst: null, passLast: null, passParts: null };
  return { passFirst: parts[0], passLast: parts[parts.length - 1], passParts: parts };
}

function cornerOrNull(raw) {
  const n = toInt(raw);
  if (n == null || n < 1) return null;
  return n;
}

function bloodId(raw) {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (!digits) return null;
  return digits.padStart(8, "0").slice(-8);
}

function birthDate(raw) {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (digits.length !== 6) return null;
  return isoFromParts(digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 6));
}

/**
 * 前半ラップ。netkeiba の前3Fと同じく、スタートから600m。
 * 距離が200mの倍数なら先頭3ハロンの和。
 * 端数（1700m など）は本日集計の先頭ラップが端数メートルなので、600mに達するまで按分する。
 */
export function paceFrontSecFromLaps(distanceM, laps) {
  const nums = [];
  for (const lap of laps ?? []) {
    if (lap == null || !(lap > 0)) break;
    nums.push(lap);
  }
  if (!nums.length || distanceM == null || distanceM < 600) return null;
  const rem = distanceM % 200;
  let need = 600;
  let tenths = 0;
  for (let i = 0; i < nums.length && need > 0; i++) {
    const len = i === 0 && rem !== 0 ? rem : 200;
    const lapTenths = Math.round(nums[i] * 10);
    if (len <= need) {
      tenths += lapTenths;
      need -= len;
    } else {
      tenths += Math.round((lapTenths * need) / len);
      need = 0;
    }
  }
  if (need > 0) return null;
  return tenths / 10;
}

/**
 * 成績フルセット1行。52列（オッズ欄が空でも PCI まで）。
 * 48列（血統まで）も受ける。週次CSVの見出し行は null。
 */
export function parseFullResultRow(cols) {
  if (!cols || cols.length < 48) return null;
  const year = String(cols[0] ?? "").trim();
  const surface = String(cols[9] ?? "").trim();
  if (!/^\d{2}$/.test(year)) return null;
  if (surface !== "芝" && surface !== "ダ") return null;

  const raceDate = isoFromParts(year, cols[1], cols[2]);
  const venue = String(cols[4] ?? "").trim();
  const raceNo = toInt(cols[6]);
  const horseNumber = toInt(cols[19]);
  if (!raceDate || !venue || raceNo == null || horseNumber == null) return null;

  const raceName = String(cols[7] ?? "").trim() || null;
  const trackCode = String(cols[10] ?? "").trim();
  const track = trackFromCodes(surface, trackCode, raceName);
  const jvRaw = String(cols[40] ?? "").trim();
  const jvRaceId = jvRaw.length > 2 ? jvRaw.slice(0, -2) : null;
  const raceKey = fullRaceKey(raceDate, venue, raceNo);
  const finish = toInt(cols[20]);

  return {
    raceKey,
    race: {
      race_key: raceKey,
      race_date: raceDate,
      kai: toInt(cols[3]),
      nichime: toInt(cols[5]),
      venue,
      race_no: raceNo,
      race_name: raceName,
      class_code: String(cols[8] ?? "").trim() || null,
      track,
      track_code: trackCode || null,
      distance_m: toInt(cols[11]),
      baba: String(cols[12] ?? "").trim() || null,
      head_count: toInt(cols[18]),
      jv_race_id: jvRaceId,
    },
    entry: {
      race_key: raceKey,
      horse_number: horseNumber,
      horse_name: String(cols[13] ?? "").trim() || null,
      blood_id: bloodId(cols[37]),
      sex: String(cols[14] ?? "").trim() || null,
      age: toInt(cols[15]),
      jockey: String(cols[16] ?? "").trim() || null,
      trainer: String(cols[34] ?? "").trim() || null,
      affiliation: String(cols[35] ?? "").trim() || null,
      weight_carried: toNum(cols[17]),
      popularity: toInt(cols[24]),
      finish_rank: finish != null && finish >= 1 ? finish : null,
      finish_line: toInt(cols[21]),
      abnormal_code: String(cols[22] ?? "").trim() || null,
      margin_sec: toNum(cols[23]),
      time_sec: toNum(cols[25]),
      corner_1: cornerOrNull(cols[28]),
      corner_2: cornerOrNull(cols[29]),
      corner_3: cornerOrNull(cols[30]),
      corner_4: cornerOrNull(cols[31]),
      last_3f: toNum(cols[32]),
      horse_weight: toInt(cols[33]),
      prize_10k: toInt(cols[36]),
      owner: String(cols[41] ?? "").trim() || null,
      breeder: String(cols[42] ?? "").trim() || null,
      sire: String(cols[43] ?? "").trim() || null,
      dam: String(cols[44] ?? "").trim() || null,
      damsire: String(cols[45] ?? "").trim() || null,
      coat: String(cols[46] ?? "").trim() || null,
      birth_date: birthDate(cols[47]),
      pci: cols.length > 51 ? toNum(cols[51]) : null,
    },
  };
}

/** 血統登録番号の8桁と、netkeiba の10桁馬ID。 */
export function bloodKeys(bloodId) {
  const digits = String(bloodId ?? "").replace(/\D/g, "");
  if (digits.length < 8) return [];
  const eight = digits.slice(-8);
  const yy = Number(eight.slice(0, 2));
  if (!Number.isInteger(yy)) return [eight];
  const century = yy >= 90 ? "19" : "20";
  return [eight, `${century}${eight}`];
}

/**
 * 本日集計1行。1〜20ハロンは 153〜172列目。障害は空。
 */
export function parseLapRow(cols) {
  if (!cols || cols.length < 152) return null;
  const id = String(cols[0] ?? "").trim();
  if (!/^\d{16}$/.test(id)) return null;
  const raceDate = isoFromYyyymmdd(id.slice(0, 8));
  const venueCode = id.slice(8, 10);
  const venue = VENUE_BY_CODE[venueCode];
  const raceNo = toInt(id.slice(14, 16));
  if (!raceDate || !venue || raceNo == null) return null;
  const distanceM = toInt(cols[6]);
  const laps = [];
  for (let i = 0; i < 20; i++) laps.push(toNum(cols[152 + i]));
  const raceKey = fullRaceKey(raceDate, venue, raceNo);
  return {
    raceKey,
    lap: {
      race_key: raceKey,
      jv_race_id: id,
      race_date: raceDate,
      venue_code: venueCode,
      venue,
      kai: toInt(id.slice(10, 12)),
      nichime: toInt(id.slice(12, 14)),
      race_no: raceNo,
      distance_m: distanceM,
      surface_code: toInt(cols[4]),
      jump_code: toInt(cols[5]),
      baba_code: cols.length > 172 ? toInt(cols[172]) : null,
      laps,
      pace_front_sec: paceFrontSecFromLaps(distanceM, laps),
    },
  };
}

export function styleRunFromFull(row, paceFrontSec) {
  if (!row || row.race.track === "障害") return null;
  const pass = passFromCorners(
    row.entry.corner_1,
    row.entry.corner_2,
    row.entry.corner_3,
    row.entry.corner_4,
  );
  if (!pass.passParts) return null;
  return {
    date: row.race.race_date,
    track: row.race.track,
    venue: row.race.venue,
    distanceM: row.race.distance_m,
    passFirst: pass.passFirst,
    passLast: pass.passLast,
    passParts: pass.passParts,
    fieldSize: row.race.head_count,
    paceFrontSec: paceFrontSec ?? null,
    rank: row.entry.finish_rank,
  };
}
