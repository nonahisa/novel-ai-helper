/**
 * ネオページへの貼り込みを、拡張を読み込んだブラウザでなぞる（画面の自動テスト）。
 *
 * 見本は欄の名前と並びだけを写した作り物（neopage-episode.html・neopage-new-work.html）。本物のネオページは開かない
 * （規約。test/e2e/support/helperBrowser.js が通信を全部止めている）。
 * ここで確かめないこと（作者の Chrome で残る）：本物の本文の欄が、この入れ方を自分の中身として受け取るか・タグが決まるか。
 */
import { describe, expect, it } from "vitest";
import { PAGES, waitUntil, withHelper } from "./support/helperBrowser.js";

const 作品 = "12345678901234567";
const 新しい話 = `${PAGES.neopageNew}?bid=${作品}&cid=`;
const 直し = `${新しい話}76543210987654321`;
const 原稿 = (足す) => ({ "novelai-post": 1, site: "neopage", workId: 作品, title: "第1話 港", body: "　霧が出ていた。\n\n「誰？」<b>\n終わり", ...足す });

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
const 知らせたち = async (h) => (await h.readWatch()).filter((e) => e.kind === "notify" && !e.id);
async function 置いて押す(h, ページ, 中身) {
  await h.inWorker((t) => クリップボードに頼む({ type: "write", text: t }), JSON.stringify(中身));
  const 前 = (await 知らせたち(h)).length;
  await 押す(h, ページ);
  return waitUntil(async () => (await 知らせたち(h))[前] || null, { what: "結果の知らせ", timeout: 30_000 });
}
const 段落 = (ページ) => ページ.evaluate(() => [...document.getElementById("contentEditable").childNodes].map((n) => `${n.nodeName}:${n.textContent}`));

describe("ネオページの話を書く画面", () => {
  it("案内が出たままでも、題と1行1段落の本文が入る。保存も公開も押さず、ほかの欄に触らない", () =>
    withHelper(async (h) => {
      const ページ = await h.open(新しい話);
      await ページ.evaluate(() => window.案内を出す());
      const 知らせ = await 置いて押す(h, ページ, 原稿());
      expect(知らせ.message).toContain("を入れました");
      expect(await ページ.inputValue('[name="chapter_title"]')).toBe("第1話 港");
      expect(await 段落(ページ)).toEqual(["P:　霧が出ていた。", "P:", "P:「誰？」<b>", "P:終わり"]);
      // キーで打ったときと同じ、ブラウザの出した合図が届く
      expect(await ページ.evaluate(() => window.届いた)).toEqual(expect.arrayContaining(["input:true"]));
      expect(await ページ.locator('[name="content"]').evaluateAll((els) => els.map((e) => e.value))).toEqual(["創作メモ", ""]);
      expect(await ページ.evaluate(() => window.送られた)).toBe(false);
    }));

  it("直しの画面では確かめてから全部を置き換える。別の作品なら入れない", () =>
    withHelper(async (h) => {
      const ページ = await h.open(直し);
      await ページ.evaluate(() => (document.getElementById("contentEditable").innerHTML = "<p>古い一行目</p><p>古い二行目</p>"));
      expect((await 置いて押す(h, ページ, 原稿({ workId: "999" }))).message).toContain("取り違えて");
      let 窓 = "";
      ページ.once("dialog", (d) => ((窓 = d.message()), d.accept()));
      await 置いて押す(h, ページ, 原稿());
      expect(窓).not.toBe("");
      expect(await 段落(ページ)).toEqual(["P:　霧が出ていた。", "P:", "P:「誰？」<b>", "P:終わり"]);
    }));

  it("長い話（9万字・3000行）も、欠けずに入る", () =>
    withHelper(async (h) => {
      const ページ = await h.open(新しい話);
      const 行 = Array.from({ length: 3000 }, (_, i) => `${i}`.padEnd(29, "あ"));
      const 始め = Date.now();
      expect((await 置いて押す(h, ページ, 原稿({ body: 行.join("\n") }))).message).toContain("を入れました");
      console.log(`長い話にかかった時間 ${Date.now() - 始め}ms`);
      expect(await 段落(ページ)).toEqual(行.map((v) => `P:${v}`));
    }));
});
