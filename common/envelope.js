"use strict";

/**
 * クリップボードから受け取った「封筒」を検証する。
 *
 * 封筒の形（母艦側と同一。設計書6.79.3）：
 *   {"novelai-post":1, "site":"kakuyomu"|"narou"|"alphapolis",
 *    "workId"?:string, "title":string, "body":string, "chapter"?:string, "postRef"?:string}
 *   postRef（0.20.0）：受け手がどの話の貼り込みかを後で見分ける札。英数字と - _ で1〜64字。
 *   中身はヘルパーには意味が無い（読まずに持ち、話の番号を送り返す封筒 novelai-posted でそのまま返す）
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
  const KNOWN_SITES = ["kakuyomu", "narou", "alphapolis", "note"];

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

  /** 母艦と揃える封筒の版。将来1以外が来たら、読まずに断る。 */
  const ENVELOPE_VERSION = 1;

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

  function fail(reason, detail) {
    return { ok: false, reason, detail };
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
    if (version !== ENVELOPE_VERSION) {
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
    return { ok: true, envelope };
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
      if (typeof item.data !== "string" || item.data === "" || !/^[A-Za-z0-9+/]+={0,2}$/.test(item.data)) {
        return { ok: false, detail: "bad-data" };
      }
      if (Math.floor((item.data.length * 3) / 4) > MAX_IMAGE_BYTES) {
        return { ok: false, detail: `too-large:${item.ref}` };
      }
      合計 += Math.floor((item.data.length * 3) / 4);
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
    MAX_BODY_LENGTH,
    MAX_CHAPTER_LENGTH,
    MAX_TITLE_LENGTH,
    MAX_HTML_LENGTH,
    MAX_IMAGES,
    MAX_IMAGE_BYTES,
    MAX_IMAGES_TOTAL_BYTES,
    parseEnvelope,
  };

  if (typeof module !== "undefined" && typeof module.exports !== "undefined") {
    module.exports = api;
  }
  global.NPHEnvelope = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
