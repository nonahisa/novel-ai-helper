import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * 画面に出る文の言葉づかい（作者の決定 2027-01-01、D0334・D0336・D0342「一般のアプリの言葉で」）。
 * 直した言い方が、くだけた言い方に戻ったら落とす。ボタン・メニュー・見出しの名前も、作者が表を見て決めた（2027-01-02、D0355）。
 */
const 読む = (道) => readFileSync(fileURLToPath(new URL(`../${道}`, import.meta.url)), "utf8");
/** コメントを落とす（文字列の中の https:// は残す） */
const コメント抜き = (字) => 字.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");
const ファイルたち = ["common/messages.js", "common/pressLog.js", "common/issueReport.js", "options.js", "options.html", "bubble.js", "content/fill.js"];
const 使わない言い方 = [
  /もう一度押してください/,
  /確かめてください|確かめられ/,
  /読めませんでした/,
  /クリップボード[へに]置[きけ]/,
  /写しました|写せません/,
  /思わぬ|壊れています/,
  /新しくしてから|新しくすると/,
  /溜めま|溜まった分|溜まっています/,
  /の版（|この拡張の版/,
  /触っていません/,
  /ページを読み直し|開き直し（再読み込み）/,
  /切っている|入り切り/,
  /溜まり|溜めた/,
  /「覚え(る|ない)」|[">]覚え/,
  /note から読む/,
  /まだ決めていない|お尋ねしたが未回答/,
  /届かなかった"/,
];

describe("画面に出る文の言葉づかい", () => {
  it.each(ファイルたち)("%s に、直した言い方が戻っていない", (道) => {
    const 行たち = コメント抜き(読む(道)).split("\n");
    const 当たり = 使わない言い方.flatMap((re) => 行たち.filter((l) => re.test(l)).map((l) => `${re}：${l.trim().slice(0, 120)}`));
    expect(当たり).toEqual([]);
  });
});
