/**
 * 作者に渡す試しの原稿を、渡す前に本物と同じ流れで通す（T0129、2027-01-02。作品の番号の無い原稿を渡して、
 * 作者が30分近くやり直した）。**頼んだときだけ流れる**：
 *
 *   NPH_TRIAL_DIR="C:/…/試しの原稿と手順" NPH_E2E_CHANNEL=msedge npx vitest run --config vitest.e2e.config.mjs test/e2e/trial.test.js
 *
 * フォルダーの .txt を1つずつコピーし、手順と同じ順に、そのサイトの画面（見本）でアイコンを本当に押して、手順の「見る所」を見る。
 * カクヨムは、保存したあとの編集画面でもう一度押し、小窓の［Xで告知］が開く投稿画面まで。サイトは開かない（通信は全部止めてある）。
 * **手順に「見る所」を足したら、ここにも足す。これが通らない原稿は、作者に渡さない**（scripts/makeTrial.mjs が、
 * これを通してから写しを作る）。
 * 本物のサイトの側の動き（保存して残るか・番号の付き方の見た目）は見られない。そこが作者の手で見る所
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PAGES, WORK_ID, shownFrom, waitUntil, withHelper } from "./support/helperBrowser.js";

const 場所 = process.env.NPH_TRIAL_DIR || "";
const 原稿たち = 場所 === "" ? [] : readdirSync(場所).filter((n) => n.endsWith(".txt"));
const 開く画面 = (封筒) =>
  ({ kakuyomu: PAGES.kakuyomuNew, neopage: 封筒["novelai-work"] ? PAGES.neopageNewWork : `${PAGES.neopageNew}?bid=12345678901234567&cid=`, note: PAGES.noteEdit })[封筒.site];

async function 押す(h, ページ) {
  await ページ.bringToFront();
  const cdp = await h.context.browser().newBrowserCDPSession();
  try {
    const { targetInfos } = await cdp.send("Target.getTargets", { filter: [{ type: "tab" }] });
    await cdp.send("Extensions.triggerAction", { id: h.extensionId, targetId: targetInfos.find((t) => t.url === ページ.url()).targetId });
  } finally {
    await cdp.detach().catch(() => undefined);
  }
}

describe.skipIf(場所 === "")("作者に渡す試しの原稿（頼んだときだけ）", () => {
  it("フォルダーに原稿がある", () => expect(原稿たち.length).toBeGreaterThan(0));

  it.each(原稿たち)("%s", { timeout: 120_000 }, (名) =>
    withHelper(async (h) => {
      const 字 = readFileSync(join(場所, 名), "utf8");
      const 封筒 = JSON.parse(字);
      const 先 = 開く画面(封筒);
      expect(先, "このサイトの画面を、この試験に足す").toBeTruthy();
      const 知らせたち = async () => (await h.readWatch()).filter((e) => e.kind === "notify");
      const 押して待つ = async (ページ) => {
        const 前 = (await 知らせたち()).length;
        await 押す(h, ページ);
        return waitUntil(async () => (await 知らせたち())[前] || null, { what: "結果のお知らせ", timeout: 60_000 });
      };
      await h.inWorker((t) => クリップボードに頼む({ type: "write", text: t }), 字);
      const ページ = await h.open(先);
      const 結果 = await 押して待つ(ページ);
      console.info(`${名}：${結果.title}／${結果.message}`);
      expect(結果.title).toBe("貼り込みました");

      // 手順の「見る所」
      if (封筒["novelai-work"]) {
        expect(await ページ.inputValue('[name="book_name"]')).toBe(封筒.title);
        expect(await ページ.inputValue('[name="summary"]')).toBe(封筒.synopsis);
        expect(await ページ.locator("#札の並び span").allTextContents()).toEqual(封筒.tags);
      } else if (封筒.site === "neopage") {
        expect(await ページ.inputValue('[name="chapter_title"]')).toBe(封筒.title);
        expect(await ページ.evaluate(() => [...document.getElementById("contentEditable").childNodes].map((n) => n.textContent))).toEqual(封筒.body.split("\n"));
      } else if (封筒.site === "note") {
        expect(await ページ.inputValue('textarea[placeholder="記事タイトル"]')).toBe(封筒.title);
        const 本文 = await ページ.evaluate(() => document.querySelector("div.ProseMirror").innerHTML);
        for (const [印] of 封筒.html.matchAll(/<ol start="\d+">/g)) {
          expect(本文).toContain(印);
        }
        expect((本文.match(/<img\b/g) || []).length).toBe((封筒.images || []).length);
      }

      if (封筒.site === "kakuyomu") {
        const 編集 = await h.open(PAGES.kakuyomuEdit);
        await 編集.fill("#episodeTitle-input", 封筒.title);
        await 編集.fill("#episodeBody-input", 封筒.body);
        const 渡した = await 押して待つ(編集);
        console.info(`${名}（保存したあと）：${渡した.title}／${(渡した.buttons || []).join("")}`);
        expect(渡した.title).toBe("話の番号を読みました");
        expect(渡した.buttons).toEqual(["Xで告知"]);
        const 小窓 = await waitUntil(async () => shownFrom(await h.readWatch()).find((s) => s.via === "bubble" && s.mode === "xpost") || null, { what: "小窓" });
        const X = new URL(await h.pressXPost(小窓));
        expect(X.searchParams.get("text")).toBe(`${封筒.title}\nhttps://kakuyomu.jp/works/${WORK_ID}`);
      }
    })
  );
});
