/**
 * note の記事のバックアップ（1.4.0）を、拡張を読み込んだブラウザでなぞる（画面の自動テスト）。
 *
 * 作者の直の一言（2026-12-13）「私が開いた画面で押したときだけ既存の記事とマガジンの一覧を読む」。
 * 作者の答え（同じ日）「一覧では公開中だけ渡す」「公開画面で押したときだけ、登録したアカウントの記事を読む」。
 * 作者の答え（2026-12-17 夕）「note の4つの画面では、アイコンの説明も『note から読む』にそろえる」。
 *
 * 見本は test/e2e/fixtures/ の note-notes.html（自分の記事の一覧）・note-magazines.html（マガジンの一覧）・
 * note-magazine.html（マガジン。開いた直後は5件のうち3件だけ並ぶ）・note-article.html（記事の公開画面）。
 * どれも本物の写しではなく、読み取り係（content/noteBackupRead.js）が当てにしている形だけを真似た。アカウント名は架空
 * （sample_writer が本人、other_writer が登録していない別のアカウント）。
 *
 * ## アイコンの押し方
 * test/e2e/note.test.js の頭のコメントと同じ：note.com は manifest の入る範囲に無く、押したときだけ押したタブへ係を入れる。
 * 機械から裏方を直に呼んでも activeTab の許しが出ないので、CDP の `Extensions.triggerAction`（ツールバーのアイコンを
 * 押したのと同じ道）で押す。
 *
 * ## 確かめ方
 * - クリップボードへ置いたものは、裏方の見張りの記録（clipboardWrite）で見る。OS のクリップボードは共有なので読み戻さない。
 *   「クリップボードを変えない」は、押したあとに記録が1件も増えないことで見る
 * - 係が入ったかはページの側からは見えない（係は拡張の世界に入る）。読まなかったことは、知らせの文・置いた記録・
 *   登録（chrome.storage.local の noteAccounts）が変わらないことで見る
 * - 封筒の readAt は毎回変わるので、形だけ確かめて外して比べる
 *
 * ## ここで確かめないこと（作者の Chrome で残る）
 * - 本物の note の画面の形（見本は 2026-12-13 に読んだ形の真似）。マガジンの「下まで送ると残りが出る」の本物の動き
 * - アイコンを指で押したとき（CDP ではなく）に同じく許しが出るか
 * - 押す前のタブのアイコンの説明（note.com に入らないので、押すまでは既定の説明のまま）
 */
import { describe, expect, it } from "vitest";
import { Actions, Messages, PAGES, waitUntil, withHelper } from "./support/helperBrowser.js";

const 本人 = "sample_writer";
/** 押したあとのアイコンの説明（作者の答え 2026-12-17 夕の言葉のまま） */
const note説明 = "統合小説執筆環境ヘルパー：note の記事のバックアップ";

/** 見本のページを新しいタブで開き、そのタブの番号も引く（アイコンの説明を読むため。accesses.test.js と同じ引き方） */
async function 開く(h, url) {
  const 番号たち = async () => (await h.inWorker(() => chrome.tabs.query({}))).map((t) => t.id);
  const 前 = new Set(await 番号たち());
  const ページ = await h.open(url);
  const tabId = await waitUntil(async () => (await 番号たち()).filter((id) => !前.has(id)).at(-1) || null, { what: `${url} のタブ` });
  return { ページ, tabId };
}

/**
 * ツールバーのアイコンを押す（CDP の Extensions.triggerAction。test/e2e/note.test.js の 押す と同じ）。
 * 押す先はタブの target。同じ URL のタブを同時に2つ開かないこと（URL でタブを探すため）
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

/** 前の押しが終わるまで待つ（終わる前に押すと「まだ前の分を処理しています」になる） */
async function 前の押しを待つ(h) {
  await waitUntil(async () => (await h.inWorker(() => 処理中)) === false, { what: "前の押しが終わる" });
}

/**
 * 押して、この押しの note の知らせ（題「note から読みました／読めませんでした」）を待つ。
 * 押す前の記録の件数を控え、それより後だけを見る（前の押しの知らせを拾わない）。
 * @returns {Promise<{知らせ:{title:string,message:string}, 置いた:string[]}>} 置いた＝この押しでクリップボードへ置いたもの
 */
async function 押して知らせを待つ(h, ページ, { timeout = 15_000 } = {}) {
  await 前の押しを待つ(h);
  await h.watch();
  const 前 = (await h.readWatch()).length;
  await 押す(h, ページ);
  const 知らせ = await waitUntil(
    async () => (await h.readWatch()).slice(前).find((e) => e.kind === "notify" && /^note から/.test(e.title || "")) || null,
    { what: "note の知らせ", timeout }
  );
  // 置くのは知らせの前（置けてから知らせる）。知らせが来た時点で、この押しの置いた分は全部記録にある
  const 置いた = (await h.readWatch())
    .slice(前)
    .filter((e) => e.kind === "clipboardWrite")
    .map((e) => e.text);
  return { 知らせ, 置いた };
}

/** 置いた封筒を読み、readAt を確かめて外す */
function 封筒を読む(text) {
  const { readAt, ...残り } = JSON.parse(text);
  expect(typeof readAt).toBe("string");
  expect(Number.isNaN(Date.parse(readAt))).toBe(false);
  return 残り;
}

const 登録 = async (h) => (await h.storage(["noteAccounts"])).noteAccounts;
const アイコンの説明 = (h, tabId) => h.inWorker((id) => chrome.action.getTitle({ tabId: id }), tabId);
const 説明を待つ = (h, tabId) =>
  waitUntil(async () => (await アイコンの説明(h, tabId)) === note説明, { what: "アイコンの説明が「note の記事のバックアップ」になる" });

/** 自分の記事の一覧で押して、本人のアカウントを登録する（ほかの画面の前置き） */
async function 一覧で登録する(h) {
  const { ページ, tabId } = await 開く(h, PAGES.noteNotes);
  const { 知らせ } = await 押して知らせを待つ(h, ページ);
  expect(知らせ.title).toBe("note から読みました");
  expect((await 登録(h)).accounts.map((a) => a.name)).toEqual([本人]);
  // 印を付ける（説明の付け直し）は押しの最後。ここまで待てば、次の押しが「処理中」に当たらない
  await 説明を待つ(h, tabId);
  await 前の押しを待つ(h);
}

describe("note のバックアップ（1.4.0）", () => {
  it("「統合小説執筆環境へ渡す」を入れて押すと、置いたあと受け手の合図（import-note）へ、押したタブを向ける", () =>
    withHelper(async (h) => {
      // 切ったままなら合図は出ない（新しく入れた方の既定）
      const 一つ目 = await 開く(h, PAGES.noteNotes);
      await 押して知らせを待つ(h, 一つ目.ページ);
      await 説明を待つ(h, 一つ目.tabId);
      await 前の押しを待つ(h);
      expect((await h.readWatch()).filter((e) => e.kind === "signal")).toEqual([]);

      const 説明 = await h.openOptions();
      await 説明.check("#hand-to-ide");
      await 説明.waitForFunction(() => /オンにしました/.test(document.getElementById("toggle-result").textContent || ""));
      await 説明.close();

      const { ページ, tabId } = await 開く(h, PAGES.noteArticle);
      const { 知らせ, 置いた } = await 押して知らせを待つ(h, ページ);
      expect(置いた).toHaveLength(1);
      expect(知らせ.message).toBe(Messages.messageForNoteBackupCopied(JSON.parse(置いた[0]), { handed: true }));
      const 合図 = await waitUntil(async () => (await h.readWatch()).find((e) => e.kind === "signal") || null, { what: "受け手の合図" });
      expect(合図.tabId).toBe(tabId);
      expect(合図.url).toBe(Actions.VSCODE_NOTE_URL);
    }));

  it("自分の記事の一覧で押すと、公開中の記事だけの封筒を置き、アカウントを登録し、アイコンの説明を「note の記事のバックアップ」にする", () =>
    withHelper(async (h) => {
      expect(await 登録(h)).toBeUndefined();
      const { ページ, tabId } = await 開く(h, PAGES.noteNotes);
      // 押す前は URL が分からないので、note の説明ではない
      expect(await アイコンの説明(h, tabId)).not.toBe(note説明);

      const { 知らせ, 置いた } = await 押して知らせを待つ(h, ページ);
      expect(置いた).toHaveLength(1);
      const 封筒 = 封筒を読む(置いた[0]);
      // 下書き（番号が画面に出ていない）の2件は入らない。同じ記事への2本のリンクは1件に数える
      expect(封筒).toEqual({
        "novelai-note-backup": 1,
        kind: "list",
        account: 本人,
        articles: [
          { id: "n1a2b3c4d5e6f", title: "第1話 春の雨", date: "2026年11月28日 16:16" },
          { id: "n2b3c4d5e6f7a", title: "第2話 夏の窓", date: "2026年11月20日 9:05" },
          { id: "n3c4d5e6f7a8b", title: "あとがき", date: "2026年11月1日 21:00" },
        ],
      });
      expect(知らせ.title).toBe("note から読みました");
      expect(知らせ.message).toBe(Messages.messageForNoteBackupCopied(JSON.parse(置いた[0]), { registered: 本人 }));
      expect(知らせ.message).toContain(Messages.NOTE_BACKUP.registered(本人));

      const 登録した = await 登録(h);
      expect(登録した.accounts).toHaveLength(1);
      expect(登録した.accounts[0].name).toBe(本人);
      expect(Number.isNaN(Date.parse(登録した.accounts[0].at))).toBe(false);

      expect(await 説明を待つ(h, tabId)).toBe(true);
    }));

  it("登録したあと、そのアカウントの記事の公開画面で押すと、題・本文・画像と扉絵のアドレス・公開日時を封筒に入れる", () =>
    withHelper(async (h) => {
      await 一覧で登録する(h);
      const { ページ, tabId } = await 開く(h, PAGES.noteArticle);
      const { 知らせ, 置いた } = await 押して知らせを待つ(h, ページ);
      expect(置いた).toHaveLength(1);
      // 本文は貼り込みと同じタグだけに組み直す（属性は外れ、b は strong に。画像は札とアドレスの組。書き手のアイコンとコメントは入らない）
      expect(封筒を読む(置いた[0])).toEqual({
        "novelai-note-backup": 1,
        kind: "article",
        account: 本人,
        id: "n1a2b3c4d5e6f",
        title: "第1話 春の雨",
        html: '<h2>雨の朝</h2><p>傘を<strong>忘れた</strong>。</p><figure><img data-ref="1"><figcaption></figcaption></figure><p>駅まで走った。</p>',
        images: [{ ref: "1", url: "https://assets.st-note.com/production/uploads/images/1/sample_a.png?width=800" }],
        cover: "https://assets.st-note.com/production/uploads/images/9/cover_sample.png",
        date: "2026-11-28T16:16:35.000+09:00",
      });
      expect(知らせ.title).toBe("note から読みました");
      expect(知らせ.message).toBe(Messages.messageForNoteBackupCopied(JSON.parse(置いた[0]), {}));
      expect(await 説明を待つ(h, tabId)).toBe(true);
      // 2度目の登録はしない（前からあるので知らせにも添えない）
      expect(知らせ.message).not.toContain(Messages.NOTE_BACKUP.registered(本人));
    }));

  it("登録が1つも無いとき、記事の公開画面で押しても読まず、クリップボードを変えず、一覧で押すよう知らせる", () =>
    withHelper(async (h) => {
      const { ページ } = await 開く(h, PAGES.noteArticle);
      const { 知らせ, 置いた } = await 押して知らせを待つ(h, ページ);
      expect(知らせ.title).toBe("note から読み取れませんでした");
      expect(知らせ.message).toBe(Messages.NOTE_BACKUP.noAccount);
      expect(置いた).toEqual([]);
      expect(await 登録(h)).toBeUndefined();
    }));

  it("登録していない別のアカウントの記事の公開画面では読まず、クリップボードを変えず、登録も増やさない", () =>
    withHelper(async (h) => {
      await 一覧で登録する(h);
      const { ページ } = await 開く(h, PAGES.noteArticleOther);
      const { 知らせ, 置いた } = await 押して知らせを待つ(h, ページ);
      expect(知らせ.title).toBe("note から読み取れませんでした");
      expect(知らせ.message).toBe(Messages.NOTE_BACKUP.otherAccount);
      expect(置いた).toEqual([]);
      expect((await 登録(h)).accounts.map((a) => a.name)).toEqual([本人]);
    }));

  it("マガジンの一覧で押すと、そのアカウントのマガジンだけ（件数が出ていれば件数も）を封筒に入れる", () =>
    withHelper(async (h) => {
      await 一覧で登録する(h);
      const { ページ, tabId } = await 開く(h, PAGES.noteMagazines);
      const { 知らせ, 置いた } = await 押して知らせを待つ(h, ページ);
      expect(置いた).toHaveLength(1);
      // フォロー中の別のアカウントのマガジンは入らない。件数の出ていないマガジンは count を欄ごと入れない
      expect(封筒を読む(置いた[0])).toEqual({
        "novelai-note-backup": 1,
        kind: "magazines",
        account: 本人,
        magazines: [
          { id: "m1a2b3c4d5e6f", title: "連載『春の雨』", count: 5 },
          { id: "m4d5e6f7a8b9c", title: "創作の覚え書き", count: 12 },
          { id: "m7a8b9c0d1e2f", title: "お知らせ" },
        ],
      });
      expect(知らせ.title).toBe("note から読みました");
      expect(知らせ.message).toBe(Messages.messageForNoteBackupCopied(JSON.parse(置いた[0]), {}));
      expect(await 説明を待つ(h, tabId)).toBe(true);
    }));

  it("マガジンにまだ並んでいない記事があれば「下まで送って」と添え、送ってから押すと全部を封筒に入れる", () =>
    withHelper(async (h) => {
      await 一覧で登録する(h);
      const { ページ, tabId } = await 開く(h, PAGES.noteMagazine);

      // 開いた直後：5件のうち3件だけ（1件は別のアカウントの記事。脇の別のマガジンの記事は入らない）
      const 一回目 = await 押して知らせを待つ(h, ページ);
      expect(一回目.置いた).toHaveLength(1);
      expect(封筒を読む(一回目.置いた[0])).toEqual({
        "novelai-note-backup": 1,
        kind: "magazine",
        account: 本人,
        id: "m1a2b3c4d5e6f",
        title: "連載『春の雨』",
        total: 5,
        articles: [
          { id: "n1a2b3c4d5e6f", title: "第1話 春の雨", own: true },
          { id: "n2b3c4d5e6f7a", title: "第2話 夏の窓", own: true },
          { id: "n9f8e7d6c5b4a", title: "寄稿：雨の日の話", own: false, account: "other_writer" },
        ],
      });
      expect(一回目.知らせ.title).toBe("note から読みました");
      expect(一回目.知らせ.message).toContain(Messages.NOTE_BACKUP.partial);
      expect(一回目.知らせ.message).toBe(Messages.messageForNoteBackupCopied(JSON.parse(一回目.置いた[0]), { partial: true }));
      expect(await 説明を待つ(h, tabId)).toBe(true);

      // 作者が下まで送った（見本は残りの2件を足す。係は自分では送らない）
      await ページ.evaluate(() => window.下まで送る());
      const 二回目 = await 押して知らせを待つ(h, ページ);
      expect(二回目.置いた).toHaveLength(1);
      const 封筒 = 封筒を読む(二回目.置いた[0]);
      expect(封筒.total).toBe(5);
      expect(封筒.articles.map((a) => a.id)).toEqual(["n1a2b3c4d5e6f", "n2b3c4d5e6f7a", "n9f8e7d6c5b4a", "n4d5e6f7a8b9c", "n5e6f7a8b9c0d"]);
      expect(封筒.articles.slice(3)).toEqual([
        { id: "n4d5e6f7a8b9c", title: "第3話 秋の道", own: true },
        { id: "n5e6f7a8b9c0d", title: "第4話 冬の灯", own: true },
      ]);
      expect(二回目.知らせ.message).not.toContain(Messages.NOTE_BACKUP.partial);
    }));

  it("記事の編集画面（editor.note.com）は今までどおり貼り込みで、バックアップにはならない", () =>
    withHelper(async (h) => {
      const ページ = await h.open(PAGES.noteEdit);
      await h.inWorker((t) => クリップボードに頼む({ type: "write", text: t }), JSON.stringify({ "novelai-post": 1, site: "note", title: "題", body: "本文" }));
      await 前の押しを待つ(h);
      await h.watch();
      const 前 = (await h.readWatch()).length;
      await 押す(h, ページ);
      const 知らせ = await waitUntil(
        async () => (await h.readWatch()).slice(前).find((e) => e.kind === "notify" && /貼り込み|入れられ|^note から/.test(e.title || "")) || null,
        { what: "押した結果の知らせ" }
      );
      expect(知らせ.title).toBe("貼り込みました");
      expect(await ページ.inputValue('textarea[placeholder="記事タイトル"]')).toBe("題");
      const この押し = (await h.readWatch()).slice(前);
      expect(この押し.filter((e) => e.kind === "notify" && /^note から/.test(e.title || ""))).toEqual([]);
      expect(この押し.filter((e) => e.kind === "clipboardWrite" && e.text.includes("novelai-note-backup"))).toEqual([]);
      expect(await 登録(h)).toBeUndefined();
    }));
});
