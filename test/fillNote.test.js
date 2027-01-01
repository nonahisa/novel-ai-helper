import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

/**
 * note の記事の編集画面へ貼り込む（content/fill.js。1.2.0。作者の答え 2026-12-06「文と画像の両方で作る」）。
 *
 * note の本文は ProseMirror（書式つきの編集欄）で、字をまるごと置き換えると1段落につぶれる（2026-12-06 作者の Chrome で確かめた）。
 * そこで本文は「貼り付けの出来事」に、決めたタグだけで組み直した HTML を載せて渡す。ここでは偽のページの上で、
 * - 何を貼り付けの出来事に載せたか（HTML の中身）
 * - 本文に字がある記事には入れずに止めること（note は自動で下書きに保存するので、置き換えると元が消える）
 * - 送信・保存のボタンに触れないこと
 * を確かめる。本物の画面で貼り付けが効くかは E2E と作者の Chrome で確かめる（ここでは確かめられない）。
 */

const ルート = join(dirname(fileURLToPath(import.meta.url)), "..");

function 合う(el, 単純) {
  const m = /^([a-zA-Z][a-zA-Z0-9]*)?((?:\.[\w-]+|#[\w-]+|\[[^\]]*\])*)$/.exec(単純.trim());
  if (!m) return false;
  if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
  for (const 条件 of m[2].match(/\.[\w-]+|#[\w-]+|\[[^\]]*\]/g) || []) {
    if (条件.startsWith(".")) {
      if (!String(el.getAttribute("class") || "").split(/\s+/).includes(条件.slice(1))) return false;
      continue;
    }
    if (条件.startsWith("#")) {
      if (el.getAttribute("id") !== 条件.slice(1)) return false;
      continue;
    }
    const c = /^\[([\w-]+)(?:([\^*]?=)"([^"]*)")?\]$/.exec(条件);
    if (!c) return false;
    const 値 = el.getAttribute(c[1]);
    if (値 === null) return false;
    if (c[2] === "=" && 値 !== c[3]) return false;
  }
  return true;
}

function 要素(tag, attrs = {}, 子たち = [], 字 = "") {
  const el = {
    tagName: tag.toUpperCase(),
    children: 子たち,
    textContent: 字,
    value: "",
    id: attrs.id || "",
    readOnly: false,
    disabled: false,
    isContentEditable: attrs.contenteditable === "true",
    配った: [],
    貼った: [],
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? String(attrs[name]) : null;
    },
    getClientRects() {
      return [{}];
    },
    // 画面の上の位置（扉絵の絵のボタンを見分けるのに使う。1.3.0）。決めていなければ見えない物
    getBoundingClientRect() {
      return el.矩形 || { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 };
    },
    focus() {},
    画像を置くまで: -1,
    画像の待ち回数: 2,
    置く先: null,
    // 編集欄が覚えているカーソルの場所。本物の note は、選び直しを少し遅れて覚える（2026-12-12 作者の Chrome で見た。
    // 選んだ直後に画像を貼ると、前に覚えていた場所へ入る）
    覚えた: null,
    待つ() {
      if (el.選択 && el.選び直しを覚える !== false) el.覚えた = el.選択.node;
      // 裏の時計が1回進むたびに呼ぶ。数え終えたら、貼ったときに選んでいた段落のすぐ後ろへ画像を1枚置く
      // （2026-12-06 作者の Chrome で見た note の動き。上がり終えたら note のサーバーのアドレスになる）
      if (el.画像を置くまで > 0) {
        el.画像を置くまで -= 1;
        if (el.画像を置くまで === 0) {
          const 位置 = el.children.indexOf(el.置く先);
          el.children.splice(位置 + 1, 0, 要素("figure", {}, [要素("img", { src: "https://assets.st-note.com/img/x.png" })]));
          el.画像を置くまで = -1;
        }
      }
    },
    dispatchEvent(ev) {
      el.配った.push(ev.type);
      if (ev.type === "paste" && el.受ける貼り付け && ev.clipboardData.files.length > 0) {
        // note のふりをする：画像は上げ終わってから（待ちを何回か挟んで）置く。0 なら置かない（上がらない）
        const f = ev.clipboardData.files[0];
        el.貼った.push({ file: f.name, type: f.type, size: f.size });
        el.置く先 = el.覚えた;
        el.画像を置くまで = el.画像の待ち回数;
        ev.defaultPrevented = true;
        return true;
      }
      if (ev.type === "paste" && el.受ける貼り付け) {
        const html = ev.clipboardData.getData("text/html");
        el.貼った.push({ html, files: ev.clipboardData.files.length });
        // ProseMirror のふりをする：HTML の段落ごとに子を作って本文に足し、既定の動きを止めたことにする
        for (const m of html.matchAll(/<(p|h2|h3)>([\s\S]*?)<\/\1>/g)) {
          el.children.push(要素(m[1], {}, [], m[2].replace(/<[^>]+>/g, "")));
        }
        el.textContent += html.replace(/<[^>]+>/g, "");
        el.覚えた = el.children[el.children.length - 1] || null; // 文を貼ったあとのカーソルは、いちばん下
        ev.defaultPrevented = true;
      }
      return true;
    },
    querySelectorAll(selector) {
      const 結果 = [];
      const 潜る = (親) => {
        for (const c of 親.children) {
          if (selector.split(",").some((単純) => 合う(c, 単純))) 結果.push(c);
          潜る(c);
        }
      };
      潜る(el);
      return 結果;
    },
    querySelector(selector) {
      return el.querySelectorAll(selector)[0] || null;
    },
  };
  return el;
}

const 矩形 = (top, left, width, height) => ({ top, left, width, height, bottom: top + height, right: left + width });

/**
 * 扉絵の絵のボタン（1.3.0。2026-12-12 作者の Chrome で読んだ形）：題の欄より上にある button[data-id="ButtonIcon"]。
 * 画像を落とすと、ページが受けて（drop を止める）切り抜きの画面（［キャンセル］［保存］）を出す。押しても何もしない
 * （本物は人の手で押したときだけ一覧を開く）
 */
function 絵のボタン(ページの子, { 受ける = true, 切り抜きを出す = true } = {}) {
  const ボタン = 要素("button", { type: "button", "data-id": "ButtonIcon" });
  ボタン.矩形 = 矩形(100, 650, 40, 40);
  ボタン.落とされた = [];
  ボタン.dispatchEvent = (ev) => {
    ボタン.配った.push(ev.type);
    if (ev.type === "drop" && 受ける) {
      ボタン.落とされた.push(...ev.dataTransfer.files.map((f) => ({ name: f.name, type: f.type, size: f.size })));
      ev.defaultPrevented = true;
      if (切り抜きを出す) {
        const 保存 = 要素("button", {}, [], "保存");
        保存.矩形 = 矩形(800, 1200, 60, 30);
        ページの子.push(要素("div", { role: "dialog" }, [要素("button", {}, [], "キャンセル"), 保存]));
      }
    }
    return !ev.defaultPrevented;
  };
  return ボタン;
}

/** note の記事の編集画面（要素の形だけ。2026-12-06 作者の Chrome で読んだ形） */
function 編集画面({
  本文の字 = "",
  貼り付けを受ける = true,
  画像がある = false,
  画像の待ち回数 = 2,
  扉絵 = "ボタン", // "ボタン"（扉絵が無い）・"あり"（もう扉絵がある）・"無い"（ボタンが見当たらない）・"二つ"
  落とすのを受ける = true,
  切り抜きを出す = true,
} = {}) {
  const 題 = 要素("textarea", { placeholder: "記事タイトル", class: "sc-80832eb4-0 heevId" });
  題.矩形 = 矩形(200, 600, 700, 40);
  const 本文の子 = 画像がある ? [要素("figure", {}, [要素("img", { src: "https://assets.st-note.com/img/x.png" })])] : [];
  const 本文 = 要素(
    "div",
    { contenteditable: "true", class: "ProseMirror note-common-styles__textnote-body", role: "textbox" },
    本文の子,
    本文の字
  );
  本文.受ける貼り付け = 貼り付けを受ける;
  本文.画像の待ち回数 = 画像の待ち回数;
  本文.選択 = { node: null };
  const AI = 要素("textarea", { placeholder: "AIにお願いしたいことをくわしく書いてください" });
  // 左の AI アシスタントの欄にも同じ形のボタンがある（題の欄と横の範囲が重ならない）
  const AIのボタン = 要素("button", { type: "button", "data-id": "ButtonIcon" });
  AIのボタン.矩形 = 矩形(10, 16, 24, 26);
  const 保存 = 要素("button", {}, [], "下書き保存");
  const ページの子 = [];
  const 題の上 = [];
  let ボタン = null;
  if (扉絵 === "ボタン" || 扉絵 === "二つ") {
    ボタン = 絵のボタン(ページの子, { 受ける: 落とすのを受ける, 切り抜きを出す });
    題の上.push(ボタン);
    if (扉絵 === "二つ") 題の上.push(絵のボタン(ページの子));
  }
  if (扉絵 === "あり") {
    const 扉絵の画像 = 要素("img", { alt: "eyecatch", src: "https://assets.st-note.com/production/uploads/images/1/x.png" });
    扉絵の画像.矩形 = 矩形(0, 600, 700, 180);
    const 直すボタン = 絵のボタン(ページの子);
    直すボタン.矩形 = 矩形(13, 1230, 32, 32);
    題の上.push(要素("div", { class: "relative" }, [扉絵の画像]), 直すボタン);
    ボタン = 直すボタン;
  }
  ページの子.push(要素("div", {}, [AI, AIのボタン]), 要素("main", {}, [...題の上, 題, 本文]), 保存);
  const ページ = 要素("html", {}, ページの子);
  return { ページ, 題, 本文, 保存, 絵のボタン: ボタン };
}

class 偽のDataTransfer {
  constructor() {
    this.中身 = {};
    this.files = [];
    this.items = { add: (f) => this.files.push(f) };
  }
  setData(type, v) {
    this.中身[type] = v;
  }
  getData(type) {
    return this.中身[type] || "";
  }
}
class 偽のClipboardEvent {
  constructor(type, init) {
    this.type = type;
    this.clipboardData = init.clipboardData;
    this.defaultPrevented = false;
  }
}
class 偽のDragEvent {
  constructor(type, init) {
    this.type = type;
    this.dataTransfer = init.dataTransfer;
    this.bubbles = init.bubbles;
    this.cancelable = init.cancelable;
    this.defaultPrevented = false;
  }
}

async function 貼り込む(画面, 封筒, { 確認の答え = true, 確認の文 = [], 時計 = { 待った: 0 }, 場所 = new URL("https://editor.note.com/notes/n1fc4142b07db/edit/") } = {}) {
  let 受け口 = null;
  const 返事 = [];
  let 届いた;
  const 届くまで = new Promise((r) => (届いた = r));
  const 場 = {
    console,
    Event,
    URL,
    location: 場所,
    setTimeout: (f, ms) => {
      時計.待った += Number(ms) || 0;
      画面.本文.待つ();
      f();
    },
    atob, // Node のもの。ブラウザと同じく、壊れた base64 では投げる
    Uint8Array,
    File: class {
      constructor(parts, name, opts) {
        this.name = name;
        this.type = opts.type;
        this.size = parts[0].length;
      }
    },
    document: Object.assign(画面.ページ, {
      createRange: () => ({
        node: null,
        selectNodeContents(n) {
          this.node = n;
          this.端 = null;
        },
        collapse(頭へ) {
          this.端 = { 中: this.node, 頭へ };
          this.node = null;
        },
      }),
      // 選んだ段落の字を消す → もう一度で空の段落を消す（2026-12-06 作者の Chrome で見た動き）
      execCommand(cmd) {
        const 選んだ = 画面.本文.選択.node;
        if (cmd !== "delete" || !選んだ || 画面.本文.覚えた !== 選んだ) return false;
        if (選んだ.textContent !== "") {
          選んだ.textContent = "";
          画面.本文.textContent = 画面.本文.textContent.replace(/〔画像\d+をここに〕/, "");
        } else {
          画面.本文.children.splice(画面.本文.children.indexOf(選んだ), 1);
          画面.本文.選択.node = null;
        }
        return true;
      },
    }),
    getSelection: () => ({
      removeAllRanges() {},
      addRange(r) {
        画面.本文.選択.node = r.node;
        画面.本文.選択.端 = r.端 || null;
      },
      toString: () => (画面.本文.選択.node ? 画面.本文.選択.node.textContent : ""),
    }),
    window: { confirm: (文) => (確認の文.push(文), 確認の答え) },
    HTMLInputElement: class {},
    HTMLTextAreaElement: class {},
    HTMLSelectElement: class {},
    DataTransfer: 偽のDataTransfer,
    ClipboardEvent: 偽のClipboardEvent,
    DragEvent: 偽のDragEvent,
    chrome: {
      runtime: {
        onMessage: { addListener: (f) => (受け口 = f) },
        sendMessage: (m) => (返事.push(m), 届いた()),
        lastError: undefined,
      },
    },
  };
  場.globalThis = 場;
  vm.createContext(場);
  for (const f of [
    "common/messages.js",
    "common/guard.js",
    "common/match.js",
    "common/publishAt.js",
    "common/richText.js",
    "content/sites.js",
    "content/fill.js",
  ]) {
    vm.runInContext(readFileSync(join(ルート, f), "utf8"), 場, { filename: f });
  }
  受け口({ type: "fill", envelope: 封筒, workIdChecked: false, pageKind: "post", pressId: "abcd1234" }, {}, () => {});
  await 届くまで;
  return 返事[0].result;
}

const 封筒 = (上書き = {}) => ({ site: "note", title: "第1話 港", body: "　霧が出ていた。\n\n　鐘が鳴った。", ...上書き });

describe("note の記事の編集画面へ貼り込む（content/fill.js。1.2.0）", () => {
  it("題は題の欄へ、本文は note の改行の形の HTML にして貼り付けの出来事で渡す", async () => {
    const 画面 = 編集画面();
    const 結果 = await 貼り込む(画面, 封筒());
    expect(結果.ok).toBe(true);
    expect(画面.題.value).toBe("第1話 港");
    expect(画面.本文.貼った).toEqual([{ html: "<p>　霧が出ていた。</p><p>　鐘が鳴った。</p>", files: 0 }]);
    // 字をまるごと置き換えない（ProseMirror がつぶれるため）
    expect(画面.本文.配った).toEqual(["paste"]);
  });

  it("公開日時が付いていれば、本文は入れ、公開日時は入れていないと言う（1.5.0。note の日時の欄には対応していない）", async () => {
    const 画面 = 編集画面();
    const 結果 = await 貼り込む(画面, 封筒({ publishAt: "2026-12-28T18:00+09:00" }));
    expect(結果.ok).toBe(true);
    expect(画面.本文.貼った).toHaveLength(1);
    expect(結果.message).toContain("公開日時は入れていません（note の公開日時には対応していません）");
    expect(結果.message).toContain("すぐ公開されます");
    expect((await 貼り込む(編集画面(), 封筒())).message).not.toContain("公開日時");
  });

  it("封筒に html があれば、決めたタグだけで組み直して渡す", async () => {
    const 画面 = 編集画面();
    await 貼り込む(画面, 封筒({ html: '<h2 style="x">大</h2><p>文<strong>太</strong></p><script>x</script>' }));
    expect(画面.本文.貼った[0].html).toBe("<h2>大</h2><p>文<strong>太</strong></p>");
  });

  it("本文に字がある記事には入れずに止める（note は自動で下書きに保存するので、置き換えると元が消える）", async () => {
    const 画面 = 編集画面({ 本文の字: "書きかけ" });
    const 確認の文 = [];
    const 結果 = await 貼り込む(画面, 封筒(), { 確認の文 });
    expect(結果.ok).toBe(false);
    expect(結果.reason).toBe("body-not-empty");
    expect(結果.message).toContain("新しい記事");
    expect(画面.本文.貼った).toEqual([]);
    expect(画面.題.配った).toEqual([]);
    expect(確認の文).toEqual([]);
  });

  it("本文に画像だけがあっても、空ではないとみなして止める", async () => {
    const 画面 = 編集画面({ 画像がある: true });
    expect((await 貼り込む(画面, 封筒())).reason).toBe("body-not-empty");
  });

  it("ページが貼り付けを受けなかったら「ページの形が変わったようです」で止める", async () => {
    const 画面 = 編集画面({ 貼り付けを受ける: false });
    const 結果 = await 貼り込む(画面, 封筒());
    expect(結果.ok).toBe(false);
    expect(結果.message).toContain("ページの形が変わった");
    // 本文が入らなかったなら、題にも触らない（「何もしませんでした」と知らせるので）
    expect(画面.題.value).toBe("");
    expect(画面.題.配った).toEqual([]);
  });

  it("知らせに、note が自動で下書きに保存すること・公開は作者が押すことを書く", async () => {
    const 結果 = await 貼り込む(編集画面(), 封筒());
    expect(結果.message).toContain("下書き");
    expect(結果.message).toContain("公開");
  });

  it("知らせの締めは note だけの文1つ（共通の「投稿ボタンはご自分で」は出さない。作者の答え 2026-12-07）", async () => {
    const 結果 = await 貼り込む(編集画面(), 封筒());
    expect(結果.message).not.toContain("投稿ボタン");
    expect(結果.message.match(/ご自分で押してください/g)).toHaveLength(1);
    expect(結果.message).toContain("を入れました。");
  });

  it("AI の欄（別の textarea）や保存のボタンには触れない", async () => {
    const 画面 = 編集画面();
    await 貼り込む(画面, 封筒());
    const AI = 画面.ページ.children[0].children[0];
    expect(AI.value).toBe("");
    expect(画面.保存.配った).toEqual([]);
  });
});

describe("note へ画像も入れる（作者の答え 2026-12-06「1枚30秒まで待つ」。押した間だけ）", () => {
  const 画像 = (ref, mime = "image/png") => ({ ref, mime, data: "iVBORw0KGgo=" });
  const 封筒に画像 = () =>
    封筒({
      html: '<p>前</p><img data-ref="1"><p>間</p><img data-ref="2"><p>後</p>',
      images: [画像("1"), 画像("2", "image/jpeg")],
    });

  it("文は1回で全部貼り、画像の位置には目印の段落を置く（画像のあとに貼った文は出典の欄へ入ってしまうため）", async () => {
    const 画面 = 編集画面();
    await 貼り込む(画面, 封筒に画像());
    expect(画面.本文.貼った[0]).toEqual({
      html: "<p>前</p><p>〔画像1をここに〕</p><p>間</p><p>〔画像2をここに〕</p><p>後</p>",
      files: 0,
    });
  });

  it("画像は1枚ずつ、目印を選んで貼り、上がり終えたら目印を消して次へ進む（目印の後ろ＝決めた位置に入る）", async () => {
    const 画面 = 編集画面();
    const 結果 = await 貼り込む(画面, 封筒に画像());
    expect(結果.ok).toBe(true);
    expect(画面.本文.貼った.slice(1)).toEqual([
      { file: "image-1.png", type: "image/png", size: 8 },
      { file: "image-2.jpg", type: "image/jpeg", size: 8 },
    ]);
    expect(画面.本文.children.map((c) => (c.tagName === "FIGURE" ? "画像" : c.textContent))).toEqual([
      "前",
      "画像",
      "間",
      "画像",
      "後",
    ]);
  });

  it("画像を入れ終えたら、カーソルを本文の終わりへ戻す（区切り線が選ばれたままだと、次に打った字で消えるため）", async () => {
    const 画面 = 編集画面();
    await 貼り込む(画面, 封筒に画像());
    expect(画面.本文.選択.端).toEqual({ 中: 画面.本文, 頭へ: false });
  });

  it("画像が note のサーバーへ送られたことを、知らせで言う", async () => {
    const 結果 = await 貼り込む(編集画面(), 封筒に画像());
    expect(結果.message).toContain("画像（2枚）");
    expect(結果.message).toContain("note のサーバーへ送られました");
  });

  it("30秒たっても画像が置かれなければ、そこで止めて、入れた所までと残りを言う", async () => {
    const 画面 = 編集画面({ 画像の待ち回数: 0 });
    const 時計 = { 待った: 0 };
    const 結果 = await 貼り込む(画面, 封筒に画像(), { 時計 });
    expect(結果.ok).toBe(true);
    // 文は全部入っている。画像は1枚目で止まり、2枚目は貼らない。目印は残り、どこへ入れればよいかの印になる
    expect(画面.本文.貼った.map((p) => (p.html ? "文" : p.file))).toEqual(["文", "image-1.png"]);
    expect(画面.本文.children.map((c) => c.textContent)).toEqual(["前", "〔画像1をここに〕", "間", "〔画像2をここに〕", "後"]);
    expect(結果.message).toContain("1枚目の画像が30秒たっても入らなかった");
    expect(結果.message).toContain("〔画像1をここに〕");
    // 待ったのは30秒まで（それより長く待たない）
    expect(時計.待った).toBeLessThanOrEqual(30500); // 選び直しを覚えてもらう間（0.15秒）を含む
    expect(時計.待った).toBeGreaterThanOrEqual(29000);
  });

  it("画像が目印と違う所に入ったら、そこで止めて、そう言う（目印は残し、2枚目は貼らない）", async () => {
    const 画面 = 編集画面();
    画面.本文.選び直しを覚える = false; // 窓の焦点が外れているなどで、編集欄が選び直しを受け取らないとき
    const 結果 = await 貼り込む(画面, 封筒に画像());
    expect(結果.ok).toBe(true);
    expect(画面.本文.貼った.map((p) => (p.html ? "文" : p.file))).toEqual(["文", "image-1.png"]);
    expect(画面.本文.children.map((c) => (c.tagName === "FIGURE" ? "画像" : c.textContent))).toEqual([
      "前",
      "〔画像1をここに〕",
      "間",
      "〔画像2をここに〕",
      "後",
      "画像",
    ]);
    expect(結果.message).toContain("1枚目の画像が、目印と違う所に入った");
    expect(結果.message).toContain("画像（1枚）は、note の画面を通して note のサーバーへ送られました");
    expect(結果.message).not.toContain("30秒");
  });

  it("画像の無い本文では待たない", async () => {
    const 時計 = { 待った: 0 };
    await 貼り込む(編集画面(), 封筒(), { 時計 });
    expect(時計.待った).toBe(0);
  });
});

/**
 * note の扉絵（見出し画像。1.3.0）。作者の答え（2026-12-12）「その形で作る」：
 * 題の上の絵のボタンへ画像を「落とし」、切り抜きの画面まで出す。［保存］は作者が押す。ボタンは1つも押さない
 * （本物は人の手で押したときだけ一覧を開き、プログラムからの押しは効かない。落とすと切り抜きの画面が出た。2026-12-12 作者の Chrome）
 */
describe("note の扉絵を落とす（content/fill.js。1.3.0）", () => {
  // 1×1 の PNG（頭の印が PNG）
  const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const 扉絵つき = (上書き = {}) => 封筒({ cover: { mime: "image/png", data: PNG }, ...上書き });

  it("本文と題を入れたあと、絵のボタンへ画像を落とし、切り抜きの画面まで出す（押さない）", async () => {
    const 画面 = 編集画面();
    const 結果 = await 貼り込む(画面, 扉絵つき());
    expect(結果.ok).toBe(true);
    expect(画面.題.value).toBe("第1話 港");
    expect(画面.本文.貼った).toHaveLength(1);
    expect(画面.絵のボタン.配った).toEqual(["dragenter", "dragover", "drop"]);
    expect(画面.絵のボタン.落とされた).toEqual([{ name: "cover.png", type: "image/png", size: 70 }]);
    expect(結果.message).toContain("扉絵は切り抜きの画面まで出しました");
    expect(結果.message).toContain("［保存］");
  });

  it("左の AI アシスタントの欄の同じ形のボタンには落とさない", async () => {
    const 画面 = 編集画面();
    await 貼り込む(画面, 扉絵つき());
    const AIのボタン = 画面.ページ.children[0].children[1];
    expect(AIのボタン.getAttribute("data-id")).toBe("ButtonIcon");
    expect(AIのボタン.配った).toEqual([]);
  });

  it("もう扉絵がある記事には落とさず、そう言う（本文は入れる）", async () => {
    const 画面 = 編集画面({ 扉絵: "あり" });
    const 結果 = await 貼り込む(画面, 扉絵つき());
    expect(結果.ok).toBe(true);
    expect(画面.本文.貼った).toHaveLength(1);
    expect(画面.絵のボタン.配った).toEqual([]);
    expect(結果.message).toContain("扉絵は入れませんでした（この記事にはもう扉絵があります）。");
  });

  it("絵のボタンが見当たらない・1つに決まらないときは、何も落とさず、そう言う", async () => {
    for (const 扉絵 of ["無い", "二つ"]) {
      const 画面 = 編集画面({ 扉絵 });
      const 結果 = await 貼り込む(画面, 扉絵つき());
      expect(結果.ok).toBe(true);
      if (画面.絵のボタン) expect(画面.絵のボタン.配った).toEqual([]);
      expect(結果.message).toContain("扉絵は入れませんでした（扉絵を入れる所が見つかりません。ページの形が変わったようです）。");
    }
  });

  it("ページが画像を受けなければ、そう言う", async () => {
    const 結果 = await 貼り込む(編集画面({ 落とすのを受ける: false }), 扉絵つき());
    expect(結果.ok).toBe(true);
    expect(結果.message).toContain("扉絵は入れませんでした（ページが画像を受け付けませんでした）。");
  });

  it("切り抜きの画面が5秒で出なければ、そう言う（待ちは5秒まで）", async () => {
    const 時計 = { 待った: 0 };
    const 結果 = await 貼り込む(編集画面({ 切り抜きを出す: false }), 扉絵つき(), { 時計 });
    expect(結果.message).toContain("扉絵は入れませんでした（切り抜きの画面が出ませんでした）。");
    expect(時計.待った).toBeLessThanOrEqual(5000);
  });

  it("封筒が扉絵を捨てていたら（形に合わない）、落とさずに理由を添える", async () => {
    const 画面 = 編集画面();
    const 結果 = await 貼り込む(画面, 封筒({ coverRejected: "too-large" }));
    expect(画面.絵のボタン.配った).toEqual([]);
    expect(結果.message).toContain("扉絵は入れませんでした（10MB を超えています）。");
  });

  it("扉絵の無い封筒では、絵のボタンに触れず、扉絵のことも言わない", async () => {
    const 画面 = 編集画面();
    const 結果 = await 貼り込む(画面, 封筒());
    expect(画面.絵のボタン.配った).toEqual([]);
    expect(結果.message).not.toContain("扉絵");
  });

  it("本文を貼れなかったら、扉絵も落とさない", async () => {
    const 画面 = 編集画面({ 貼り付けを受ける: false });
    const 結果 = await 貼り込む(画面, 扉絵つき());
    expect(結果.ok).toBe(false);
    expect(画面.絵のボタン.配った).toEqual([]);
  });
});

describe("押すたびに係を入れても、受け口は1つだけ（1.2.0。押したときだけ入る形）", () => {
  it("同じページで fill.js を2度読んでも、受け口の登録は1回", () => {
    let 登録 = 0;
    const 場 = {
      console,
      chrome: { runtime: { onMessage: { addListener: () => (登録 += 1) }, sendMessage: () => {}, lastError: undefined } },
    };
    場.globalThis = 場;
    vm.createContext(場);
    for (let i = 0; i < 2; i++) {
      for (const f of ["common/messages.js", "common/guard.js", "common/match.js", "common/richText.js", "content/sites.js", "content/fill.js"]) {
        vm.runInContext(readFileSync(join(ルート, f), "utf8"), 場, { filename: f });
      }
    }
    expect(登録).toBe(1);
  });
});

describe("画像を待つ間に、作者が書いた・移ったとき（2026-12-24 の見直し）", () => {
  const 画像 = (ref) => ({ ref, mime: "image/png", data: "iVBORw0KGgo=" });
  const 二枚 = (上書き = {}) =>
    封筒({ html: '<p>前</p><img data-ref="1"><p>間</p><img data-ref="2"><p>後</p>', images: [画像("1"), 画像("2")], ...上書き });
  /** 裏の時計が n 回進んだところで、作者が何かをする */
  const 途中で = (画面, n, する) => {
    let 回 = 0;
    const 元 = 画面.本文.待つ;
    画面.本文.待つ = () => {
      元.call(画面.本文);
      if (++回 === n) する();
    };
  };

  it("待つ間に作者が書いた題を、コピーした題で消さない（そう知らせる）", async () => {
    const 画面 = 編集画面();
    途中で(画面, 2, () => (画面.題.value = "作者が書いた題"));
    const r = await 貼り込む(画面, 二枚());
    expect(画面.題.value).toBe("作者が書いた題");
    expect(r.ok).toBe(true);
    expect(r.message).toContain("貼り込む間に題が変わった");
  });

  it("待つ間に別の記事へ移ったら、そこで止める。題・残りの画像・扉絵を、移った先へ入れない", async () => {
    const 画面 = 編集画面();
    const 場所 = new URL("https://editor.note.com/notes/n1fc4142b07db/edit/");
    途中で(画面, 2, () => (場所.pathname = "/notes/n999999999999/edit/"));
    const r = await 貼り込む(画面, 二枚({ cover: { mime: "image/png", data: "iVBORw0KGgo=" } }), { 場所 });
    expect(画面.題.value).toBe("");
    expect(画面.本文.貼った.filter((x) => x.file).length).toBeLessThanOrEqual(1);
    expect(画面.絵のボタン.落とされた).toEqual([]);
    expect(r.message).toContain("別の画面へ移った");
    expect(r.message).not.toContain("30秒");
  });

  it("［記事を書く］の /new が、記事の番号の付いたアドレスに変わるのは、移ったとみなさない", async () => {
    const 画面 = 編集画面();
    const 場所 = new URL("https://editor.note.com/new");
    途中で(画面, 2, () => (場所.pathname = "/notes/n1fc4142b07db/edit/"));
    const r = await 貼り込む(画面, 二枚(), { 場所 });
    expect(画面.題.value).toBe("第1話 港");
    expect(画面.本文.貼った.filter((x) => x.file)).toHaveLength(2);
    expect(r.message).not.toContain("別の画面");
  });

  it("待つ間に作者が目印を消したら、「30秒たっても」とは言わず、目印が無くなったと言う", async () => {
    const 画面 = 編集画面();
    途中で(画面, 2, () => {
      for (const c of 画面.本文.children) if (c.textContent.includes("画像2")) c.textContent = "消した";
    });
    const r = await 貼り込む(画面, 二枚());
    expect(r.message).toContain("2枚目の画像の目印が");
    expect(r.message).not.toContain("30秒");
  });

  it("画像のデータが壊れていても、本文が入ったことを言い、題も入れる", async () => {
    const 画面 = 編集画面();
    const r = await 貼り込む(画面, 二枚({ images: [{ ...画像("1"), data: "AAAAA" }, 画像("2")] }));
    expect(r.ok).toBe(true);
    expect(画面.題.value).toBe("第1話 港");
    expect(r.message).toContain("文章は全部入っています");
    expect(r.message).not.toContain("30秒");
  });
});

describe("note：入りきらなかった文・残った目印を黙っていない（2026-12-26 の点検）", () => {
  it("ページが文の途中までしか入れなかったら、「入れました」と言わず、字数を言う", async () => {
    const 画面 = 編集画面();
    const 配る = 画面.本文.dispatchEvent;
    画面.本文.dispatchEvent = (ev) => {
      const 返す = 配る(ev);
      if (ev.type === "paste") 画面.本文.textContent = 画面.本文.textContent.slice(0, 6);
      return 返す;
    };
    const 結果 = await 貼り込む(画面, 封筒());
    expect(結果).toMatchObject({ ok: false, reason: "text-short" });
    expect(結果.message).toContain("一部しか入っていない");
    expect(結果.message).not.toContain("文章は全部入っています");
  });

  it("画像は入ったが目印の字を消せなかったら、残っていると言う", async () => {
    const 画面 = 編集画面();
    // 編集欄が選び直しを覚えず、消す操作だけが効かない
    const もと = 画面.本文.待つ;
    let 消せない = false;
    画面.本文.待つ = () => {
      もと();
      if (画面.本文.children.some((c) => c.tagName === "FIGURE")) 消せない = true;
      if (消せない) 画面.本文.覚えた = null;
    };
    const 結果 = await 貼り込む(画面, 封筒({
      html: '<p>前</p><img data-ref="1"><p>後</p>',
      images: [{ ref: "1", mime: "image/png", data: "iVBORw0KGgo=" }],
    }));
    expect(画面.本文.children.some((c) => c.textContent === "〔画像1をここに〕")).toBe(true);
    expect(結果.message).toContain("目印の文字が残っています");
  });
});
