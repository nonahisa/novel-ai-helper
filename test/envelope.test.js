import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";

// 拡張機能側のファイルは、ブラウザでそのまま読める素のスクリプト（ビルド工程なし）。
// テストからは Node の require で読む。
const require = createRequire(import.meta.url);
const { parseEnvelope, MAX_BODY_LENGTH } = require("../common/envelope.js");
const { messageForEnvelope } = require("../common/messages.js");

/** 正しい封筒（母艦側と同じ形）。 */
function 正しい封筒(上書き = {}) {
  return JSON.stringify(
    Object.assign(
      {
        "novelai-post": 1,
        site: "kakuyomu",
        workId: "16816927859000000000",
        title: "第13話 星の落ちる夜",
        body: "　彼は空を見上げた。\n\n　そして、何も言わなかった。",
      },
      上書き
    )
  );
}

describe("封筒の読み取り", () => {
  it("正しい封筒を読める", () => {
    const result = parseEnvelope(正しい封筒());
    expect(result.ok).toBe(true);
    expect(result.envelope.site).toBe("kakuyomu");
    expect(result.envelope.workId).toBe("16816927859000000000");
    expect(result.envelope.title).toBe("第13話 星の落ちる夜");
    expect(result.envelope.body).toContain("彼は空を見上げた");
  });

  it("余分な欄は無視して読む（母艦が新しい欄を足しても壊れない）", () => {
    const text = JSON.stringify({
      "novelai-post": 1,
      site: "kakuyomu",
      title: "題",
      body: "本文",
      caption: "前書き",
      未来の欄: { なにか: 1 },
    });
    const result = parseEnvelope(text);
    expect(result.ok).toBe(true);
    expect(result.envelope).toEqual({ site: "kakuyomu", title: "題", body: "本文" });
  });

  it("クリップボードが空なら断る", () => {
    expect(parseEnvelope("").reason).toBe("empty");
    expect(parseEnvelope("   \n ").reason).toBe("empty");
    expect(parseEnvelope(undefined).reason).toBe("empty");
  });

  it("ただの本文をコピーしていたら断る", () => {
    const result = parseEnvelope("　彼は空を見上げた。そして、何も言わなかった。");
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("not-json");
  });

  it("JSONではあるが封筒でなければ断る", () => {
    expect(parseEnvelope('{"foo":1}').reason).toBe("not-envelope");
    expect(parseEnvelope("[1,2,3]").reason).toBe("not-object");
    expect(parseEnvelope("null").reason).toBe("not-object");
  });

  it("版数が1か2でなければ断る（知らない版を推測で読まない。2は 1.5.0 から）", () => {
    const result = parseEnvelope(正しい封筒({ "novelai-post": 3 }));
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("bad-version");
    expect(result.detail).toBe("3");
    // 文字列の "1" も版数としては認めない（形が変わったということなので）。
    expect(parseEnvelope(正しい封筒({ "novelai-post": "1" })).reason).toBe("bad-version");
  });

  it("知らないサイトの封筒は断る", () => {
    const result = parseEnvelope(正しい封筒({ site: "pixiv" }));
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("unknown-site");
    expect(result.detail).toBe("pixiv");
  });

  it("なろう宛ての封筒は、封筒としては正しく読める（貼り込むかは照合側の判断）", () => {
    const result = parseEnvelope(正しい封筒({ site: "narou", workId: "n1234ab" }));
    expect(result.ok).toBe(true);
    expect(result.envelope.site).toBe("narou");
  });

  it("本文が空の封筒は断る（空で上書きする事故を防ぐ）", () => {
    expect(parseEnvelope(正しい封筒({ body: "" })).reason).toBe("bad-body");
    expect(parseEnvelope(正しい封筒({ body: 123 })).reason).toBe("bad-body");
  });

  it("本文が長すぎる封筒は断る（貼り込んだ先で画面が固まるのを防ぐ）", () => {
    // 1話でこの長さになることは無い。ここまで来ているのは、
    // 母艦側で作品まるごとを封筒に詰めた等、なにか間違っているとき。
    expect(parseEnvelope(正しい封筒({ body: "あ".repeat(MAX_BODY_LENGTH) })).ok).toBe(true);
    const 超過 = parseEnvelope(正しい封筒({ body: "あ".repeat(MAX_BODY_LENGTH + 1) }));
    expect(超過.ok).toBe(false);
    expect(超過.reason).toBe("bad-body");
  });

  it("タイトルは空でもよいが、文字列でなければ断る", () => {
    expect(parseEnvelope(正しい封筒({ title: "" })).ok).toBe(true);
    expect(parseEnvelope(正しい封筒({ title: null })).reason).toBe("bad-title");
  });

  it("workId は任意。無ければ持たない", () => {
    const text = JSON.stringify({ "novelai-post": 1, site: "kakuyomu", title: "題", body: "本文" });
    const result = parseEnvelope(text);
    expect(result.ok).toBe(true);
    expect("workId" in result.envelope).toBe(false);
  });

  it("workId の空文字は「無い」と同じに扱う（照合をすり抜けさせない）", () => {
    const result = parseEnvelope(正しい封筒({ workId: "  " }));
    expect(result.ok).toBe(true);
    expect(result.envelope.workId).toBeUndefined();
  });

  it("workId が数で届いたら断る（長い番号は JSON を読んだ時点で桁が落ち、正しい作品でも「別の作品」と言ってしまうため。作者の答え 2026-11-28）", () => {
    const 長い = parseEnvelope(
      '{"novelai-post":1,"site":"kakuyomu","workId":1177354054934574437,"title":"t","body":"b"}'
    );
    expect(長い.ok).toBe(false);
    expect(長い.reason).toBe("bad-workId");
    expect(長い.detail).toBe("number");
    // 短い数でも同じに断る（受け手の作りが合っていないことに早く気づけるように）
    expect(parseEnvelope(正しい封筒({ workId: 1177354 })).reason).toBe("bad-workId");
  });

  it("workId が数で届いたときは、作品の番号の形が合っていないと言う（貼り込み用のデータが無い、とは言わない）", () => {
    const 文 = messageForEnvelope(parseEnvelope(正しい封筒({ workId: 1177354 })));
    expect(文).toContain("作品の番号");
    expect(文).not.toContain("貼り込み用のデータがありません");
  });

  it("workId が文字列でも数値でもなければ断る", () => {
    expect(parseEnvelope(正しい封筒({ workId: { id: 1 } })).reason).toBe("bad-workId");
  });
});

describe("封筒の章（chapter。0.15.0。省いてよい欄なので版は1のまま）", () => {
  it("文字列の章は、そのまま envelope.chapter に載る", () => {
    const result = parseEnvelope(正しい封筒({ site: "alphapolis", workId: "123456789", chapter: "第一章『白い港』" }));
    expect(result.ok).toBe(true);
    expect(result.envelope.chapter).toBe("第一章『白い港』");
  });

  it("章が無い・null・空（空白だけ）なら、章を持たない（＝章に触らない）", () => {
    for (const 上書き of [{}, { chapter: null }, { chapter: "" }, { chapter: "　 " }]) {
      const result = parseEnvelope(正しい封筒(上書き));
      expect(result.ok).toBe(true);
      expect("chapter" in result.envelope).toBe(false);
    }
  });

  it("章が文字列でなければ、題・作品IDと同じく封筒ごと断る", () => {
    expect(parseEnvelope(正しい封筒({ chapter: 1 })).reason).toBe("bad-chapter");
    expect(parseEnvelope(正しい封筒({ chapter: ["第一章"] })).reason).toBe("bad-chapter");
  });

  it("長すぎる章（200字超え）は、受け手の取り違えとみなして断る", () => {
    expect(parseEnvelope(正しい封筒({ chapter: "あ".repeat(200) })).ok).toBe(true);
    expect(parseEnvelope(正しい封筒({ chapter: "あ".repeat(201) })).reason).toBe("bad-chapter");
  });

  it("長すぎる題（1000字超え）は、受け手の取り違えとみなして断る（セキュリティチェック 2026-11-20、作者の答え 11-21）", () => {
    const { MAX_TITLE_LENGTH } = require("../common/envelope.js");
    expect(MAX_TITLE_LENGTH).toBe(1000);
    expect(parseEnvelope(正しい封筒({ title: "あ".repeat(1000) })).ok).toBe(true);
    const 断り = parseEnvelope(正しい封筒({ title: "あ".repeat(1001) }));
    expect(断り.ok).toBe(false);
    expect(断り.reason).toBe("bad-title");
    expect(断り.detail).toBe("too-long:1001");
    // 題は空でもよい（連載の途中で題を付けない作者がいる）——上限を置いても変えない
    expect(parseEnvelope(正しい封筒({ title: "" })).ok).toBe(true);
  });

  it("長すぎる題には、字数と次の一手を言う", () => {
    const { messageForEnvelope } = require("../common/messages.js");
    const 文 = messageForEnvelope(parseEnvelope(正しい封筒({ title: "あ".repeat(1001) })));
    expect(文).toContain("題が長すぎます");
    expect(文).toContain("1001字");
  });

  it("断った章の封筒にも、作者へ次の一手を言う文がある", () => {
    const { messageForEnvelope } = require("../common/messages.js");
    const 文 = messageForEnvelope(parseEnvelope(正しい封筒({ chapter: 1 })));
    expect(文).toContain("コピー");
  });
});

describe("note の封筒（1.2.0。省いてよい欄 html・images を足すだけなので版は1のまま）", () => {
  const 画像 = (上書き = {}) => Object.assign({ ref: "1", mime: "image/jpeg", data: "/9j/4AAQ" }, 上書き);

  it("site に note を読める", () => {
    const r = parseEnvelope(正しい封筒({ site: "note", workId: undefined }));
    expect(r.ok).toBe(true);
    expect(r.envelope.site).toBe("note");
  });

  it("html と images を読み、そのまま渡す", () => {
    const r = parseEnvelope(正しい封筒({ site: "note", html: '<p>a</p><img data-ref="1">', images: [画像()] }));
    expect(r.ok).toBe(true);
    expect(r.envelope.html).toBe('<p>a</p><img data-ref="1">');
    expect(r.envelope.images).toEqual([{ ref: "1", mime: "image/jpeg", data: "/9j/4AAQ" }]);
  });

  it("html も images も無ければ、どちらの欄も作らない（いままでの封筒と同じ）", () => {
    const r = parseEnvelope(正しい封筒());
    expect(r.envelope).not.toHaveProperty("html");
    expect(r.envelope).not.toHaveProperty("images");
  });

  it("html が文字列でない・長すぎるときは封筒ごと断る", () => {
    expect(parseEnvelope(正しい封筒({ site: "note", html: 1 })).reason).toBe("bad-html");
    expect(parseEnvelope(正しい封筒({ site: "note", html: "a".repeat(2000001) })).reason).toBe("bad-html");
  });

  it("images が配列でない・21枚以上・形の崩れた1枚があれば封筒ごと断る", () => {
    const 断る = (images) => parseEnvelope(正しい封筒({ site: "note", images })).reason;
    expect(断る({})).toBe("bad-images");
    expect(断る(Array.from({ length: 21 }, (_v, i) => 画像({ ref: String(i) })))).toBe("bad-images");
    expect(断る([画像({ ref: "../x" })])).toBe("bad-images");
    expect(断る([画像({ mime: "image/svg+xml" })])).toBe("bad-images");
    expect(断る([画像({ data: "not base64!" })])).toBe("bad-images");
    expect(断る([画像(), 画像()])).toBe("bad-images"); // 同じ札が2つ
  });

  it("1枚が 10MB（note の上限）を超えるなら断る", () => {
    const 大きい = "A".repeat(Math.ceil((10 * 1024 * 1024 * 4) / 3) + 8);
    expect(parseEnvelope(正しい封筒({ site: "note", html: '<img data-ref="1">', images: [画像({ data: 大きい })] })).reason).toBe("bad-images");
  });

  it("GIF も受ける（note は GIF を受ける。統合の返事 2026-12-06）", () => {
    const r = parseEnvelope(正しい封筒({ site: "note", html: '<img data-ref="1">', images: [画像({ mime: "image/gif" })] }));
    expect(r.ok).toBe(true);
  });

  it("画像の合計が 25MB（元の大きさ）を超えるなら断る（クリップボードに大きすぎる字が乗らないように）", () => {
    const 九MB = "A".repeat(Math.floor((9 * 1024 * 1024 * 4) / 3));
    const images = ["1", "2", "3"].map((ref) => 画像({ ref, data: 九MB }));
    const html = images.map((i) => `<img data-ref="${i.ref}">`).join("");
    const r = parseEnvelope(正しい封筒({ site: "note", html, images }));
    expect(r.reason).toBe("bad-images");
    expect(r.detail).toMatch(/^total-too-large/);
  });

  it("html の <img data-ref> と images の札が1対1で合わなければ封筒ごと断る", () => {
    const 断る = (html, images) => parseEnvelope(正しい封筒({ site: "note", html, images })).reason;
    expect(断る('<img data-ref="1">', [])).toBe("bad-images"); // 画像が無い札
    expect(断る("<p>a</p>", [画像()])).toBe("bad-images"); // 使われない画像
    expect(断る('<img data-ref="1"><img data-ref="1">', [画像()])).toBe("bad-images"); // 同じ画像を2度
    expect(断る(undefined, [画像()])).toBe("bad-images"); // html が無いのに画像だけ
    expect(parseEnvelope(正しい封筒({ site: "note", html: '<p>a</p><img data-ref="1">', images: [画像()] })).ok).toBe(true);
  });

  it("base64 として読めない字数の画像は断る（貼る途中で止まらないように。2026-12-24）", () => {
    const html = '<p>a</p><img data-ref="1">';
    for (const data of ["AAAAA", "AAA==", "AAAA="]) {
      expect(parseEnvelope(正しい封筒({ site: "note", html, images: [画像({ data })] })).reason, data).toBe("bad-images");
    }
    for (const data of ["AAAA", "AAA=", "AA==", "AAA", "AA"]) {
      expect(parseEnvelope(正しい封筒({ site: "note", html, images: [画像({ data })] })).ok, data).toBe(true);
    }
  });

  it("断った html・images には、作者へ次の一手を言う文がある", () => {
    expect(messageForEnvelope(parseEnvelope(正しい封筒({ site: "note", html: 1 })))).toContain("コピー");
    expect(messageForEnvelope(parseEnvelope(正しい封筒({ site: "note", images: {} })))).toContain("コピー");
  });
});

describe("note の扉絵（cover。1.3.0。省いてよい欄なので版は1のまま。統合との約束 2026-12-12）", () => {
  // 中身の頭の印（最初の数バイト）を持った base64。後ろは同じ形の字で埋める
  const JPEG = "/9j/4AAQSkZJRgABAQ";
  const PNG = "iVBORw0KGgoAAAANSUhEUg";
  const WEBP = "UklGRiQAAABXRUJQVlA4IBgAAAAw";
  const 扉絵 = (上書き = {}) => Object.assign({ mime: "image/jpeg", data: JPEG }, 上書き);
  const note封筒 = (cover, 上書き = {}) => 正しい封筒(Object.assign({ site: "note", workId: undefined, cover }, 上書き));

  it("無ければ何もしない（cover も coverRejected も作らない）", () => {
    const r = parseEnvelope(正しい封筒({ site: "note", workId: undefined }));
    expect(r.ok).toBe(true);
    expect(r.envelope).not.toHaveProperty("cover");
    expect(r.envelope).not.toHaveProperty("coverRejected");
  });

  it("JPEG・PNG・WebP の正しい扉絵を読み、そのまま渡す", () => {
    for (const [mime, data] of [
      ["image/jpeg", JPEG],
      ["image/png", PNG],
      ["image/webp", WEBP],
    ]) {
      const r = parseEnvelope(note封筒({ mime, data }));
      expect(r.ok).toBe(true);
      expect(r.envelope.cover).toEqual({ mime, data });
      expect(r.envelope).not.toHaveProperty("coverRejected");
    }
  });

  it("mime と中身の頭の印が食い違えば、扉絵だけを捨てて封筒は受ける", () => {
    for (const cover of [
      扉絵({ mime: "image/png" }), // 中身は JPEG
      扉絵({ mime: "image/webp", data: PNG }),
      扉絵({ mime: "image/jpeg", data: WEBP }),
      扉絵({ data: "AAAAAAAAAAAAAAAA" }), // どの印でもない
    ]) {
      const r = parseEnvelope(note封筒(cover));
      expect(r.ok).toBe(true);
      expect(r.envelope).not.toHaveProperty("cover");
      expect(r.envelope.coverRejected).toBe("mismatch");
    }
  });

  it("中身が短すぎて印を読めなければ、扉絵だけを捨てる", () => {
    const r = parseEnvelope(note封筒(扉絵({ mime: "image/webp", data: "UklGRg==" })));
    expect(r.ok).toBe(true);
    expect(r.envelope.coverRejected).toBe("mismatch");
  });

  it("GIF・知らない形は扉絵だけを捨てる（note の見出し画像は GIF を受けない）", () => {
    for (const mime of ["image/gif", "image/svg+xml", undefined, 1]) {
      const r = parseEnvelope(note封筒(扉絵({ mime, data: "R0lGODlhAQABAA" })));
      expect(r.ok).toBe(true);
      expect(r.envelope).not.toHaveProperty("cover");
      expect(r.envelope.coverRejected).toBe("bad-mime");
    }
  });

  it("頭に data: の付いたもの・base64 でないもの・空は扉絵だけを捨てる", () => {
    for (const data of ["data:image/jpeg;base64," + JPEG, "not base64!", "", 1, undefined]) {
      const r = parseEnvelope(note封筒(扉絵({ data })));
      expect(r.ok).toBe(true);
      expect(r.envelope).not.toHaveProperty("cover");
      expect(r.envelope.coverRejected).toBe("bad-data");
    }
  });

  it("10MB を超える扉絵は扉絵だけを捨てる", () => {
    const 大きい = JPEG + "A".repeat(Math.ceil((10 * 1024 * 1024 * 4) / 3) + 8 - JPEG.length);
    const r = parseEnvelope(note封筒(扉絵({ data: 大きい })));
    expect(r.ok).toBe(true);
    expect(r.envelope).not.toHaveProperty("cover");
    expect(r.envelope.coverRejected).toBe("too-large");
  });

  it("10MB ちょうどまでは受ける", () => {
    // 10MB を base64 にした本物の形（字数は4の倍数で、= が2つ）
    const 十MB = JPEG + "A".repeat(Math.ceil((10 * 1024 * 1024 * 4) / 3) - JPEG.length) + "==";
    expect(atob(十MB).length).toBe(10 * 1024 * 1024);
    const r = parseEnvelope(note封筒(扉絵({ data: 十MB })));
    expect(r.envelope.cover).toBeDefined();
  });

  it("images と cover の合計が 25MB を超えれば、扉絵だけを捨てて本文と画像は受ける", () => {
    const 九MB = "A".repeat(Math.floor((9 * 1024 * 1024 * 4) / 3));
    const images = ["1", "2"].map((ref) => ({ ref, mime: "image/jpeg", data: 九MB }));
    const html = images.map((i) => `<img data-ref="${i.ref}">`).join("");
    const 八MB = JPEG + "A".repeat(Math.floor((8 * 1024 * 1024 * 4) / 3) - JPEG.length);
    const r = parseEnvelope(note封筒(扉絵({ data: 八MB }), { html, images }));
    expect(r.ok).toBe(true);
    expect(r.envelope.images).toHaveLength(2);
    expect(r.envelope).not.toHaveProperty("cover");
    expect(r.envelope.coverRejected).toBe("total-too-large");
    // 合計が収まれば受ける（18MB＋6MB）
    const 六MB = JPEG + "A".repeat(Math.floor((6 * 1024 * 1024 * 4) / 3) - JPEG.length);
    expect(parseEnvelope(note封筒(扉絵({ data: 六MB }), { html, images })).envelope.cover).toBeDefined();
  });

  it("形の違う値（文字列・配列・数）は扉絵だけを捨てて封筒は受ける", () => {
    for (const cover of ["/9j/4AAQ", [扉絵()], 1]) {
      const r = parseEnvelope(note封筒(cover));
      expect(r.ok).toBe(true);
      expect(r.envelope).not.toHaveProperty("cover");
      expect(r.envelope.coverRejected).toBe("bad-shape");
    }
  });

  it("空（null）は無いのと同じに扱い、何も知らせない（作者の答え 2026-12-12、母艦経由）", () => {
    const r = parseEnvelope(note封筒(null));
    expect(r.ok).toBe(true);
    expect(r.envelope).not.toHaveProperty("cover");
    expect(r.envelope).not.toHaveProperty("coverRejected");
  });

  it("note 以外のサイトの封筒に付いていたら、黙って扉絵だけ使わない（作者の答え 2026-12-12、母艦経由）", () => {
    for (const site of ["kakuyomu", "alphapolis"]) {
      for (const cover of [扉絵(), { mime: "image/gif", data: "R0lGODlhAQABAA" }]) {
        const r = parseEnvelope(正しい封筒({ site, cover }));
        expect(r.ok).toBe(true);
        expect(r.envelope.body).toContain("彼は空を見上げた");
        expect(r.envelope).not.toHaveProperty("cover");
        expect(r.envelope).not.toHaveProperty("coverRejected");
      }
    }
  });
});
