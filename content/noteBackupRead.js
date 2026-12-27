"use strict";

/**
 * note の画面から、バックアップの材料を読む係（1.4.0）。
 *
 * 作者の直の一言（2026-12-13）「私が開いた画面で押したときだけ既存の記事とマガジンの一覧を読む」。
 * 設計書2章の4（ページから集めない）を note についてだけ引き直したもの。**作者がアイコンを押したとき、裏方から頼まれて1回だけ**、
 * 開いている1画面だけを読む。ページを開かない・送らない・書き換えない・押さない・見張らない（下まで送ることもしない）。
 * 読む画面は4つだけ（common/noteBackup.js の classifyNotePage）：自分の記事の一覧・マガジンの一覧・マガジン・記事の公開画面。
 * 形は 2026-12-13 に作者の Chrome で読んだもの（docs/実装の残り.md の「本物の画面の形」）。
 *
 * 返すのは材料（封筒にするのは裏方が common/noteBackup.js の makeBackupEnvelope で）。読めなければ {ok:false, reason}。
 */
(function (global) {
  const Backup = global.NPHNoteBackup;

  const 記事のアドレス = /^https:\/\/note\.com\/([A-Za-z0-9_]{1,40})\/n\/(n[0-9a-z]{6,24})(?:\?magazine_key=(m[0-9a-z]{6,24}))?$/;
  const マガジンのアドレス = /^https:\/\/note\.com\/([A-Za-z0-9_]{1,40})\/m\/(m[0-9a-z]{6,24})$/;
  const 日時 = /\d{4}年\d{1,2}月\d{1,2}日\s*\d{1,2}:\d{2}/;

  function 字(el) {
    return el ? String(el.textContent || "").replace(/\s+/g, " ").trim() : "";
  }

  /** a の行き先（絶対の形だけ） */
  function 行き先(a) {
    return String(a.getAttribute("href") || "");
  }

  /** 見出し（題）の中か */
  function 題の中(el) {
    for (let e = el; e; e = e.parentElement) {
      if (/^H[1-6]$/.test(String(e.tagName || ""))) {
        return true;
      }
    }
    return false;
  }

  /**
   * 入れ物の中の件数「50件」を数に。読めなければ undefined（当て推量の数を入れない）。
   * 要素ごとに読む——入れ物の字をまとめて読むと、題の終わりの数字とくっついて「2」「50件」が 250 になる。
   * 字がちょうど「N件」の要素を先に探し、無ければ「全50件」「50件の記事」まで。説明文の中の「毎週2件の…」は件数にしない。
   */
  function 件数(入れ物の要素) {
    const 中 = 入れ物の要素 ? Array.from(入れ物の要素.querySelectorAll("*")).filter((e) => !題の中(e)) : [];
    const 読む = (e, 形) => {
      const m = 形.exec(字(e));
      return m ? Number(m[1].replace(/,/g, "")) : undefined;
    };
    for (const [組, 形] of [
      [中, /^(\d[\d,]{0,8})\s*件$/],
      [中.filter((e) => e.children.length === 0), /^(?:全部?\s*)?(\d[\d,]{0,8})\s*件(?:の記事)?$/],
    ]) {
      for (const e of 組) {
        const 数 = 読む(e, 形);
        if (数 !== undefined) {
          return 数;
        }
      }
    }
    return undefined;
  }

  /**
   * 記事の一覧の画面に出ている「52 記事」の数（2026-12-28 に作者の画面で見た字。下書きも入るのかは分からない）。知らせに使うだけで、
   * 封筒には入れない。字がちょうど「N 記事」の要素だけを見て、違う数が2つあれば読まない
   */
  function 画面の記事数() {
    const 数 = new Set();
    for (const e of Array.from(document.querySelectorAll("*"))) {
      const m = /^(\d[\d,]{0,8}) ?記事$/.exec(字(e));
      if (m && !題の中(e)) {
        数.add(Number(m[1].replace(/,/g, "")));
      }
    }
    return 数.size === 1 ? Array.from(数)[0] : undefined;
  }

  /** 自分の記事の一覧：公開中の記事だけ（下書きは画面に番号が無い。作者の答え「一覧では公開中だけ渡す」） */
  function 記事の一覧() {
    const articles = [];
    const 見た = new Set();
    let account;
    for (const li of Array.from(document.querySelectorAll("li"))) {
      const a = Array.from(li.querySelectorAll("a[href]")).find((x) => 記事のアドレス.test(行き先(x)));
      // 題の中の「公開中」では、公開中と見ない
      if (!a || !字(li).replace(字(li.querySelector("h3")), "").includes("公開中")) {
        continue;
      }
      const m = 記事のアドレス.exec(行き先(a));
      if (account !== undefined && m[1] !== account) {
        // 自分の記事の一覧にはアカウントが1つしか無いはず。混じるのは画面の形が変わったとき
        // ——ほかの方のアカウントを登録しないよう、読まずに止める
        return { ok: false, reason: "not-found" };
      }
      if (見た.has(m[2])) {
        continue;
      }
      見た.add(m[2]);
      account = account || m[1];
      const 行 = { id: m[2], title: 字(li.querySelector("h3")) };
      const 日 = 日時.exec(字(li));
      if (日) {
        行.date = 日[0];
      }
      articles.push(行);
    }
    const data = { articles };
    if (account) {
      data.account = account;
    }
    const 全部 = 画面の記事数();
    return 全部 === undefined ? { ok: true, kind: "list", data } : { ok: true, kind: "list", data, screenTotal: 全部 };
  }

  /**
   * a から上へ、ほかの記事・マガジンのリンクを含まない範囲で、いちばん大きい入れ物。
   * 題の見出しが入ったあとは、別の見出しが増える所・main より上へは広げない
   * （マガジンが1つだけのとき、ページの見出し「マガジン」を題にしないため）
   */
  function 入れ物(a, 合う) {
    const 見出しの数 = (e) => e.querySelectorAll("h1, h2, h3").length;
    let c = a.parentElement;
    while (c && c.parentElement && c.tagName !== "MAIN" && c.parentElement.tagName !== "MAIN") {
      const 今 = 見出しの数(c);
      if (今 > 0 && 見出しの数(c.parentElement) > 今) {
        break;
      }
      const 中 = Array.from(c.parentElement.querySelectorAll("a[href]")).filter((x) => 合う.test(行き先(x)) && 行き先(x) !== 行き先(a));
      if (中.length > 0) {
        break;
      }
      c = c.parentElement;
    }
    return c;
  }

  function マガジンの一覧(account) {
    const magazines = [];
    const 見た = new Set();
    for (const a of Array.from(document.querySelectorAll("a[href]"))) {
      const m = マガジンのアドレス.exec(行き先(a));
      if (!m || m[1] !== account || 見た.has(m[2])) {
        continue;
      }
      見た.add(m[2]);
      const c = 入れ物(a, マガジンのアドレス);
      const 行 = { id: m[2], title: 字(c && c.querySelector("h2, h3")) };
      const 数 = 件数(c);
      if (数 !== undefined) {
        行.count = 数;
      }
      magazines.push(行);
    }
    return { ok: true, kind: "magazines", data: { account, magazines } };
  }

  function マガジン(account, id) {
    const articles = [];
    const 見た = new Set();
    const リンク = Array.from(document.querySelectorAll("a[href]"));
    // マガジンの中の記事には鍵（magazine_key）が付く。1つでもあれば、鍵の無い記事（脇のおすすめなど）は数えない
    const 鍵つき = リンク.some((a) => (記事のアドレス.exec(行き先(a)) || [])[3] === id);
    for (const a of リンク) {
      const m = 記事のアドレス.exec(行き先(a));
      if (!m || (鍵つき || m[3] !== undefined ? m[3] !== id : false) || 見た.has(m[2])) {
        continue;
      }
      見た.add(m[2]);
      const c = 入れ物(a, 記事のアドレス);
      articles.push({ id: m[2], title: 字(c && c.querySelector("h3")), account: m[1] });
    }
    const data = { account, id, title: 字(document.querySelector("h1")) };
    const 全部 = 件数(document.querySelector("main") || document);
    if (全部 !== undefined) {
      data.total = 全部;
    }
    data.articles = articles;
    // 後から読み込まれる分がまだ並んでいなければ、作者に下まで送ってもらう（自分では送らない）
    const partial = 全部 !== undefined && articles.length < 全部;
    const 返す = { ok: true, kind: "magazine", data, partial };
    if (全部 === undefined) {
      返す.unknownTotal = true; // 件数が読めないので、全部そろったかは言えない
    }
    return 返す;
  }

  /**
   * ページが自分で言う記事の番号（canonical・og:url）が、アドレスの番号と違うか。
   * note の中で画面を移った直後に、アドレスだけ先に変わって前の記事の本文が残っていると、
   * 別の記事（ほかの方の記事のことも）を自分の記事として渡してしまう。言っていなければ、違うとはしない
   */
  function 別の記事のページか(id) {
    const 印 = [
      [document.querySelector('link[rel="canonical"]'), "href"],
      [document.querySelector('meta[property="og:url"]'), "content"],
    ];
    return 印.some(([el, 名]) => {
      const m = el ? /\/n\/(n[0-9a-z]{6,24})(?:[/?#]|$)/.exec(String(el.getAttribute(名) || "")) : null;
      return m !== null && m[1] !== id;
    });
  }

  /**
   * 記事の公開画面（作者の答え 2026-12-13「公開画面で押したときだけ、登録したアカウントの記事を読む」。登録の照らしは裏方）。
   * 2026-12-13 作者の Chrome で読んだ形：題は h1・本文は div[data-name="body"]・公開日時は time[datetime]・
   * 扉絵は img[alt="見出し画像"]（書き手のアイコンも assets の画像なので alt で分ける）
   */
  function 記事(account, id) {
    const 本文 = document.querySelector('div[data-name="body"]');
    if (!本文 || 別の記事のページか(id)) {
      return { ok: false, reason: "not-found" };
    }
    const { html, images, dropped } = Backup.articleHtmlFromEditor(String(本文.innerHTML || ""));
    const data = { account, id, title: 字(document.querySelector("h1")), html, images };
    // 扉絵は本文より前にある。本文の後ろ（ほかの記事の並び）の絵は取らない
    const 先 = document.querySelectorAll('img[alt="見出し画像"], div[data-name="body"]')[0];
    const 扉絵 = 先 && 先.tagName === "IMG" ? 先 : null;
    const src = 扉絵 ? String(扉絵.getAttribute("src") || "") : "";
    if (/^https:\/\//.test(src)) {
      data.cover = src;
    }
    const 時 = document.querySelector("time[datetime]");
    if (時) {
      data.date = String(時.getAttribute("datetime") || "");
    }
    return dropped > 0 ? { ok: true, kind: "article", data, dropped } : { ok: true, kind: "article", data };
  }

  /** 開いている画面を読む。読む画面でなければ {ok:false, reason:"not-note-page"} */
  function readNotePage(url) {
    const 画面 = Backup.classifyNotePage(url);
    if (!画面) {
      return { ok: false, reason: "not-note-page" };
    }
    try {
      if (画面.kind === "list") {
        return 記事の一覧();
      }
      if (画面.kind === "magazines") {
        return マガジンの一覧(画面.account);
      }
      if (画面.kind === "magazine") {
        return マガジン(画面.account, 画面.id);
      }
      return 記事(画面.account, 画面.id);
    } catch (_e) {
      return { ok: false, reason: "not-found" };
    }
  }

  const api = { readNotePage };
  if (typeof module !== "undefined" && typeof module.exports !== "undefined") {
    module.exports = api;
  }
  // 押すたびに裏方がこのファイルを入れ直す（押したときだけ入る形）。受け口は1つだけ（fill.js と同じ考え）
  const すでに = global.NPHNoteBackupRead && global.NPHNoteBackupRead.受け口あり === true;
  api.受け口あり = true;
  global.NPHNoteBackupRead = api;
  if (!すでに && typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
    // 裏方から頼まれたときだけ、いま開いている1画面を読んで返す（公募の係 contestRead.js と同じ形）
    chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
      if (!request || request.type !== "read-note-backup") {
        return false;
      }
      sendResponse(readNotePage(location.href));
      return false;
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
