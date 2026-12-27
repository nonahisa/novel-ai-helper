import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const P = require("../common/publishAt.js");

/**
 * 公開日時の判定（common/publishAt.js。1.5.0）。画面に触らない部品で、日本時間だけで比べる。
 * いまは「2026-12-27 12:00（日本時間）」に固定する。
 */
const いま = new Date("2026-12-27T03:00:00.000Z");
const 日時 = (s) => P.parsePublishAt(`${s}+09:00`);
const 見る = (s, 決まり) => P.checkPublishAt(日時(s), いま, 決まり);

describe("公開日時を読む", () => {
  it("日本時間の年月日・時・分と、絶対の時刻にする", () => {
    expect(日時("2026-12-28T18:05")).toMatchObject({ year: 2026, month: 12, day: 28, hour: 18, minute: 5 });
    expect(日時("2026-12-28T18:05").time).toBe(Date.parse("2026-12-28T09:05:00.000Z"));
    expect(日時("2027-01-01T00:00").time).toBe(Date.parse("2026-12-31T15:00:00.000Z"));
  });

  it("無い日付は null", () => {
    for (const s of ["2027-02-30T18:00", "2027-04-31T18:00", "2027-00-10T18:00", "0000-01-01T00:00"]) {
      expect(日時(s), s).toBeNull();
    }
  });
});

describe("入れてよい日時か", () => {
  it("過ぎた日時は past、今から5分以内は soon、5分を越えれば通す（比べる相手は渡された時刻）", () => {
    expect(見る("2026-12-26T18:00").reason).toBe("past");
    expect(見る("2026-12-27T12:00").reason).toBe("past");
    expect(見る("2026-12-27T12:01").reason).toBe("soon");
    expect(見る("2026-12-27T12:05").reason).toBe("soon");
    expect(見る("2026-12-27T12:06").ok).toBe(true);
  });

  it("刻みに合わなければ丸めずに step", () => {
    expect(見る("2026-12-28T18:05", { stepMinutes: 10 })).toEqual({ ok: false, reason: "step", stepMinutes: 10 });
    expect(見る("2026-12-28T18:10", { stepMinutes: 10 }).ok).toBe(true);
    expect(見る("2026-12-28T18:05", { stepMinutes: 1 }).ok).toBe(true);
  });

  it("日数の上限（なろう130日）：130日先の日は通し、131日先は too-far", () => {
    expect(見る("2027-05-06T23:50", { maxDays: 130 }).ok).toBe(true);
    expect(見る("2027-05-07T00:00", { maxDays: 130 })).toMatchObject({ ok: false, reason: "too-far", lastDate: "2027-05-06" });
  });

  it("いつまで（カクヨムの欄の max）：その日までは通し、次の日は too-far。日付の形でない max は使わない", () => {
    expect(見る("2027-12-27T18:00", { maxDate: "2027-12-27" }).ok).toBe(true);
    expect(見る("2027-12-28T18:00", { maxDate: "2027-12-27" }).reason).toBe("too-far");
    expect(見る("2027-12-28T18:00", { maxDate: "" }).ok).toBe(true);
  });

  it("過ぎた日時は、刻みより先に言う", () => {
    expect(見る("2026-12-26T18:05", { stepMinutes: 10 }).reason).toBe("past");
  });

  it("日本の日付で数える（世界時ではまだ前の日の朝でも）", () => {
    const 朝 = new Date("2026-12-26T16:00:00.000Z"); // 日本では 12-27 01:00
    expect(P.checkPublishAt(日時("2026-12-28T00:00"), 朝, { maxDays: 1 }).ok).toBe(true);
    expect(P.checkPublishAt(日時("2026-12-29T00:00"), 朝, { maxDays: 1 }).reason).toBe("too-far");
  });
});

describe("サイトの欄の形にする・欄の形から読む", () => {
  it("カクヨム・アルファポリス・なろうの形", () => {
    const d = 日時("2027-01-03T08:00");
    expect(P.formatsOf(d)).toEqual({ isoDate: "2027-01-03", slashDate: "2027/01/03", time: "08:00", dateTime: "2027-01-03 08:00:00" });
  });

  it("欄の日付と時刻を読む。読めなければ null", () => {
    expect(P.fromFields("2026/12/29", "18", "10").time).toBe(日時("2026-12-29T18:10").time);
    expect(P.fromFields("2026-12-29", "8", "0").time).toBe(日時("2026-12-29T08:00").time);
    expect(P.fromFields("2026-12-30 18:10:00").time).toBe(日時("2026-12-30T18:10").time);
    expect(P.fromFields("2026-12-29", "", "")).toBeNull();
    expect(P.fromFields("あした", "18", "10")).toBeNull();
  });

  it("1時間より先で最初のちょうどの時刻まで（カクヨムの初めの値）を見分ける", () => {
    // 2026-12-27 21:36 に、本物の画面で 23:00 が入っていた
    const 夜 = new Date("2026-12-27T12:36:00.000Z");
    expect(P.isUntouchedNextHour(日時("2026-12-27T23:00"), 夜)).toBe(true);
    expect(P.isUntouchedNextHour(日時("2026-12-28T00:00"), 夜)).toBe(false);
    expect(P.isUntouchedNextHour(日時("2026-12-27T13:00"), いま)).toBe(true);
    // 画面を開いたあとに時がまたいだとき
    expect(P.isUntouchedNextHour(日時("2026-12-27T12:00"), いま)).toBe(true);
    expect(P.isUntouchedNextHour(日時("2026-12-27T14:00"), いま)).toBe(false);
    expect(P.isUntouchedNextHour(日時("2026-12-27T12:30"), いま)).toBe(false);
  });

  it("画面に出す字：曜日つき。年が今年と違うときだけ年を付ける", () => {
    expect(P.labelOf(日時("2026-12-28T18:00"), いま)).toBe("12月28日（月）18:00");
    expect(P.labelOf(日時("2027-01-03T08:05"), いま)).toBe("2027年1月3日（日）08:05");
  });
});

it("PC の時計の地域に頼る書き方をしていない", () => {
  const 中身 = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "common", "publishAt.js"), "utf8");
  expect(中身).not.toMatch(/\.(?:get|set)(?!UTC|Time\b)[A-Z]\w*\s*\(/);
  expect(中身).not.toMatch(/toLocale|getTimezoneOffset|Date\.parse|new Date\(\s*\w+\s*,/);
});
