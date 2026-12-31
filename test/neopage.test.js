import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { 要素, 押す } from "./support/fillPage.js";

const require = createRequire(import.meta.url);
const { checkTarget } = require("../common/match.js");
const { SITES } = require("../content/sites.js");
const { parseEnvelope, parseWorkEnvelope } = require("../common/envelope.js");
const { describePage } = require("../common/pageState.js");
const { STATS_SITES } = require("../content/statsSites.js");

/** ネオページの話を書く画面への貼り込み（作者の決定 2026-11-17・2026-12-30）。番号・題はすべて架空 */
const 作品 = "12345678901234567";
const 新しい話 = `https://www.neopage.com/author/editor-book?bid=${作品}&cid=`;
const 直し = `https://www.neopage.com/author/editor-book?bid=${作品}&cid=76543210987654321`;
const 封筒 = (足す = {}) => ({ site: "neopage", workId: 作品, title: "第1話 港", body: "　霧が出ていた。\n\n「誰？」", ...足す });

/** 本文の欄の代わり。文書の編集の命令（insertHTML）を受けると、段落に分けて持つ */
function 話の画面({ 本文 = [""], 受ける = true, つぶす = false, 案内 = false } = {}) {
  const 段落 = (字) => 要素("p", {}, [], 字);
  const 題 = 要素("input", { type: "text", name: "chapter_title", maxlength: 60 });
  const 欄 = 要素("div", { id: "contentEditable", contenteditable: "true" });
  欄.isContentEditable = true;
  欄.children = 本文.map(段落);
  Object.defineProperty(欄, "textContent", { get: () => 欄.children.map((c) => c.textContent).join("") });
  欄.focus = () => {};
  const 囲み = 要素("div", { id: "editor-body" }, [要素("form", {}, [題, 欄])]);
  const メモ = 要素("form", {}, [要素("textarea", { name: "content", value: "創作メモ" })]);
  const ページ = 要素("html", {}, [囲み, メモ, ...(案内 ? [要素("div", { class: "introjs-tooltip" })] : [])]);
  ページ.createRange = () => ({ selectNodeContents() {} });
  ページ.渡した = [];
  ページ.execCommand = (名, _ui, html) => {
    ページ.渡した.push([名, html]);
    if (!受ける) return false;
    const 行 = html.split("</p>").slice(0, -1).map((v) => v.replace("<p>", "").replace("<br>", "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
    欄.children = つぶす ? [段落(行.join(""))] : 行.map(段落);
    return true;
  };
  return { ページ, 題, 欄 };
}

/** 選ぶ所（getSelection）は偽のページに無いので足す */
function 押してみる(画面, 中身, 決め) {
  return 押す(画面.ページ, 中身, { ...決め, 場に足す: { getSelection: () => ({ removeAllRanges() {}, addRange() {} }) } });
}

describe("ネオページの貼り込み先の照合", () => {
  const 見る = (url, 足す) => checkTarget(封筒(足す), url, SITES);
  it("cid が空なら新しい話、番号があれば編集画面。作品の番号は bid で照らす", () => {
    expect(見る(新しい話)).toMatchObject({ ok: true, pageKind: "post", workId: 作品, workIdChecked: true });
    expect(見る(直し)).toMatchObject({ ok: true, pageKind: "edit", workIdChecked: true });
    // cid の形が見慣れなくても、中身があれば直しとみなす（確認を省かない）
    expect(見る(新しい話 + "abc")).toMatchObject({ pageKind: "edit" });
  });
  it("別の作品なら止める。bid が無い・2つある・数字でないなら、読めないとして止める", () => {
    expect(見る(新しい話, { workId: "999" }).reason).toBe("work-mismatch");
    for (const 後ろ of ["", "?bid=", "?bid=abc", `?bid=${作品}&bid=999`]) {
      expect(見る("https://www.neopage.com/author/editor-book" + 後ろ).reason, 後ろ).toBe("work-id-not-found");
    }
    expect(見る(新しい話, { workId: undefined })).toMatchObject({ ok: true, workIdChecked: false });
  });
  it("読者のページ・作品の一覧・作品の登録画面には、話を貼らない", () => {
    for (const パス of ["/", "/author/workspace", "/author/author-new-book", "/book/123"]) {
      expect(見る("https://www.neopage.com" + パス).reason, パス).toBe("not-post-page");
    }
    expect(見る("https://help.neopage.com/author/editor-book").reason).toBe("site-mismatch");
  });
  it("封筒を受け、画面の見立ては「貼り込める」になる", () => {
    expect(parseEnvelope(JSON.stringify({ "novelai-post": 1, ...封筒() })).ok).toBe(true);
    expect(describePage(新しい話, SITES, STATS_SITES)).toMatchObject({ kind: "fill", siteId: "neopage", canReadStats: false });
  });
});

describe("ネオページの話の欄へ入れる", () => {
  it("題と、1行1段落の本文を入れる。字は文字として渡す", () => {
    const 画面 = 話の画面();
    const { 結果, 確認の文 } = 押してみる(画面, 封筒({ body: "　霧 <b>\n\nA&B" }), { url: 新しい話 });
    expect(結果.ok).toBe(true);
    expect(画面.題.value).toBe("第1話 港");
    expect(画面.ページ.渡した).toEqual([["insertHTML", "<p>　霧 &lt;b&gt;</p><p><br></p><p>A&amp;B</p>"]]);
    expect(確認の文).toEqual([]);
  });
  it("本文があれば訊き、断れば何も入れない。直しの画面では空でも訊く", () => {
    const 画面 = 話の画面({ 本文: ["書きかけ"] });
    expect(押してみる(画面, 封筒(), { url: 新しい話, 確認の答え: false }).結果.reason).toBe("canceled");
    expect([画面.題.value, 画面.ページ.渡した]).toEqual(["", []]);
    expect(押してみる(話の画面(), 封筒(), { url: 直し }).確認の文).toHaveLength(1);
  });
  it("本文の欄が受けなければ、題にも触らない。案内が出ていれば、閉じるように言う", () => {
    const 画面 = 話の画面({ 受ける: false, 案内: true });
    const { 結果 } = 押してみる(画面, 封筒(), { url: 新しい話 });
    expect(結果).toMatchObject({ ok: false, reason: "paste-not-accepted" });
    expect(結果.message).toContain("案内を閉じて");
    expect(画面.題.value).toBe("");
  });
  it("段落がつぶれたら「入れました」と言わない", () => {
    const { 結果 } = 押してみる(話の画面({ つぶす: true }), 封筒(), { url: 新しい話 });
    expect(結果).toMatchObject({ ok: false, reason: "not-kept" });
    expect(結果.message).toContain("改行の入り方");
  });
  it("題が60字を超えるか、本文が10万字以上なら、入れずに止める", () => {
    for (const 足す of [{ title: "あ".repeat(61) }, { body: "あ".repeat(100000) }]) {
      const 画面 = 話の画面();
      expect(押してみる(画面, 封筒(足す), { url: 新しい話 }).結果.reason).toBe("over-limit");
      expect(画面.ページ.渡した).toEqual([]);
    }
  });
});

describe("作品の情報の封筒（novelai-work）", () => {
  const 読む = (足す) => parseWorkEnvelope(JSON.stringify({ "novelai-work": 1, site: "neopage", title: "霧の港", ...足す }));
  it("作品名は必ず。あらすじ・タグは省いてよく、空と重なりのタグは落とす", () => {
    expect(読む().work).toEqual({ site: "neopage", title: "霧の港" });
    expect(読む({ synopsis: "あ\nい", tags: [" 海 ", "", "海", "旅"] }).work).toEqual({ site: "neopage", title: "霧の港", synopsis: "あ\nい", tags: ["海", "旅"] });
    expect(読む({ synopsis: null, tags: null }).ok).toBe(true);
  });
  it("形が崩れていれば断る。話の原稿やただの文は「作品の情報ではない」", () => {
    const 理由 = (足す) => 読む(足す).reason;
    expect(理由({ "novelai-work": 2 })).toBe("bad-version");
    expect(理由({ site: "kakuyomu" })).toBe("unknown-site");
    for (const title of ["", "  ", 5, "一\n二"]) expect(理由({ title })).toBe("bad-title");
    expect(理由({ synopsis: 5 })).toBe("bad-synopsis");
    for (const tags of ["海", ["海、山"], ["a,b"], [1]]) expect(理由({ tags })).toBe("bad-tags");
    for (const t of ["", "ただの文", "null", JSON.stringify({ "novelai-post": 1, ...封筒() })]) expect(parseWorkEnvelope(t).reason).toBe("not-work");
  });
  it("登録画面は「押せる」と見立て、話の貼り込み先にはしない", () => {
    expect(describePage("https://www.neopage.com/author/author-new-book", SITES, STATS_SITES)).toMatchObject({ kind: "fill", pageKind: "newWork", pageLabel: "作品の登録画面" });
  });
});
