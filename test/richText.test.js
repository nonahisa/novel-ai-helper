import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const RichText = require("../common/richText.js");

/**
 * 書式つきの欄（note の本文）へ貼る HTML を組み立てる所（1.2.0。作者の答え 2026-12-06「文と画像の両方で作る」）。
 * 受け手が渡す HTML は**素通しにしない**。決めたタグだけを、属性を付けずに組み直す。
 */
describe("文字だけの本文から、貼る HTML を作る（plainToHtml）", () => {
  // 本物の形（2026-12-20、作者が note の編集欄でコピーした中身。統合経由）：Enter 1回は同じ段落の中の <br>、2回で段落が分かれる
  it("続く行は同じ段落の中の <br> でつなぎ、空の行1つで段落を分ける（note の編集欄と同じ形）", () => {
    expect(RichText.plainToHtml("いち\nに\n\nさん\nよん")).toBe("<p>いち<br>に</p><p>さん<br>よん</p>");
  });

  it("2つ目からの空の行は、空の段落として残す（空白だけの行も空の行）", () => {
    expect(RichText.plainToHtml("前\n\n\n後")).toBe("<p>前</p><p></p><p>後</p>");
    expect(RichText.plainToHtml("前\n\n　\n\n後")).toBe("<p>前</p><p></p><p></p><p>後</p>");
  });

  it("終わりの改行1つでは、空の段落を足さない", () => {
    expect(RichText.plainToHtml("一\n")).toBe("<p>一</p>");
  });

  it("改行が \\r\\n でも同じ", () => {
    expect(RichText.plainToHtml("一\r\n二")).toBe("<p>一<br>二</p>");
  });

  it("文の中の < > & \" は字として残す（タグにしない）", () => {
    expect(RichText.plainToHtml('a<b>&"c')).toBe("<p>a&lt;b&gt;&amp;&quot;c</p>");
  });

  it("字下げの全角空白は残す", () => {
    expect(RichText.plainToHtml("　字下げ")).toBe("<p>　字下げ</p>");
  });
});

describe("受け手の HTML を、決めたタグだけで組み直す（sanitizeToSegments）", () => {
  it("リンクの途中に画像があっても、画像の後ろの字のリンク先を落とさない（2026-12-24）", () => {
    const { segments } = RichText.sanitizeToSegments('<p><a href="https://example.com/a">前<img data-ref="1">後</a></p>');
    expect(segments).toEqual([
      { kind: "html", html: '<p><a href="https://example.com/a">前</a></p>' },
      { kind: "image", ref: "1" },
      { kind: "html", html: '<p><a href="https://example.com/a">後</a></p>' },
    ]);
  });

  it("箇条書き・引用・見出し・段落の中の <br> を落とさない（統合の形 2026-12-20）", () => {
    const html =
      "<h2>大<br>見出し</h2><p>いち<br>に</p><p></p><ul><li>ご<br>ろく</li></ul><ol><li>一<br>二</li></ol><blockquote>引<br>用</blockquote>";
    expect(RichText.sanitizeToSegments(html).segments).toEqual([{ kind: "html", html }]);
  });

  it("見出し・段落・太字・引用・区切り線・改行は残す", () => {
    const r = RichText.sanitizeToSegments(
      "<h2>大</h2><h3>小</h3><p>文<strong>太</strong><br>次</p><blockquote><p>引</p></blockquote><hr>"
    );
    expect(r.segments).toEqual([
      { kind: "html", html: "<h2>大</h2><h3>小</h3><p>文<strong>太</strong><br>次</p><blockquote><p>引</p></blockquote><hr>" },
    ]);
  });

  it("属性は全部落とす（style・onclick・href など）", () => {
    const r = RichText.sanitizeToSegments('<p style="color:red" onclick="x()">文</p><strong class="a">太</strong>');
    expect(r.segments[0].html).toBe("<p>文</p><strong>太</strong>");
  });

  it("知らないタグは外し、中の字は残す", () => {
    const r = RichText.sanitizeToSegments('<p>前<em class="x">斜体</em><span>後</span><u>下線</u></p>');
    expect(r.segments[0].html).toBe("<p>前斜体後下線</p>");
  });

  it("script・style・iframe などは中身ごと捨てる", () => {
    const r = RichText.sanitizeToSegments("<p>a</p><script>alert(1)</script><style>p{}</style><iframe>x</iframe><p>b</p>");
    expect(r.segments[0].html).toBe("<p>a</p><p>b</p>");
  });

  it("b は strong に、h1 は h2 に、h4〜h6 は h3 にそろえる", () => {
    const r = RichText.sanitizeToSegments("<h1>一</h1><h4>四</h4><p><b>太</b></p>");
    expect(r.segments[0].html).toBe("<h2>一</h2><h3>四</h3><p><strong>太</strong></p>");
  });

  it("字の中の実体参照は読んでから、組み直すときに付け直す", () => {
    const r = RichText.sanitizeToSegments("<p>&lt;script&gt; &amp; &#12354;&#x3044;</p>");
    expect(r.segments[0].html).toBe("<p>&lt;script&gt; &amp; あい</p>");
  });

  it("閉じていないタグは最後に閉じる・閉じすぎは無視する", () => {
    expect(RichText.sanitizeToSegments("<p>a<strong>b").segments[0].html).toBe("<p>a<strong>b</strong></p>");
    expect(RichText.sanitizeToSegments("<p>a</strong></p></p>").segments[0].html).toBe("<p>a</p>");
  });

  it("画像の位置（<img data-ref>）で切り分ける", () => {
    const r = RichText.sanitizeToSegments('<p>前</p><img data-ref="1" src="x" onerror="y"><p>後</p><img data-ref="b-2">');
    expect(r.segments).toEqual([
      { kind: "html", html: "<p>前</p>" },
      { kind: "image", ref: "1" },
      { kind: "html", html: "<p>後</p>" },
      { kind: "image", ref: "b-2" },
    ]);
  });

  it("data-ref の無い img や、形の崩れた data-ref は捨てて数える", () => {
    const r = RichText.sanitizeToSegments('<p>a</p><img src="https://example.com/x.png"><img data-ref="../x"><p>b</p>');
    expect(r.segments).toEqual([{ kind: "html", html: "<p>a</p><p>b</p>" }]);
    expect(r.droppedImages).toBe(2);
  });

  it("段落の中に画像があっても、段落を閉じてから画像にし、続きを開き直す", () => {
    const r = RichText.sanitizeToSegments('<p>前<img data-ref="1">後</p>');
    expect(r.segments).toEqual([
      { kind: "html", html: "<p>前</p>" },
      { kind: "image", ref: "1" },
      { kind: "html", html: "<p>後</p>" },
    ]);
  });

  it("空の html の切れ端は作らない", () => {
    const r = RichText.sanitizeToSegments('<img data-ref="1"><img data-ref="2">');
    expect(r.segments).toEqual([
      { kind: "image", ref: "1" },
      { kind: "image", ref: "2" },
    ]);
  });

  it("リスト・コード・引用の出典も残す（統合の返事と作者の問い 2026-12-06。note で入ることを作者の Chrome で確かめた）", () => {
    const r = RichText.sanitizeToSegments(
      '<ul><li>一</li></ul><ol><li>二</li></ol><pre><code class="x">a\n  b</code></pre>' +
        "<figure><blockquote><p>引</p></blockquote><figcaption>出典</figcaption></figure>"
    );
    expect(r.segments[0].html).toBe(
      "<ul><li>一</li></ul><ol><li>二</li></ol><pre><code>a\n  b</code></pre>" +
        "<figure><blockquote><p>引</p></blockquote><figcaption>出典</figcaption></figure>"
    );
  });

  it("箇条書きの階層（入れ子の ul・ol）は、そのまま残す（受け手が次のバージョンで送る形。2026-12-27）", () => {
    const html = "<ul><li>親<ul><li>子<ol><li>孫</li></ol></li></ul></li><li>次</li></ul>";
    expect(RichText.sanitizeToSegments(html).segments).toEqual([{ kind: "html", html }]);
  });

  it("番号つきの箇条書きの始まりの番号（start）を残す。画像のあとの続きが1に戻らない（作者の実機 2026-12-27）", () => {
    const r = RichText.sanitizeToSegments('<ol><li>一</li><li>二</li></ol><img data-ref="1"><ol class="x" start="3" onclick="x"><li>三</li></ol>');
    expect(r.segments).toEqual([
      { kind: "html", html: "<ol><li>一</li><li>二</li></ol>" },
      { kind: "image", ref: "1" },
      { kind: "html", html: '<ol start="3"><li>三</li></ol>' },
    ]);
  });

  it("start は番号つきの箇条書きの、2 からの数字だけ。ほかは付けない", () => {
    for (const start of ["1", "0", "-2", "03", "3a", "", "1234567890", "&quot;x"]) {
      expect(RichText.sanitizeToSegments(`<ol start="${start}"><li>い</li></ol>`).segments[0].html, start).toBe("<ol><li>い</li></ol>");
    }
    expect(RichText.sanitizeToSegments('<ul start="3"><li>い</li></ul>').segments[0].html).toBe("<ul><li>い</li></ul>");
  });

  it("リンクは https の href だけを残す（ほかの属性は落とす）", () => {
    const r = RichText.sanitizeToSegments('<p><a href="https://example.com/a?b=1&amp;c=2" target="_blank" onclick="x">字</a></p>');
    expect(r.segments[0].html).toBe('<p><a href="https://example.com/a?b=1&amp;c=2">字</a></p>');
  });

  it("https でないリンク（javascript:・http:・相対）は、a を外して字だけ残す", () => {
    for (const href of ["javascript:alert(1)", "http://example.com/", "/path", " JAVASCRIPT:x"]) {
      const r = RichText.sanitizeToSegments(`<p><a href="${href}">字</a></p>`);
      expect(r.segments[0].html).toBe("<p>字</p>");
    }
  });

  it("コメント・doctype は捨てる", () => {
    expect(RichText.sanitizeToSegments("<!-- x --><!doctype html><p>a</p>").segments[0].html).toBe("<p>a</p>");
  });
});
