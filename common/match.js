"use strict";

/**
 * 貼り込み先の照合（設計書6.79.6-2）。
 *
 * 作者は複数の作品・複数のタブを開いている。**別の作品の投稿画面に貼り込む事故**を
 * 防ぐのがこの層の仕事で、次の3つを順に確かめる。
 *   1. 封筒の site と、いま開いているページのドメインが一致するか
 *   2. そのページが「話の作成画面」か（作品の閲覧ページや管理トップでは動かさない）
 *   3. 封筒に workId があり、**かつ表に作品IDの取り出し方があれば**、URLの作品IDと一致するか
 *
 * どれか1つでも合わなければ**埋めずに理由を返す**。「たぶん合っている」で埋めない。
 * 3を確かめられたかは戻り値の workIdChecked が持つ（false のときは作者へ但し書きを出す）。
 * サイトの表は引数で受け取る（content/sites.js が唯一の表。ここへ写さない）。
 */
(function (global) {
  /**
   * ドメインの一致。完全一致か、その下位ドメインのみを認める。
   * 単なる部分一致にすると "evilkakuyomu.jp" のような別サイトを通してしまう。
   */
  function hostMatches(host, allowedHosts) {
    const lower = String(host).toLowerCase();
    return allowedHosts.some((h) => {
      const allowed = h.toLowerCase();
      return lower === allowed || lower.endsWith("." + allowed);
    });
  }

  /** ホスト名から、表の中のサイトを決める。合うものが無ければ null。 */
  function siteForHost(host, sites) {
    const lower = String(host).toLowerCase();
    // exactHost のサイト（なろう。1.5.0）は、下位のドメイン（読者のページ・ランキング）を同じサイトとみなさない
    return sites.find((s) => (s.exactHost === true ? s.hosts.includes(lower) : hostMatches(host, s.hosts))) || null;
  }

  /** パスが「話の作成画面」の形かどうか。 */
  function isPostPage(pathname, site) {
    return site.postPagePatterns.some((re) => re.test(pathname));
  }

  /** パスが「話の編集画面」の形かどうか（0.20.0）。表に editPagePatterns が無いサイトは編集画面を持たない。 */
  function isEditPage(pathname, site) {
    return Array.isArray(site.editPagePatterns) && site.editPagePatterns.some((re) => re.test(pathname));
  }

  /** パスが「公開日時の画面」の形かどうか（1.5.0）。話の画面とは別の画面で、日時だけを入れる */
  function isSchedulePage(pathname, site) {
    return Boolean(site.schedule) && site.schedule.pagePatterns.some((re) => re.test(pathname));
  }

  /** 作品の番号を、アドレスでなくページのリンクで照らす画面か（1.5.0。なろうの下書き） */
  function workIdIsOnPage(pathname, site) {
    return Boolean(site.workIdOnPage) && site.workIdOnPage.pagePatterns.some((re) => re.test(pathname));
  }

  /** 作品を登録する画面（ネオページ）か。話の貼り込み先ではないので、checkTarget は通さない */
  function isNewWorkPage(pathname, site) {
    return Boolean(site.newWork) && site.newWork.pagePatterns.some((re) => re.test(pathname));
  }

  /** 「?」の後ろの番号（数字だけ）。無い・空・同じ名が2つ・数字でないなら null */
  function queryId(parsed, name) {
    const 値 = parsed.searchParams.getAll(name);
    return 値.length === 1 && /^\d{1,30}$/.test(値[0]) ? 値[0] : null;
  }

  /** アドレスから作品の番号を取り出す（パスか、表の workIdQuery）。取れなければ null */
  function workIdFromUrl(url, site) {
    const parsed = new URL(String(url));
    return site.workIdQuery ? queryId(parsed, site.workIdQuery) : extractWorkId(parsed.pathname, site);
  }

  /** パスから作品IDを取り出す。取れなければ null。 */
  function extractWorkId(pathname, site) {
    for (const re of site.workIdPatterns) {
      const m = re.exec(pathname);
      if (m && m[1]) {
        return m[1];
      }
    }
    return null;
  }

  function fail(reason, extra) {
    return Object.assign({ ok: false, reason }, extra || {});
  }

  /**
   * 封筒と、いま開いているページのURLを突き合わせる。
   *
   * @param {{site:string, workId?:string}} envelope 検証済みの封筒
   * @param {string} url いま開いているタブのURL
   * @param {Array} sites content/sites.js の SITES
   */
  function checkTarget(envelope, url, sites) {
    let parsed;
    try {
      parsed = new URL(String(url));
    } catch (_e) {
      // chrome:// や about:blank、URLを取れないタブがここに来る。
      return fail("bad-url");
    }

    // 貼り込めないサイト宛ての原稿は、どの画面で押しても先にそう言う（2026-12-24。「そのサイトの話の作成画面を
    // 開いてください」と案内すると、開いても何も起きない）
    const 宛先 = sites.find((s) => s.id === envelope.site);
    if (宛先 && !宛先.supported) {
      return fail("unsupported-site", { expectedSite: envelope.site });
    }

    const site = siteForHost(parsed.hostname, sites);
    if (!site || site.id !== envelope.site) {
      return fail("site-mismatch", { expectedSite: envelope.site, actualHost: parsed.hostname });
    }

    if (!site.supported) {
      // 表に枠だけある（なろう）サイト。規約の判断が済むまで貼り込まない。
      return fail("unsupported-site", { expectedSite: envelope.site });
    }

    // 0.20.0：話の編集画面も貼り込み先にする。どちらの画面かは pageKind で持ち回る（編集なら置き換えの確認を毎回出す）
    // 1.5.0：公開日時の画面（schedule）。題と本文には触らず、日時だけを入れる
    const 直しの番号がある = Boolean(site.editQuery) && parsed.searchParams.getAll(site.editQuery).some((v) => v.trim() !== "");
    const pageKind = isPostPage(parsed.pathname, site)
      ? 直しの番号がある
        ? "edit"
        : "post"
      : isEditPage(parsed.pathname, site)
        ? "edit"
        : isSchedulePage(parsed.pathname, site)
          ? "schedule"
          : null;
    if (pageKind === null) {
      return fail("not-post-page", { expectedSite: envelope.site });
    }

    // 表に取り出し方が1つも無いサイト（アルファポリス）は、**照合しないと決めてある**。
    // URLの数字を当てずっぽうで作品IDとみなすと、たまたま一致したときに
    // 「確かめた」という顔で別の作品へ貼り込む——取り違え防止そのものが無効になる。
    // 照合しないことは作者へ伝える（呼ぶ側が workIdChecked を見る）。
    const 照合できる = site.workIdPatterns.length > 0 || Boolean(site.workIdQuery);

    // 照合に使えない形の番号（なろうの Nコード。1.5.0）は、番号が無いのと同じに扱う（確かめていない、と作者に言う）
    const 使えない番号 = site.ignoreWorkId instanceof RegExp && site.ignoreWorkId.test(String(envelope.workId));

    if (envelope.workId !== undefined && !使えない番号 && workIdIsOnPage(parsed.pathname, site)) {
      // アドレスに番号が無い画面。ページの中のリンクで照らすのは貼り込み係（fill.js）で、合わなければそこで止める
      return { ok: true, siteId: site.id, workId: null, workIdChecked: false, workIdOnPage: true, pageKind };
    }

    if (envelope.workId !== undefined && !使えない番号 && 照合できる) {
      const actualWorkId = workIdFromUrl(parsed.href, site);
      if (actualWorkId === null) {
        // 取り出せるはずのサイトで読めない＝ページの形が変わった。防げないなら貼り込まない。
        return fail("work-id-not-found", { expectedSite: envelope.site });
      }
      if (actualWorkId !== envelope.workId) {
        return fail("work-mismatch", {
          expectedSite: envelope.site,
          expectedWorkId: envelope.workId,
          actualWorkId,
        });
      }
      return { ok: true, siteId: site.id, workId: actualWorkId, workIdChecked: true, pageKind };
    }

    return {
      ok: true,
      siteId: site.id,
      workId: 照合できる ? workIdFromUrl(parsed.href, site) : null,
      // 封筒に作品IDが無い場合も「照合していない」。作者から見れば同じことなので分けない。
      workIdChecked: false,
      pageKind,
    };
  }

  const api = { hostMatches, siteForHost, isPostPage, isEditPage, isSchedulePage, isNewWorkPage, workIdIsOnPage, extractWorkId, workIdFromUrl, checkTarget };

  if (typeof module !== "undefined" && typeof module.exports !== "undefined") {
    module.exports = api;
  }
  global.NPHMatch = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
