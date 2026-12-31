"use strict";

/**
 * note の記事のバックアップの封筒 `novelai-note-backup`（1.4.0。ヘルパー → 受け手、クリップボード）。
 *
 * 作者の直の一言（2026-12-13）「私が開いた画面で押したときだけ既存の記事とマガジンの一覧を読む」。
 * 設計書2章の4（ページから集めない）を note についてだけ引き直したもの。**作者が開いた1画面だけ**を、押したときに1回読む。
 * ヘルパーは自分でページを開いて回らない（note.com の robots.txt はマガジンの一覧と API を機械に断っている。2026-12-13 に読んだ）。
 * 作者の答え（同じ日）「一覧では公開中だけ渡す」——下書きの記事の番号は一覧の画面に出ていないため。
 *
 * 封筒の形は統合と決めた（docs/実装の残り.md。統合の返事 2026-12-13 の6つを含む）：
 * - 共通：`"novelai-note-backup": 1`・`kind`・`readAt`（読んだ時刻）・`account`（note のアカウント名。読めれば）
 * - `article`：`id`（n…）・`title`・`html`（貼り込みと同じタグだけに組み直したもの）・`images`（`[{ref, url}]`。アドレスだけ）・`cover`（アドレス）
 * - `list`：`articles`（`[{id, title, date?}]`。公開中だけ）・`page`
 * - `magazines`：`magazines`（`[{id, title, count?}]`）
 * - `magazine`：`id`（m…）・`title`・`total`（画面の「N件」）・`articles`（`[{id, title, own, account?}]`）・`page`
 * 読めなかった欄は 0 や空にせず欄ごと入れない。上限は `novelai-post` とそろえ、超えたら渡さない（クリップボードに置かない）。
 * 画像は中身を持たない（ヘルパーは通信しないので取りに行けない。取りに行くかは受け手が決める）。
 *
 * このファイルは判定と組み立てだけ（chrome の API にもページにも触らない）。
 */
(function (global) {
  const BACKUP_VERSION = 1;
  const MAX_HTML_LENGTH = 2000000;
  const MAX_IMAGES = 20;
  const MAX_TITLE_LENGTH = 1000;
  const MAX_ITEMS = 2000;
  const MAX_DATE_LENGTH = 40;

  const 記事の番号 = /^n[0-9a-z]{6,24}$/;
  const マガジンの番号 = /^m[0-9a-z]{6,24}$/;
  const アカウント名 = /^[A-Za-z0-9_]{1,40}$/;

  /**
   * アドレスだけで、どの画面かを決める。読む画面でなければ null。
   * - `https://note.com/notes` … 自分の記事の一覧
   * - `https://note.com/<アカウント名>/magazines` … マガジンの一覧
   * - `https://note.com/<アカウント名>/m/<m…>` … マガジン
   * - `https://note.com/<アカウント名>/n/<n…>` … 記事の公開画面（編集画面 editor.note.com は読まない）
   */
  function classifyNotePage(url) {
    let u;
    try {
      u = new URL(url);
    } catch (_e) {
      return null;
    }
    if (u.protocol !== "https:") {
      return null;
    }
    const path = u.pathname.replace(/\/+$/, "");
    if (u.hostname === "note.com") {
      if (path === "/notes") {
        return { kind: "list" };
      }
      let m = /^\/([A-Za-z0-9_]{1,40})\/magazines$/.exec(path);
      if (m) {
        return { kind: "magazines", account: m[1] };
      }
      m = /^\/([A-Za-z0-9_]{1,40})\/m\/(m[0-9a-z]{6,24})$/.exec(path);
      if (m) {
        return { kind: "magazine", account: m[1], id: m[2] };
      }
      // 記事は公開画面で読む（作者の答え 2026-12-13「公開画面で押したときだけ、登録したアカウントの記事を読む」）。
      // 編集画面（editor.note.com）は今までどおり貼り込みだけ
      m = /^\/([A-Za-z0-9_]{1,40})\/n\/(n[0-9a-z]{6,24})$/.exec(path);
      if (m) {
        return { kind: "article", account: m[1], id: m[2] };
      }
      return null;
    }
    return null;
  }

  function 字(value, 上限) {
    if (typeof value !== "string") {
      return "";
    }
    return value.trim().slice(0, 上限);
  }

  function httpsだけ(value) {
    return typeof value === "string" && /^https:\/\/[^\s"<>]+$/.test(value) && value.length <= 2000 ? value : undefined;
  }

  function 正の整数(value) {
    return Number.isInteger(value) && value > 0 && value < 1000000 ? value : undefined;
  }

  /** 上限を超えて入れなかった数（黙って減らさず、知らせで言う。2026-12-26） */
  function 超えた数(list) {
    return Array.isArray(list) ? Math.max(0, list.length - MAX_ITEMS) : 0;
  }

  /** 記事の並びを整える（番号の形が違うものは外す。題は1000字まで） */
  function 記事の並び(list, 本人) {
    if (!Array.isArray(list)) {
      return [];
    }
    const 出す = [];
    for (const a of list.slice(0, MAX_ITEMS)) {
      if (!a || typeof a !== "object" || typeof a.id !== "string" || !記事の番号.test(a.id)) {
        continue;
      }
      const 行 = { id: a.id, title: 字(a.title, MAX_TITLE_LENGTH) };
      if (本人 !== undefined) {
        // マガジン：本人の記事か。記事のアドレスのアカウント名と、マガジンのアカウント名を比べる
        const 持ち主 = typeof a.account === "string" && アカウント名.test(a.account) ? a.account : undefined;
        // マガジンのアカウント名が読めなければ（本人＝null）、本人の記事かは言わず、記事のアカウント名だけ添える
        if (持ち主 !== undefined && 本人 !== null) {
          行.own = 持ち主 === 本人;
          if (!行.own) {
            行.account = 持ち主;
          }
        } else if (持ち主 !== undefined) {
          行.account = 持ち主;
        }
      } else {
        const 日 = 字(a.date, MAX_DATE_LENGTH);
        if (日 !== "") {
          行.date = 日;
        }
      }
      出す.push(行);
    }
    return 出す;
  }

  /**
   * 封筒を組み立てる。通れば {ok:true, envelope}、通らなければ {ok:false, reason}。
   * reason：bad-kind・bad-id・empty（渡すものが無い）・too-large（本文が200万字を超える）・too-many-images（画像が20件を超える）
   */
  function makeBackupEnvelope(kind, data, readAt) {
    const d = data && typeof data === "object" ? data : {};
    if (!["article", "list", "magazines", "magazine"].includes(kind)) {
      return { ok: false, reason: "bad-kind" };
    }
    const envelope = { "novelai-note-backup": BACKUP_VERSION, kind, readAt: String(readAt) };
    const account = typeof d.account === "string" && アカウント名.test(d.account) ? d.account : undefined;
    if (account !== undefined) {
      envelope.account = account;
    }

    if (kind === "article") {
      if (typeof d.id !== "string" || !記事の番号.test(d.id)) {
        return { ok: false, reason: "bad-id" };
      }
      // 字も画像も無ければ、渡すものが無い（空の段落や枠だけで、前にコピーしたものを消さない）
      if (typeof d.html !== "string" || (!/<img\b/i.test(d.html) && d.html.replace(/<[^>]*>|&nbsp;/g, "").trim() === "")) {
        return { ok: false, reason: "empty" };
      }
      if (d.html.length > MAX_HTML_LENGTH) {
        return { ok: false, reason: "too-large" };
      }
      const images = Array.isArray(d.images)
        ? d.images
            .filter((i) => i && typeof i.ref === "string" && i.ref !== "" && httpsだけ(i.url))
            .map((i) => ({ ref: i.ref.slice(0, 20), url: i.url }))
        : [];
      if (images.length > MAX_IMAGES) {
        return { ok: false, reason: "too-many-images" };
      }
      envelope.id = d.id;
      envelope.title = 字(d.title, MAX_TITLE_LENGTH);
      envelope.html = d.html;
      if (images.length > 0) {
        envelope.images = images;
      }
      const cover = httpsだけ(d.cover);
      if (cover !== undefined) {
        envelope.cover = cover;
      }
      // 公開日時（公開画面の time の datetime）。形が合うものだけ
      if (typeof d.date === "string" && /^\d{4}-\d{2}-\d{2}T[0-9:.+\-Z]{5,30}$/.test(d.date)) {
        envelope.date = d.date;
      }
      return { ok: true, envelope };
    }

    if (kind === "magazines") {
      const magazines = (Array.isArray(d.magazines) ? d.magazines.slice(0, MAX_ITEMS) : [])
        .filter((m) => m && typeof m.id === "string" && マガジンの番号.test(m.id))
        .map((m) => {
          const 行 = { id: m.id, title: 字(m.title, MAX_TITLE_LENGTH) };
          const 数 = 正の整数(m.count);
          if (数 !== undefined) {
            行.count = 数;
          }
          return 行;
        });
      if (magazines.length === 0) {
        return { ok: false, reason: "empty" };
      }
      envelope.magazines = magazines;
      return { ok: true, envelope, omitted: 超えた数(d.magazines) };
    }

    if (kind === "magazine") {
      if (typeof d.id !== "string" || !マガジンの番号.test(d.id)) {
        return { ok: false, reason: "bad-id" };
      }
      const articles = 記事の並び(d.articles, account === undefined ? null : account);
      if (articles.length === 0) {
        return { ok: false, reason: "empty" };
      }
      envelope.id = d.id;
      envelope.title = 字(d.title, MAX_TITLE_LENGTH);
      const 全部 = 正の整数(d.total);
      if (全部 !== undefined) {
        envelope.total = 全部;
      }
      const page = 正の整数(d.page);
      if (page !== undefined) {
        envelope.page = page;
      }
      envelope.articles = articles;
      return { ok: true, envelope, omitted: 超えた数(d.articles) };
    }

    // list
    const articles = 記事の並び(d.articles);
    if (articles.length === 0) {
      return { ok: false, reason: "empty" };
    }
    const page = 正の整数(d.page);
    if (page !== undefined) {
      envelope.page = page;
    }
    envelope.articles = articles;
    return { ok: true, envelope, omitted: 超えた数(d.articles) };
  }

  /** 書式の部品（common/richText.js。貼り込みと同じタグだけに組み直す） */
  function 書式の部品() {
    if (global.NPHRichText) {
      return global.NPHRichText;
    }
    if (typeof require === "function") {
      return require("./richText.js");
    }
    return null;
  }

  /**
   * 埋め込みリンクの枠（<figure data-src="…" embedded-service="…">）を、アドレスのリンクの段落に替える（D0189）。
   * 中身（カードの絵と字・別のページの枠）はあとから読み込まれる物で、本文に残すべきなのはアドレスのほうなので使わない。
   * 作者の書いた説明（figcaption）は、次の段落に残す。https でないアドレスは替えない（写せなかった数に入る）
   */
  function 埋め込みをリンクに(html) {
    return html.replace(/<figure\b([^>]*)>([\s\S]*?)<\/figure\s*>/gi, (全部, 属性, 中身) => {
      const m = /\sdata-src\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(属性);
      const url = m ? (m[1] !== undefined ? m[1] : m[2]).trim() : "";
      const 空の枠 = 中身.replace(/<(?!img|iframe|audio|video|object|embed|math|table)[^>]*>|&nbsp;/gi, "").trim() === "";
      if (!(/\sembedded-service\s*=/i.test(属性) || 空の枠) || !/^https:\/\/[^\s"'<>]+$/i.test(url)) {
        return 全部;
      }
      const 説明 = /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption\s*>/i.exec(中身);
      const 字 = 説明 ? 説明[1].trim() : "";
      return `<p><a href="${url}">${url}</a></p>${字 === "" ? "" : `<p>${字}</p>`}`;
    });
  }

  /** 画像の位置の目印（私用の字。組み直しで字として素通りし、最後に <img data-ref> に戻す） */
  const 目印の頭 = "";
  const 目印の尻 = "";

  /**
   * 記事の本文の欄の HTML（公開画面の div[data-name="body"] の中身。読むだけ。名前の Editor は作り始めたころの名残）を、貼り込みと同じタグだけの HTML と、画像のアドレスの組にする。
   * 画像は `<img data-ref="N">` に置き換え、アドレスは images へ。https でない画像（上げる途中の blob: など）は捨てる。
   * 文字列だけで組み直す（DOM を使わない。ページへ何も差し込まない）。
   * ルビは残せないので字にする。読みに括弧（rp）が無ければ足し、本文の字とくっつけない。
   * @returns {{html:string, images:Array<{ref:string,url:string}>, dropped:number}} dropped＝写せなかった画像と埋め込みの数
   */
  function articleHtmlFromEditor(rawHtml) {
    const images = [];
    // noscript の中身は画面に出ていない（中の画像を数えると、本文に位置の無い画像が残る）
    const 元 = 埋め込みをリンクに(String(rawHtml).replace(/<noscript\b[\s\S]*?<\/noscript\s*>/gi, ""));
    // 写せない物は、黙って落とさずに数える（知らせで言う）：埋め込み・音声・動画・式・表と、中身の無い枠
    let dropped = (元.match(/<(?:iframe|audio|video|object|embed|math|table)\b/gi) || []).length;
    for (const m of 元.matchAll(/<figure\b[^>]*>([\s\S]*?)<\/figure\s*>/gi)) {
      const 物がある = /<(?:img|iframe|audio|video|object|embed|math|table)\b/i.test(m[1]);
      if (!物がある && m[1].replace(/<[^>]*>|&nbsp;/g, "").trim() === "") {
        dropped += 1;
      }
    }
    const ルビを字に = (r) => (/<rp\b/i.test(r) ? r : r.replace(/<rt\b[^>]*>/gi, "（").replace(/<\/rt\s*>/gi, "）"));
    // 表は形を写せないので、升の字がくっつかないように空白と改行で分ける
    const 印つき = 元.replace(/<\/t[dh]\s*>/gi, " ").replace(/<\/tr\s*>/gi, "<br>").replace(/<ruby\b[\s\S]*?<\/ruby\s*>/gi, ルビを字に).replace(/<img\b[^>]*>/gi, (tag) => {
      const m = /\ssrc\s*=\s*("([^"]*)"|'([^']*)')/i.exec(tag);
      const url = m ? (m[2] !== undefined ? m[2] : m[3]).replace(/&amp;/g, "&") : "";
      if (!httpsだけ(url)) {
        dropped += 1;
        return "";
      }
      const ref = String(images.length + 1);
      images.push({ ref, url });
      return `${目印の頭}${ref}${目印の尻}`;
    });
    const RichText = 書式の部品();
    const { segments } = RichText.sanitizeToSegments(印つき);
    const html = segments
      .filter((s) => s.kind === "html")
      .map((s) => s.html)
      .join("")
      .replace(new RegExp(`${目印の頭}(\\d+)${目印の尻}`, "g"), '<img data-ref="$1">');
    // 本文に位置の残った画像だけを渡す（札と images は1対1の約束）
    const 残った = images.filter((i) => html.includes(`<img data-ref="${i.ref}">`));
    return { html, images: 残った, dropped: dropped + images.length - 残った.length };
  }

  /**
   * 登録したアカウント（作者の答え 2026-12-13「公開画面で押したときだけ、登録したアカウントの記事を読む」）。
   * 登録は、本人しか開けない自分の記事の一覧（note.com/notes）で押して読めたときだけ（裏方がする）。
   * 保存の形：`{ accounts: [{ name, at? }] }`（新しい順。name は note のアカウント名、at は登録した時刻）。
   * 上限は5つ（ご自分の複数のアカウントを見込む。超えたら古い方から落とす）。照らすときは字のとおり（大文字と小文字も分ける。
   * note が大文字と小文字を同じアカウントとして扱うかは確かめていないので、登録していない人の記事を読む側に倒さない）。
   */
  const NOTE_ACCOUNTS_MAX = 5;

  function normalizeNoteAccounts(raw) {
    const list = raw && typeof raw === "object" && Array.isArray(raw.accounts) ? raw.accounts : [];
    const accounts = [];
    const 見た = new Set();
    for (const a of list) {
      if (!a || typeof a !== "object" || typeof a.name !== "string" || !アカウント名.test(a.name)) {
        continue;
      }
      if (見た.has(a.name)) {
        continue;
      }
      見た.add(a.name);
      const 行 = { name: a.name };
      if (typeof a.at === "string" && a.at.length <= 40) {
        行.at = a.at;
      }
      accounts.push(行);
      if (accounts.length >= NOTE_ACCOUNTS_MAX) {
        break;
      }
    }
    return { accounts };
  }

  function addNoteAccount(raw, name, at) {
    const 前 = normalizeNoteAccounts(raw);
    if (typeof name !== "string" || !アカウント名.test(name)) {
      return 前;
    }
    const 行 = { name };
    if (typeof at === "string" && at.length <= 40) {
      行.at = at;
    }
    return {
      accounts: [行, ...前.accounts.filter((a) => a.name !== name)].slice(0, NOTE_ACCOUNTS_MAX),
    };
  }

  function isNoteAccountRegistered(raw, name) {
    if (typeof name !== "string" || !アカウント名.test(name)) {
      return false;
    }
    return normalizeNoteAccounts(raw).accounts.some((a) => a.name === name);
  }

  const api = {
    addNoteAccount,
    isNoteAccountRegistered,
    normalizeNoteAccounts,
    NOTE_ACCOUNTS_MAX,
    articleHtmlFromEditor,
    BACKUP_VERSION,
    MAX_HTML_LENGTH,
    MAX_IMAGES,
    classifyNotePage,
    makeBackupEnvelope,
  };

  if (typeof module !== "undefined" && typeof module.exports !== "undefined") {
    module.exports = api;
  }
  global.NPHNoteBackup = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
