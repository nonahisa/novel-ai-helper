"use strict";

/**
 * ［Xで告知］の文と、X の公式の投稿画面の URL を組み立てる係（1.5.0 の次のバージョン。
 * 作者の決定 2026-12-25「ヘルパーにも付ける」「お知らせにボタンを付ける」、決定の台帳 D0031・D0032。設計書11.3）。
 *
 * - **作者が［Xで告知］（お知らせ・アイコンの下の小窓。D0397）を押したときだけ**、文の入った X の投稿画面を開く。投稿ボタンは作者が押す
 * - X の画面には触れない（権限も足さない）。渡すのは引数 text の1つだけ
 * - 文は、作品名・話の題・作品の URL。話への直リンクと、作者だけが開ける画面の URL は載せない
 * - 拡張の中には保存しない。押されるまでの文は、お知らせの ID に入れて Chrome に持っていてもらう
 *   （裏方は答えを待つあいだに止められるため。お知らせを消せば文も消える）
 */
(function (global) {
  /** X の公式の投稿画面（docs.x.com の Web Intent。2026-12-31 に公式の文書で確かめた） */
  const COMPOSE = "https://x.com/intent/tweet";
  /** 1つの投稿の字数（日本語などは1字を2と数える）。URL は長さによらず 23 と数えられる */
  const LIMIT = 280;
  const URL_WEIGHT = 23;
  const ID_HEAD = "novelai-helper-xpost|";
  /** ID の中での改行の代わり。Windows の通知へ渡る途中で改行が空白に変わると、押したときに別の ID になるため（T0129） */
  const 改行の印 = "\u2424";

  /** 作品のページの URL。作品の番号だけから組めるサイト（いまはカクヨムだけ）でなければ null */
  function workUrl(site, workId) {
    return site === "kakuyomu" && /^\d{1,30}$/.test(String(workId || "")) ? `https://kakuyomu.jp/works/${workId}` : null;
  }

  /** X の数え方で1字の重さ（公式の数え方：ラテン文字などは1、ほかは2） */
  function 重さ(字) {
    const c = 字.codePointAt(0);
    return c <= 4351 || (c >= 8192 && c <= 8205) || (c >= 8208 && c <= 8223) || (c >= 8242 && c <= 8247) ? 1 : 2;
  }

  function weightOf(text) {
    return Array.from(text).reduce((計, 字) => 計 + 重さ(字), 0);
  }

  function 一行(v) {
    return typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  }

  /** 重さが上限に収まるように後ろを切り、「…」を付ける。1字も残らなければ空 */
  function 縮める(text, 上限) {
    if (weightOf(text) <= 上限) {
      return text;
    }
    let 残り = 上限 - 重さ("…");
    let 出 = "";
    for (const 字 of Array.from(text)) {
      残り -= 重さ(字);
      if (残り < 0) {
        break;
      }
      出 += 字;
    }
    return 出 === "" ? "" : `${出}…`;
  }

  /**
   * 告知の文。長すぎるときは、話の題、作品名の順に縮める（URL は切らない）。
   * URL が決まらない・作品名も話の題も無いときは null（［Xで告知］を出さない）。
   *
   * @param {{site:string, workId:string, workTitle?:string|null, episodeTitle?:string|null}} input
   */
  function composeText(input) {
    const url = workUrl(input.site, input.workId);
    let 作品名 = 一行(input.workTitle);
    let 題 = 一行(input.episodeTitle);
    if (url === null || (作品名 === "" && 題 === "")) {
      return null;
    }
    const 改行の数 = (作品名 !== "" ? 1 : 0) + (題 !== "" ? 1 : 0);
    const 使える = LIMIT - URL_WEIGHT - 改行の数;
    題 = 縮める(題, Math.max(0, 使える - weightOf(作品名)));
    作品名 = 縮める(作品名, 使える - weightOf(題));
    return [作品名, 題, url].filter((x) => x !== "").join("\n");
  }

  /** 投稿画面の URL。全部を encodeURIComponent に通す（「#」「&」で切れないように） */
  function composeUrl(text) {
    return `${COMPOSE}?text=${encodeURIComponent(text)}`;
  }

  /** お知らせの ID に文を入れる。同じ文でも別のお知らせになるよう、時刻も入れる */
  function notificationId(text, now) {
    return `${ID_HEAD}${(now instanceof Date ? now : new Date()).getTime()}|${text.replace(/\n/g, 改行の印)}`;
  }

  /** お知らせの ID から文を取り出す。［Xで告知］のお知らせでなければ null */
  function textFromId(id) {
    const m = /^novelai-helper-xpost\|\d+\|([\s\S]+)$/.exec(String(id || ""));
    return m ? m[1].split(改行の印).join("\n") : null;
  }

  const api = { LIMIT, workUrl, weightOf, composeText, composeUrl, notificationId, textFromId };

  if (typeof module !== "undefined" && typeof module.exports !== "undefined") {
    module.exports = api;
  }
  global.NPHXPost = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
