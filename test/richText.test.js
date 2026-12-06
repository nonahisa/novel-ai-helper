import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const RichText = require("../common/richText.js");

/**
 * 書式つきの欄（note の本文）へ貼る HTML を組み立てる所（1.2.0。作者の答え 2026-12-06「文と画像の両方で作る」）。
 * 受け手が渡す HTML は**素通しにしない**。決めたタグだけを、属性を付けずに組み直す。
 */
describe("文字だけの本文から、貼る HTML を作る（plainToHtml）", () => {
  it("1行を1段落にし、空の行は空の段落にする（note で Enter を押したのと同じ形）", () => {
    expect(RichText.plainToHtml("一行目\n二行目\n\n四行目")).toBe("<p>一行目</p><p>二行目</p><p></p><p>四行目</p>");
  });

  it("改行が \\r\\n でも同じ", () => {
    expect(RichText.plainToHtml("一\r\n二")).toBe("<p>一</p><p>二</p>");
  });

  it("文の中の < > & \" は字として残す（タグにしない）", () => {
    expect(RichText.plainToHtml('a<b>&"c')).toBe("<p>a&lt;b&gt;&amp;&quot;c</p>");
  });

  it("字下げの全角空白は残す", () => {
    expect(RichText.plainToHtml("　字下げ")).toBe("<p>　字下げ</p>");
  });
});

describe("受け手の HTML を、決めたタグだけで組み直す（sanitizeToSegments）", () => {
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
