/**
 * note の記事の編集画面への貼り込み（1.2.0）を、拡張を読み込んだブラウザでなぞる（画面の自動テスト）。
 *
 * 見本は test/e2e/fixtures/note-new.html（本物の note の本文の欄が貼り付けを受けたときの動きを真似たもの。
 * 画像は仮の画像を置いてから、少し遅れて https://assets.st-note.com/… へ差し替える）。
 *
 * ## アイコンの押し方（押したタブへ係を入れる所）
 *
 * note は manifest の入る範囲に無く、作者がアイコンを押したときだけ、押したタブへ係を入れる
 * （background.js の 押したタブへ係を入れる。chrome.scripting.executeScript と activeTab）。
 * - 裏方の `実行する` を機械から直に呼ぶと、activeTab の許しは**出ない**（2026-12-07 に Edge で試した。
 *   executeScript が「Cannot access contents of the page」で断られる）。そのときは「まだ動いていません」を知らせて止める
 *   ——これも下の1件で確かめる
 * - そこで、押しは CDP の `Extensions.triggerAction`（ツールバーのアイコンを押したのと同じ道。chrome.action.onClicked が
 *   呼ばれ、押したタブに activeTab の許しが出る）で起こす。この PC の Edge では、起動の引数を足さずに通った（2026-12-07。
 *   Playwright の Chromium・Mac・ノートPCでこの口が効くかは未確認）。manifest の権限も入る範囲も変えていない。この道で、本物の executeScript が係を
 *   拡張の世界（isolated world）へ入れ、本物の tabs.sendMessage で頼み、ページの "fill-result" が裏方へ届いて知らせになる
 *
 * ## ここで確かめないこと（作者の Chrome で残る）
 * - アイコンを指で押したとき（CDP ではなく）に同じく許しが出るか。CDP の押しは Chrome の窓の部品を通らない
 * - 本物の note の本文の欄（ProseMirror）が、拡張から起こした貼り付けを同じに受けるか。見本は真似で、本物の写しではない
 * - 目印の消し方（execCommand("delete")）が本物の ProseMirror で崩れないか。見本は素の contenteditable なので、
 *   ブラウザの既定の消し方になる
 * - 見出し画像（扉絵。1.3.0）は下の「note の扉絵」で見本に落とす。本物の note が落とす形を受けることは
 *   2026-12-12 に作者の Chrome で確かめた（見本は真似）
 */
import { describe, expect, it } from "vitest";
import { Messages, PAGES, waitUntil, withHelper } from "./support/helperBrowser.js";

/** 1×1 の PNG（見本の画像。中身は何でもよい。note のふりをする見本は中身を見ない） */
const 小さな画像 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

/** 見本のページを開いて、本文の欄の見本の設定を変える（上げる遅れ・上げない） */
async function 開く(h, 設定 = {}) {
  const ページ = await h.open(PAGES.noteEdit);
  await ページ.evaluate((s) => Object.assign(window.見本の設定, s), 設定);
  return ページ;
}

/** 原稿をクリップボードへ置く（受け手のアプリがコピーしたのと同じ。裏方の受け渡しのページを通す） */
async function 置く(h, 封筒) {
  await h.inWorker((t) => クリップボードに頼む({ type: "write", text: t }), JSON.stringify(封筒));
}

/**
 * ツールバーのアイコンを押す（CDP の Extensions.triggerAction。上の頭のコメント）。
 * 押す先はタブの target（ページの target では「tab target でないと押せない」と断られる）
 */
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

/** 貼り込みの結果の知らせ（押した記録に書かれる最後の1件）を待つ */
async function 知らせを待つ(h, { timeout = 15_000 } = {}) {
  return waitUntil(
    async () => (await h.readWatch()).filter((e) => e.kind === "notify" && !e.id && /貼り込み|入れられ/.test(e.title || "")).at(-1) || null,
    { what: "貼り込みの結果の知らせ", timeout }
  );
}

/** 本文の欄の直下の並び（タグと字）。画像は src の頭だけ */
async function 本文の並び(ページ) {
  return ページ.evaluate(() =>
    Array.from(document.querySelector("div.ProseMirror").children).map((c) => {
      const img = c.querySelector("img");
      return {
        tag: c.tagName,
        text: c.textContent,
        src: img ? (img.getAttribute("src").startsWith("https://assets.st-note.com/") ? "assets" : img.getAttribute("src").split(":")[0]) : undefined,
      };
    })
  );
}

const 題の字 = (ページ) => ページ.inputValue('textarea[placeholder="記事タイトル"]');
const 見本の記録 = (ページ) => ページ.evaluate(() => ({ ...window.見本の記録 }));

describe("note の貼り込み（1.2.0）", () => {
  it("機械から裏方を直に呼んだだけでは activeTab の許しが出ず、「まだ動いていません」を知らせて何もしない", () =>
    withHelper(async (h) => {
      const 番号たち = async () => (await h.inWorker(() => chrome.tabs.query({}))).map((t) => t.id);
      const 前 = new Set(await 番号たち());
      const ページ = await 開く(h);
      const tabId = await waitUntil(async () => (await 番号たち()).filter((id) => !前.has(id)).at(-1) || null, { what: "note のタブ" });
      await 置く(h, { "novelai-post": 1, site: "note", title: "題", body: "本文" });
      await h.inWorker(({ id, url }) => 実行する({ id, url, active: true }, url), { id: tabId, url: PAGES.noteEdit });
      const 知らせ = await 知らせを待つ(h);
      expect(知らせ.message).toContain(Messages.PAGE.notReady);
      expect(await 題の字(ページ)).toBe("");
      expect(await 見本の記録(ページ)).toEqual({ 文の貼り付け: 0, 画像の貼り付け: 0, 上げた: 0 });
    }));

  it("文だけの原稿：題と本文が入り、決めたタグ（見出し・段落・太字・引用・区切り線）が残り、知らないタグは外れる", () =>
    withHelper(async (h) => {
      const ページ = await 開く(h);
      await 置く(h, {
        "novelai-post": 1,
        site: "note",
        title: "第1話 春の雨",
        body: "大見出し\n一段落目 太字\n引用\n終わり",
        html:
          "<h2>大見出し</h2><p>一段落目 <strong>太字</strong><span>（包み）</span></p>" +
          "<blockquote><p>引用</p></blockquote><hr><p>終わり</p><script>window.入った = true;</script>",
      });
      await 押す(h, ページ);
      const 知らせ = await 知らせを待つ(h);
      expect(知らせ.title).toBe("貼り込みました");
      expect(知らせ.message).toContain(Messages.pasteFilledNote({}));
      expect(await 題の字(ページ)).toBe("第1話 春の雨");
      expect((await 本文の並び(ページ)).map((c) => [c.tag, c.text])).toEqual([
        ["H2", "大見出し"],
        ["P", "一段落目 太字（包み）"],
        ["BLOCKQUOTE", "引用"],
        ["HR", ""],
        ["P", "終わり"],
      ]);
      const 中身 = await ページ.evaluate(() => document.querySelector("div.ProseMirror").innerHTML);
      expect(中身).toContain("<strong>太字</strong>");
      expect(中身).not.toMatch(/<span|<script/);
      expect(await ページ.evaluate(() => window.入った === true)).toBe(false);
      expect(await 見本の記録(ページ)).toEqual({ 文の貼り付け: 1, 画像の貼り付け: 0, 上げた: 0 });
    }));

  it("html の無い原稿：続く行は段落の中の改行、空の行で段落が分かれて入る", () =>
    withHelper(async (h) => {
      const ページ = await 開く(h);
      await 置く(h, { "novelai-post": 1, site: "note", title: "題", body: "一行目\n二行目\n\n四行目" });
      await 押す(h, ページ);
      expect((await 知らせを待つ(h)).title).toBe("貼り込みました");
      const 並び = (await 本文の並び(ページ)).map((c) => [c.tag, c.text]);
      expect(並び.filter(([, t]) => t !== "")).toEqual([
        ["P", "一行目二行目"],
        ["P", "四行目"],
      ]);
      expect(await ページ.evaluate(() => Array.from(document.querySelectorAll("div.ProseMirror p")).find((p) => p.textContent !== "").innerHTML)).toBe("一行目<br>二行目");
    }));

  it("画像つきの原稿：目印の位置に画像が1枚ずつ入り、note のサーバーのアドレスに変わってから目印が消える", () =>
    withHelper(async (h) => {
      const ページ = await 開く(h, { 上げる遅れms: 800 });
      // 目印が消えた時に、その画像がもう上がっていたかを、変わるたびに控える（見本のページの中だけで数える）
      await ページ.evaluate(() => {
        window.見張り = [];
        const 欄 = document.querySelector("div.ProseMirror");
        new MutationObserver(() => {
          const 字 = 欄.textContent;
          window.見張り.push({
            目印1: 字.includes("〔画像1をここに〕"),
            目印2: 字.includes("〔画像2をここに〕"),
            上がった: Array.from(欄.querySelectorAll("img")).filter((i) => i.getAttribute("src").startsWith("https://assets.st-note.com/")).length,
          });
        }).observe(欄, { childList: true, subtree: true, characterData: true, attributes: true });
      });
      await 置く(h, {
        "novelai-post": 1,
        site: "note",
        title: "挿絵つき",
        body: "前の段落\n見出し\n後ろの段落",
        html: '<img data-ref="1"><p>前の段落</p><img data-ref="2"><h2>見出し</h2><p>後ろの段落</p>',
        images: [
          { ref: "1", mime: "image/png", data: 小さな画像 },
          { ref: "2", mime: "image/png", data: 小さな画像 },
        ],
      });
      await 押す(h, ページ);
      const 知らせ = await 知らせを待つ(h, { timeout: 60_000 });
      expect(知らせ.title).toBe("貼り込みました");
      expect(知らせ.message).toContain("画像（2枚）は、note の画面を通して note のサーバーへ送られました。");
      expect(知らせ.message).not.toContain("30秒");
      expect(await 題の字(ページ)).toBe("挿絵つき");
      // いちばん上の目印は空の段落が1つ残る（fill.js の removeMarker。設計書6章の12）。
      // 2枚目の目印は消えて、画像が前の段落と見出しの間に入る
      expect((await 本文の並び(ページ)).map((c) => [c.tag, c.text, c.src])).toEqual([
        ["P", "", undefined],
        ["FIGURE", "", "assets"],
        ["P", "前の段落", undefined],
        ["FIGURE", "", "assets"],
        ["H2", "見出し", undefined],
        ["P", "後ろの段落", undefined],
      ]);
      expect(await 見本の記録(ページ)).toEqual({ 文の貼り付け: 1, 画像の貼り付け: 2, 上げた: 2 });
      // 目印は、その画像が上がる前には消えていない
      const 見張り = await ページ.evaluate(() => window.見張り);
      expect(見張り.length).toBeGreaterThan(0);
      for (const v of 見張り) {
        if (!v.目印1) expect(v.上がった).toBeGreaterThanOrEqual(1);
        if (!v.目印2) expect(v.上がった).toBeGreaterThanOrEqual(2);
      }
    }));

  for (const [名, 中身] of [
    ["字", "<p>書きかけの本文</p>"],
    ["画像", '<figure contenteditable="false"><img src="https://assets.st-note.com/production/uploads/images/0/mae.png"><figcaption></figcaption></figure>'],
  ]) {
    it(`本文の欄にすでに${名}があれば、題にも本文にも触らずに止め、そう知らせる`, () =>
      withHelper(async (h) => {
        const ページ = await 開く(h);
        await ページ.evaluate((html) => {
          document.querySelector("div.ProseMirror").innerHTML = html;
        }, 中身);
        const 前の本文 = await ページ.evaluate(() => document.querySelector("div.ProseMirror").innerHTML);
        await 置く(h, { "novelai-post": 1, site: "note", title: "新しい題", body: "新しい本文" });
        await 押す(h, ページ);
        const 知らせ = await 知らせを待つ(h);
        expect(知らせ.title).toBe("入れられませんでした");
        expect(知らせ.message).toContain(Messages.PAGE.pasteBodyNotEmpty);
        expect(await 題の字(ページ)).toBe("");
        expect(await ページ.evaluate(() => document.querySelector("div.ProseMirror").innerHTML)).toBe(前の本文);
        expect(await 見本の記録(ページ)).toEqual({ 文の貼り付け: 0, 画像の貼り付け: 0, 上げた: 0 });
      }));
  }

  /*
    待ちの上限（30秒）を短くする道はテスト用に作らない（製品のコードにテスト専用の道を足さない）。だから30秒かかる
  */
  it("画像がいつまでも仮のままなら、30秒で待ちをやめて目印を残し、そう知らせる（文は全部入っている）", () =>
    withHelper(async (h) => {
      const ページ = await 開く(h, { 上げない: true });
      await 置く(h, {
        "novelai-post": 1,
        site: "note",
        title: "上がらない挿絵",
        body: "前\n後ろ",
        html: '<p>前</p><img data-ref="1"><p>間</p><img data-ref="2"><p>後ろ</p>',
        images: [
          { ref: "1", mime: "image/png", data: 小さな画像 },
          { ref: "2", mime: "image/png", data: 小さな画像 },
        ],
      });
      const 押した時 = Date.now();
      await 押す(h, ページ);
      const 知らせ = await 知らせを待つ(h, { timeout: 60_000 });
      const かかった = Date.now() - 押した時;
      expect(かかった).toBeGreaterThanOrEqual(29_000);
      expect(知らせ.title).toBe("貼り込みました");
      expect(知らせ.message).toContain(Messages.pasteFilledNote({ placed: 0, stoppedAtImage: 1, stopReason: "timeout" }));
      expect(知らせ.message).not.toContain("送られました");
      expect(await 題の字(ページ)).toBe("上がらない挿絵");
      // 1枚目は仮の画像のまま目印の後ろに残り、2枚目は貼っていない。目印は2つとも残る
      expect((await 本文の並び(ページ)).map((c) => [c.tag, c.text, c.src])).toEqual([
        ["P", "前", undefined],
        ["P", "〔画像1をここに〕", undefined],
        ["FIGURE", "", "blob"],
        ["P", "間", undefined],
        ["P", "〔画像2をここに〕", undefined],
        ["P", "後ろ", undefined],
      ]);
      expect(await 見本の記録(ページ)).toEqual({ 文の貼り付け: 1, 画像の貼り付け: 1, 上げた: 0 });
    }));
});

/**
 * note の扉絵（見出し画像。1.3.0）。作者の答え（2026-12-12「その形で作る」）：題の上の絵のボタンへ画像を落とし、
 * 切り抜きの画面まで出す。ボタンは押さない。［保存］は作者が押す。見本のボタンも、本物と同じくプログラムの押しでは開かない。
 * 本物の note で落とす形が効くことは、2026-12-12 に作者の Chrome（アイコンを指で押した流れ）で確かめた
 */
describe("note の扉絵（1.3.0）", () => {
  const 扉絵の記録 = (ページ) => ページ.evaluate(() => ({ ...window.扉絵の記録 }));

  it("扉絵つきの原稿：本文を入れたあと、絵のボタンへ画像を落とし、切り抜きの画面まで出す（押さない）", () =>
    withHelper(async (h) => {
      const ページ = await 開く(h);
      await 置く(h, { "novelai-post": 1, site: "note", title: "扉絵つき", body: "本文", cover: { mime: "image/png", data: 小さな画像 } });
      await 押す(h, ページ);
      const 知らせ = await 知らせを待つ(h);
      expect(知らせ.title).toBe("貼り込みました");
      expect(知らせ.message).toContain(Messages.coverPlacedNote);
      expect(await 題の字(ページ)).toBe("扉絵つき");
      expect(await 扉絵の記録(ページ)).toEqual({ 押された: 0, 落とされた: 1, 種類: "image/png" });
      // 切り抜きの画面は開いたまま（［保存］は作者が押す）
      expect(await ページ.locator(".crop button", { hasText: "保存" }).count()).toBe(1);
      // 左の AI の欄の同じ形のボタンには触れない（見本は数えないが、押した・落とした出来事が来ればここで分かる）
      expect((await 見本の記録(ページ)).文の貼り付け).toBe(1);
    }));

  it("もう扉絵がある記事には落とさず、本文は入れて、そう知らせる", () =>
    withHelper(async (h) => {
      const ページ = await 開く(h);
      await ページ.evaluate(() => window.扉絵を置く());
      await 置く(h, { "novelai-post": 1, site: "note", title: "扉絵あり", body: "本文", cover: { mime: "image/png", data: 小さな画像 } });
      await 押す(h, ページ);
      const 知らせ = await 知らせを待つ(h);
      expect(知らせ.title).toBe("貼り込みました");
      expect(知らせ.message).toContain(Messages.coverRejectedNote("exists"));
      expect(await 題の字(ページ)).toBe("扉絵あり");
      expect(await 扉絵の記録(ページ)).toEqual({ 押された: 0, 落とされた: 0, 種類: "" });
    }));
});
