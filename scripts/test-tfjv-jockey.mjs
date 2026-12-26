/**
 *   node scripts/test-tfjv-jockey.mjs
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { decodeTfjvText, parseJockeyBirthday, parseJockeyCsv } from "./lib/tfjv-jockey-csv.mjs";

assert.equal(parseJockeyBirthday("1979. 5.20"), "1979-05-20");
assert.equal(parseJockeyBirthday("1990. 3. 1"), "1990-03-01");
assert.equal(parseJockeyBirthday("1985.11. 5"), "1985-11-05");
assert.equal(parseJockeyBirthday("2007. 2.20"), "2007-02-20");
assert.equal(parseJockeyBirthday(""), null);

const sample = `順位,名前(ターゲット内表記),フルネーム(JRA-VANデータ内表記),読み(半角仮名/欧字),欧字表記名,所属,年齢,誕生日,免許取得年,キャリア,本年着度数,1着数,2着数,3着数,着外数,総数,勝率,連対率,複勝率,前年着度数,前年1着,前年2着,前年3着,前年着外,前年総数,前年勝率,前年連対率,前年複勝率,生涯着度数,生涯1着,生涯2着,生涯3着,生涯着外,生涯総数,生涯勝率,生涯連対率,生涯複勝率,コード,現役・抹消,チェック,勝数前年比,総レース数前年比,コメント,本年順位(平地),前年順位(平地)
1,ルメール,Ｃ．ルメール,ﾙﾒｰﾙ.ｸﾘｽﾄﾌ,Christophe Lemaire,栗東,47,1979. 5.20,2015,12,163- 96- 77-226(562),163,96,77,226,562,29.0,46.1,59.8,140-111- 67-203(521),140,111,67,203,521,26.9,48.2,61.0,2277-1616-1185-4965(10043),2277,1616,1185,4965,10043,22.7,38.8,50.6,05339,現役,0,116.4,107.9,,1,1
182,谷原柚希,谷原 柚希,ﾀﾆﾊﾗ ﾕｽﾞｷ,Yuzuki Tanihara,美浦,19,2007. 2.20,2025,2,0-  0-  0- 56( 56),0,0,0,56,56,0.0,0.0,0.0,0-  3-  0- 63( 66),0,3,0,63,66,0.0,4.5,4.5,0-  3-  0-119(122),0,3,0,119,122,0.0,2.5,2.5,01219,現役,0,,84.8,,173,134
`;
const parsed = parseJockeyCsv(sample);
assert.equal(parsed.skipped, 0);
assert.equal(parsed.rows.length, 2);
const lemaire = parsed.rows[0];
assert.equal(lemaire.jockey_code, "05339");
assert.equal(lemaire.name_short, "ルメール");
assert.equal(lemaire.name_en, "Christophe Lemaire");
assert.equal(lemaire.affiliation, "栗東");
assert.equal(lemaire.birthday, "1979-05-20");
assert.equal(lemaire.wins, 163);
assert.equal(lemaire.starts, 562);
assert.equal(lemaire.win_rate, 29);
assert.equal(lemaire.career_starts, 10043);
assert.equal(lemaire.rank_flat_prev, 1);
assert.equal(parsed.rows[1].win_yoy, null);
assert.equal(parsed.rows[1].starts_yoy, 84.8);
assert.equal(parsed.rows[1].birthday, "2007-02-20");
assert.equal(parseJockeyCsv("日付,開催\n1,2").rows.length, 0);

const headerless = sample.split(/\r?\n/).slice(1).join("\n");
const parsedHeaderless = parseJockeyCsv(headerless);
assert.equal(parsedHeaderless.skipped, 0);
assert.equal(parsedHeaderless.rows.length, 2);
assert.equal(parsedHeaderless.rows[0].jockey_code, "05339");
assert.equal(parsedHeaderless.rows[0].wins, 163);

if (existsSync("C:/TFJV/TXT/jockey_data.csv")) {
  const file = parseJockeyCsv(decodeTfjvText(readFileSync("C:/TFJV/TXT/jockey_data.csv")));
  assert.equal(file.skipped, 0);
  assert.ok(file.rows.length >= 180);
  assert.equal(new Set(file.rows.map((row) => row.jockey_code)).size, file.rows.length);
  assert.equal(file.rows.filter((row) => !row.birthday).length, 0);
  assert.ok(file.rows.some((row) => row.jockey_code === "05339" && row.name_short === "ルメール"));
}

console.log("OK tfjv-jockey");
