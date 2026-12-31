"use strict";

/**
 * 自分の作品の一覧の封筒 `novelai-own-works`（ヘルパー → 受け手、クリップボード。作者の決定 D0215・D0220。
 * 形は統合小説執筆環境と 2026-12-31 に決めた。設計書4.9の4）。
 *
 *   { "novelai-own-works": 1, "site": "alphapolis", "source": "list"|"registered", "readAt": "…+09:00",
 *     "page"?: 2, "hasMore"?: true,
 *     "works": [{ "workId": "…", "title": "…", "pageUrl"?: "…", "completion"?: "ongoing"|"completed", "tags"?: ["…"] }] }
 *
 * - source が list … 作者が開いた「自分の作品の一覧」の画面で、右クリックから選んだときに、その1ページだけを読んだもの
 * - source が registered … この拡張に登録してある作品。ページは読まない
 * - 題の無い行は渡さない。読めなかった欄は欄ごと省く。200作品を超えたら何も渡さない（切って渡すと、無い作品に気づけない）
 * - 作者用の画面のアドレスは入れない
 */
(function (global) {
  const MARKER = "novelai-own-works";
  const ENVELOPE_VERSION = 1;
  const MAX_WORKS = 200;

  /** 登録した作品のサイト（読み取りの表の id）と、封筒の site・画面の名 */
  const REGISTERED_SITES = [
    { siteId: "kakuyomu", site: "kakuyomu", label: "カクヨム" },
    { siteId: "alphapolis", site: "alphapolis", label: "アルファポリス" },
    // なろう本体は読まない（作者の裁定 2026-09-05）。登録は「なろうファンDB」の作品のページから
    { siteId: "narouFun", site: "narou", label: "小説家になろう" },
  ];

  /** その土地の時差つきの日時（章立ての封筒と同じ形） */
  function 時差つき(now) {
    const 二桁 = (n, w) => String(n).padStart(w || 2, "0");
    const ずれ = -now.getTimezoneOffset();
    const 絶対 = Math.abs(ずれ);
    return (
      `${now.getFullYear()}-${二桁(now.getMonth() + 1)}-${二桁(now.getDate())}` +
      `T${二桁(now.getHours())}:${二桁(now.getMinutes())}:${二桁(now.getSeconds())}.${二桁(now.getMilliseconds(), 3)}` +
      `${ずれ >= 0 ? "+" : "-"}${二桁(Math.floor(絶対 / 60))}:${二桁(絶対 % 60)}`
    );
  }

  /** 読者向けの作品のページ。番号だけで決まるサイトだけ（アルファポリスは作者の番号も要るので作れない） */
  function 作品のページ(site, workId) {
    if (site === "kakuyomu" && /^\d+$/.test(workId)) {
      return `https://kakuyomu.jp/works/${workId}`;
    }
    if (site === "narou" && /^n\d+[a-z]+$/i.test(workId)) {
      return `https://ncode.syosetu.com/${workId.toLowerCase()}/`;
    }
    return undefined;
  }

  /**
   * 封筒を作る。
   * @returns {{ok:true, text:string, count:number, untitled:number, hasMore:boolean}|{ok:false, reason:"empty"|"too-many", count:number, untitled?:number}}
   *   untitled は、題が分からず渡さなかった作品の数
   */
  function makeOwnWorks({ site, source, works, page, hasMore }, now) {
    const 行たち = [];
    let untitled = 0;
    for (const w of works || []) {
      const title = typeof w.title === "string" ? w.title.trim() : "";
      if (title === "") {
        untitled += 1;
        continue;
      }
      const 行 = { workId: site === "narou" ? String(w.workId).toUpperCase() : String(w.workId), title };
      const pageUrl = w.pageUrl || 作品のページ(site, 行.workId);
      if (pageUrl) {
        行.pageUrl = pageUrl;
      }
      if (w.completion === "ongoing" || w.completion === "completed") {
        行.completion = w.completion;
      }
      if (Array.isArray(w.tags) && w.tags.length > 0) {
        行.tags = w.tags.slice();
      }
      行たち.push(行);
    }
    if (行たち.length === 0) {
      return { ok: false, reason: "empty", count: 0, untitled };
    }
    if (行たち.length > MAX_WORKS) {
      return { ok: false, reason: "too-many", count: 行たち.length };
    }
    const 封筒 = { [MARKER]: ENVELOPE_VERSION, site, source, readAt: 時差つき(now) };
    if (Number.isSafeInteger(page) && page > 0) {
      封筒.page = page;
    }
    if (hasMore === true) {
      封筒.hasMore = true;
    }
    封筒.works = 行たち;
    return { ok: true, text: JSON.stringify(封筒), count: 行たち.length, untitled, hasMore: hasMore === true };
  }

  /**
   * 登録した作品を、1つのサイトの分だけ並べる。題は集計の記録から、タグと連載の状態は拡張が覚えている分から足す。
   * @param {object} 状態 common/stash.js の状態
   * @param {object} 記録 common/history.js の記録
   */
  function registeredWorks(siteId, 状態, 記録, Stash) {
    const そろえる = (id) => Stash.normalizeWorkId(siteId, id);
    const 同じ = (x, id) => x && x.siteId === siteId && そろえる(x.workId) === id;
    return (状態.ownWorks || [])
      .filter((w) => w.siteId === siteId)
      .map((w) => {
        const id = そろえる(w.workId);
        const 記 = ((記録 && 記録.works) || []).find((x) => 同じ(x, id));
        // 溜まっている分と、直前に渡した分のうち、新しい封筒から見る
        const 封筒たち = [...(状態.items || []), ...((状態.handed && 状態.handed.items) || [])]
          .filter((i) => 同じ(i, id) && i.envelope)
          .map((i) => i.envelope)
          .sort((a, b) => String(b.readAt || "").localeCompare(String(a.readAt || "")));
        const 新しい = (欄) => (封筒たち.find((e) => e[欄] !== undefined) || {})[欄];
        const 事柄 = Stash.withFacts({}, 状態.workFacts, siteId, id);
        return {
          workId: id,
          title: (記 && 記.title) || 新しい("title"),
          completion: 事柄.completion || 新しい("completion"),
          tags: 事柄.tags || 新しい("tags"),
        };
      });
  }

  const api = { MARKER, MAX_WORKS, REGISTERED_SITES, makeOwnWorks, registeredWorks };

  if (typeof module !== "undefined" && typeof module.exports !== "undefined") {
    module.exports = api;
  }
  global.NPHOwnWorks = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
