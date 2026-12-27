import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { parseEnvelope } = require("../common/envelope.js");
const { messageForEnvelope } = require("../common/messages.js");
const PressLog = require("../common/pressLog.js");

/**
 * 原稿の封筒に足した省いてよい欄（1.5.0）：公開日時 publishAt、なろうの前書き preface・後書き postscript・
 * 割り込みの番号 insertAt。形が崩れていれば封筒ごと断り、過ぎた日時などは断らない（日時の判定は common/publishAt.js）。
 */
const 読む = (足す = {}) =>
  parseEnvelope(JSON.stringify({ "novelai-post": 2, site: "narou", title: "第1話", body: "本文", ...足す }));

describe("公開日時 publishAt（1.5.0）", () => {
  it("日本時間の分までの形を、そのまま持つ。どのサイト宛てでも読む", () => {
    for (const site of ["kakuyomu", "alphapolis", "narou", "note"]) {
      const r = 読む({ site, publishAt: "2026-12-28T18:00+09:00" });
      expect(r.ok, site).toBe(true);
      expect(r.envelope.publishAt).toBe("2026-12-28T18:00+09:00");
    }
  });

  it("無い・null なら欄を作らない（日時の欄に触らない）", () => {
    expect("publishAt" in 読む().envelope).toBe(false);
    expect("publishAt" in 読む({ publishAt: null }).envelope).toBe(false);
  });

  it("形が崩れていれば封筒ごと断る（文字でない・時差が無い・ほかの時差・秒つき・無い日付）", () => {
    for (const publishAt of [
      1798448400000,
      {},
      "",
      "2026-12-28T18:00",
      "2026-12-28T18:00Z",
      "2026-12-28T09:00+00:00",
      "2026-12-28T18:00:00+09:00",
      "2026-12-28 18:00+09:00",
      "2027-02-30T18:00+09:00",
      "2027-02-29T18:00+09:00",
      "2026-13-01T18:00+09:00",
      "2026-12-28T24:00+09:00",
      "2026-12-28T18:60+09:00",
      " 2026-12-28T18:00+09:00",
      "2026-12-28T18:00+09:00\n",
    ]) {
      const r = 読む({ publishAt });
      expect(r.ok, JSON.stringify(publishAt)).toBe(false);
      expect(r.reason).toBe("bad-publishAt");
    }
    expect(読む({ publishAt: "2028-02-29T18:00+09:00" }).ok).toBe(true);
  });

  it("過ぎた日時・刻みに合わない日時は、封筒としては読める", () => {
    expect(読む({ publishAt: "2001-01-01T00:03+09:00" }).ok).toBe(true);
  });
});

describe("公開日時・割り込みの番号が付いたら版は2（1.5.0。統合の相談 2026-12-27）", () => {
  // 1.4.0 までは知らない欄を黙って読み飛ばす。版が1のままだと、日時が入らないまま投稿してすぐ公開される
  it("版2は、付いていても付いていなくても読む", () => {
    expect(読む({ publishAt: "2026-12-28T18:00+09:00", insertAt: 3 }).ok).toBe(true);
    expect(読む().ok).toBe(true);
  });

  it("版1に付いていたら封筒ごと断る（送る側が番号を上げ忘れると、古いヘルパーで事故になるため）", () => {
    const 一 = { "novelai-post": 1 };
    expect(読む({ ...一, publishAt: "2026-12-28T18:00+09:00" })).toEqual({ ok: false, reason: "bad-publishAt", detail: "needs-version-2" });
    expect(読む({ ...一, insertAt: 3 })).toEqual({ ok: false, reason: "bad-insertAt", detail: "needs-version-2" });
    expect(読む({ ...一, publishAt: null, insertAt: null, preface: "前", postscript: "後" }).ok).toBe(true);
    expect(読む({ ...一, site: "kakuyomu", insertAt: 3 }).ok).toBe(true);
  });

  it("3と、字の「2」は断る", () => {
    for (const 版 of [3, "2"]) {
      expect(読む({ "novelai-post": 版 }).reason).toBe("bad-version");
    }
  });
});

describe("前書き・後書き・割り込みの番号（1.5.0。なろうだけ）", () => {
  it("なろう宛てなら持つ", () => {
    expect(読む({ preface: "前", postscript: "後", insertAt: 3 }).envelope).toMatchObject({ preface: "前", postscript: "後", insertAt: 3 });
  });

  it("無い・null・空なら欄を作らない", () => {
    const e = 読む({ preface: "", postscript: " \n", insertAt: null }).envelope;
    expect("preface" in e || "postscript" in e || "insertAt" in e).toBe(false);
  });

  it("前書き・後書きが文字でない・2万字を超えるなら封筒ごと断る（2万字ちょうどは通す）", () => {
    for (const [欄, 理由] of [["preface", "bad-preface"], ["postscript", "bad-postscript"]]) {
      expect(読む({ [欄]: 5 }).reason).toBe(理由);
      expect(読む({ [欄]: "𠮷".repeat(20001) })).toMatchObject({ ok: false, reason: 理由, detail: "too-long:20001" });
      expect(読む({ [欄]: "𠮷".repeat(20000) }).ok).toBe(true);
    }
  });

  it("割り込みの番号が1以上の整数でなければ封筒ごと断る", () => {
    for (const insertAt of [0, -1, 1.5, "3", {}, true]) {
      expect(読む({ insertAt }).reason, JSON.stringify(insertAt)).toBe("bad-insertAt");
    }
  });

  it("ほかのサイト宛てでは、形が崩れていても読み飛ばす", () => {
    const r = 読む({ site: "kakuyomu", preface: 5, postscript: "後", insertAt: "x" });
    expect(r).toEqual({ ok: true, envelope: { site: "kakuyomu", title: "第1話", body: "本文" } });
  });
});

describe("断ったときの知らせと、押した記録の札（1.5.0）", () => {
  it("何の欄が合わないかを言い、押した記録にも札がある", () => {
    for (const [足す, 語] of [
      [{ publishAt: "x" }, "公開日時"],
      [{ preface: 1 }, "前書き"],
      [{ postscript: 1 }, "後書き"],
      [{ insertAt: 0 }, "割り込み"],
    ]) {
      const r = 読む(足す);
      expect(messageForEnvelope(r)).toContain(語);
      expect(PressLog.REASON_LABELS).toHaveProperty(["envelope-" + r.reason.toLowerCase()]);
    }
    expect(messageForEnvelope(読む({ preface: "あ".repeat(20001) }))).toContain("20,001字");
  });
});
