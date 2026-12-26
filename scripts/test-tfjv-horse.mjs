/**
 *   node scripts/test-tfjv-horse.mjs
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { decodeTfjvText, parseHorseCsv } from "./lib/tfjv-horse-csv.mjs";

const sample = `馬名,血統登録番号,性別,所属,調教師名,種牡馬名,母名,母の父名,馬主名,生産者名,毛色,生年月日,本賞金,収得賞金,前走馬体重,全成績1着数,全成績2着数,全成績3着数,全成績着外数,芝成績1着数,芝成績2着数,芝成績3着数,芝成績着外数,ダート成績1着数,ダート成績2着数,ダート成績3着数,ダート成績着外数,データ作成日,抹消,登録日,抹消日
アーヴディレージュ,24100220,牡,美,中舘英二,キセキ,エストレーラ,シンボリクリスエス,KAJIMOTOホールディングス,賀張三浦牧場,黒鹿,240417,0,0,   0,0,0,0,0,0,0,0,0,0,0,0,0,261112,在厩,260903,000000
アークドール,21110012,牡,栗,松永幹夫,"Golden Horn",L'Arc,"Deep Impact",インゼルレーシング,"Keiffers Co Ltd",鹿毛,210413,6067,1600,   0,3,4,6,16,0,2,2,6,3,2,4,10,261102,在厩,230622,000000
 ディスラプション   牡 2 マインドユアビスケ ミッシングリンク   (美)加藤士津
`;

const parsed = parseHorseCsv(sample);
assert.equal(parsed.rows.length, 2);
assert.equal(parsed.skipped, 0);
assert.equal(parsed.skippedNonCsv, 1);
assert.equal(parsed.rows[0].blood_id, "24100220");
assert.equal(parsed.rows[0].horse_name, "アーヴディレージュ");
assert.equal(parsed.rows[0].birth_date, "2024-04-17");
assert.equal(parsed.rows[0].registered_on, "2026-09-03");
assert.equal(parsed.rows[0].retired_on, null);
assert.equal(parsed.rows[0].status, "在厩");
assert.equal(parsed.rows[1].sire, "Golden Horn");
assert.equal(parsed.rows[1].dam, "L'Arc");
assert.equal(parsed.rows[1].prize, 6067);
assert.equal(parseHorseCsv("日付,開催\n1,2").rows.length, 0);

if (existsSync("C:/TFJV/TXT/all_hose.csv")) {
  const file = parseHorseCsv(decodeTfjvText(readFileSync("C:/TFJV/TXT/all_hose.csv")));
  assert.equal(file.skipped, 0);
  assert.ok(file.rows.length >= 8000);
  assert.equal(new Set(file.rows.map((row) => row.blood_id)).size, file.rows.length);
  assert.ok(file.rows.some((row) => row.blood_id === "24100220"));
  assert.ok(file.rows.every((row) => row.birth_date));
}

console.log("OK tfjv-horse");
