/**
 * 受け手が開いた投稿画面の案内「アイコンを押すと、原稿が入ります」（D0328）を、拡張を読み込んだブラウザでなぞる。
 *
 * 印（#novelai-handoff）の付いたアドレスで開いたときだけ1回出し、読み直しでは出さない。クリップボードは読まない。
 */
import { describe, expect, it } from "vitest";
import { Messages, PAGES, shownFrom, sleep, waitUntil, withHelper } from "./support/helperBrowser.js";

const 案内たち = async (h) => shownFrom(await h.readWatch()).filter((s) => s.title === Messages.PRESS_GUIDE.title);

describe("受け手が開いた投稿画面の案内（D0328）", () => {
  it("印があれば1回出す。読み直し・自分で開いた画面では出さない", () =>
    withHelper(async (h) => {
      const 自分で = await h.open(PAGES.kakuyomuNew);
      await sleep(1500);
      expect(await 案内たち(h)).toHaveLength(0);
      await 自分で.close();

      const ページ = await h.open(`${PAGES.kakuyomuNew}#novelai-handoff`);
      await waitUntil(async () => (await 案内たち(h)).length === 1 || null, { what: "案内の吹き出しかお知らせ" });
      await ページ.reload();
      await sleep(1500);
      expect(await 案内たち(h)).toHaveLength(1);

      await h.open(`${PAGES.kakuyomuEdit}#novelai-handoff`);
      await waitUntil(async () => (await 案内たち(h)).length === 2 || null, { what: "編集画面の案内" });
    }));
});
