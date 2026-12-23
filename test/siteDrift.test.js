import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
require("../common/match.js");
require("../common/guard.js");
require("../common/rankings.js");
const Messages = require("../common/messages.js");
const Stats = require("../content/statsSites.js");
const { readStats, readRankings } = require("../content/read.js");
const { 要素, 偽ページ } = require("./fakeDom.js");

/**
 * サイトの画面が少し変わった日に、**黙って違う数を渡さない**ことの見張り（2026-12-23 の点検）。
 * 読めないなら欄ごと入れない・「ページの形が変わった」と言う（CLAUDE.md の絶対に守ること4）。題・数はすべて架空。
 */
const 作品ID = "1177354054000000001";
const 作品管理 = `https://kakuyomu.jp/my/works/${作品ID}`;
const アクセス数 = `https://kakuyomu.jp/works/${作品ID}/accesses`;
const 日 = new Date(2026, 11, 23, 10, 0);
const 全体 = (r) => JSON.parse(r.json).entries.find((e) => e.scope === "work" && !e.period);

describe("丸めた数（万・億・千・+）は読まない", () => {
  it("頭の数字だけを取らない", () => {
    for (const 字 of ["3万", "1万2,345", "2億", "5千", "99+", "3万PV", "1.2万", "3B"]) {
      expect(Stats.parseExactCount(字), 字).toBeUndefined();
      expect(Stats.parseCount(字), 字).toBeUndefined();
    }
    expect(Stats.parseExactCount("102PV")).toBe(102);
    expect(Stats.parseExactCount("12Bookmarks")).toBe(12);
  });

  it("ラベルの次の数でも同じ（「12万」を 1 や 12 と読まない）", () => {
    const r = readStats(偽ページ([要素("li", { "aria-label": "フォロワー" }, "フォロワー 23"), 要素("li", { "aria-label": "PV" }, "PV 12万")]), 作品管理, 日);
    expect(全体(r).metrics).toEqual({ bookmarks: 23 });
  });
});

describe("隣の欄・作品名の数を拾わない（カクヨムの作品管理）", () => {
  it("「–」（まだ無い）の欄に、隣の欄の数を入れない", () => {
    const r = readStats(
      偽ページ([要素("div", {}, [要素("span", {}, "フォロワー 23"), 要素("span", {}, " レビュー – "), 要素("span", {}, "応援 33")])]),
      作品管理,
      日
    );
    expect(全体(r).metrics.reviews).toBeUndefined();
  });

  it("作品名の「今日から3年」を、今日の PV にしない", () => {
    const r = readStats(
      偽ページ([要素("a", {}, "今日から3年だけ魔王"), 要素("li", { "aria-label": "フォロワー" }, "フォロワー 23"), 要素("span", {}, "今日 7 PV")]),
      作品管理,
      日
    );
    const 今日 = JSON.parse(r.json).entries.filter((e) => JSON.stringify(e).includes('"pv":'));
    expect(JSON.stringify(今日)).toContain('"pv":7');
    expect(JSON.stringify(今日)).not.toContain('"pv":3');
  });
});

describe("アクセス数の表", () => {
  it("応援コメントの列が足されても、応援の列と取り違えない", () => {
    const 行 = 要素("tr", { class: "EpisodeStatsListItem_episodeStatsListItem__a" }, [
      要素("th", {}, "第1話　架空"),
      要素("td", { class: "EpisodeStatsListItem_cheerComment__c" }, "3"),
      要素("td", { class: "EpisodeStatsListItem_cheer__b" }, "50"),
      要素("td", { class: "EpisodeStatsListItem_pv__d" }, "102PV"),
    ]);
    const r = readStats(偽ページ([要素("table", { class: "EpisodeStatsList_episodeStatsList__K" }, [行])]), アクセス数, 日);
    expect(JSON.parse(r.json).entries[0].metrics).toEqual({ likes: 50, pv: 102 });
  });
});

/** 作者の答え（2026-12-23 昼）「混ざらないようにする」 */
describe("題に話数の無い話を、別の話の数に混ぜない", () => {
  const 行 = (題, pv, 応援 = "1") =>
    要素("tr", { class: "EpisodeStatsListItem_episodeStatsListItem__a" }, [
      要素("th", {}, 題),
      要素("td", { class: "EpisodeStatsListItem_cheer__b" }, 応援),
      要素("td", { class: "EpisodeStatsListItem_pv__d" }, pv),
    ]);
  const 読む = (行たち, 後ろ = "") => readStats(偽ページ([要素("table", { class: "EpisodeStatsList_episodeStatsList__K" }, 行たち)]), アクセス数 + 後ろ, 日);
  const 話と数 = (r) => JSON.parse(r.json).entries.map((e) => [e.episode, e.metrics.pv]);

  it("ほかの話に話数があれば、無い話（プロローグ・あとがき）は渡さない。1話が2件にならない", () => {
    expect(話と数(読む([行("プロローグ", "9PV"), 行("第1話　港", "102PV"), 行("あとがき", "12PV")]))).toEqual([[1, 102]]);
  });

  it("1ページ目で、どの話にも話数が無ければ、上からの順番を話数にする", () => {
    expect(話と数(読む([行("港", "9PV"), 行("霧", "8PV")]))).toEqual([[1, 9], [2, 8]]);
    expect(話と数(読む([行("港", "9PV")], "?page=1"))).toEqual([[1, 9]]);
  });

  it("2ページ目からは順番で代えない（51話が1話にならない）。形が変わったとは言わず、話数が無いからと言う", () => {
    const r = 読む([行("港", "9PV"), 行("霧", "8PV")], "?page=2");
    expect(r).toMatchObject({ ok: false, reason: "no-episode-numbers" });
    const 文 = Messages.messageForStatsRead(r);
    expect(文).toContain("話数");
    expect(文).not.toContain("ページの形が変わった");
  });

  it("途中に数を読めない話があれば、後ろの話がずれるので順番で代えない", () => {
    expect(読む([行("港", "9PV"), 行("霧", "–", "–"), 行("雨", "7PV")])).toMatchObject({ ok: false, reason: "no-episode-numbers" });
  });
});

describe("タグ", () => {
  it("欄に字があるのに1つも読めなければ、0個とは言わず欄ごと省く", () => {
    const ページ = (dd) =>
      偽ページ([要素("li", { "aria-label": "フォロワー" }, "フォロワー 23"), 要素("dl", { class: "widget-credit" }, [要素("dt", {}, "タグ"), dd])]);
    const 変わった = ページ(要素("dd", {}, [要素("a", { href: "/topics/1" }, "幽霊")]));
    expect("tags" in JSON.parse(readStats(変わった, 作品管理, 日).json)).toBe(false);
    expect(JSON.parse(readStats(ページ(要素("dd", {}, [])), 作品管理, 日).json).tags).toEqual([]);
  });
});

describe("ランキング", () => {
  const 行 = (順位, id) =>
    要素("div", { class: "Layout_layout__a" }, [
      要素("div", { class: "RankingWorkBox_rank__x" }, 順位),
      要素("div", { class: "RankingWorkBox_contents__q" }, [要素("h3", {}, [要素("a", { href: `/works/${id}` }, "題")])]),
    ]);
  const 読む = (行たち) =>
    readRankings(偽ページ([要素("h1", {}, "総合ランキング"), 要素("div", {}, 行たち)]), "https://kakuyomu.jp/rankings/all/weekly", [作品ID], 日);

  it("自分の作品の順位の字を読めなければ「載っていない」と言わず、ページの形が変わったと言う", () => {
    expect(読む([行("No.3", 作品ID), 行("4", "1177354054000000002")])).toMatchObject({ ok: false, reason: "no-data" });
    expect(読む([行("3", 作品ID)]).rankings[0].rank).toBe(3);
    expect(読む([行("4", "1177354054000000002")])).toMatchObject({ ok: true, rankings: [] });
    // 順位の付かない差し込みの枠に自分の作品が出ただけなら、形は変わっていない（本物の画面にある）
    expect(読む([行("", 作品ID), 行("4", "1177354054000000002")])).toMatchObject({ ok: true, rankings: [] });
  });
});

describe("画面が古い・先頭の話を読めないとき（2026-12-24 の見直し）", () => {
  const { readStats } = require("../content/read.js");
  const { 要素, 偽ページ } = require("./fakeDom.js");
  const 作品管理 = "https://kakuyomu.jp/my/works/1177354054934574437";
  const 数の画面 = () =>
    偽ページ([要素("ul", {}, [要素("li", { "aria-label": "PV" }, "PV 1,269")]), 要素("div", {}, [要素("span", {}, "今日 120 PV"), 要素("span", {}, "今月 900 PV")])]);
  const 期間 = (r) => JSON.parse(r.json).entries.filter((e) => e.period).map((e) => e.periodKey);

  it("日付をまたいで開いたままの画面では、「今日」を翌日の数にしない。月もまたいでいれば「今月」も入れない", () => {
    const 前の晩 = new Date(2026, 8, 30, 23, 50);
    expect(期間(readStats(数の画面(), 作品管理, new Date(2026, 8, 30, 23, 55), 前の晩)).sort()).toEqual(["2026-09", "2026-09-30"]);
    expect(期間(readStats(数の画面(), 作品管理, new Date(2026, 9, 1, 0, 20), 前の晩))).toEqual([]);
    expect(期間(readStats(数の画面(), 作品管理, new Date(2026, 8, 30, 0, 20), new Date(2026, 8, 29, 23, 50)))).toEqual(["2026-09"]);
    // 累計は、いつの画面でもその時点の値なので入れる
    expect(JSON.parse(readStats(数の画面(), 作品管理, new Date(2026, 9, 1, 0, 20), 前の晩).json).entries[0].metrics.pv).toBe(1269);
  });

  it("話数の無い作品で、いちばん上の話の数だけ読めなければ、2話目を1話にしない", () => {
    const 行 = (題, pv) =>
      要素("tr", { class: "episode" }, [要素("td", { class: "episode-title" }, 題), 要素("td", { class: "episode-feedback-cheerCount" }, pv === null ? "" : "3"), 要素("td", { class: "episode-feedback-pv" }, pv === null ? "–" : pv)]);
    const 画面 = (行たち) => 偽ページ([要素("ul", {}, [要素("li", { "aria-label": "PV" }, "PV 50")]), 要素("table", { class: "episodes" }, 行たち)]);
    const 話 = (r) => JSON.parse(r.json).entries.filter((e) => e.scope === "episode").map((e) => e.episode);
    const 時 = new Date(2026, 9, 1, 9);
    expect(話(readStats(画面([行("港", null), 行("霧", "20 PV"), 行("鐘", "10 PV")]), 作品管理, 時))).toEqual([]);
    expect(話(readStats(画面([行("港", "30 PV"), 行("霧", "20 PV")]), 作品管理, 時))).toEqual([1, 2]);
  });
});
