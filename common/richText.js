"use strict";

/**
 * 書式つきの欄（note の本文。ProseMirror）へ貼る HTML を組み立てる（1.2.0。作者の答え 2026-12-06「文と画像の両方で作る」）。
 *
 * 守っていること：
 * - **受け手の HTML を素通しにしない。** クリップボードの封筒は誰でも置けるので、決めたタグだけを組み直す（属性は a の https の href と、ol の 2 からの start だけ）。
 *   字はすべて実体参照に直してから書く。ページへ差し込むのではなく、貼り付けの出来事に載せる文字列を作るだけ
 * - **DOM を使わない。** 単体テスト（node）でそのまま確かめられるよう、文字列だけで読む
 * - 画像は `<img data-ref="…">` の位置で切り分ける。画像の中身（data）はここでは扱わない（封筒の images が持つ）
 *
 * 残すタグ：h2（大見出し）・h3（小見出し）・p・br・strong・blockquote・hr。b は strong に、h1 は h2 に、h4〜h6 は h3 にそろえる。
 * note の編集欄で、これらが大見出し・小見出し・太字・引用・区切り線になることは 2026-12-06 に作者の Chrome で確かめた。
 */
(function (global) {
  /** 残すタグ（そろえたあとの名前） */
  const KEEP = new Set([
    "h2",
    "h3",
    "p",
    "br",
    "strong",
    "blockquote",
    "hr",
    // 1.2.0：統合の返事（2026-12-06）と作者の問い「noteはコードや引用なども再現できますか？」。
    // note でリスト・コードの枠・引用の出典・リンクになることを、2026-12-06 作者の Chrome で確かめた
    "ul",
    "ol",
    "li",
    "pre",
    "code",
    "figure",
    "figcaption",
    "a",
    // 1.4.0：取り消し線（note のバックアップで黙って消えていた。統合との約束 2026-12-24）
    "s",
  ]);
  /** そろえる名前 */
  const RENAME = { b: "strong", del: "s", strike: "s", h1: "h2", h4: "h3", h5: "h3", h6: "h3" };
  /** 中身のない（閉じない）タグ */
  const VOID = new Set(["br", "hr", "img"]);
  /** 中身ごと捨てるタグ */
  const DROP_WITH_CONTENT = new Set([
    "script",
    "style",
    "iframe",
    "object",
    "embed",
    "template",
    "noscript",
    "svg",
    "math",
    "head",
    "title",
    "textarea",
    "select",
  ]);
  /** 画像の札の形（封筒の images[].ref と同じ） */
  const REF_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

  const NAMED = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'", nbsp: " " };

  /** 実体参照を字に直す。知らない名前はそのまま残す */
  function decodeEntities(text) {
    return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z]+);/g, (whole, name) => {
      if (name[0] === "#") {
        const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
        if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
          return "";
        }
        return String.fromCodePoint(code);
      }
      return Object.prototype.hasOwnProperty.call(NAMED, name) ? NAMED[name] : whole;
    });
  }

  /** 字を、HTML の中に置ける形に直す */
  function escapeText(text) {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  /**
   * 文字だけの本文から貼る HTML を作る。続く行は1つの段落の中で <br> でつなぎ、空の行1つで段落を分ける。
   * 2つ目からの空の行は、空の段落として残す。
   *
   * note の編集欄の形（2026-12-20、作者が note でコピーした中身。統合経由）：Enter 1回は段落の中の <br>、2回で段落が分かれる。
   * それまでは1行を1段落にしていて、行の間が広く空いていた。
   */
  function plainToHtml(body) {
    let html = "";
    let lines = [];
    let blanks = 0;
    const flush = () => {
      if (lines.length > 0) {
        html += `<p>${lines.join("<br>")}</p>`;
        lines = [];
      }
    };
    for (const line of String(body).replace(/\r\n?/g, "\n").split("\n")) {
      if (line.trim() === "") {
        flush();
        blanks += 1;
        if (blanks > 1) {
          html += "<p></p>";
        }
        continue;
      }
      blanks = 0;
      lines.push(escapeText(line));
    }
    flush();
    return html;
  }

  /** タグの文字列から、名前と、残してよい属性（img の data-ref・a の href・ol の start）を取り出す */
  function readTag(raw) {
    const m = /^<\s*(\/)?\s*([A-Za-z][A-Za-z0-9-]*)([\s\S]*?)\/?\s*>$/.exec(raw);
    if (!m) {
      return null;
    }
    const closing = m[1] === "/";
    const name = m[2].toLowerCase();
    const attr = (attrName) => {
      const r = new RegExp(`(?:^|\\s)${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(m[3] || "");
      return r ? (r[1] !== undefined ? r[1] : r[2] !== undefined ? r[2] : r[3]) : undefined;
    };
    let ref;
    let href;
    if (!closing && name === "img") {
      ref = attr("data-ref");
    }
    if (!closing && name === "a") {
      href = attr("href");
    }
    let start;
    if (!closing && name === "ol") {
      start = attr("start");
    }
    return { closing, name, ref, href, start };
  }

  /**
   * 受け手の HTML を、決めたタグだけで組み直し、画像の位置で切り分ける。
   *
   * @param {string} html
   * @returns {{segments: Array<{kind:"html", html:string}|{kind:"image", ref:string}>, droppedImages:number}}
   */
  function sanitizeToSegments(html) {
    const segments = [];
    let droppedImages = 0;
    let out = "";
    /** 開いている残すタグ（name はそろえたあとの名前、tag は開くときの字。画像の後ろで開き直すときに、リンク先を落とさない） */
    const open = [];
    /** 中身ごと捨てている間の、捨てるタグの名前 */
    let dropping = null;

    const flush = () => {
      if (out !== "") {
        segments.push({ kind: "html", html: out });
        out = "";
      }
    };
    const closeAll = () => {
      for (let i = open.length - 1; i >= 0; i--) {
        out += `</${open[i].name}>`;
      }
    };

    const tokens = String(html).match(/<!--[\s\S]*?(?:-->|$)|<![^>]*>|<\/?[A-Za-z][^>]*>|<|[^<]+/g) || [];
    for (const token of tokens) {
      if (dropping !== null) {
        const t = token[0] === "<" ? readTag(token) : null;
        if (t && t.closing && t.name === dropping) {
          dropping = null;
        }
        continue;
      }
      if (token.startsWith("<!")) {
        continue; // コメント・doctype
      }
      if (token === "<" || token[0] !== "<") {
        out += escapeText(decodeEntities(token));
        continue;
      }
      const t = readTag(token);
      if (!t) {
        continue;
      }
      if (DROP_WITH_CONTENT.has(t.name)) {
        if (!t.closing) {
          dropping = t.name;
        }
        continue;
      }
      if (t.name === "img") {
        if (t.closing) {
          continue;
        }
        if (typeof t.ref !== "string" || !REF_PATTERN.test(t.ref)) {
          droppedImages += 1;
          continue;
        }
        // 段落などの途中なら、いったん閉じて画像にし、続きを同じ形で開き直す
        const reopen = open.slice();
        closeAll();
        flush();
        segments.push({ kind: "image", ref: t.ref });
        for (const { tag } of reopen) {
          out += tag;
        }
        // 開き直しただけで中身が無いまま終わる切れ端は、最後に落とす
        continue;
      }
      const name = RENAME[t.name] || t.name;
      if (!KEEP.has(name)) {
        continue; // 知らないタグは外す（中の字は残る）
      }
      if (VOID.has(name)) {
        if (!t.closing) {
          out += `<${name}>`;
        }
        continue;
      }
      if (!t.closing && name === "a") {
        // リンクは https の href だけを残す。それ以外（javascript:・http:・相対）は a を外して字だけ残す
        const href = typeof t.href === "string" ? decodeEntities(t.href).trim() : "";
        if (/^https:\/\/[^\s"<>]+$/i.test(href)) {
          const tag = `<a href="${escapeText(href)}">`;
          open.push({ name: "a", tag });
          out += tag;
        }
        continue;
      }
      if (!t.closing) {
        // 途中から始まる番号つきの箇条書き（画像のあとの続きなど）は、始まりの番号を残す。1 は付けない（付けないのと同じ）
        const 番号つき = name === "ol" && /^[1-9]\d{0,8}$/.test(t.start || "") && t.start !== "1";
        const tag = 番号つき ? `<ol start="${t.start}">` : `<${name}>`;
        open.push({ name, tag });
        out += tag;
        continue;
      }
      const at = open.map((o) => o.name).lastIndexOf(name);
      if (at === -1) {
        continue; // 閉じすぎ
      }
      for (let i = open.length - 1; i >= at; i--) {
        out += `</${open[i].name}>`;
      }
      open.length = at;
    }
    closeAll();
    flush();

    // 開き直しただけの空の切れ端（例：<p></p>）を、画像のすぐあとに限って落とす
    const cleaned = segments.filter((seg, i) => {
      if (seg.kind !== "html" || i === 0 || segments[i - 1].kind !== "image") {
        return true;
      }
      return seg.html.replace(/<\/?(p|blockquote|strong|s|h2|h3|a)(\s[^>]*)?>/g, "") !== "";
    });
    return { segments: cleaned, droppedImages };
  }

  /** 組み直した HTML の、字だけ（入った字数を確かめるため。2026-12-26） */
  function textOf(html) {
    return decodeEntities(String(html).replace(/<[^>]*>/g, ""));
  }

  const api = { plainToHtml, sanitizeToSegments, escapeText, textOf, REF_PATTERN };

  if (typeof module !== "undefined" && typeof module.exports !== "undefined") {
    module.exports = api;
  }
  global.NPHRichText = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
