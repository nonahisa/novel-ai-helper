/**
 * 公開日時の貼り込みと、なろうの貼り込み（1.5.0）を、拡張を読み込んだブラウザでなぞる（画面の自動テスト）。
 *
 * 見本は kakuyomu-publish.html・alphapolis-schedule.html・narou-episode.html・narou-draft-view.html
 * （欄の形だけを docs/設計案_公開日時の貼り込み.md の2章から写した。本物の写しではない）。
 * アルファポリスの予約の画面となろうは、押したタブへ係を入れる形なので、押しは note.test.js と同じく CDP の
 * Extensions.triggerAction で起こす（裏方の `実行する` を直に呼ぶと、activeTab の許しが出ない）。
 *
 * 丸の選択は、作者の代わりにテストが押す。拡張は押さない。
 *
 * ここで確かめないこと（作者の Chrome で残る）：本物の画面で題がどこに出るか・割り込みの番号が受け取られるか・
 * 本物の日付の部品が値を受けるか（値を入れて input・change を配れば受け取られることは 2026-12-27 に見た）。
 */
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { PAGES, WORK_ID, sleep, waitUntil, withHelper } from "./support/helperBrowser.js";

const require = createRequire(import.meta.url);
const PublishAt = require("../../common/publishAt.js");

/** あさっての 18:10（日本時間）。3サイトの刻みに合い、いつ走らせても過ぎていない。あすだと、22時すぎに見本の初めの日付と同じになる */
function あさっての日時(時刻 = "18:10") {
  const 日 = new Date(Date.now() + (48 + 9) * 3600e3).toISOString().slice(0, 10);
  const publishAt = `${日}T${時刻}+09:00`;
  return { publishAt, ...PublishAt.formatsOf(PublishAt.parsePublishAt(publishAt)) };
}
const 題 = "第5話 雨の日";
const 原稿 = (site, 足す) => ({
  "novelai-post": 2,
  site,
  workId: { kakuyomu: WORK_ID, alphapolis: "600000001", narou: "1234567" }[site],
  title: 題,
  body: "直した本文",
  ...足す,
});

async function 置く(h, 中身) {
  await h.inWorker((t) => クリップボードに頼む({ type: "write", text: t }), JSON.stringify(中身));
}

/** ツールバーのアイコンを押す（test/e2e/note.test.js の 押す と同じ） */
async function 押す(h, ページ) {
  await ページ.bringToFront();
  const cdp = await h.context.browser().newBrowserCDPSession();
  try {
    const { targetInfos } = await cdp.send("Target.getTargets", { filter: [{ type: "tab" }] });
    const タブ = targetInfos.find((t) => t.url === ページ.url());
    expect(タブ, "押す先のタブ").toBeTruthy();
    await cdp.send("Extensions.triggerAction", { id: h.extensionId, targetId: タブ.targetId });
  } finally {
    await cdp.detach().catch(() => undefined);
  }
}

const 知らせたち = async (h) =>
  (await h.readWatch()).filter((e) => e.kind === "notify" && !e.id && /貼り込み|入れられ/.test(e.title || ""));

/** 押して、その押しの結果の知らせを待つ */
async function 押して待つ(h, ページ) {
  const 前 = (await 知らせたち(h)).length;
  await 押す(h, ページ);
  return waitUntil(async () => (await 知らせたち(h))[前] || null, { what: "貼り込みの結果の知らせ" });
}
const 送られた = (ページ) => ページ.evaluate(() => window.送られた === true);

describe("カクヨムの公開日時（1.5.0）", () => {
  const 欄 = async (ページ) => [await ページ.inputValue('[name="scheduleDate"]'), await ページ.inputValue('[name="scheduleTime"]')];

  it("「時間を指定」を選ぶ前は入れず、選んでから押すと日付と時刻だけが入る。予約は押さない", () =>
    withHelper(async (h) => {
      const 日時 = あさっての日時("18:05");
      const ページ = await h.open(PAGES.kakuyomuPublish);
      const 初め = await 欄(ページ);
      await 置く(h, 原稿("kakuyomu", { publishAt: 日時.publishAt }));
      expect((await 押して待つ(h, ページ)).message).toContain("「時間を指定」を選んでから");
      expect(await 欄(ページ)).toEqual(初め);
      expect(await ページ.isChecked('[value="pickDateTime"]')).toBe(false);
      await ページ.check('[value="pickDateTime"]');
      expect((await 押して待つ(h, ページ)).message).toContain("を欄に入れました");
      expect(await 欄(ページ)).toEqual([日時.isoDate, "18:05"]);
      expect(await 送られた(ページ)).toBe(false);
    }));

  it("時刻だけをページが戻すと、日付も元へ戻し、入れられなかったと言う", () =>
    withHelper(async (h) => {
      const ページ = await h.open(PAGES.kakuyomuPublish);
      await ページ.check('[value="pickDateTime"]');
      const 初め = await 欄(ページ);
      await ページ.evaluate(() => {
        const 時刻 = document.querySelector('[name="scheduleTime"]');
        const 元 = 時刻.value;
        時刻.addEventListener("input", () => (時刻.value = 元));
      });
      await 置く(h, 原稿("kakuyomu", { publishAt: あさっての日時().publishAt }));
      expect((await 押して待つ(h, ページ)).message).toContain("公開日時は入れられませんでした");
      expect(await 欄(ページ)).toEqual(初め);
    }));

  it("0.3秒あとにページが戻すと、1秒後の見直しで知らせ直す", () =>
    withHelper(async (h) => {
      const ページ = await h.open(PAGES.kakuyomuPublish);
      await ページ.check('[value="pickDateTime"]');
      await ページ.evaluate(() => {
        const 日 = document.querySelector('[name="scheduleDate"]');
        const 元 = 日.value;
        日.addEventListener("change", () => setTimeout(() => (日.value = 元), 300), { once: true });
      });
      await 置く(h, 原稿("kakuyomu", { publishAt: あさっての日時().publishAt }));
      expect((await 押して待つ(h, ページ)).message).toContain("を欄に入れました");
      await waitUntil(async () => /ページによって元に戻された可能性/.test((await 知らせたち(h)).at(-1).message) || null, { what: "知らせ直し" });
    }));
});

describe("アルファポリスの公開日時（1.5.0）", () => {
  const 欄 = (ページ) => ページ.$$eval("input.datepicker", (els) => els.map((e) => e.value));

  it("題がちょうど1つ合った話にだけ入れ、同じ題が2つあれば入れない。確定は押さない", () =>
    withHelper(async (h) => {
      const 日時 = あさっての日時();
      const ページ = await h.open(PAGES.alphapolisSchedule);
      await 置く(h, 原稿("alphapolis", { title: "幕間", publishAt: 日時.publishAt }));
      expect((await 押して待つ(h, ページ)).message).toContain("2つあり");
      expect(await 欄(ページ)).toEqual(["", "", "", ""]);
      await 置く(h, 原稿("alphapolis", { publishAt: 日時.publishAt }));
      expect((await 押して待つ(h, ページ)).message).toContain("を欄に入れました");
      expect(await 欄(ページ)).toEqual([日時.dateTime, "", "", ""]);
      expect(await 送られた(ページ)).toBe(false);
    }));
});

describe("小説家になろうの貼り込み（1.5.0）", () => {
  it("新しい話の画面へ題・本文・前書き・後書きを入れ、次の手を言う。下書き保存は押さない", () =>
    withHelper(async (h) => {
      const ページ = await h.open(PAGES.narouNew);
      await 置く(h, 原稿("narou", { preface: "前書き", postscript: "後書き", publishAt: あさっての日時().publishAt }));
      const 知らせ = await 押して待つ(h, ページ);
      expect(await ページ.inputValue('[name="subtitle"]')).toBe(題);
      expect(await ページ.inputValue("#novel")).toBe("直した本文");
      expect(await ページ.inputValue('[name="preface"]')).toBe("前書き");
      expect(await ページ.inputValue('[name="postscript"]')).toBe("後書き");
      expect(知らせ.message).toContain("まだ入っていません");
      expect(知らせ.message).toContain("［下書き保存］");
      expect(await 送られた(ページ)).toBe(false);
    }));

  it("公開済みの話の直し：確かめてから入れ、もう一度押すと話の番号を渡す（0.20.0 の動きを壊さない）", () =>
    withHelper(async (h) => {
      const ページ = await h.open(PAGES.narouEdit);
      ページ.once("dialog", (d) => d.accept());
      await 置く(h, 原稿("narou"));
      await 押して待つ(h, ページ);
      expect(await ページ.inputValue("#novel")).toBe("直した本文");
      await sleep(1_500); // 1秒後の見直しが済むまで
      await 押す(h, ページ);
      await waitUntil(async () => (await h.readWatch()).some((e) => e.kind === "notify" && e.title === "話の番号を読みました") || null, {
        what: "話の番号の知らせ",
      });
    }));

  it("下書きの画面：「する」を選ぶ前は入れず、選べば日時と割り込みの番号だけが入る。丸・チェック・投稿には触らない", () =>
    withHelper(async (h) => {
      const 日時 = あさっての日時();
      const ページ = await h.open(PAGES.narouDraftView);
      const 値 = async () =>
        Promise.all(["reserve_date", "reserve_hour", "reserve_minutes", "interrupt_no"].map((n) => ページ.inputValue(`[name="${n}"]`)));
      await 置く(h, 原稿("narou", { publishAt: 日時.publishAt, insertAt: 3 }));
      expect((await 押して待つ(h, ページ)).message).toContain("予約掲載設定を「する」");
      await ページ.click("#open");
      await 押して待つ(h, ページ);
      expect(await 値()).toEqual(["", "", "", ""]);
      expect(await ページ.isChecked('[name="reserve"][value="on"]')).toBe(false);
      await ページ.check('[name="reserve"][value="on"]');
      await ページ.check('[name="interrupt_radio"][value="on"]');
      expect((await 押して待つ(h, ページ)).message).toContain("割り込み投稿の番号：3");
      expect(await 値()).toEqual([日時.slashDate, "18", "10", "3"]);
      expect(await ページ.isChecked('[name="sample_end"]')).toBe(false);
      expect(await 送られた(ページ)).toBe(false);
    }));
});
