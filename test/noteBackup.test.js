import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

/**
 * note の記事のバックアップの封筒 `novelai-note-backup`（1.4.0）。
 *
 * 作者の直の一言（2026-12-13）「私が開いた画面で押したときだけ既存の記事とマガジンの一覧を読む」。
 * 作者の答え（同じ日）「一覧では公開中だけ渡す」。封筒の形は統合と決めた（docs/実装の残り.md。統合の返事 2026-12-13 の6つを含む）。
 * ここでは、どの画面か（アドレスだけで決める）と、封筒の組み立て・上限・崩れの扱いを確かめる。画面から読む所は content/noteBackupRead.js。
 */
const require = createRequire(import.meta.url);
const B = require("../common/noteBackup.js");

const 時刻 = "2026-12-13T15:00:00+09:00";

describe("どの画面か（アドレスだけで決める）", () => {
  it("自分の記事の一覧・マガジンの一覧・マガジン・記事の編集画面を見分ける", () => {
    expect(B.classifyNotePage("https://note.com/notes")).toEqual({ kind: "list" });
    expect(B.classifyNotePage("https://note.com/notes/")).toEqual({ kind: "list" });
    expect(B.classifyNotePage("https://note.com/project_hisa/magazines")).toEqual({ kind: "magazines", account: "project_hisa" });
    expect(B.classifyNotePage("https://note.com/project_hisa/m/m600ca8c513a9")).toEqual({
      kind: "magazine",
      account: "project_hisa",
      id: "m600ca8c513a9",
    });
    expect(B.classifyNotePage("https://note.com/project_hisa/n/n1f45b71f797f")).toEqual({ kind: "article", account: "project_hisa", id: "n1f45b71f797f" });
    // 記事は公開画面で読む（作者の答え 2026-12-13「公開画面で押したときだけ、登録したアカウントの記事を読む」）。編集画面は貼り込みだけ
    expect(B.classifyNotePage("https://editor.note.com/notes/n1f45b71f797f/edit/")).toBeNull();
  });

  it("ほかの画面・ほかのサイト・形の違うアドレスでは何もしない", () => {
    for (const url of [
      "https://note.com/",
      "https://note.com/notes/new",
      "https://note.com/notes/rated",
      "https://note.com/project_hisa",
      "https://note.com/project_hisa/n/n1f45b71f797f/comments",
      "https://editor.note.com/new",
      "http://note.com/notes",
      "https://example.com/notes",
      "https://note.com.example.com/notes",
      "不正なアドレス",
    ]) {
      expect(B.classifyNotePage(url), url).toBeNull();
    }
  });
});

describe("封筒を組み立てる", () => {
  it("記事：番号・題・本文の HTML・画像と扉絵のアドレス・読んだ時刻", () => {
    const r = B.makeBackupEnvelope(
      "article",
      {
        id: "n1f45b71f797f",
        title: "　サポートAI　",
        html: "<h2>見出し</h2><p>本文</p>",
        images: [{ ref: "1", url: "https://assets.st-note.com/production/uploads/images/1/a.png" }],
        cover: "https://assets.st-note.com/production/uploads/images/2/b.png",
      },
      時刻
    );
    expect(r).toEqual({
      ok: true,
      envelope: {
        "novelai-note-backup": 1,
        kind: "article",
        readAt: 時刻,
        id: "n1f45b71f797f",
        title: "サポートAI",
        html: "<h2>見出し</h2><p>本文</p>",
        images: [{ ref: "1", url: "https://assets.st-note.com/production/uploads/images/1/a.png" }],
        cover: "https://assets.st-note.com/production/uploads/images/2/b.png",
      },
    });
  });

  it("記事の公開日時（time の datetime）は形が合えば添える", () => {
    const 基 = { id: "n1f45b71f797f", title: "題", html: "<p>x</p>" };
    expect(B.makeBackupEnvelope("article", { ...基, date: "2026-11-28T16:16:35.000+09:00" }, 時刻).envelope.date).toBe("2026-11-28T16:16:35.000+09:00");
    expect(B.makeBackupEnvelope("article", { ...基, date: "<script>" }, 時刻).envelope).not.toHaveProperty("date");
  });

  it("読めなかった欄は 0 や空にせず欄ごと入れない（扉絵・画像・アカウント）", () => {
    const r = B.makeBackupEnvelope("article", { id: "n1f45b71f797f", title: "題", html: "<p>本文</p>", images: [] }, 時刻);
    expect(r.ok).toBe(true);
    expect(r.envelope).not.toHaveProperty("images");
    expect(r.envelope).not.toHaveProperty("cover");
    expect(r.envelope).not.toHaveProperty("account");
  });

  it("記事の一覧：公開中の記事だけ（作者の答え）。アカウントは記事のアドレスから", () => {
    const r = B.makeBackupEnvelope(
      "list",
      {
        account: "project_hisa",
        articles: [
          { id: "n1f45b71f797f", title: "公開の記事", date: "2026年11月28日 16:16" },
          { id: "n299fcd97153c", title: "二つめ" },
        ],
      },
      時刻
    );
    expect(r.ok).toBe(true);
    expect(r.envelope).toEqual({
      "novelai-note-backup": 1,
      kind: "list",
      readAt: 時刻,
      account: "project_hisa",
      articles: [
        { id: "n1f45b71f797f", title: "公開の記事", date: "2026年11月28日 16:16" },
        { id: "n299fcd97153c", title: "二つめ" },
      ],
    });
  });

  it("マガジンの一覧：番号・名前・件数", () => {
    const r = B.makeBackupEnvelope(
      "magazines",
      { account: "project_hisa", magazines: [{ id: "mff7bf9fbbecd", title: "小説論", count: 50 }, { id: "m0051e22cf421", title: "自作小説連動企画" }] },
      時刻
    );
    expect(r.ok).toBe(true);
    expect(r.envelope.magazines).toEqual([{ id: "mff7bf9fbbecd", title: "小説論", count: 50 }, { id: "m0051e22cf421", title: "自作小説連動企画" }]);
  });

  it("マガジン：記事の並び。本人の記事かはアカウントで決める（他人の記事は own: false）", () => {
    const r = B.makeBackupEnvelope(
      "magazine",
      {
        account: "project_hisa",
        id: "m600ca8c513a9",
        title: "統合小説執筆環境",
        total: 12,
        articles: [
          { id: "n1f45b71f797f", title: "自分の", account: "project_hisa" },
          { id: "n0000aaaa1111", title: "他人の", account: "someone_else" },
        ],
      },
      時刻
    );
    expect(r.ok).toBe(true);
    expect(r.envelope).toEqual({
      "novelai-note-backup": 1,
      kind: "magazine",
      readAt: 時刻,
      account: "project_hisa",
      id: "m600ca8c513a9",
      title: "統合小説執筆環境",
      total: 12,
      articles: [
        { id: "n1f45b71f797f", title: "自分の", own: true },
        { id: "n0000aaaa1111", title: "他人の", own: false, account: "someone_else" },
      ],
    });
  });
});

describe("記事の編集画面の本文を、貼り込みと同じタグの HTML と画像のアドレスにする", () => {
  // ProseMirror の中身に近い形（2026-12-13 作者の Chrome で、本文の画像3枚・見出し・段落があるのを見た）
  const 本文 =
    '<h2 name="a1" id="a1">見出し</h2><p name="p1" id="p1">前の<b>段落</b></p>' +
    '<figure name="f1" contenteditable="false"><img src="https://assets.st-note.com/production/uploads/images/1/a.png?width=800" alt="" width="620"><figcaption></figcaption></figure>' +
    '<p name="p2">間の段落</p><figure><img src="blob:https://editor.note.com/x"></figure>' +
    '<p>後ろ<script>alert(1)</script></p>';

  it("決めたタグだけに組み直し、画像は札（data-ref）とアドレスの組にする。https でない画像は捨てる", () => {
    const r = B.articleHtmlFromEditor(本文);
    expect(r.images).toEqual([{ ref: "1", url: "https://assets.st-note.com/production/uploads/images/1/a.png?width=800" }]);
    expect(r.html).toBe(
      '<h2>見出し</h2><p>前の<strong>段落</strong></p><figure><img data-ref="1"><figcaption></figcaption></figure><p>間の段落</p><figure></figure><p>後ろ</p>'
    );
  });

  it("本物の note の改行（段落の中の <br>）と箇条書き（li の中の p）は、そのままの形で渡す（2026-12-20）", () => {
    const 本物 = "<p>いち<br>に</p><p>さん<br>よん<br></p><ul><li><p>ご<br>ろく</p></li><li><p></p></li></ul>";
    expect(B.articleHtmlFromEditor(本物).html).toBe(本物);
    expect(B.articleHtmlFromEditor('<p name="a" id="a">いち<br>に</p><ul name="b"><li><p name="c">ご<br/>ろく</p></li></ul>').html).toBe(
      "<p>いち<br>に</p><ul><li><p>ご<br>ろく</p></li></ul>"
    );
  });

  it("取り消し線は <s> にそろえて残す（s・del・strike。統合との約束 2026-12-24）", () => {
    expect(B.articleHtmlFromEditor("<p>前<s>一</s><del>二</del><strike>三</strike>後</p>").html).toBe("<p>前<s>一</s><s>二</s><s>三</s>後</p>");
  });

  it("写せない物（音声・動画・式・表・中身の無い埋め込みの枠）を数え、黙って落とさない（2026-12-24）", () => {
    const 数 = (html) => B.articleHtmlFromEditor(html).dropped;
    expect(数('<p>a</p><audio src="https://x.example/a.mp3"></audio>')).toBe(1);
    expect(数("<p>a</p><video></video>")).toBe(1);
    expect(数("<p>a<math><mi>x</mi></math></p>")).toBe(1);
    // アドレスの読めない埋め込みは写せない（https のアドレスがあればリンクにする。下の件）
    expect(数('<p>a</p><figure data-src="http://example.com/x" embedded-service="x"></figure>')).toBe(1);
    expect(数('<p>a</p><figure embedded-service="x"><iframe src="https://example.com"></iframe></figure>')).toBe(1);
    expect(数('<p>a</p><figure><iframe src="https://example.com"></iframe></figure>')).toBe(1);
    expect(数('<p>a</p><figure><img src="https://assets.st-note.com/a.png"></figure><figure><blockquote><p>引用</p></blockquote></figure>')).toBe(0);
    const 表 = B.articleHtmlFromEditor("<table><tr><td>甲</td><td>乙</td></tr><tr><td>丙</td><td>丁</td></tr></table>");
    expect(表.dropped).toBe(1);
    expect(表.html).toBe("甲 乙 <br>丙 丁 <br>");
  });

  it("埋め込みリンクは、その場所にアドレスのリンクとして残す（D0189。統合の知らせ 2026-12-30）", () => {
    const 読む = (html) => B.articleHtmlFromEditor(html);
    const リンク = '<p><a href="https://example.com/x">https://example.com/x</a></p>';
    // 中身がまだ無い枠・カード（絵と字）・別のページの枠。どれもリンク1つになり、写せなかった数にも画像にも入れない
    for (const 中身 of ["", '<div><a href="https://example.com/x"><strong>題</strong><img src="https://example.com/t.png"></a></div>', '<iframe src="https://example.com/e"></iframe>']) {
      const r = 読む(`<p>前</p><figure name="f" data-src="https://example.com/x" embedded-service="external-article">${中身}</figure><p>後</p>`);
      expect(r, 中身).toEqual({ html: `<p>前</p>${リンク}<p>後</p>`, images: [], dropped: 0 });
    }
    // 名札が無くても、中身の無い枠にアドレスがあればリンクにする
    expect(読む('<figure data-src="https://example.com/x"></figure>').html).toBe(リンク);
    // アドレスの & は崩さず、説明の字は残す
    expect(読む("<figure embedded-service='youtube' data-src='https://example.com/w?a=1&amp;b=2'><figcaption>説明</figcaption></figure>").html).toBe(
      '<p><a href="https://example.com/w?a=1&amp;b=2">https://example.com/w?a=1&amp;b=2</a></p><p>説明</p>'
    );
    // javascript: などはリンクにしない。画像・引用の枠はそのまま
    expect(読む('<p>a</p><figure data-src="javascript:alert(1)" embedded-service="x"></figure>').html).not.toContain("javascript");
    expect(読む('<figure data-src="https://example.com/x"><blockquote><p>引用</p></blockquote></figure>').html).toBe("<figure><blockquote><p>引用</p></blockquote></figure>");
  });

  it("埋め込みリンクだけの記事も渡せる", () => {
    const r = B.articleHtmlFromEditor('<figure data-src="https://example.com/x" embedded-service="x"></figure>');
    expect(B.makeBackupEnvelope("article", { id: "n1f45b71f797f", html: r.html }, "x").ok).toBe(true);
  });

  it("本文に位置の残らない画像は images に入れない（札と1対1。2026-12-24）", () => {
    const r = B.articleHtmlFromEditor('<p>a</p><noscript><img src="https://assets.st-note.com/n.png"></noscript><p><img src="https://assets.st-note.com/b.png"></p>');
    expect([...r.html.matchAll(/data-ref="(\d+)"/g)].map((m) => m[1])).toEqual(r.images.map((i) => i.ref));
    expect(r.images.map((i) => i.url)).toEqual(["https://assets.st-note.com/b.png"]);
  });

  it("ルビの読みに括弧が無ければ足す（本文の字とくっつけない）。rp があればそのまま", () => {
    expect(B.articleHtmlFromEditor("<p><ruby>漢字<rt>かんじ</rt></ruby>だ</p>").html).toBe("<p>漢字（かんじ）だ</p>");
    expect(B.articleHtmlFromEditor("<p><ruby>潮<rp>（</rp><rt>しお</rt><rp>）</rp></ruby></p>").html).toBe("<p>潮（しお）</p>");
  });

  it("字も画像も無い本文は渡さない（前にコピーしたものを消さない）", () => {
    for (const html of ["<p><br></p>", "<figure></figure>", "<p> </p>"]) {
      expect(B.makeBackupEnvelope("article", { id: "n1f45b71f797f", html }, "x")).toEqual({ ok: false, reason: "empty" });
    }
    const 絵だけ = { id: "n1f45b71f797f", html: '<img data-ref="1">', images: [{ ref: "1", url: "https://assets.st-note.com/a.png" }] };
    expect(B.makeBackupEnvelope("article", 絵だけ, "x").ok).toBe(true);
  });

  it("字の実体参照は崩さない（& < > はそのまま字として残る）", () => {
    expect(B.articleHtmlFromEditor("<p>A &amp; B &lt;c&gt;</p>").html).toBe("<p>A &amp; B &lt;c&gt;</p>");
  });
});

describe("崩れと上限", () => {
  it("番号の形が違う記事は並びから外し、1つも残らなければ渡さない", () => {
    const r = B.makeBackupEnvelope("list", { articles: [{ id: "x", title: "崩れ" }, { id: "n1f45b71f797f", title: "正" }] }, 時刻);
    expect(r.envelope.articles).toEqual([{ id: "n1f45b71f797f", title: "正" }]);
    expect(B.makeBackupEnvelope("list", { articles: [{ id: "x", title: "崩れ" }] }, 時刻)).toEqual({ ok: false, reason: "empty" });
    expect(B.makeBackupEnvelope("list", { articles: [] }, 時刻)).toEqual({ ok: false, reason: "empty" });
  });

  it("記事の番号が無い・本文が空の記事は渡さない", () => {
    expect(B.makeBackupEnvelope("article", { title: "題", html: "<p>x</p>" }, 時刻)).toEqual({ ok: false, reason: "bad-id" });
    expect(B.makeBackupEnvelope("article", { id: "n1f45b71f797f", title: "題", html: "" }, 時刻)).toEqual({ ok: false, reason: "empty" });
  });

  it("本文 200万字・画像 20件・題 1000字を超えたら、理由を出して渡さない（novelai-post とそろえる）", () => {
    const 基 = { id: "n1f45b71f797f", title: "題", html: "<p>x</p>" };
    expect(B.makeBackupEnvelope("article", { ...基, html: "<p>" + "あ".repeat(2000000) + "</p>" }, 時刻)).toEqual({ ok: false, reason: "too-large" });
    const 画像 = Array.from({ length: 21 }, (_, i) => ({ ref: String(i + 1), url: `https://assets.st-note.com/x/${i}.png` }));
    expect(B.makeBackupEnvelope("article", { ...基, images: 画像 }, 時刻)).toEqual({ ok: false, reason: "too-many-images" });
    expect(B.makeBackupEnvelope("article", { ...基, title: "あ".repeat(1001) }, 時刻).envelope.title).toHaveLength(1000);
  });

  it("https でない画像・扉絵のアドレスは捨てる（ページの中の blob: や data: を渡さない）", () => {
    const r = B.makeBackupEnvelope(
      "article",
      {
        id: "n1f45b71f797f",
        title: "題",
        html: "<p>x</p>",
        images: [{ ref: "1", url: "blob:https://editor.note.com/x" }, { ref: "2", url: "https://assets.st-note.com/a.png" }],
        cover: "data:image/png;base64,AAAA",
      },
      時刻
    );
    expect(r.envelope.images).toEqual([{ ref: "2", url: "https://assets.st-note.com/a.png" }]);
    expect(r.envelope).not.toHaveProperty("cover");
  });

  it("知らない種類・形の違うアカウント名は渡さない／省く", () => {
    expect(B.makeBackupEnvelope("other", {}, 時刻)).toEqual({ ok: false, reason: "bad-kind" });
    const r = B.makeBackupEnvelope("list", { account: "../x", articles: [{ id: "n1f45b71f797f", title: "正" }] }, 時刻);
    expect(r.envelope).not.toHaveProperty("account");
  });
});

describe("登録したアカウント（作者の答え 2026-12-13「公開画面で押したときだけ、登録したアカウントの記事を読む」）", () => {
  it("崩れた保存は空にし、形の合う名だけを、重ねずに上限まで残す", () => {
    expect(B.normalizeNoteAccounts(undefined)).toEqual({ accounts: [] });
    expect(B.normalizeNoteAccounts({ accounts: "x" })).toEqual({ accounts: [] });
    const 整えた = B.normalizeNoteAccounts({
      accounts: [
        { name: "project_hisa", at: 時刻 },
        { name: "../x", at: 時刻 },
        { name: "Project_Hisa", at: 時刻 },
        { name: "other", at: 1 },
        null,
      ],
    });
    expect(整えた.accounts.map((a) => a.name)).toEqual(["project_hisa", "Project_Hisa", "other"]);
    expect(整えた.accounts[2]).not.toHaveProperty("at");
  });

  it("足すと先頭に来る。同じ名は1つ。上限を超えたら古い方から落とす", () => {
    let s = B.addNoteAccount(undefined, "project_hisa", 時刻);
    expect(s.accounts).toEqual([{ name: "project_hisa", at: 時刻 }]);
    s = B.addNoteAccount(s, "second", 時刻);
    s = B.addNoteAccount(s, "project_hisa", 時刻);
    expect(s.accounts.map((a) => a.name)).toEqual(["project_hisa", "second"]);
    for (let i = 0; i < B.NOTE_ACCOUNTS_MAX + 2; i += 1) {
      s = B.addNoteAccount(s, `a${i}`, 時刻);
    }
    expect(s.accounts).toHaveLength(B.NOTE_ACCOUNTS_MAX);
    expect(s.accounts[0].name).toBe(`a${B.NOTE_ACCOUNTS_MAX + 1}`);
    // 形の合わない名は足さない（前のまま）
    expect(B.addNoteAccount(s, "../x", 時刻)).toEqual(s);
  });

  it("登録したかは、字のとおりに照らす（大文字と小文字も分ける。読まない側に倒す）", () => {
    const s = B.addNoteAccount(undefined, "project_hisa", 時刻);
    expect(B.isNoteAccountRegistered(s, "project_hisa")).toBe(true);
    expect(B.isNoteAccountRegistered(s, "Project_Hisa")).toBe(false);
    expect(B.isNoteAccountRegistered(s, "other")).toBe(false);
    expect(B.isNoteAccountRegistered(undefined, "project_hisa")).toBe(false);
    expect(B.isNoteAccountRegistered(s, undefined)).toBe(false);
  });
});
