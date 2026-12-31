import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { 要素 } from "./support/fillPage.js";

const require = createRequire(import.meta.url);
const O = require("../common/ownWorks.js");
const Stash = require("../common/stash.js");
require("../common/guard.js");
require("../common/match.js");
require("../content/statsSites.js");
const { readOwnWorks } = require("../content/read.js");

const いま = new Date("2026-12-31T05:00:00.000Z");
const 作る = (足す) => O.makeOwnWorks({ site: "alphapolis", source: "list", works: [{ workId: "600000001", title: "霧の港" }], ...足す }, いま);

/** 自分の作品の一覧の封筒（D0215・D0220。形は統合小説執筆環境と 2026-12-31 に決めた）。作品はすべて架空 */
describe("封筒 novelai-own-works", () => {
  it("読めた欄だけを入れる。日時は時差つき", () => {
    const r = 作る({ page: 2, hasMore: true, works: [{ workId: "600000001", title: " 霧の港 ", pageUrl: "https://www.alphapolis.co.jp/novel/9/600000001", completion: "ongoing", tags: ["海"] }, { workId: "2", title: "丘", completion: "?", tags: [] }] });
    const e = JSON.parse(r.text);
    expect(new Date(e.readAt).getTime()).toBe(いま.getTime());
    expect(e.readAt).toMatch(/[+-]\d\d:\d\d$/);
    delete e.readAt;
    expect(e).toEqual({
      "novelai-own-works": 1, site: "alphapolis", source: "list", page: 2, hasMore: true,
      works: [{ workId: "600000001", title: "霧の港", pageUrl: "https://www.alphapolis.co.jp/novel/9/600000001", completion: "ongoing", tags: ["海"] }, { workId: "2", title: "丘" }],
    });
  });
  it("題の無い作品は渡さず、数を返す。1つも無ければ・200を超えたら、何も渡さない", () => {
    expect(作る({ works: [{ workId: "1", title: "" }, { workId: "2", title: "丘" }] })).toMatchObject({ ok: true, count: 1, untitled: 1 });
    expect(作る({ works: [{ workId: "1" }] })).toMatchObject({ ok: false, reason: "empty", untitled: 1 });
    const n = (数) => 作る({ works: Array.from({ length: 数 }, (_, i) => ({ workId: String(i), title: "題" })) });
    expect(n(200).ok).toBe(true);
    expect(n(201)).toEqual({ ok: false, reason: "too-many", count: 201 });
  });
  it("カクヨムとなろうは、番号から読者向けのページを作る。なろうの番号は大文字", () => {
    const 一つ = (site, workId) => JSON.parse(作る({ site, works: [{ workId, title: "題" }] }).text).works[0];
    expect(一つ("kakuyomu", "1177354054800000001").pageUrl).toBe("https://kakuyomu.jp/works/1177354054800000001");
    expect(一つ("narou", "n1234ab")).toEqual({ workId: "N1234AB", title: "題", pageUrl: "https://ncode.syosetu.com/n1234ab/" });
    expect(一つ("alphapolis", "600000001").pageUrl).toBeUndefined();
  });
});

describe("登録した作品", () => {
  it("そのサイトの分だけを並べ、題は記録から、タグと連載の状態は覚えている分から足す", () => {
    const 状態 = Stash.normalizeState({
      ownWorks: [{ siteId: "kakuyomu", workId: "11", how: "owner-page" }, { siteId: "kakuyomu", workId: "12", how: "owner-page" }, { siteId: "alphapolis", workId: "600000001", how: "owner-page" }],
      workFacts: [{ siteId: "alphapolis", workId: "600000001", readAt: "2026-12-01T00:00:00.000Z", tags: ["海"], completion: "completed" }],
    });
    const 記録 = { works: [{ siteId: "kakuyomu", workId: "11", title: "霧の港" }, { siteId: "alphapolis", workId: "600000001", title: "丘の家" }] };
    expect(O.registeredWorks("kakuyomu", 状態, 記録, Stash).map((w) => [w.workId, w.title])).toEqual([["11", "霧の港"], ["12", undefined]]);
    expect(O.registeredWorks("alphapolis", 状態, 記録, Stash)).toEqual([{ workId: "600000001", title: "丘の家", completion: "completed", tags: ["海"] }]);
    expect(O.registeredWorks("narouFun", 状態, 記録, Stash)).toEqual([]);
  });
});

describe("アルファポリスの作品管理の一覧を読む", () => {
  const 一覧 = "https://www.alphapolis.co.jp/mypage/content";
  const 枠 = (id, 題, リンク = `/novel/900000001/${id}`) =>
    要素("div", { class: "main" }, [要素("h2", { class: "title" }, [要素("a", { href: リンク }, [], 題)]), 要素("a", { href: `/mypage/content/detail/${id}` }, [], "管理画面")]);
  const 読む = (子, url = 一覧) => readOwnWorks(要素("html", {}, 子), url);

  it("数の出ていない作品も、番号・題・読者向けのページを読む", () => {
    expect(読む([枠("600000001", "霧の港"), 枠("600000002", "丘の家", "/novel/900000001/999")])).toEqual({
      ok: true, siteId: "alphapolis", hasMore: false,
      works: [{ workId: "600000001", title: "霧の港", pageUrl: "https://www.alphapolis.co.jp/novel/900000001/600000001" }, { workId: "600000002", title: "丘の家" }],
    });
  });
  it("続きのページがあると分かれば言う", () => {
    expect(読む([枠("600000001", "霧の港"), 要素("a", { rel: "next", href: "?page=3" })], `${一覧}?page=2`)).toMatchObject({ page: 2, hasMore: true });
  });
  it("一覧でない画面・ほかのサイト・ログイン画面・作品の無い画面では読まない", () => {
    for (const url of ["https://www.alphapolis.co.jp/mypage/content/detail/600000001", "https://kakuyomu.jp/my", "https://syosetu.com/usernovel/list/", "https://www.neopage.com/author/workspace"]) {
      expect(読む([枠("600000001", "霧の港")], url), url).toEqual({ ok: false, reason: "not-list" });
    }
    expect(読む([枠("1", "題"), 要素("input", { type: "password" })]).reason).toBe("login-page");
    expect(読む([]).reason).toBe("no-works");
  });
});
