import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
require("../common/match.js");
require("../common/guard.js");
require("../common/rankings.js");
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
