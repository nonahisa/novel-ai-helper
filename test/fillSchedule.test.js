import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { 要素, 選択肢, 全部, 押す } from "./support/fillPage.js";

const require = createRequire(import.meta.url);
require("../common/guard.js");
require("../content/statsSites.js");
const { checkTarget } = require("../common/match.js");
const { describePage } = require("../common/pageState.js");
const { STATS_SITES } = require("../content/statsSites.js");
const PressLog = require("../common/pressLog.js");
const { SITES } = require("../content/sites.js");

/**
 * 公開日時の画面で押したとき（2回目。1.5.0）。日時（なろうは割り込みの番号も）だけを入れ、題・本文・丸の選択・
 * チェック・ボタンには触らない。いまは 2026-12-27 12:00（日本時間）。欄の形は docs/設計案_公開日時の貼り込み.md の2章。
 * 題がどの要素に出るかは案に無いので、見本の置き場は仮。題・番号はすべて架空。
 */
const 題 = "第1話 港";
const 日時 = "2026-12-28T18:10+09:00";

/** 触ってはいけない物（丸・チェック・ボタン・題と本文の欄・名無しの選択）が、何も受けていないこと */
function 触っていない(ページ, 入れてよい) {
  for (const el of 全部(ページ)) {
    if (入れてよい.includes(el)) continue;
    expect(el.配った, `${el.tagName}[${el.getAttribute("name")}]`).toEqual([]);
    expect(el.丸を触った).toBe(0);
  }
}

/* ---------------- カクヨム ---------------- */
const カクヨムのURL = "https://kakuyomu.jp/my/works/117/episodes/555/publish";
function カクヨム({ 選んだ = true, 日付 = "2026-12-27", 時刻 = "13:00", max = "2027-12-27", 画面の題 = 題, 丸 = true } = {}) {
  const date = 要素("input", { type: "date", name: "scheduleDate", value: 日付, max, hidden: !選んだ });
  const time = 要素("input", { type: "text", name: "scheduleTime", value: 時刻, hidden: !選んだ });
  const ページ = 要素("html", {}, [
    要素("h1", {}, [], 画面の題),
    要素("form", {}, [
      ...(丸
        ? [
            要素("input", { type: "radio", name: "scheduleMethod", value: "now", checked: !選んだ }),
            要素("input", { type: "radio", name: "scheduleMethod", value: "pickDateTime", checked: 選んだ }),
          ]
        : []),
      date,
      time,
      要素("select", { hidden: !選んだ }, [選択肢("13:00"), 選択肢("14:00")]),
      要素("button", { type: "submit" }, [], "予約投稿"),
    ]),
  ]);
  return { ページ, date, time };
}
const カクヨムへ = (画面, 足す = {}, 様子 = {}) =>
  押す(画面.ページ, { site: "kakuyomu", workId: "117", title: 題, body: "本文", publishAt: 日時, ...足す }, { url: カクヨムのURL, workIdChecked: true, pageKind: "schedule", ...様子 });

describe("公開日時の画面の見分け（1.5.0）", () => {
  const 見る = (site, url, workId) => checkTarget({ site, workId }, url, SITES);

  it("3サイトの日時の画面を schedule とし、作品の番号も照らす", () => {
    expect(見る("kakuyomu", カクヨムのURL, "117")).toMatchObject({ ok: true, pageKind: "schedule", workIdChecked: true });
    expect(見る("alphapolis", "https://www.alphapolis.co.jp/mypage/content/schedule/123456789", "123456789")).toMatchObject({ ok: true, pageKind: "schedule", workIdChecked: true });
    expect(見る("alphapolis", "https://www.alphapolis.co.jp/mypage/content/schedule/123456789", "9").reason).toBe("work-mismatch");
    expect(見る("narou", "https://syosetu.com/draftepisode/view/draftepisodeid/765/", "1234567")).toMatchObject({ ok: true, pageKind: "schedule", workIdOnPage: true });
  });

  it("アイコンの見立ても、貼り込める画面になる", () => {
    expect(describePage(カクヨムのURL, SITES, STATS_SITES)).toMatchObject({ kind: "fill", canFill: true, pageKind: "schedule", pageLabel: "公開日時の画面" });
  });
});

describe("カクヨムの公開日時（1.5.0）", () => {
  it("日付と時刻だけを入れる。初めの値（次のちょうどの時刻）のままなら訊かない。丸・選択・ボタンには触らない", () => {
    const 画面 = カクヨム();
    const { 結果, 確認の文, 知らせ } = カクヨムへ(画面);
    expect([画面.date.value, 画面.time.value]).toEqual(["2026-12-28", "18:10"]);
    expect(画面.date.配った).toEqual(["input", "change"]);
    expect(画面.time.配った).toEqual(["input", "change"]);
    触っていない(画面.ページ, [画面.date, 画面.time]);
    expect(確認の文).toEqual([]);
    expect(結果).toMatchObject({ ok: true, schedule: true });
    expect(結果.message).toBe("公開日時：12月28日（月）18:10 を欄に入れました。日時を確認して、予約のボタンはご自分で押してください。");
    expect(知らせ[0].workIdChecked).toBe(true);
  });

  it("本物の初めの値（21:36 に開くと 23:00）のままなら訊かない", () => {
    const 画面 = カクヨム({ 時刻: "23:00" });
    expect(カクヨムへ(画面, {}, { いま: "2026-12-27T12:36:00.000Z" }).確認の文).toEqual([]);
    expect(画面.time.value).toBe("18:10");
  });

  it("1分刻みを受ける", () => {
    const 画面 = カクヨム();
    expect(カクヨムへ(画面, { publishAt: "2026-12-28T18:05+09:00" }).結果.ok).toBe(true);
    expect(画面.time.value).toBe("18:05");
  });

  it("「時間を指定」が選ばれていなければ入れず、選んでからと言う（丸には触らない）", () => {
    const 画面 = カクヨム({ 選んだ: false });
    const { 結果 } = カクヨムへ(画面);
    expect(結果).toMatchObject({ ok: false, reason: "schedule-not-chosen" });
    expect(結果.message).toMatch(/「時間を指定」.*もう一度アイコンを押してください/);
    触っていない(画面.ページ, []);
  });

  it("丸の選択が見つからなければ（形が変わった）、入れない", () => {
    const 画面 = カクヨム({ 丸: false });
    expect(カクヨムへ(画面).結果.reason).toBe("fields-not-found");
    触っていない(画面.ページ, []);
  });

  it("過ぎた日時・5分以内・欄の max より先は入れない。画面に日時が出ているので「すぐ公開」とは言わない", () => {
    for (const [publishAt, 語] of [
      ["2026-12-26T18:00+09:00", "過ぎています"],
      ["2026-12-27T12:04+09:00", "5分"],
      ["2027-12-28T00:00+09:00", "2027年12月27日まで"],
    ]) {
      const 画面 = カクヨム();
      const { 結果 } = カクヨムへ(画面, { publishAt });
      expect(結果).toMatchObject({ ok: false, reason: "schedule-bad-time" });
      expect(結果.message).toContain(語);
      expect(結果.message).toContain("画面に出ている日時をご自分で確認してください");
      expect(結果.message).not.toContain("すぐ公開");
      触っていない(画面.ページ, []);
    }
  });

  it("別の日時が入っていれば、2つを並べて訊く。断れば触らない。同じ日時なら訊かない", () => {
    const 画面 = カクヨム({ 日付: "2026-12-30", 時刻: "20:00" });
    const { 結果, 確認の文 } = カクヨムへ(画面, {}, { 確認の答え: false });
    expect(確認の文[0]).toContain("12月30日（水）20:00");
    expect(確認の文[0]).toContain("12月28日（月）18:10");
    expect(結果.reason).toBe("canceled");
    触っていない(画面.ページ, []);
    expect(カクヨムへ(カクヨム({ 日付: "2026-12-28", 時刻: "18:10" })).確認の文).toEqual([]);
  });

  it("確かめている間に時が過ぎたら入れない（入れる直前の時刻で比べる）", () => {
    const 画面 = カクヨム({ 日付: "2026-12-30", 時刻: "20:00" });
    // 確認の窓が開いている間に、時計が進む
    let いま = "2026-12-28T09:00:00.000Z";
    const r = 押す(画面.ページ, { site: "kakuyomu", workId: "117", title: 題, body: "本文", publishAt: 日時 }, {
      url: カクヨムのURL,
      pageKind: "schedule",
      いま: () => いま,
      確認の答え: () => ((いま = "2026-12-28T09:20:00.000Z"), true),
    });
    expect(r.結果.reason).toBe("schedule-bad-time");
    触っていない(画面.ページ, []);
  });

  it("画面にコピーした題が見つからなければ訊く。断れば触らない", () => {
    const 画面 = カクヨム({ 画面の題: "第9話 別の話" });
    const { 結果, 確認の文 } = カクヨムへ(画面, {}, { 確認の答え: false });
    expect(確認の文[0]).toContain(題);
    expect(確認の文[0]).toContain("見つかりません");
    expect(結果.reason).toBe("canceled");
    触っていない(画面.ページ, []);
  });

  it("時刻だけ残らなければ、日付も入れる前に戻し、入れられなかったと言う", () => {
    const 画面 = カクヨム();
    画面.time.受けた = () => (画面.time.value = "13:00");
    const { 結果 } = カクヨムへ(画面);
    expect([画面.date.value, 画面.time.value]).toEqual(["2026-12-27", "13:00"]);
    expect(結果).toMatchObject({ ok: false, reason: "not-kept" });
    expect(結果.message).toContain("公開日時は入れられませんでした");
    expect(結果.message).toContain("画面に出ている日時をご自分で確認してください");
  });

  it("1秒後に片方が戻っていたら知らせ直す。作者が直しただけなら言わない", () => {
    const 画面 = カクヨム();
    const r = カクヨムへ(画面);
    画面.time.value = "13:00";
    r.一秒後();
    expect(r.知らせ[1].result).toMatchObject({ ok: false, late: true, reason: "not-kept", schedule: true });
    expect(r.知らせ[1].result.message).toContain("公開日時");
    const 直した = カクヨム();
    const r2 = カクヨムへ(直した);
    直した.time.value = "19:30";
    r2.一秒後();
    expect(r2.知らせ).toHaveLength(1);
  });

  it("公開日時の無い原稿なら、何もせずにそう言う", () => {
    const 画面 = カクヨム();
    const { 結果 } = カクヨムへ(画面, { publishAt: undefined });
    expect(結果).toMatchObject({ ok: false, reason: "schedule-nothing" });
    expect(結果.message).toContain("公開日時がありません");
    触っていない(画面.ページ, []);
  });

  it("ログインの画面では何もしない", () => {
    const 画面 = カクヨム();
    const ページ = 要素("html", {}, [画面.ページ, 要素("input", { type: "password" })]);
    expect(カクヨムへ({ ページ }).結果.reason).toBe("login-page");
  });
});

/* ---------------- アルファポリス ---------------- */
const アルファのURL = "https://www.alphapolis.co.jp/mypage/content/schedule/123456789";
function アルファポリス(話たち) {
  const 欄 = 話たち.map((w, i) => 要素("input", { type: "text", class: "datepicker", name: `data[${100 + i}][scheduled]`, value: w.日時 || "" }));
  const 行 = 話たち.map((w, i) => 要素("div", {}, [要素("div", {}, [], w.題), 要素("div", {}, [欄[i]])]));
  return { 欄, ページ: 要素("html", {}, [要素("form", {}, [...行, 要素("input", { type: "submit", value: "設定を確定する" })])]) };
}
const アルファへ = (画面, 足す = {}, 様子 = {}) =>
  押す(画面.ページ, { site: "alphapolis", workId: "123456789", title: 題, body: "本文", publishAt: 日時, ...足す }, { url: アルファのURL, workIdChecked: true, pageKind: "schedule", ...様子 });

describe("アルファポリスの公開日時（1.5.0）", () => {
  it("題がちょうど1つ合った下書きの話の欄にだけ入れる", () => {
    const 画面 = アルファポリス([{ 題: "第0話" }, { 題 }, { 題: "第1話 港 その2" }]);
    const { 結果, 確認の文 } = アルファへ(画面);
    expect(画面.欄.map((e) => e.value)).toEqual(["", "2026-12-28 18:10:00", ""]);
    expect(結果.ok).toBe(true);
    expect(確認の文).toEqual([]);
    触っていない(画面.ページ, [画面.欄[1]]);
  });

  it("下書きの話が1つだけでも、題が合えば入れ、違えば入れない", () => {
    const 合う = アルファポリス([{ 題 }]);
    expect(アルファへ(合う).結果.ok).toBe(true);
    const 違う = アルファポリス([{ 題: "第2話" }]);
    expect(アルファへ(違う).結果.reason).toBe("schedule-no-episode");
    触っていない(違う.ページ, []);
  });

  it("同じ題が2つあれば入れない。題の無い原稿も入れない", () => {
    const 二つ = アルファポリス([{ 題 }, { 題 }]);
    const { 結果 } = アルファへ(二つ);
    expect(結果).toMatchObject({ ok: false, reason: "schedule-no-episode" });
    expect(結果.message).toContain("2つ");
    触っていない(二つ.ページ, []);
    expect(アルファへ(アルファポリス([{ 題 }]), { title: "" }).結果.reason).toBe("schedule-no-episode");
  });

  it("10分刻みに合わなければ丸めずに断り、空の欄なので「すぐ公開される」と言う", () => {
    const 画面 = アルファポリス([{ 題 }]);
    const { 結果 } = アルファへ(画面, { publishAt: "2026-12-28T18:05+09:00" });
    expect(結果.message).toBe("公開日時は入れていません（アルファポリスは10分刻みです。コピーした日時は 18:05）。このまま投稿すると、すぐ公開されます。");
    触っていない(画面.ページ, []);
  });

  it("すでに日時が入っていれば訊く", () => {
    const 画面 = アルファポリス([{ 題, 日時: "2026-12-30 18:10:00" }]);
    const { 確認の文 } = アルファへ(画面);
    expect(確認の文[0]).toContain("12月30日（水）18:10");
    expect(画面.欄[0].value).toBe("2026-12-28 18:10:00");
  });

  it("予約の欄が1つも無ければ、入れられなかったと言う", () => {
    const { 結果 } = アルファへ(アルファポリス([]));
    expect(結果.reason).toBe("fields-not-found");
    expect(結果.message).toBe("公開日時は入れられませんでした。日時はご自分で入れてください。入れずに投稿すると、すぐ公開されます。");
  });
});

/* ---------------- 小説家になろう ---------------- */
const なろうのURL = "https://syosetu.com/draftepisode/view/draftepisodeid/7654321/";
function なろう({ 予約 = true, 割り込み = true, 日付 = "", 時 = 24, 分 = [0, 10, 20, 30, 40, 50], 番号 = "", 窓 = true, 小説番号 = "1234567", 画面の題 = 題 } = {}) {
  const date = 要素("input", { type: "text", name: "reserve_date", value: 日付, readonly: true, hidden: !予約 });
  const hour = 要素("select", { name: "reserve_hour", hidden: !予約 }, [選択肢(""), ...Array.from({ length: 時 }, (_, i) => 選択肢(String(i)))]);
  const minute = 要素("select", { name: "reserve_minutes", hidden: !予約 }, [選択肢(""), ...分.map((n) => 選択肢(String(n).padStart(2, "0")))]);
  const no = 要素("input", { type: "number", name: "interrupt_no", value: 番号, hidden: !割り込み });
  const ページ = 要素("html", {}, [
    要素("a", { href: `https://syosetu.com/usernovelmanage/top/ncode/${小説番号}/` }, [], "作品詳細"),
    // 本物（2026-12-27）は「下書き」の印と同じ囲みの中に、題が裸の字で置かれている
    要素("div", {}, [要素("span", {}, [], "下書き")], `\n${画面の題}\n`),
    ...(窓
      ? [
          要素("form", {}, [
            要素("input", { type: "radio", name: "reserve", value: "off", checked: !予約 }),
            要素("input", { type: "radio", name: "reserve", value: "on", checked: 予約 }),
            date,
            hour,
            minute,
            no,
            要素("input", { type: "checkbox", name: "end", value: "1" }),
            要素("input", { type: "submit", value: "投稿[確認]" }),
          ]),
        ]
      : []),
  ]);
  return { ページ, date, hour, minute, no };
}
const なろうへ = (画面, 足す = {}, 様子 = {}) =>
  押す(画面.ページ, { site: "narou", workId: "1234567", title: 題, body: "本文", publishAt: 日時, ...足す }, { url: なろうのURL, pageKind: "schedule", ...様子 });

describe("なろうの公開日時と割り込みの番号（1.5.0）", () => {
  it("手で打てない日付の欄・時・分に入れる（時・分は選択肢の字の書き方によらない）", () => {
    const 画面 = なろう();
    const { 結果, 知らせ } = なろうへ(画面);
    expect([画面.date.value, 画面.hour.value, 画面.minute.value, 画面.no.value]).toEqual(["2026/12/28", "18", "10", ""]);
    触っていない(画面.ページ, [画面.date, 画面.hour, 画面.minute]);
    expect(結果.ok).toBe(true);
    expect(知らせ[0].workIdChecked).toBe(true);
  });

  it("題が「下書き」の印と同じ囲みの裸の字でも、見つける。違う題なら訊く", () => {
    expect(なろうへ(なろう()).確認の文).toEqual([]);
    expect(なろうへ(なろう({ 画面の題: `${題}の続き` })).確認の文[0]).toContain("この画面に見つかりません");
  });

  it("0時0分も選べる（空の選択肢を0と取り違えない）", () => {
    const 画面 = なろう();
    なろうへ(画面, { publishAt: "2026-12-29T00:00+09:00" });
    expect([画面.date.value, 画面.hour.value, 画面.minute.value]).toEqual(["2026/12/29", "0", "00"]);
  });

  it("別の作品の下書きなら入れない", () => {
    const 画面 = なろう({ 小説番号: "999" });
    expect(なろうへ(画面).結果.reason).toBe("match-work-mismatch");
    触っていない(画面.ページ, []);
  });

  it("［投稿］の窓がまだ無い・「する」が選ばれていなければ、入れずに次の手を言う", () => {
    for (const 形 of [{ 窓: false }, { 予約: false }]) {
      const 画面 = なろう(形);
      const { 結果 } = なろうへ(画面);
      expect(結果.reason).toBe("schedule-not-chosen");
      expect(結果.message).toMatch(/［投稿］.*予約掲載設定を「する」.*もう一度アイコンを押してください.*すぐ公開されます/);
      触っていない(画面.ページ, []);
    }
  });

  it("選択肢に無い分・130日より先は入れず、途中まで入れた物も残さない", () => {
    const 欠けた = なろう({ 分: [0, 30] });
    const r = なろうへ(欠けた);
    expect(r.結果).toMatchObject({ ok: false, reason: "schedule-bad-time" });
    expect(r.結果.message).toContain("選べる時刻に 18:10 がありません");
    触っていない(欠けた.ページ, []);
    expect(なろうへ(なろう(), { publishAt: "2027-05-07T18:00+09:00" }).結果.message).toContain("2027年5月6日まで");
  });

  it("分だけ残らなければ、日付と時も空へ戻す", () => {
    const 画面 = なろう();
    画面.minute.受けた = () => (画面.minute.selectedIndex = 0);
    const { 結果 } = なろうへ(画面);
    expect([画面.date.value, 画面.hour.value, 画面.minute.value]).toEqual(["", "", ""]);
    expect(結果.message).toContain("すぐ公開されます");
  });

  it("割り込みの番号だけを入れる", () => {
    const 画面 = なろう({ 予約: false });
    const { 結果 } = なろうへ(画面, { publishAt: undefined, insertAt: 3 });
    expect(画面.no.value).toBe("3");
    expect(結果.ok).toBe(true);
    expect(結果.message).toContain("割り込み投稿の番号：3");
    expect(結果.message).not.toContain("公開日時");
    触っていない(画面.ページ, [画面.no]);
  });

  it("両方あれば2つとも入れ、掲載済みの話の間には予約で入れられないと添える", () => {
    const 画面 = なろう();
    const { 結果 } = なろうへ(画面, { insertAt: 3 });
    expect([画面.date.value, 画面.no.value]).toEqual(["2026/12/28", "3"]);
    expect(結果.message).toContain("掲載済みの話の間には、予約では入れられません");
  });

  it("割り込みが「する」でなければ、日時は入れ、番号は入れずに分けて言う", () => {
    const 画面 = なろう({ 割り込み: false });
    const { 結果 } = なろうへ(画面, { insertAt: 3 });
    expect(画面.date.value).toBe("2026/12/28");
    expect(画面.no.value).toBe("");
    expect(結果).toMatchObject({ ok: false, reason: "schedule-not-chosen" });
    expect(結果.message).toContain("公開日時：12月28日（月）18:10 を欄に入れました");
    expect(結果.message).toMatch(/割り込み投稿を「する」にしてから、もう一度アイコンを押してください。.*最新話/);
  });

  it("日時が過ぎていても、割り込みの番号は入れる", () => {
    const 画面 = なろう();
    const { 結果 } = なろうへ(画面, { publishAt: "2026-12-26T18:00+09:00", insertAt: 3 });
    expect([画面.date.value, 画面.no.value]).toEqual(["", "3"]);
    expect(結果.ok).toBe(false);
    expect(結果.message).toContain("過ぎています");
    expect(結果.message).toContain("割り込み投稿の番号：3");
  });
});

it("止めた理由の札は、どれも押した記録の表にある", () => {
  for (const r of ["schedule-nothing", "schedule-bad-time", "schedule-not-chosen", "schedule-no-episode"]) {
    expect(PressLog.REASON_LABELS).toHaveProperty([r]);
  }
});
