/**
 * 押したときの診断の記録（0.21.0。作者の答え 2026-11-12「作る」）。
 *
 * 作者がツールバーのアイコンを**押したときだけ**、押した画面の「アドレスの形」と、押して何をしたかを
 * 拡張の中に最新の数件だけ残し、説明のページの「診断」に出す。作者は普段どおり投稿して押すだけで、
 * 投稿・公開のあとにサイトがどの形のアドレスへ移るか（引継ぎ書3章の 0.20.0 の①）が分かる。
 *
 * 守ること（設計書2章の一線）：
 * - **開いただけでは残さない。** 呼ぶのはアイコンを押したとき（background.js の 実行する）だけ
 * - **ページから集めない。** 残すのはアドレスの形と、押した結果・止めた理由の札（1.1.0。下の表のものだけ）。数字は「#」に、なろうの Nコードは「N#」に伏せ、
 *   問い合わせ（?）と # 以降は捨てる。題・本文・欄の字は残さない
 * - ホスト名は、この拡張が入るサイト・話の番号を読むサイトのときだけ残す。ほかは「ほかのサイト」とだけ書く
 * - どこへも送らない（保存は chrome.storage.local の pressLog だけ。受け手へ渡す束にも入れない）
 */
(function (global) {
  "use strict";

  /** 残す件数。古いものから消える */
  const PRESS_LOG_MAX = 10;
  /** 1件のアドレスの形の長さの上限（変わったアドレスで保存が膨らまないように） */
  const SHAPE_MAX = 200;
  /**
   * 結果待ちの行を「結果を受信できず」とみなすまでの時間（1.1.3）。確認の窓を開いたまま席を外しても
   * 届くよう長めに取る。それまでは、あとから押した行に押し流されない
   */
  const WAITING_MAX_MS = 30 * 60 * 1000;

  /** ホストが、残してよいホストの一覧に入るか（サブドメインも含む） */
  function hostKnown(host, knownHosts) {
    const h = String(host || "").toLowerCase();
    return (knownHosts || []).some((k) => {
      const kk = String(k || "").toLowerCase();
      return kk !== "" && (h === kk || h.endsWith("." + kk));
    });
  }

  /**
   * アドレスの形を作る。
   * @param {string} url 押した画面のアドレス
   * @param {string[]} knownHosts 残してよいホスト（この拡張が入るサイトと、話の番号を読むサイト）
   * @returns {{place:string, shape:string}}
   */
  function shapeOf(url, knownHosts) {
    let u = null;
    try {
      u = new URL(String(url || ""));
    } catch (_e) {
      return { place: "ほかの画面", shape: "" };
    }
    if (u.protocol !== "https:" && u.protocol !== "http:") {
      return { place: "ほかの画面", shape: "" };
    }
    if (!hostKnown(u.hostname, knownHosts)) {
      return { place: "ほかのサイト", shape: "" };
    }
    const 形 = u.pathname
      .replace(/(^|\/)n\d{4}[a-z]{1,2}(?=\/|$)/gi, "$1N#")
      .replace(/\d+/g, "#")
      .slice(0, SHAPE_MAX);
    return { place: u.hostname.toLowerCase(), shape: 形 };
  }

  /*
    1.1.0（障害報告用の記録。作者の答え 2026-11-28「失敗の種類を残す」）：押した結果と、止めたときの理由の札。
    **札は下の表にあるものだけを残す。** 知らせの文・クリップボード由来の detail（サイトの名・字数など）・例外の文は
    残さない——表に無い札は、欄ごと捨てる（行は残す）。札の無い前の版の行も、そのまま読む。
  */
  /** 押した結果 */
  const RESULT_LABELS = {
    done: "完了",
    stopped: "中止",
    waiting: "結果待ち",
    // 1.1.3：結果待ちのまま WAITING_MAX_MS が過ぎた（ページを閉じた・保存に失敗した・押し流された前の版の行など）
    lost: "結果を受信できず",
  };

  /** 止めた理由の札と、作者が読む名前（説明のページ・障害報告用の記録に出す） */
  const REASON_LABELS = {
    busy: "前の処理の途中",
    "nothing-here": "ここではできることが無い",
    unexpected: "予期しないエラー",
    other: "その他",
    "clipboard-read": "クリップボードを読み取れなかった",
    "clipboard-write": "クリップボードにコピーできなかった",
    "no-manuscript": "クリップボードに原稿が無い",
    "envelope-empty": "クリップボードが空",
    "envelope-not-json": "貼り込み用のデータでない",
    "envelope-not-object": "貼り込み用のデータでない",
    "envelope-not-envelope": "貼り込み用のデータでない",
    "envelope-bad-version": "貼り込み用のデータのバージョンが違う",
    "envelope-unknown-site": "対応していないサイト宛てのデータ",
    "envelope-bad-body": "本文の形が合わない",
    "envelope-bad-title": "題の形が合わない",
    "envelope-bad-workid": "作品の番号の形が合わない",
    "envelope-bad-chapter": "章の形が合わない",
    "envelope-bad-postref": "話の番号の形が合わない",
    "envelope-bad-html": "書式つきの本文の形が合わない",
    "envelope-bad-images": "画像の形が合わない",
    "envelope-bad-publishat": "公開日時の形が合わない",
    "envelope-bad-preface": "前書きの形が合わない",
    "envelope-bad-postscript": "後書きの形が合わない",
    "envelope-bad-insertat": "割り込みの番号の形が合わない",
    "match-bad-url": "画面のアドレスを読み取れない",
    "match-site-mismatch": "別のサイトの原稿",
    "match-unsupported-site": "貼り込みに対応していないサイト",
    "match-not-post-page": "話の作成画面でない",
    "match-work-id-not-found": "画面から作品の番号を読み取れない",
    "match-work-mismatch": "別の作品の原稿",
    "page-not-ready": "ページが応えなかった",
    "login-page": "ログインの画面",
    "fields-not-found": "欄が見つからない",
    "over-limit": "サイトの字数の上限を超える",
    "body-not-empty": "本文に字や画像がある記事（note）",
    "not-kept": "入れた字が欄に残らなかった",
    "text-short": "文の一部しか入らなかった（note）",
    "paste-not-accepted": "ページが貼り付けを受け付けなかった",
    canceled: "確認の画面で取りやめた",
    // 作品の登録画面（ネオページ）
    "envelope-not-work": "作品の情報が無い（作品の登録画面）",
    "envelope-bad-synopsis": "あらすじの形が合わない",
    "envelope-bad-tags": "タグの形が合わない",
    "work-wrong-page": "作品の登録画面でない",
    "work-tags": "タグが入らなかった・決まらなかった",
    // 1.5.0：前に貼った原稿で押し直したが、画面の本文が同じ
    "same-body": "前に貼った原稿と同じため、話の番号を渡した",
    // 1.5.0：公開日時の画面
    "schedule-nothing": "公開日時の無い原稿",
    "schedule-bad-time": "入れられない公開日時",
    "schedule-not-chosen": "日時の指定が選ばれていない",
    "schedule-no-episode": "公開日時を入れる話が決まらない",
    "page-exception": "ページの中で予期しないエラー",
    "posted-not-here": "話の番号を読み取れない画面",
    "nothing-to-hand": "渡すものが無い",
    "stats-not-ready": "読者の反応の画面が応えなかった",
    "stats-read": "読者の反応を読み取れなかった",
    "stash-failed": "読者の反応を保存できなかった",
    "record-failed": "集計の記録を残せなかった",
    "contests-not-here": "公募の一覧の画面でない",
    "contests-read": "公募の一覧を読み取れなかった",
    "rankings-not-ready": "ランキングの画面が応えなかった",
    "rankings-not-found": "ランキングに作品が無い",
    "rankings-no-own-works": "このサイトで登録した作品が無い",
    "rankings-read": "ランキングを読み取れなかった",
    "fill-waiting": "確認の画面が開いたまま",
    // 1.4.0：note のバックアップ
    "note-no-account": "note のアカウントを登録していない",
    "note-other-account": "登録したのと別の note のアカウント",
    "note-not-ready": "note の画面が応えなかった",
    "note-read": "note の画面を読み取れなかった",
    "note-empty": "note の画面に渡すものが無い",
    "note-too-large": "note の記事の本文が長すぎる",
    "note-too-many-images": "note の記事の画像が多すぎる",
  };

  /** 結果待ちの押しの鍵（ページ側の結果を、同じ押しの1件へ戻すため。中身は乱数だけ） */
  const PRESS_ID = /^[a-z0-9]{8}$/;

  /** 札と結果を確かめて、1件に付ける（表に無ければ付けない） */
  function withOutcome(行, result, reason, id) {
    if (typeof result === "string" && Object.prototype.hasOwnProperty.call(RESULT_LABELS, result)) {
      行.result = result;
    }
    if (行.result === "stopped" && typeof reason === "string" && Object.prototype.hasOwnProperty.call(REASON_LABELS, reason)) {
      行.reason = reason;
    }
    if (行.result === "waiting" && typeof id === "string" && PRESS_ID.test(id)) {
      行.id = id;
    }
    return 行;
  }

  /**
   * アドレスの形のうち、そのまま残してよい語（この拡張の表に出てくる画面の語。1.1.0 で障害報告用の記録のために作り、1.1.1 から保存の前にも通す）。
   * これ以外の部分は〈語〉に伏せる——カクヨムの /users/<ユーザー名> のような形で、名前を出さないため
   */
  const SHAPE_WORDS = new Set([
    "my", "works", "work", "episodes", "episode", "new", "edit", "users", "user", "accesses", "stats",
    "tags", "ranking", "rankings", "contest", "contests", "novel", "novels", "mypage", "author", "detail",
    "manage", "save_episode", "settings", "top", "ncode", "usernovelmanage", "usernoveldatamanage",
    "updateinput", "noveldataid", "content", "chapter", "page", "history", "measurements", "reader",
    "annual", "completed", "hot", "posting", "rank", "list", "daily", "weekly", "monthly", "quarter",
    "yearly", "total", "genre", "all", "bungakusyou", "kobo", "read", "index", "save", "genrelist", "type",
    // 1.5.0：なろうの話の画面と、公開日時の画面
    "draftepisode", "input", "draftepisodeid", "view", "publish", "schedule",
  ]);
  const MASKED_WORD = "〈語〉";

  /** この次の部分は、どんな字でも必ず伏せる（人の名前・タグの名前が入る） */
  const ALWAYS_MASK_AFTER = new Set(["users", "user", "tags"]);
  /** この次の2つまでの部分は、下の名ならそのまま（ランキングのジャンルと期間の名） */
  const CATEGORY_AFTER = new Set(["rankings", "ranking", "rank"]);
  /**
   * ランキングのジャンル・期間・種類の名（1.1.3。content/statsSites.js の表と同じ。test/pressLog.test.js が見張る）。
   * 1.1.2 までは英小文字なら何でも残していた——ここに無い名は〈語〉に伏せる
   */
  const CATEGORY_WORDS = new Set([
    "daily", "weekly", "monthly", "yearly", "entire", "all",
    "fantasy", "action", "sf", "love_story", "romance", "drama", "horror", "mystery", "nonfiction", "history",
    "criticism", "others", "hot", "annual", "completed",
  ]);

  /** アドレスの形の、決まった語でない部分を〈語〉に伏せる。伏せた数も返す */
  function maskShape(shape) {
    let masked = 0;
    let 必ず伏せる = false;
    let 区分の残り = 0;
    const 形 = String(shape || "")
      .split("/")
      .map((part) => {
        if (part === "") {
          return part;
        }
        const 伏せる番 = 必ず伏せる;
        必ず伏せる = false;
        const 区分 = 区分の残り > 0;
        区分の残り = Math.max(0, 区分の残り - 1);
        if (伏せる番) {
          masked += 1;
          return MASKED_WORD;
        }
        if (part === "#" || part === "N#") {
          return part;
        }
        // 数字を # にした語（例 weekly_#・#contest）は、# と前後の記号を外して語として見る
        const 語 = part.replace(/#/g, "").replace(/^[-_.]+|[-_.]+$/g, "");
        if (語 === "" || SHAPE_WORDS.has(語) || (区分 && CATEGORY_WORDS.has(語))) {
          if (ALWAYS_MASK_AFTER.has(語)) 必ず伏せる = true;
          if (CATEGORY_AFTER.has(語)) 区分の残り = 2;
          return part;
        }
        masked += 1;
        return MASKED_WORD;
      })
      .join("/");
    return { shape: 形, masked };
  }

  /** 伏せた形を上限で切る（1.1.3：〈語〉を途中で切らないよう、はみ出す部分は区切りの「/」から捨てる） */
  function 上限で切る(shape) {
    if (shape.length <= SHAPE_MAX) {
      return shape;
    }
    const 切った = shape.slice(0, SHAPE_MAX);
    const 区切り = 切った.lastIndexOf("/");
    return 区切り > 0 ? 切った.slice(0, 区切り + 1) : 切った.replace(/〈語?$/, "");
  }

  /** 伏せて、上限で切る */
  function 伏せた形(shape) {
    return 上限で切る(maskShape(shape).shape);
  }

  /** 結果待ちのまま、時が過ぎていないか（時が無ければ過ぎていないとみなす） */
  function 待ちが新しい(e, now) {
    if (e.result !== "waiting") {
      return false;
    }
    if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
      return true;
    }
    const 押した = Date.parse(e.at);
    return Number.isNaN(押した) || now.getTime() - 押した <= WAITING_MAX_MS;
  }

  /**
   * 上限まで詰める（1.1.3）。古いものから消すが、まだ新しい結果待ちの行は後回しにする
   * （結果が届く前に何度も押されても、届いた結果を戻せるように）。それしか無ければ古いものから消す
   */
  function 詰める(entries, now) {
    const 残す = entries.slice();
    while (残す.length > PRESS_LOG_MAX) {
      const 何番 = 残す.findIndex((e) => !待ちが新しい(e, now));
      残す.splice(何番 < 0 ? 0 : 何番, 1);
    }
    return 残す;
  }

  /**
   * 保存から読んだものを、形を確かめながら記録にする（壊れた行は捨てる。札だけ壊れていれば札を捨てる）。
   * now を渡すと（1.1.3）、結果待ちのまま WAITING_MAX_MS が過ぎた行を「結果を受信できず」にする
   */
  function normalizeLog(raw, now) {
    const 行たち = raw && Array.isArray(raw.entries) ? raw.entries : [];
    const 良い = 行たち
      .filter(
        (e) =>
          e &&
          typeof e.at === "string" &&
          typeof e.place === "string" &&
          typeof e.shape === "string" &&
          typeof e.did === "string" &&
          e.shape.length <= SHAPE_MAX
      )
      .map((e) =>
        // 1.1.1：前の版で名前のまま残った行も、読むときに伏せ直す（消さない）
        withOutcome({ at: e.at, place: e.place, shape: 伏せた形(e.shape), did: e.did, posted: !!e.posted }, e.result, e.reason, e.id)
      )
      .map((e) => (e.result === "waiting" && !待ちが新しい(e, now) ? withOutcome({ at: e.at, place: e.place, shape: e.shape, did: e.did, posted: e.posted }, "lost") : e));
    return { entries: 詰める(良い, now) };
  }

  /**
   * 1件足す（新しいものを末尾に。上限を超えたら古いものから消す）。
   * @param {object} log normalizeLog の形
   * @param {{url:string, did:string, posted?:boolean, result?:string, reason?:string, id?:string}} press
   *   押したアドレスと、押して何をしたか。結果と止めた理由の札（1.1.0）、結果待ちの鍵
   * @param {string[]} knownHosts
   * @param {Date} now
   */
  function addPress(log, press, knownHosts, now) {
    const 形 = shapeOf(press && press.url, knownHosts);
    const place = 形.place;
    // 1.1.1：ユーザー名・タグの名のような、決まった語でない部分は保存の前に〈語〉にする
    const shape = 伏せた形(形.shape);
    const d = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
    const 行 = withOutcome(
      {
        at: d.toISOString(),
        place,
        shape,
        did: String((press && press.did) || "nothing").slice(0, 40),
        posted: !!(press && press.posted),
      },
      press && press.result,
      press && press.reason,
      press && press.id
    );
    return { entries: 詰める(normalizeLog(log, d).entries.concat([行]), d) };
  }

  /**
   * ページ側の結果があとから届いたとき（貼り込みは、確認の窓を待たずに押しの記録を書く）、
   * 同じ鍵の結果待ちの1件だけを、完了／中止に直す。見つからなければそのまま返す。
   */
  function settleResult(log, id, ok, reason) {
    const 記録 = normalizeLog(log);
    if (typeof id !== "string" || !PRESS_ID.test(id)) {
      return 記録;
    }
    const 何番 = 記録.entries.findIndex((e) => e.result === "waiting" && e.id === id);
    if (何番 < 0) {
      return 記録;
    }
    const e = 記録.entries[何番];
    const 直した = withOutcome(
      { at: e.at, place: e.place, shape: e.shape, did: e.did, posted: e.posted },
      ok ? "done" : "stopped",
      ok ? undefined : reason || "other"
    );
    return { entries: 記録.entries.map((x, i) => (i === 何番 ? 直した : x)) };
  }

  /** 結果待ちの鍵を作る（英小文字と数字の8字。作品や画面とは関わらない乱数） */
  function newPressId(randomValues) {
    const 字 = "abcdefghijklmnopqrstuvwxyz0123456789";
    const 乱 = new Uint8Array(8);
    const 既定 =
      globalThis.crypto && typeof globalThis.crypto.getRandomValues === "function"
        ? (a) => globalThis.crypto.getRandomValues(a)
        : (a) => a.forEach((_b, i) => (a[i] = Math.floor(Math.random() * 256))); // 鍵は照合用で、秘密ではない
    (randomValues || 既定)(乱);
    return Array.from(乱, (b) => 字[b % 字.length]).join("");
  }

  /** 押して何をしたか（background.js の kind）を、作者が読む言葉にする */
  const DID_LABELS = {
    fill: "原稿を入れる",
    posted: "話の番号を渡す",
    announce: "告知のボタンを出す",
    stats: "読者の反応を読む",
    contests: "公募の一覧を読む",
    rankings: "ランキングの順位を読む",
    "note-backup": "note の記事・マガジンを読む",
    approve: "ご自分の作品か訊く",
    report: "集計を開く",
    hand: "まとめて渡す",
    busy: "前の処理の途中",
    nothing: "ここではできることが無い",
    error: "予期しないエラー",
  };

  /** 説明のページに出す字（1件1行。新しい順）。now を渡すと、届かなかった結果待ちをそう書く（1.1.3） */
  function formatLog(log, toLocal, now) {
    const 行たち = normalizeLog(log, now).entries.slice().reverse();
    if (行たち.length === 0) {
      return "まだ記録はありません。投稿サイトの画面でツールバーのアイコンを押すと、ここに残ります。";
    }
    const 日時 = typeof toLocal === "function" ? toLocal : (iso) => iso;
    return 行たち
      .map((e) => {
        const どこ = e.shape ? `${e.place}${e.shape}` : e.place;
        const 番号 = e.posted ? "（話の番号を読む画面）" : "";
        const 結果 = e.result
          ? `（${RESULT_LABELS[e.result]}${e.reason ? `：${REASON_LABELS[e.reason]}` : ""}）`
          : "";
        return `${日時(e.at)}　${どこ}${番号}　→ ${DID_LABELS[e.did] || e.did}${結果}`;
      })
      .join("\n");
  }

  const api = {
    PRESS_LOG_MAX,
    SHAPE_MAX,
    WAITING_MAX_MS,
    DID_LABELS,
    RESULT_LABELS,
    REASON_LABELS,
    MASKED_WORD,
    hostKnown,
    shapeOf,
    maskShape,
    normalizeLog,
    addPress,
    settleResult,
    newPressId,
    formatLog,
  };

  if (typeof module !== "undefined" && typeof module.exports !== "undefined") {
    module.exports = api;
  }
  global.NPHPressLog = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
