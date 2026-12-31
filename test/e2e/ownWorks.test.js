/**
 * 自分の作品の一覧（novelai-own-works。D0215）を、拡張を読み込んだブラウザでなぞる。見本は alphapolis-content.html。
 * 右クリックの一覧は Playwright から開けないので、選んだときに呼ばれる関数を裏方の中で呼ぶ（chapters.test.js と同じ）。
 * ここで確かめないこと：本物の一覧がページに分かれるか・右クリックの一覧に項目が出るか・受け手の取り込み。
 */
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { EXTENSION_ROOT, waitUntil, withHelper } from "./support/helperBrowser.js";

const 一覧 = "https://www.alphapolis.co.jp/mypage/content";

describe("自分の作品の一覧", () => {
  it("アルファポリスの一覧を読んで置き、開いて登録された作品は、ページを読まずにも渡せる", () =>
    withHelper(async (h) => {
      const 見本 = await readFile(`${EXTENSION_ROOT}/test/e2e/fixtures/alphapolis-content.html`, "utf8");
      await h.context.route((u) => u.href === 一覧, (r) => r.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: 見本 }));
      await h.open(一覧);
      const tabId = await waitUntil(() => h.inWorker(async () => (await chrome.tabs.query({ active: true })).map((t) => t.id).at(-1)), { what: "一覧のタブ" });
      const 選ぶ = async (siteId) => {
        const 前 = (await h.readWatch()).filter((e) => e.kind === "clipboardWrite").length;
        await h.inWorker(({ id, url, s }) => 作品の一覧を渡す({ id, url, active: true }, s === null ? undefined : s), { id: tabId, url: 一覧, s: siteId });
        return JSON.parse((await waitUntil(async () => (await h.readWatch()).filter((e) => e.kind === "clipboardWrite")[前] || null, { what: "封筒" })).text);
      };
      const 作品 = { workId: "600000001", title: "画面テストの作品" };
      const 封筒 = await 選ぶ(null);
      expect(封筒).toMatchObject({ "novelai-own-works": 1, site: "alphapolis", source: "list" });
      expect(封筒.works).toEqual([{ ...作品, pageUrl: "https://www.alphapolis.co.jp/novel/900000001/600000001" }]);
      // 一覧で読者の反応を取得すると、自分の作品として登録される
      await h.inWorker(({ id, url }) => 実行する({ id, url, active: true }, url), { id: tabId, url: 一覧 });
      await waitUntil(() => h.inWorker(async () => ((await chrome.storage.local.get("readerHistory")).readerHistory || { works: [] }).works.length > 0), { what: "集計の記録" });
      expect(await 選ぶ("alphapolis")).toMatchObject({ source: "registered", works: [作品] });
    }));
});
