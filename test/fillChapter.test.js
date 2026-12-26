import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ルート = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * 貼り込み係（content/fill.js）を偽のページの上で動かし、章の欄の扱いを確かめる（0.15.0）。
 *
 * 判定そのもの（ならし・1つだけ当たったら選ぶ）は test/chapterPick.test.js が見る。ここで見るのは
 * fill.js の**順番**：題・本文を入れられたときだけ章に触る、封筒に章が無ければ章に触らない、
 * ログイン画面・本文欄が無い画面・確認で断ったときは章にも触らない、選んだら input/change を配る。
 *
 * 偽のページは、アルファポリスの投稿画面の要素の形だけを最小限に置く（題・作品IDは架空）。
 */

/* ---------------- 偽のDOM ---------------- */

/** 単純な選択子1つ（`select#a[name="b"]`・`#a`・`[placeholder*="x"]` など）に当たるか */
function 合う(el, 単純) {
  const m = /^([a-zA-Z][a-zA-Z0-9]*)?((?:#[\w-]+|\[[^\]]*\])*)$/.exec(単純.trim());
  if (!m) return false;
  if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
  for (const 条件 of m[2].match(/#[\w-]+|\[[^\]]*\]/g) || []) {
    if (条件.startsWith("#")) {
      if (el.getAttribute("id") !== 条件.slice(1)) return false;
      continue;
    }
    const c = /^\[([\w-]+)(?:([\^*]?=)"([^"]*)")?\]$/.exec(条件);
    if (!c) return false;
    const 値 = el.getAttribute(c[1]);
    if (値 === null) return false;
    if (c[2] === "=" && 値 !== c[3]) return false;
    if (c[2] === "*=" && !値.includes(c[3])) return false;
    if (c[2] === "^=" && !値.startsWith(c[3])) return false;
  }
  return true;
}

function 要素(tag, attrs = {}, 子たち = [], 字 = "") {
  const el = {
    tagName: tag.toUpperCase(),
    attrs,
    children: 子たち,
    textContent: 字,
    value: attrs.value !== undefined ? attrs.value : "",
    id: attrs.id || "",
    type: attrs.type || "",
    readOnly: false,
    disabled: attrs.disabled === true,
    isContentEditable: false,
    配った: [],
    getAttribute(name) {
      if (name === "disabled") return null;
      return Object.prototype.hasOwnProperty.call(attrs, name) ? String(attrs[name]) : null;
    },
    getClientRects() {
      return [{}];
    },
    dispatchEvent(ev) {
      el.配った.push(ev.type);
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
  if (el.tagName === "SELECT") {
    // 本物の select と同じく、options・selectedIndex・value がつながって動く
    el.options = 子たち;
    let 選んだ = 0;
    Object.defineProperty(el, "selectedIndex", {
      get: () => 選んだ,
      set: (i) => {
        選んだ = i;
      },
    });
    Object.defineProperty(el, "value", {
      get: () => (el.options[選んだ] ? el.options[選んだ].value : ""),
      set: (v) => {
        const i = el.options.findIndex((o) => o.value === v);
        選んだ = i;
      },
    });
  }
  return el;
}

const 選択肢 = (字, value) => 要素("option", { value }, [], 字);

/** アルファポリスの新しい話の投稿画面（要素の形だけ） */
function 投稿画面({ 章の欄 = true, 章の選択肢, 章の欄を止める = false, パスワード欄 = false, 本文欄 = true } = {}) {
  const 章 = 要素(
    "select",
    { id: "ContentBlockEpisodeNovelChapter", name: "chapter", disabled: 章の欄を止める },
    章の選択肢 || [
      選択肢("章を選択しない", ""),
      選択肢("第一章『白い港』", "101"),
      選択肢("第二章　霧の街", "102"),
    ]
  );
  const 題 = 要素("input", { type: "text", id: "ContentBlockEpisodeNovelTitle", name: "episode_title" });
  const 本文 = 要素("textarea", { id: "NovelEpisodeBodyId", name: "body" });
  const フォームの子 = [
    要素("input", { type: "hidden", name: "_method", value: "POST" }),
    ...(章の欄 ? [章] : []),
    題,
    要素("input", { type: "file", id: "TextSelect", name: "text" }),
    ...(本文欄 ? [本文] : []),
    要素("input", { type: "submit", name: "draft", value: "保存" }),
    要素("input", { type: "submit", name: "publish", value: "公開" }),
  ];
  if (パスワード欄) {
    フォームの子.push(要素("input", { type: "password", name: "password" }));
  }
  const フォーム = 要素(
    "form",
    { id: "ContentBlockEpisodeNovelMypageSaveEpisodeForm", action: "/mypage/novel/save_episode/123456789" },
    フォームの子
  );
  const ページ = 要素("html", {}, [要素("main", {}, [フォーム])]);
  return { ページ, 章, 題, 本文 };
}

/** content script を偽のページの上で起こし、「埋めて」を1回届けて結果を返す */
function 係を読み込む(画面, 場の足し = {}) {
  let 受け口 = null;
  const 返事 = [];
  const 場 = Object.assign(
    {
      console,
      Event,
      setTimeout: (f) => f(),
      document: 画面.ページ,
      window: { confirm: () => true },
      HTMLInputElement: class {},
      HTMLTextAreaElement: class {},
      HTMLSelectElement: class {},
      chrome: {
        runtime: {
          onMessage: { addListener: (f) => (受け口 = f) },
          sendMessage: (m) => 返事.push(m),
          lastError: undefined,
        },
      },
    },
    場の足し
  );
  場.globalThis = 場;
  vm.createContext(場);
  for (const f of ["common/messages.js", "common/guard.js", "content/sites.js", "content/fill.js"]) {
    vm.runInContext(readFileSync(join(ルート, f), "utf8"), 場, { filename: f });
  }
  return { 受け口, 返事 };
}

it("投稿フォームと確かめられない form（起点の最後の「form」）に当たったら、空の欄でも確認してから入れる", () => {
  // 投稿フォームの id と行き先が変わり、手前に別の form（問い合わせなど）があるとき
  const 題 = 要素("input", { type: "text", name: "episode_title" });
  const 本文 = 要素("textarea", { name: "body" });
  const 問い合わせ = 要素("form", { action: "/contact" }, [題, 本文]);
  let 訊いた = 0;
  const { 受け口, 返事 } = 係を読み込む(
    { ページ: 要素("html", {}, [問い合わせ]) },
    { window: { confirm: () => ((訊いた += 1), false) }, location: { pathname: "/mypage/novel/save_episode/123456789", href: "https://www.alphapolis.co.jp/mypage/novel/save_episode/123456789" } }
  );
  受け口({ type: "fill", envelope: { site: "alphapolis", workId: "123456789", title: "題", body: "本文" } }, {}, () => {});
  expect(返事).toHaveLength(1);
  expect(訊いた).toBe(1);
  expect(本文.value).toBe("");
});

/** 話の編集画面の題を読む口（0.20.0）に頼み、返事を受け取る */
function 題を読む(画面, pathname, site = "alphapolis", episodeId) {
  const { 受け口 } = 係を読み込む(画面, { location: { pathname } });
  let 返事 = null;
  受け口({ type: "read-episode-title", site, episodeId }, {}, (r) => (返事 = r));
  return 返事;
}

function 貼り込む(画面, 封筒, { 確認の答え = true, pageKind, 確認の文 = [], 表を変える, いまのURL } = {}) {
  let 受け口 = null;
  const 返事 = [];
  const 場 = {
    console,
    Event,
    setTimeout: (f) => f(),
    document: 画面.ページ,
    window: { confirm: (文) => (確認の文.push(文), 確認の答え) },
    HTMLInputElement: class {},
    HTMLTextAreaElement: class {},
    HTMLSelectElement: class {},
    chrome: {
      runtime: {
        onMessage: { addListener: (f) => (受け口 = f) },
        sendMessage: (m) => 返事.push(m),
        lastError: undefined,
      },
    },
  };
  // いまのURL を渡したときは、本物と同じく照合の係（common/match.js）も読み込み、ページのアドレスを置く
  if (いまのURL) {
    場.URL = URL;
    場.location = new URL(いまのURL);
  }
  場.globalThis = 場;
  vm.createContext(場);
  const 読む物 = いまのURL
    ? ["common/messages.js", "common/guard.js", "common/match.js", "content/sites.js", "content/fill.js"]
    : ["common/messages.js", "common/guard.js", "content/sites.js", "content/fill.js"];
  for (const f of 読む物) {
    vm.runInContext(readFileSync(join(ルート, f), "utf8"), 場, { filename: f });
  }
  if (表を変える) {
    表を変える(場.NPHSites);
  }
  受け口({ type: "fill", envelope: 封筒, workIdChecked: true, pageKind, pressId: "abcd1234" }, {}, () => {});
  貼り込む.最後の知らせ = 返事[0];
  return 返事[0].result;
}

const 封筒 = (上書き = {}) => ({
  site: "alphapolis",
  workId: "123456789",
  title: "第3話 鐘の鳴る朝",
  body: "　港に霧が出ていた。",
  ...上書き,
});

describe("アルファポリスの章を選ぶ（content/fill.js。0.15.0）", () => {
  it("題が1つだけ当たれば選び、input と change を配り、知らせに「章：◯◯」を添える", () => {
    const 画面 = 投稿画面();
    const 結果 = 貼り込む(画面, 封筒({ chapter: "第一章『白い港』" }));
    expect(結果.ok).toBe(true);
    expect(画面.章.selectedIndex).toBe(1);
    expect(画面.章.value).toBe("101");
    expect(画面.章.配った).toEqual(["input", "change"]);
    expect(結果.message).toContain("章：第一章『白い港』");
    expect(画面.本文.value).toBe("　港に霧が出ていた。");
  });

  it("全角の空白と半角の空白の違いはならして選ぶ", () => {
    const 画面 = 投稿画面();
    貼り込む(画面, 封筒({ chapter: "第二章 霧の街" }));
    expect(画面.章.value).toBe("102");
  });

  it("当たらなければ選ばず、題と本文は入れたうえで「章は選べませんでした」と添える", () => {
    const 画面 = 投稿画面();
    const 結果 = 貼り込む(画面, 封筒({ chapter: "第三章『鐘』" }));
    expect(結果.ok).toBe(true);
    expect(画面.章.selectedIndex).toBe(0);
    expect(画面.章.配った).toEqual([]);
    expect(画面.本文.value).not.toBe("");
    expect(結果.message).toContain("章は選べませんでした");
  });

  it("同じ題が2つあれば選ばない", () => {
    const 画面 = 投稿画面({
      章の選択肢: [選択肢("章を選択しない", ""), 選択肢("第一章『白い港』", "101"), 選択肢("第一章『白い港』", "201")],
    });
    const 結果 = 貼り込む(画面, 封筒({ chapter: "第一章『白い港』" }));
    expect(画面.章.selectedIndex).toBe(0);
    expect(画面.章.配った).toEqual([]);
    expect(結果.message).toContain("章は選べませんでした");
  });

  it("封筒に章が無ければ、章の欄に触らず、知らせにも章を書かない", () => {
    const 画面 = 投稿画面();
    const 結果 = 貼り込む(画面, 封筒());
    expect(画面.章.selectedIndex).toBe(0);
    expect(画面.章.配った).toEqual([]);
    expect(結果.message).not.toContain("章");
  });

  it("章の欄が見つからなければ選ばず、そう添える（題と本文は入れる）", () => {
    const 画面 = 投稿画面({ 章の欄: false });
    const 結果 = 貼り込む(画面, 封筒({ chapter: "第一章『白い港』" }));
    expect(結果.ok).toBe(true);
    expect(結果.message).toContain("章は選べませんでした（章の欄が見つかりません）");
  });

  it("章の欄が選べない状態（disabled）なら触らない", () => {
    const 画面 = 投稿画面({ 章の欄を止める: true });
    const 結果 = 貼り込む(画面, 封筒({ chapter: "第一章『白い港』" }));
    expect(画面.章.selectedIndex).toBe(0);
    expect(画面.章.配った).toEqual([]);
    expect(結果.message).toContain("章は選べませんでした");
  });

  it("ログイン画面（パスワード欄がある）では章にも触らない", () => {
    const 画面 = 投稿画面({ パスワード欄: true });
    const 結果 = 貼り込む(画面, 封筒({ chapter: "第一章『白い港』" }));
    expect(結果.ok).toBe(false);
    expect(画面.章.selectedIndex).toBe(0);
    expect(画面.章.配った).toEqual([]);
  });

  it("本文欄が無い画面（投稿画面でない）では章にも触らない", () => {
    const 画面 = 投稿画面({ 本文欄: false });
    const 結果 = 貼り込む(画面, 封筒({ chapter: "第一章『白い港』" }));
    expect(結果.ok).toBe(false);
    expect(画面.章.配った).toEqual([]);
  });

  it("確認で［キャンセル］を選んだら章にも触らない", () => {
    const 画面 = 投稿画面();
    画面.本文.value = "書きかけ";
    const 結果 = 貼り込む(画面, 封筒({ chapter: "第一章『白い港』" }), { 確認の答え: false });
    expect(結果.ok).toBe(false);
    expect(画面.章.selectedIndex).toBe(0);
    expect(画面.章.配った).toEqual([]);
  });

  it("カクヨム宛ての封筒に章が載っていても、章の欄を探さない（表に章の欄が無い）", () => {
    // アルファポリスの形のページにカクヨムの封筒を当てることは実際には照合で止まるが、
    // 表に章の欄が無いサイトでは fill.js が章を探さないことだけをここで確かめる
    const 画面 = 投稿画面();
    貼り込む(画面, 封筒({ site: "kakuyomu", chapter: "第一章『白い港』" }));
    expect(画面.章.配った).toEqual([]);
  });
});

describe("話の編集画面（0.20.0）：置き換えの確認を毎回出し、章も選ぶ", () => {
  it("欄が空でも確認を出す。答えれば題・本文・章を入れる", () => {
    const 画面 = 投稿画面();
    const 確認の文 = [];
    const 結果 = 貼り込む(画面, 封筒({ chapter: "第一章『白い港』" }), { pageKind: "edit", 確認の文 });
    expect(確認の文).toHaveLength(1);
    expect(確認の文[0]).toContain("置き換えます");
    expect(結果.ok).toBe(true);
    expect(画面.本文.value).not.toBe("");
    expect(画面.章.selectedIndex).toBe(1);
  });

  it("断れば何も入れない（章も変えない）", () => {
    const 画面 = 投稿画面();
    画面.本文.value = "保存してある本文";
    const 結果 = 貼り込む(画面, 封筒({ chapter: "第一章『白い港』" }), { pageKind: "edit", 確認の答え: false });
    expect(結果.ok).toBe(false);
    expect(画面.本文.value).toBe("保存してある本文");
    expect(画面.章.selectedIndex).toBe(0);
  });

  it("画面の題とコピーした題が違えば、確認の文に両方を並べる。字数も言う", () => {
    const 画面 = 投稿画面();
    画面.題.value = "第2話 別の話";
    画面.本文.value = "あいうえお";
    const 確認の文 = [];
    貼り込む(画面, 封筒(), { pageKind: "edit", 確認の文 });
    expect(確認の文[0]).toContain("「第2話 別の話」");
    expect(確認の文[0]).toContain("5字");
  });

  it("見当で当たった欄に中身があっても、置き換えの確認に「見当を付けた欄」の一文を出す（作者の答え 2026-11-28「直す」）", () => {
    const 画面 = 投稿画面();
    画面.本文.value = "保存してある本文";
    const 確認の文 = [];
    const 見当で当てる = (表) => {
      表.siteById("alphapolis").fields.body.selectors = { strict: ["#無い欄"], generic: ['textarea[name="body"]'] };
    };
    貼り込む(画面, 封筒(), { pageKind: "edit", 確認の文, 表を変える: 見当で当てる });
    expect(確認の文).toHaveLength(1);
    expect(確認の文[0]).toContain("見当を付けた欄");
  });

  it("厳密に当たった欄だけなら、置き換えの確認に「見当を付けた欄」の一文は出さない", () => {
    const 画面 = 投稿画面();
    画面.本文.value = "保存してある本文";
    const 確認の文 = [];
    貼り込む(画面, 封筒(), { pageKind: "edit", 確認の文 });
    expect(確認の文[0]).not.toContain("見当を付けた欄");
  });

  it("新規作成の画面では、空の欄なら今までどおり確認を出さない", () => {
    const 確認の文 = [];
    貼り込む(投稿画面(), 封筒(), { 確認の文 });
    expect(確認の文).toHaveLength(0);
  });
});

describe("話の編集画面の題を読む（0.20.0。作者の答え「題も添える」）", () => {
  const 編集 = "/mypage/novel/save_episode/123456789/987654";

  it("編集画面の、投稿フォームの中の題の欄だけを読む（前後の空白を落とし、200字で切る）。本文は返さない", () => {
    const 画面 = 投稿画面();
    画面.題.value = "  第5話 雨の日  ";
    画面.本文.value = "本文は返さない";
    expect(題を読む(画面, 編集)).toEqual({ title: "第5話 雨の日" });
    画面.題.value = "長".repeat(300);
    expect(題を読む(画面, 編集).title).toHaveLength(200);
  });

  it("頼まれた話の番号と、いまの画面の話が違えば読まない（押したあとに別の話へ移ったとき。2026-12-24）", () => {
    const 画面 = 投稿画面();
    画面.題.value = "第5話";
    const いまの話 = 編集.split("/").at(-1);
    expect(題を読む(画面, 編集, "alphapolis", いまの話)).toEqual({ title: "第5話" });
    expect(題を読む(画面, 編集, "alphapolis", "999")).toEqual({ title: null });
  });

  it("新規作成の画面・空の題・ログイン画面・よそのサイトの指定では読まない", () => {
    const 画面 = 投稿画面();
    画面.題.value = "第5話";
    expect(題を読む(画面, "/mypage/novel/save_episode/123456789")).toEqual({ title: null });
    expect(題を読む(画面, 編集, "narou")).toEqual({ title: null });
    const 空 = 投稿画面();
    expect(題を読む(空, 編集)).toEqual({ title: null });
    const ログイン = 投稿画面({ パスワード欄: true });
    ログイン.題.value = "第5話";
    expect(題を読む(ログイン, 編集)).toEqual({ title: null });
  });
});

describe("字数の上限を超えた原稿は入れずに止める（content/fill.js。作者の答え 2026-11-18）", () => {
  // いまの表で上限を持つサイトは無いので、アルファポリスの枠に試しの上限を足して確かめる（ネオページの下ごしらえ）
  const 上限を足す = (表) => {
    表.siteById("alphapolis").limits = { title: 5, body: 10 };
  };

  it("本文が上限を超えたら、題も本文も入れず、確認も出さず、上限の知らせを返す", () => {
    const 画面 = 投稿画面();
    const 確認の文 = [];
    const 結果 = 貼り込む(画面, 封筒({ title: "第3話", body: "あ".repeat(11), chapter: "第一章『白い港』" }), {
      表を変える: 上限を足す,
      確認の文,
    });
    expect(結果.ok).toBe(false);
    expect(結果.message).toContain("11字");
    expect(結果.message).toContain("何もしませんでした");
    expect(画面.題.value).toBe("");
    expect(画面.本文.value).toBe("");
    expect(画面.章.selectedIndex).toBe(0);
    expect(画面.本文.配った).toEqual([]);
    expect(確認の文).toEqual([]);
  });

  it("題が上限を超えても止める", () => {
    const 画面 = 投稿画面();
    const 結果 = 貼り込む(画面, 封筒({ title: "第三話鐘の朝", body: "本文" }), { 表を変える: 上限を足す });
    expect(結果.ok).toBe(false);
    expect(画面.本文.value).toBe("");
  });

  it("上限の中なら、ふだんどおり入れる", () => {
    const 画面 = 投稿画面();
    const 結果 = 貼り込む(画面, 封筒({ title: "第3話", body: "あ".repeat(10) }), { 表を変える: 上限を足す });
    expect(結果.ok).toBe(true);
    expect(画面.本文.value).toBe("あ".repeat(10));
  });

  it("話の編集画面でも、上限を超えたら置き換えの確認を出さずに止める", () => {
    const 画面 = 投稿画面();
    const 確認の文 = [];
    const 結果 = 貼り込む(画面, 封筒({ body: "あ".repeat(11) }), { 表を変える: 上限を足す, pageKind: "edit", 確認の文 });
    expect(結果.ok).toBe(false);
    expect(確認の文).toEqual([]);
  });
});

describe("貼り込む直前に、いまのページのアドレスで照合し直す（content/fill.js。2026-11-27）", () => {
  // 裏方は押した瞬間のアドレスで照合するが、クリップボードを読むあいだに同じタブが別の画面へ移ることがある
  it("別の作品の投稿画面へ移っていたら、題も本文も入れず、取り違えの知らせを返す", () => {
    const 画面 = 投稿画面();
    const 結果 = 貼り込む(画面, 封筒(), { いまのURL: "https://www.alphapolis.co.jp/mypage/novel/save_episode/999999999" });
    expect(結果.ok).toBe(false);
    expect(画面.題.value).toBe("");
    expect(画面.本文.value).toBe("");
  });

  it("同じ作品の投稿画面のままなら、ふだんどおり入れる", () => {
    const 画面 = 投稿画面();
    const 結果 = 貼り込む(画面, 封筒(), { いまのURL: "https://www.alphapolis.co.jp/mypage/novel/save_episode/123456789" });
    expect(結果.ok).toBe(true);
    expect(画面.本文.value).toBe("　港に霧が出ていた。");
  });

  it("新規作成として頼まれても、いまが話の編集画面なら、置き換えの確認を出す（保存済みの本文を黙って置き換えない）", () => {
    const 画面 = 投稿画面();
    画面.本文.value = "保存済みの本文";
    const 確認の文 = [];
    const 結果 = 貼り込む(画面, 封筒(), {
      pageKind: "post",
      確認の答え: false,
      確認の文,
      いまのURL: "https://www.alphapolis.co.jp/mypage/novel/save_episode/123456789/555",
    });
    expect(確認の文.length).toBe(1);
    expect(結果.ok).toBe(false);
    expect(画面.本文.value).toBe("保存済みの本文");
  });
});

describe("ページ側の失敗にも札を付け、押しの鍵を返す（1.1.0。障害報告用の記録のため）", () => {
  it("押しの鍵を、結果の知らせにそのまま添えて返す", () => {
    貼り込む(投稿画面(), 封筒());
    expect(貼り込む.最後の知らせ.pressId).toBe("abcd1234");
  });

  it("ログイン画面・欄が無い・確認で取りやめ・字数の上限・取り違え、それぞれに表の札を付ける（入れたときは付けない）", () => {
    expect(貼り込む(投稿画面({ パスワード欄: true }), 封筒()).reason).toBe("login-page");
    expect(貼り込む(投稿画面({ 本文欄: false }), 封筒()).reason).toBe("fields-not-found");
    const 書きかけ = 投稿画面();
    書きかけ.本文.value = "書きかけ";
    expect(貼り込む(書きかけ, 封筒(), { 確認の答え: false }).reason).toBe("canceled");
    expect(
      貼り込む(投稿画面(), 封筒(), { いまのURL: "https://www.alphapolis.co.jp/mypage/novel/save_episode/999999999" }).reason
    ).toBe("match-work-mismatch");
    expect("reason" in 貼り込む(投稿画面(), 封筒())).toBe(false);
  });
});

describe("入れたあと、欄に残ったかを確かめてから「入れました」と言う（2026-12-26 の点検）", () => {
  const 書き直す = (el, 直す) => {
    const 配る = el.dispatchEvent;
    el.dispatchEvent = (ev) => {
      if (ev.type === "input") el.value = 直す(el.value);
      return 配る(ev);
    };
  };

  it("ページが本文を途中で切ったら、「入れました」と言わず、残った字数を言う", () => {
    const 画面 = 投稿画面();
    書き直す(画面.本文, (v) => v.slice(0, 4));
    const 結果 = 貼り込む(画面, 封筒());
    expect(結果).toMatchObject({ ok: false, reason: "not-kept" });
    expect(結果.message).toContain("本文");
    expect(結果.message).toContain("4字");
    expect(結果.message).toContain("10字");
  });

  it("ページが欄を元の空に戻したら、「入れました」と言わない", () => {
    const 画面 = 投稿画面();
    書き直す(画面.本文, () => "");
    expect(貼り込む(画面, 封筒())).toMatchObject({ ok: false, reason: "not-kept" });
  });

  it("題だけ切られたときも、そう言う", () => {
    const 画面 = 投稿画面();
    書き直す(画面.題, (v) => v.slice(0, 3));
    const 結果 = 貼り込む(画面, 封筒());
    expect(結果).toMatchObject({ ok: false, reason: "not-kept" });
    expect(結果.message).toContain("タイトル");
  });

  it("改行の書き方と前後の空白が変わっただけなら、入ったとみなす", () => {
    const 画面 = 投稿画面();
    書き直す(画面.本文, (v) => v.replace(/\r\n/g, "\n").trim());
    expect(貼り込む(画面, 封筒({ body: "　一行目\r\n二行目\r\n" })).ok).toBe(true);
  });

  it("改行が消えて1行につぶれたら、入ったとみなさない", () => {
    const 画面 = 投稿画面();
    書き直す(画面.本文, (v) => v.replace(/\n/g, ""));
    expect(貼り込む(画面, 封筒({ body: "一行目\n二行目" }))).toMatchObject({ ok: false, reason: "not-kept" });
  });

  it("欄に書いてある字数の上限を超えていれば、入れたうえでそう添える", () => {
    const 画面 = 投稿画面();
    画面.本文.maxLength = 5;
    const 結果 = 貼り込む(画面, 封筒());
    expect(結果.ok).toBe(true);
    expect(結果.message).toContain("上限は 5字");
  });

  it("ページが章の選びを元に戻したら、「章：◯◯」と言わない", () => {
    const 画面 = 投稿画面();
    const 配る = 画面.章.dispatchEvent;
    画面.章.dispatchEvent = (ev) => {
      if (ev.type === "change") 画面.章.selectedIndex = 0;
      return 配る(ev);
    };
    const 結果 = 貼り込む(画面, 封筒({ chapter: "第一章『白い港』" }));
    expect(結果.ok).toBe(true);
    expect(結果.message).toContain("章は選べませんでした");
  });
});
