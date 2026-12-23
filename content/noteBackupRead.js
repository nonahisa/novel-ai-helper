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
   * 字がちょうど「N件」の要素を先に探し、無ければ、題のほかの、子を持たない要素の字の中から探す。
   */
  function 件数(入れ物の要素) {
    const 中 = 入れ物の要素 ? Array.from(入れ物の要素.querySelectorAll("*")).filter((e) => !題の中(e)) : [];
    const 読む = (e, 形) => {
      const m = 形.exec(字(e));
      return m ? Number(m[1].replace(/,/g, "")) : undefined;
    };
    for (const [組, 形] of [
      [中, /^(\d[\d,]{0,8})\s*件$/],
      [中.filter((e) => e.children.length === 0), /(?:^|[^\d,])(\d[\d,]{0,8})\s*件/],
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

  /** 自分の記事の一覧：公開中の記事だけ（下書きは画面に番号が無い。作者の答え「一覧では公開中だけ渡す」） */
  function 記事の一覧() {
    const articles = [];
    const 見た = new Set();
    let account;
    for (const li of Array.from(document.querySelectorAll("li"))) {
      const a = Array.from(li.querySelectorAll("a[href]")).find((x) => 記事のアドレス.test(行き先(x)));
      if (!a || !字(li).includes("公開中")) {
        continue;
      }
      const m = 記事のアドレス.exec(行き先(a));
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
    return { ok: true, kind: "list", data };
  }

  /** a から上へ、ほかの記事・マガジンのリンクを含まない範囲で、いちばん大きい入れ物 */
  function 入れ物(a, 合う) {
    let c = a.parentElement;
    while (c && c.parentElement) {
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
    for (const a of Array.from(document.querySelectorAll("a[href]"))) {
      const m = 記事のアドレス.exec(行き先(a));
      if (!m || (m[3] !== undefined && m[3] !== id) || 見た.has(m[2])) {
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
    return { ok: true, kind: "magazine", data, partial };
  }

  /**
   * 記事の公開画面（作者の答え 2026-12-13「公開画面で押したときだけ、登録したアカウントの記事を読む」。登録の照らしは裏方）。
   * 2026-12-13 作者の Chrome で読んだ形：題は h1・本文は div[data-name="body"]・公開日時は time[datetime]・
   * 扉絵は img[alt="見出し画像"]（書き手のアイコンも assets の画像なので alt で分ける）
   */
  function 記事(account, id) {
    const 本文 = document.querySelector('div[data-name="body"]');
    if (!本文) {
      return { ok: false, reason: "not-found" };
    }
    const { html, images } = Backup.articleHtmlFromEditor(String(本文.innerHTML || ""));
    const data = { account, id, title: 字(document.querySelector("h1")), html, images };
    const 扉絵 = document.querySelector('img[alt="見出し画像"]');
    const src = 扉絵 ? String(扉絵.getAttribute("src") || "") : "";
    if (/^https:\/\//.test(src)) {
      data.cover = src;
    }
    const 時 = document.querySelector("time[datetime]");
    if (時) {
      data.date = String(時.getAttribute("datetime") || "");
    }
    return { ok: true, kind: "article", data };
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
