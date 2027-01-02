import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * どの拡張機能が出しているかを、画面で分かるようにする（作者の決定 2027-01-02、D0395・T0128「いちばん上に名前」）。
 * アイコンの吹き出しは名前の行を、ページの中の確認の画面は最初の行に名前を出す。
 */
const Messages = createRequire(import.meta.url)("../common/messages.js");
const 読む = (道) => readFileSync(fileURLToPath(new URL(`../${道}`, import.meta.url)), "utf8");
const 名乗り = `【${Messages.APP_NAME}】\n`;

describe("どの拡張機能が出しているか（D0395）", () => {
  it.each([
    ["欄が空でないとき", () => Messages.confirmFill({ occupied: ["題"], uncertain: [] })],
    ["本文の置き換え", () => Messages.confirmReplace({ currentLength: 1, newLength: 2 })],
    ["公開日時", () => Messages.SCHEDULE.confirm({ dateNow: "あ", dateNew: "い" })],
    ["作品の登録", () => Messages.NEW_WORK.confirm(["作品名"])],
  ])("確認の画面（%s）は、最初の行に名前を出す", (_名, 文) => {
    expect(文().startsWith(名乗り)).toBe(true);
    expect(文().slice(名乗り.length)).not.toContain(名乗り);
  });

  it("ページの中の確認は、名前の付いた4つの文だけを使う", () => {
    const 呼び = 読む("content/fill.js").match(/window\.confirm\(\s*[\w.]+/g).map((x) => x.replace(/\s+/g, ""));
    expect(呼び.sort()).toEqual(
      ["window.confirm(Messages.confirmFill", "window.confirm(Messages.confirmReplace", "window.confirm(N.confirm", "window.confirm(S.confirm"].sort()
    );
  });

  it("吹き出しは、見出しより上にアイコンと名前の行を、隠さずに持つ", () => {
    const html = 読む("bubble.html").replace(/<!--[\s\S]*?-->/g, "");
    const 行 = /<p class="brand">([\s\S]*?)<\/p>/.exec(html);
    expect(行).not.toBeNull();
    expect(行[1]).toContain('src="icons/icon32.png"');
    expect(行[1]).toContain(Messages.APP_NAME);
    expect(行.index).toBeLessThan(html.indexOf('id="effect"'));
    expect(行.index).toBeLessThan(html.indexOf('id="title"'));
  });
});
