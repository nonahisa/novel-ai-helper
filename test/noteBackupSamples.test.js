import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const B = require("../common/noteBackup.js");
const 置き場 = join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "envelopes", "novelai-note-backup");
const 読む = (名) => JSON.parse(readFileSync(join(置き場, 名), "utf8"));

/**
 * 受け手へ渡す見本（docs/envelopes/novelai-note-backup/。設計書4.9の3）。
 *
 * **見本は手で書かない。** ヘルパーの本物の組み立てから作り、形が変わればここが落ちる。
 * 形を変えるときは、先に受け手へ知らせてから `npx vitest run test/noteBackupSamples.test.js -u` で作り直す。
 * 名前・番号・本文はすべて架空。
 */
const 時 = "2026-12-23T14:30:00.000Z";
const 本人 = "sample_writer";
const 記事 = { id: "n1a2b3c4d5e6f", title: "第1話 春の雨" };

const 本文 = [
  '<h2 name="a1">雨の朝</h2>',
  "<p>傘を<b>忘れた</b>、<s>置いてきた</s>。<br>段落の中の改行。</p>",
  "<p><ruby>潮<rt>しお</rt></ruby>の匂い &amp; &lt;記号&gt;</p>",
  "<h3>小見出し</h3>",
  "<ul><li><p>一つめ<br>続き</p></li></ul><ol><li><p>番号つき</p></li></ol>",
  "<figure><blockquote><p>引用の文</p></blockquote><figcaption>出典</figcaption></figure>",
  "<pre><code>コードの1行目\n2行目</code></pre><hr>",
  '<p><a href="https://example.com/page">リンク</a></p>',
  '<figure><img src="https://assets.st-note.com/production/uploads/images/1/sample_a.png?width=800"><figcaption>絵の説明</figcaption></figure>',
].join("");

const 見本 = {
  // 日時の字が読めなかった記事は date が無い
  "list.json": ["list", { account: 本人, articles: [{ ...記事, date: "2026年11月28日 16:16" }, { id: "n2b3c4d5e6f7a", title: "第2話 晴れ間" }] }],
  // 件数を読めなかったマガジンは count が無い
  "magazines.json": ["magazines", { account: 本人, magazines: [{ id: "m0a1b2c3d4e5f", title: "短編集", count: 3 }, { id: "m1b2c3d4e5f6a", title: "日記" }] }],
  // total が3で並びは2件＝まだ全部は並んでいない。2件目はほかの方の記事
  "magazine-partial.json": [
    "magazine",
    { account: 本人, id: "m0a1b2c3d4e5f", title: "短編集", total: 3, articles: [{ ...記事, account: 本人 }, { id: "n9f8e7d6c5b4a", title: "よその記事", account: "other_writer" }] },
  ],
  "article.json": [
    "article",
    { account: 本人, ...記事, ...B.articleHtmlFromEditor(本文), cover: "https://assets.st-note.com/production/uploads/images/9/cover_sample.png", date: "2026-11-28T16:16:35.000+09:00" },
  ],
  // 省いてよい欄が1つも無く、題も読めなかったとき
  "article-minimal.json": ["article", { id: 記事.id, html: "<p>本文だけ</p>" }],
};

describe("note の記事のバックアップの見本", () => {
  for (const [名, [kind, 中身]] of Object.entries(見本)) {
    it(`${名} は、いまのヘルパーが作る封筒そのもの`, async () => {
      const r = B.makeBackupEnvelope(kind, 中身, 時);
      expect(r.ok, r.reason).toBe(true);
      await expect(`${JSON.stringify(r.envelope, null, 2)}\n`).toMatchFileSnapshot(join(置き場, 名));
    });
  }

  it("4つの kind と、省いてよい欄のすべてが見本に出ている", () => {
    const 全部 = Object.keys(見本).map(読む);
    expect(new Set(全部.map((e) => e.kind))).toEqual(new Set(["list", "magazines", "magazine", "article"]));
    const 欄 = new Set(全部.flatMap((e) => [...Object.keys(e), ...(e.articles || e.magazines || []).flatMap((a) => Object.keys(a))]));
    for (const 名 of ["account", "date", "count", "total", "images", "cover", "own"]) expect([...欄], 名).toContain(名);
  });

  it("画像の札と images は1対1で、本文に src や画像の中身は無い", () => {
    const e = 読む("article.json");
    expect([...e.html.matchAll(/data-ref="(\d+)"/g)].map((m) => m[1])).toEqual(e.images.map((i) => i.ref));
    expect(e.html).not.toMatch(/\ssrc=|data:/);
  });
});

/*
  受け手（統合小説執筆環境）が隣のフォルダーにあり、読み口が入っていれば（1.33.0 の予定）、本物に読ませる。
  無ければ飛ばす（test/posted.test.js と同じ考え。場所は NOVELAI_ASSISTANT_DIR で差し替える）。
*/
const 受け手の読み口 = join(
  process.env.NOVELAI_ASSISTANT_DIR || join(dirname(fileURLToPath(import.meta.url)), "..", "..", "novel-ai-assistant"),
  "src",
  "core",
  "noteBackupEnvelope.ts"
);

describe.skipIf(!existsSync(受け手の読み口))("note の記事のバックアップを、受け手の本物の読み口が受け取る", { timeout: 30_000 }, () => {
  const 読ませる = async (封筒) => {
    const { parseNoteBackupClipboard } = await import(/* @vite-ignore */ 受け手の読み口);
    return parseNoteBackupClipboard(typeof 封筒 === "string" ? 封筒 : JSON.stringify(封筒));
  };
  const 作る = (kind, 中身) => {
    const r = B.makeBackupEnvelope(kind, 中身, 時);
    expect(r.ok, r.reason).toBe(true);
    return r.envelope;
  };

  for (const 名 of Object.keys(見本)) {
    it(`見本 ${名} をそのまま受け取る`, async () => {
      const r = await 読ませる(readFileSync(join(置き場, 名), "utf8"));
      expect(r.ok, r.reason).toBe(true);
    });
  }

  it("ヘルパーが渡しうる上限いっぱいの封筒も、受け手が断らない", async () => {
    const 番号 = (頭, i) => 頭 + String(i).padStart(12, "0");
    const 長い題 = "長".repeat(1000);
    const 並び = Array.from({ length: 2000 }, (_, i) => ({ id: 番号("n", i), title: 長い題.slice(0, 20), account: i % 2 ? 本人 : "other_writer" }));
    const 画像 = Array.from({ length: 20 }, (_, i) => ({ ref: String(i + 1), url: `https://assets.st-note.com/${"a".repeat(1900)}${i}.png` }));
    const 札 = 画像.map((i) => `<img data-ref="${i.ref}">`).join("");
    for (const [kind, 中身] of [
      ["list", { account: 本人, articles: 並び.map((a) => ({ id: a.id, title: 長い題, date: "あ".repeat(40) })) }],
      ["magazines", { account: 本人, magazines: 並び.map((_, i) => ({ id: 番号("m", i), title: 長い題, count: 999999 })) }],
      ["magazine", { account: 本人, id: 番号("m", 1), title: 長い題, total: 999999, articles: 並び }],
      ["article", { account: 本人, id: 番号("n", 1), title: 長い題, html: `<p>${"字".repeat(2000000 - 7 - 札.length)}</p>${札}`, images: 画像 }],
    ]) {
      const r = await 読ませる(作る(kind, 中身));
      expect(r.ok, `${kind}：${r.reason}`).toBe(true);
    }
  });

  it("版が違う・知らない種類・番号の形が違う封筒は、受け手が断る", async () => {
    const 元 = 読む("article.json");
    for (const 上書き of [{ "novelai-note-backup": 2 }, { kind: "unknown" }, { id: "x1" }]) {
      expect((await 読ませる({ ...元, ...上書き })).ok).toBe(false);
    }
  });
});
