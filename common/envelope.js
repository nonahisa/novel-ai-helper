"use strict";

/**
 * クリップボードから受け取った「封筒」を検証する。
 *
 * 封筒の形（母艦側と同一。設計書6.79.3）：
 *   {"novelai-post":1, "site":"kakuyomu"|"narou"|"alphapolis",
 *    "workId"?:string, "title":string, "body":string, "chapter"?:string, "postRef"?:string}
 *   postRef（0.20.0）：受け手がどの話の貼り込みかを後で見分ける札。英数字と - _ で1〜64字。
 *   中身はヘルパーには意味が無い（読まずに持ち、話の番号を送り返す封筒 novelai-posted でそのまま返す）
 *   publishAt・なろうの preface・postscript・insertAt（1.5.0）は設計書4.5
 *   html・images（1.2.0）・cover（1.3.0。note の扉絵）は設計書4.5。cover だけは崩れていても封筒ごとは断らない
 *
 * 方針：
 * - **余分な欄は無視して読む**（母艦側が将来 caption などを足しても、古い貼り込み係が壊れない）
 * - **版数が1でなければ断る**（知らない版を「たぶん同じだろう」で読むと、
 *   欄の意味が変わっていたときに本文を取り違えて埋めることになる）
 * - ここでは文言を作らない。理由（reason）だけを返し、日本語は messages.js が持つ
 *   ——判定そのものをテストで確かめられるようにするため。
 */
(function (global) {
  /** 貼り込み係が知っているサイト。ここに無い site の封筒は読まない。 */
  const KNOWN_SITES = ["kakuyomu", "narou", "alphapolis", "note", "neopage"];

  /**
   * 書式つきの本文（1.2.0。note 宛て）の上限（字）。見出しや太字のタグが付く分、本文の上限より長くとる。
   * これを超えるのは受け手の取り違え（作品まるごと等）とみなして断る。
   */
  const MAX_HTML_LENGTH = 2000000;

  /** 画像の上限（1.2.0）。枚数と1枚の大きさ（note の本文の画像の上限 10MB に合わせる。公式ヘルプ 2026-12-06） */
  const MAX_IMAGES = 20;
  const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
  /** 画像の合計の上限（元の大きさ。統合の返事 2026-12-06：base64 で最大約270MB の字がクリップボードに乗らないように） */
  const MAX_IMAGES_TOTAL_BYTES = 25 * 1024 * 1024;
  const IMAGE_MIMES = ["image/jpeg", "image/png", "image/gif"];
  /**
   * 扉絵（cover。1.3.0）の形。note の見出し画像のファイルの欄が受けるのは JPEG・PNG・WebP で、GIF は入らない
   * （2026-12-12、試しの下書きで確かめた）。1枚の上限は本文の画像と同じ 10MB（統合との約束 2026-12-12）
   */
  const COVER_MIMES = ["image/jpeg", "image/png", "image/webp"];
  const MAX_COVER_BYTES = 10 * 1024 * 1024;
  /**
   * 形ごとの中身の頭の印（最初の数バイト）。null は「何でもよい」（WebP の 4〜7 バイト目はファイルの大きさ）。
   * mime と中身が食い違うものは使わない（統合との約束③）——note へ渡してから「読めない画像」で止まるより、
   * 貼る前に捨てて「扉絵は入れませんでした」と言うほうが作者に分かりやすいため
   */
  const COVER_SIGNATURES = {
    "image/jpeg": [0xff, 0xd8, 0xff],
    "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    "image/webp": [0x52, 0x49, 0x46, 0x46, null, null, null, null, 0x57, 0x45, 0x42, 0x50],
  };

  /** 母艦と揃える封筒の版。ここに無い版が来たら、読まずに断る。 */
  const ENVELOPE_VERSION = 1;
  /**
   * 読み飛ばされると困る欄（publishAt・なろうの insertAt）が付いた封筒の版（1.5.0。統合の相談 2026-12-27）。
   * 1.4.0 までは知らない欄を黙って読み飛ばすので、版が1のままだと、日時が入らないまま投稿してすぐ公開される。
   * 2 なら古いヘルパーが封筒ごと断る
   */
  const ENVELOPE_VERSION_SCHEDULED = 2;

  /**
   * 本文の上限（字）。
   *
   * 1話がこの長さになることは無い。ここまで来ているのは、母艦側が作品まるごとを
   * 詰めた、クリップボードに別の巨大なJSONが載っていた、といった**間違い**のとき。
   * そのまま欄へ流し込むと投稿画面が固まり、作者は何が起きたか分からないまま
   * 書きかけを失いかねないので、貼り込む前に断る。
   */
  const MAX_BODY_LENGTH = 500000;

  /** 章の題の上限（字）。章の題がこの長さになることは無い（0.15.0）。 */
  const MAX_CHAPTER_LENGTH = 200;

  /**
   * 話の題の上限（字）。どのサイトの題の欄もこれよりずっと短い（なろう100字・ネオページ60字）。
   * 超えたら受け手の取り違え（本文を題の欄に詰めたなど）とみなして断る（セキュリティチェック 2026-11-20、作者の答え 11-21）。
   */
  const MAX_TITLE_LENGTH = 1000;

  /** 前書き・後書きの上限（字。1.5.0。なろうの公式ヘルプ32） */
  const MAX_NOTE_LENGTH = 20000;

  /** 公開日時の読み方は common/publishAt.js の1か所（先に読み込んでおく） */
  const PublishAt =
    typeof module !== "undefined" && typeof module.exports !== "undefined" ? require("./publishAt.js") : global.NPHPublishAt;

  function fail(reason, detail) {
    return { ok: false, reason, detail };
  }

  /** 作品の登録画面へ入れる封筒（novelai-work）の版 */
  const WORK_VERSION = 1;
  const WORK_SITES = ["neopage"];
  /** 受け手の取り違え（作品まるごと等）とみなす長さ。サイトの上限（表の newWork.limits）はもっと短く、超えたらページ側で止める */
  const MAX_SYNOPSIS_LENGTH = 20000;
  const MAX_TAGS = 100;
  const MAX_TAG_LENGTH = 100;

  /**
   * 作品の情報の封筒（ネオページの作品の登録画面。統合との約束 2026-12-07）を読む。
   *   {"novelai-work":1, "site":"neopage", "title":"…", "synopsis":"…", "tags":["…"]}
   * title は必ず。synopsis・tags は省いてよい。形が崩れていれば封筒ごと断る。
   * @returns {{ok:true, work:{site:string, title:string, synopsis?:string, tags?:string[]}}|{ok:false, reason:string, detail?:string}}
   *   reason が not-work なら、作品の情報の封筒ではない（話の原稿・ただの文など）
   */
  function parseWorkEnvelope(text) {
    let raw = null;
    try {
      raw = typeof text === "string" ? JSON.parse(text) : null;
    } catch (_e) {
      raw = null;
    }
    if (raw === null || typeof raw !== "object" || Array.isArray(raw) || !Object.prototype.hasOwnProperty.call(raw, "novelai-work")) {
      return fail("not-work");
    }
    if (raw["novelai-work"] !== WORK_VERSION) {
      return fail("bad-version", String(raw["novelai-work"]));
    }
    if (typeof raw.site !== "string" || !WORK_SITES.includes(raw.site)) {
      return fail("unknown-site", String(raw.site));
    }
    if (typeof raw.title !== "string" || raw.title.trim() === "" || raw.title.length > MAX_TITLE_LENGTH || /[\r\n]/.test(raw.title)) {
      return fail("bad-title");
    }
    const work = { site: raw.site, title: raw.title };
    if (raw.synopsis !== undefined && raw.synopsis !== null) {
      if (typeof raw.synopsis !== "string" || raw.synopsis.length > MAX_SYNOPSIS_LENGTH) {
        return fail("bad-synopsis");
      }
      if (raw.synopsis.trim() !== "") {
        work.synopsis = raw.synopsis;
      }
    }
    if (raw.tags !== undefined && raw.tags !== null) {
      if (!Array.isArray(raw.tags) || raw.tags.length > MAX_TAGS) {
        return fail("bad-tags");
      }
      // 「、」「,」はサイトがタグの区切りに使う。中に入っていると1つのタグが割れるので断る（統合も作らない約束）
      if (raw.tags.some((t) => typeof t !== "string" || t.length > MAX_TAG_LENGTH || /[、,\r\n]/.test(t))) {
        return fail("bad-tags");
      }
      const tags = [...new Set(raw.tags.map((t) => t.trim()).filter((t) => t !== ""))];
      if (tags.length > 0) {
        work.tags = tags;
      }
    }
    return { ok: true, work };
  }

  /**
   * クリップボードの文字列を封筒として読む。
   *
   * @param {unknown} text クリップボードの中身
   * @returns {{ok:true, envelope:{site:string, workId?:string, title:string, body:string, chapter?:string}}
   *          |{ok:false, reason:string, detail?:string}}
   */
  function parseEnvelope(text) {
    if (typeof text !== "string" || text.trim() === "") {
      return fail("empty");
    }

    let raw;
    try {
      raw = JSON.parse(text);
    } catch (_e) {
      // 普通の本文をコピーしたまま押した場合がここに来る。よくある操作なので、
      // 例外の中身は出さず「貼り込み用のデータがありません」で受ける。
      return fail("not-json");
    }

    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
      return fail("not-object");
    }

    if (!Object.prototype.hasOwnProperty.call(raw, "novelai-post")) {
      return fail("not-envelope");
    }

    const version = raw["novelai-post"];
    if (version !== ENVELOPE_VERSION && version !== ENVELOPE_VERSION_SCHEDULED) {
      return fail("bad-version", String(version));
    }

    if (typeof raw.site !== "string" || !KNOWN_SITES.includes(raw.site)) {
      return fail("unknown-site", typeof raw.site === "string" ? raw.site : String(raw.site));
    }

    // タイトルは空文字を許す（連載の途中で題を付けない作者がいる）。
    // ただし文字列でなければ、母艦側の作りが違うということなので断る。
    if (typeof raw.title !== "string") {
      return fail("bad-title");
    }
    if (raw.title.length > MAX_TITLE_LENGTH) {
      return fail("bad-title", `too-long:${raw.title.length}`);
    }

    // 本文が空の封筒は貼り込む意味がなく、空で上書きする事故のもとなので断る。
    if (typeof raw.body !== "string" || raw.body === "") {
      return fail("bad-body");
    }

    // 長すぎる本文も断る。理由（reason）は bad-body のままにして、
    // 何が起きたかは detail で分ける——作者への文言だけが変わればよいため。
    if (raw.body.length > MAX_BODY_LENGTH) {
      return fail("bad-body", `too-long:${raw.body.length}`);
    }

    // workId は任意。ただし「有るのに文字列でない」は母艦側の不具合なので断る。
    // 空文字は「無い」と同じ扱いにする（照合をすり抜けさせない）。
    let workId;
    if (raw.workId !== undefined && raw.workId !== null) {
      if (typeof raw.workId === "string") {
        workId = raw.workId.trim() === "" ? undefined : raw.workId.trim();
      } else if (typeof raw.workId === "number") {
        // 数で届いたら断る（作者の答え 2026-11-28）。カクヨムの作品IDは19桁あり、JSON を読んだ時点で
        // 桁が落ちる。文字に直して照合すると、正しい作品の画面でも「別の作品」と言ってしまう。
        return fail("bad-workId", "number");
      } else {
        return fail("bad-workId");
      }
    }

    /*
      chapter は任意（0.15.0。その話が属する大見出しの題。いまはアルファポリスの章の選択に使う）。
      無い・null・空（空白だけ）は「章に触らない」。
      **有るのに文字列でないときは封筒ごと断る**——同じ封筒の title・workId と同じ扱いにそろえる。
      受け手の作りが違うのに黙って読み進めると、受け手の不具合に誰も気づかないまま
      「章が選ばれない」だけが続くため（設計書4.4の「読めない欄は欄なし」は、版の違う受け手が
      知らない欄を足したときの決まりで、知っている欄の形が崩れているときの決まりではない）。
      200字を超えるものも、章の題ではあり得ないので受け手の取り違えとみなして断る。
    */
    let chapter;
    if (raw.chapter !== undefined && raw.chapter !== null) {
      if (typeof raw.chapter !== "string") {
        return fail("bad-chapter");
      }
      if (raw.chapter.length > MAX_CHAPTER_LENGTH) {
        return fail("bad-chapter", `too-long:${raw.chapter.length}`);
      }
      chapter = raw.chapter.trim() === "" ? undefined : raw.chapter;
    }

    /*
      postRef は任意（0.20.0）。形が崩れていれば封筒ごと断る（chapter と同じ扱い。受け手の不具合に気づけるように）。
      **ファイルの道や作品の名前を札にしないでほしい**（作者のクリップボードと拡張の保管庫を通るため）——受け手との約束
    */
    let postRef;
    if (raw.postRef !== undefined && raw.postRef !== null) {
      if (typeof raw.postRef !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(raw.postRef)) {
        return fail("bad-postRef");
      }
      postRef = raw.postRef;
    }

    /*
      html・images は任意（1.2.0。いまは note 宛て）。省いてよい欄を足すだけなので版は1のまま（設計書4.4）。
      html は受け手が記法を変換した書式つきの本文。ヘルパーはこれを素通しにせず、貼る前に決めたタグだけで組み直す
      （common/richText.js）。images はその中の <img data-ref> が指す画像の中身（base64）。
      形が崩れていれば、chapter・postRef と同じく封筒ごと断る（受け手の不具合に気づけるように）
    */
    let html;
    if (raw.html !== undefined && raw.html !== null) {
      if (typeof raw.html !== "string") {
        return fail("bad-html");
      }
      if (raw.html.length > MAX_HTML_LENGTH) {
        return fail("bad-html", `too-long:${raw.html.length}`);
      }
      html = raw.html.trim() === "" ? undefined : raw.html;
    }
    let images;
    if (raw.images !== undefined && raw.images !== null) {
      const checked = checkImages(raw.images);
      if (!checked.ok) {
        return fail("bad-images", checked.detail);
      }
      images = checked.images.length === 0 ? undefined : checked.images;
    }
    // html の <img data-ref> と images の札は1対1（統合の返事 2026-12-06。受け手の検査 4.10の2 と同じ厳しさ）。
    // 札の無い画像の位置・使われない画像・同じ画像を2度置くのは、受け手の作りの崩れなので封筒ごと断る
    const 置いた札 = html === undefined ? [] : imageRefsIn(html);
    const 持つ札 = images === undefined ? [] : images.map((i) => i.ref);
    if (置いた札.length !== new Set(置いた札).size) {
      return fail("bad-images", "ref-twice");
    }
    if (置いた札.length !== 持つ札.length || 置いた札.some((r) => !持つ札.includes(r))) {
      return fail("bad-images", "ref-mismatch");
    }

    /*
      cover は任意（1.3.0。note の見出し画像〔扉絵〕。省いてよい欄なので版は1のまま。統合との約束 2026-12-12）。
      **ほかの欄と違い、形が崩れていても封筒ごとは断らず、扉絵だけを捨てて本文は貼る**（約束④）。
      扉絵は飾りで、本文の貼り込みを止めるほどのものではないため。捨てた理由の種類は coverRejected に残し、
      画面で「扉絵は入れませんでした」と言う材料にする（文言は messages.js 側で作る）。
      作者の答え（2026-12-12、母艦経由）：空（null）は無いのと同じに扱い、何も知らせない。
      note 以外のサイトの封筒に付いていたら、黙って扉絵だけ使わない（同じ原稿をいくつかのサイトへ貼るため）
    */
    let cover;
    let coverRejected;
    if (raw.site === "note" && raw.cover !== undefined && raw.cover !== null) {
      const 画像の合計 = images === undefined ? 0 : images.reduce((s, i) => s + base64Bytes(i.data), 0);
      const checked = checkCover(raw.cover, 画像の合計);
      if (checked.ok) {
        cover = checked.cover;
      } else {
        coverRejected = checked.reason;
      }
    }

    /*
      publishAt は任意（1.5.0。公開日時。形は YYYY-MM-DDTHH:MM+09:00 だけ）。形が崩れていれば封筒ごと断る。
      過ぎた日時・刻みに合わない日時は形の崩れではないので、ここでは断らない（題と本文は入れ、日時だけ入れない）
    */
    let publishAt;
    if (raw.publishAt !== undefined && raw.publishAt !== null) {
      if (PublishAt.parsePublishAt(raw.publishAt) === null) {
        return fail("bad-publishAt");
      }
      if (version !== ENVELOPE_VERSION_SCHEDULED) {
        return fail("bad-publishAt", "needs-version-2");
      }
      publishAt = raw.publishAt;
    }

    /*
      前書き・後書き・割り込みの番号は、なろう宛てだけの任意の欄（1.5.0）。ほかのサイト宛てでは形も見ずに読み飛ばす
      （同じ原稿をいくつかのサイトへ貼るため）。insertAt は「その番号の話として入る」1以上の整数
    */
    let preface;
    let postscript;
    let insertAt;
    if (raw.site === "narou") {
      if (raw.preface !== undefined && raw.preface !== null) {
        const 合わない = checkNote(raw.preface);
        if (合わない) {
          return fail("bad-preface", 合わない);
        }
        preface = raw.preface.trim() === "" ? undefined : raw.preface;
      }
      if (raw.postscript !== undefined && raw.postscript !== null) {
        const 合わない = checkNote(raw.postscript);
        if (合わない) {
          return fail("bad-postscript", 合わない);
        }
        postscript = raw.postscript.trim() === "" ? undefined : raw.postscript;
      }
      if (raw.insertAt !== undefined && raw.insertAt !== null) {
        if (!Number.isSafeInteger(raw.insertAt) || raw.insertAt < 1) {
          return fail("bad-insertAt");
        }
        if (version !== ENVELOPE_VERSION_SCHEDULED) {
          return fail("bad-insertAt", "needs-version-2");
        }
        insertAt = raw.insertAt;
      }
    }

    // 知っている欄だけを取り出して返す（余分な欄はここで落ちる）。
    const envelope = {
      site: raw.site,
      title: raw.title,
      body: raw.body,
    };
    if (workId !== undefined) {
      envelope.workId = workId;
    }
    if (chapter !== undefined) {
      envelope.chapter = chapter;
    }
    if (postRef !== undefined) {
      envelope.postRef = postRef;
    }
    if (html !== undefined) {
      envelope.html = html;
    }
    if (images !== undefined) {
      envelope.images = images;
    }
    if (cover !== undefined) {
      envelope.cover = cover;
    }
    if (coverRejected !== undefined) {
      envelope.coverRejected = coverRejected;
    }
    for (const [欄, 値] of Object.entries({ publishAt, preface, postscript, insertAt })) {
      if (値 !== undefined) {
        envelope[欄] = 値;
      }
    }
    return { ok: true, envelope };
  }

  /** 前書き・後書きの形が合わなければ、その理由を返す（字はコードポイントで数える） */
  function checkNote(value) {
    if (typeof value !== "string") {
      return "not-string";
    }
    const 字数 = Array.from(value).length;
    return 字数 > MAX_NOTE_LENGTH ? `too-long:${字数}` : null;
  }

  /** base64 の字数から元の大きさ（バイト）を出す（詰めの = は数えない） */
  function base64Bytes(data) {
    return Math.floor((data.replace(/=+$/, "").length * 3) / 4);
  }

  /**
   * 扉絵を確かめる（1.3.0。note の封筒で、null でない cover だけを渡す）。通れば {ok:true, cover}、
   * 通らなければ {ok:false, reason} を返す。reason は捨てた理由の種類：
   *   bad-shape（{mime, data} の形でない。文字列・配列も）・
   *   bad-mime（JPEG・PNG・WebP でない。GIF も）・bad-data（base64 でない。頭に data: が付いたもの・空も）・
   *   too-large（10MB 超え）・total-too-large（images との合計が 25MB 超え）・mismatch（mime と中身の頭の印が食い違う）
   *
   * @param {unknown} value 封筒の cover
   * @param {number} 画像の合計 images の元の大きさの合計（バイト）。合計 25MB は cover も含めて数える（約束②）
   */
  /**
   * base64 として読める形か。字の種類だけでなく**字数も見る**（2026-12-24）。4で割って1余る字数や、
   * 詰めの = の数が合わないものは atob が投げ、文を貼ったあとの画像の所で貼り込みが止まるため。
   */
  function base64の形か(data) {
    if (typeof data !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
      return false;
    }
    return data.endsWith("=") ? data.length % 4 === 0 : data.length % 4 !== 1;
  }

  function checkCover(value, 画像の合計) {
    if (typeof value !== "object" || Array.isArray(value)) {
      return { ok: false, reason: "bad-shape" };
    }
    if (!COVER_MIMES.includes(value.mime)) {
      return { ok: false, reason: "bad-mime" };
    }
    // 頭に「data:image/…;base64,」の付いたものは、コロンとセミコロンとカンマで base64 の字の形から外れる
    if (!base64の形か(value.data)) {
      return { ok: false, reason: "bad-data" };
    }
    const 大きさ = base64Bytes(value.data);
    if (大きさ > MAX_COVER_BYTES) {
      return { ok: false, reason: "too-large" };
    }
    if (画像の合計 + 大きさ > MAX_IMAGES_TOTAL_BYTES) {
      return { ok: false, reason: "total-too-large" };
    }
    if (!signatureMatches(value.mime, value.data)) {
      return { ok: false, reason: "mismatch" };
    }
    return { ok: true, cover: { mime: value.mime, data: value.data } };
  }

  /**
   * 中身の頭の印が mime と合うかを見る。頭の 16 字（12 バイト）だけを読み解く。
   * atob はブラウザにも Node（16 から）にもあるので、Buffer を使わずに済む
   */
  function signatureMatches(mime, data) {
    const 印 = COVER_SIGNATURES[mime];
    const 頭の字 = data.slice(0, 16);
    let 頭;
    try {
      頭 = atob(頭の字.slice(0, 頭の字.length - (頭の字.length % 4)));
    } catch (_e) {
      return false;
    }
    if (頭.length < 印.length) {
      return false;
    }
    return 印.every((b, i) => b === null || 頭.charCodeAt(i) === b);
  }

  /** html の中の <img data-ref="…"> の札を、出てきた順に拾う（組み直しの richText.js と同じ読み方） */
  function imageRefsIn(html) {
    const refs = [];
    const re = /<\s*img\b[^>]*?\bdata-ref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
      refs.push(m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]);
    }
    return refs;
  }

  /**
   * 画像の並びを確かめる（1.2.0）。1枚でも崩れていれば全体を断る。
   * 札（ref）は richText.js の REF_PATTERN と同じ形。中身は base64 の字だけで、大きさは字数から見積もる。
   */
  function checkImages(list) {
    if (!Array.isArray(list)) {
      return { ok: false, detail: "not-array" };
    }
    if (list.length > MAX_IMAGES) {
      return { ok: false, detail: `too-many:${list.length}` };
    }
    const seen = new Set();
    const images = [];
    let 合計 = 0;
    for (const item of list) {
      if (item === null || typeof item !== "object" || Array.isArray(item)) {
        return { ok: false, detail: "not-object" };
      }
      if (typeof item.ref !== "string" || !/^[A-Za-z0-9_-]{1,32}$/.test(item.ref) || seen.has(item.ref)) {
        return { ok: false, detail: "bad-ref" };
      }
      if (!IMAGE_MIMES.includes(item.mime)) {
        return { ok: false, detail: "bad-mime" };
      }
      if (!base64の形か(item.data)) {
        return { ok: false, detail: "bad-data" };
      }
      if (base64Bytes(item.data) > MAX_IMAGE_BYTES) {
        return { ok: false, detail: `too-large:${item.ref}` };
      }
      合計 += base64Bytes(item.data);
      if (合計 > MAX_IMAGES_TOTAL_BYTES) {
        return { ok: false, detail: "total-too-large" };
      }
      seen.add(item.ref);
      images.push({ ref: item.ref, mime: item.mime, data: item.data });
    }
    return { ok: true, images };
  }

  const api = {
    KNOWN_SITES,
    ENVELOPE_VERSION,
    ENVELOPE_VERSION_SCHEDULED,
    MAX_BODY_LENGTH,
    MAX_CHAPTER_LENGTH,
    MAX_TITLE_LENGTH,
    MAX_HTML_LENGTH,
    MAX_IMAGES,
    MAX_IMAGE_BYTES,
    MAX_IMAGES_TOTAL_BYTES,
    MAX_COVER_BYTES,
    MAX_NOTE_LENGTH,
    parseEnvelope, parseWorkEnvelope,
  };

  if (typeof module !== "undefined" && typeof module.exports !== "undefined") {
    module.exports = api;
  }
  global.NPHEnvelope = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
