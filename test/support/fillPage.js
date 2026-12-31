/**
 * 貼り込み係（content/fill.js）を動かす偽のページ（1.5.0 のテスト用）。test/fillChapter.test.js の偽の DOM に、
 * 見えない欄・親をたどる道・リンク・maxlength・途中で値を戻すページを足したもの。jsdom は入れていない。
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ルート = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** 単純な選択子1つに当たるか。知らない書き方は当てない（表の書き間違いを見逃さないため） */
function 合う(el, 単純) {
  const m = /^(\*|[a-zA-Z][a-zA-Z0-9]*)?((?:#[\w-]+|\.[\w-]+|\[[^\]"]*(?:"[^"]*")?\])*)$/.exec(単純.trim());
  if (!m || 単純.trim() === "") return false;
  if (m[1] && m[1] !== "*" && el.tagName !== m[1].toUpperCase()) return false;
  for (const 条件 of m[2].match(/#[\w-]+|\.[\w-]+|\[[^\]"]*(?:"[^"]*")?\]/g) || []) {
    if (条件[0] === "#") {
      if (el.getAttribute("id") !== 条件.slice(1)) return false;
    } else if (条件[0] === ".") {
      if (!String(el.getAttribute("class") || "").split(/\s+/).includes(条件.slice(1))) return false;
    } else {
      const c = /^\[([\w-]+)(?:([\^*]?=)"([^"]*)")?\]$/.exec(条件);
      const 値 = c && el.getAttribute(c[1]);
      if (!c || 値 === null) return false;
      if (c[2] === "=" && 値 !== c[3]) return false;
      if (c[2] === "*=" && !値.includes(c[3])) return false;
      if (c[2] === "^=" && !値.startsWith(c[3])) return false;
    }
  }
  return true;
}

/** 空白で区切った選択子（「#editor-body form」）。後ろから当て、残りは親をたどって探す */
function 並びで合う(el, 選択子) {
  const 段 = 選択子.trim().match(/(?:\[[^\]"]*(?:"[^"]*")?\]|[^\s[])+/g) || [""];
  if (!合う(el, 段.pop())) return false;
  let 親 = el.parentElement;
  while (段.length > 0) {
    while (親 && !合う(親, 段[段.length - 1])) 親 = 親.parentElement;
    if (!親) return false;
    段.pop();
    親 = 親.parentElement;
  }
  return true;
}

/** 要素を作る。attrs の hidden は「画面に出ていない」、readonly・disabled は欄の状態、checked は丸の選択 */
export function 要素(tag, attrs = {}, 子たち = [], 字 = "") {
  let 選ばれている = attrs.checked === true;
  const el = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    children: 子たち,
    childNodes: [...(字 === "" ? [] : [{ nodeType: 3, data: 字 }]), ...子たち],
    parentElement: null,
    value: attrs.value !== undefined ? attrs.value : "",
    id: attrs.id || "",
    type: attrs.type || "",
    max: attrs.max || "",
    readOnly: attrs.readonly === true,
    disabled: attrs.disabled === true,
    maxLength: attrs.maxlength || -1,
    isContentEditable: false,
    配った: [],
    丸を触った: 0,
    get textContent() {
      return 字 + 子たち.map((c) => c.textContent).join("");
    },
    get checked() {
      return 選ばれている;
    },
    set checked(v) {
      el.丸を触った += 1;
      選ばれている = v;
    },
    click() {
      throw new Error("押してはいけない");
    },
    getAttribute: (name) => (typeof attrs[name] === "string" || typeof attrs[name] === "number" ? String(attrs[name]) : null),
    getClientRects() {
      for (let e = el; e; e = e.parentElement) if (e.隠れている) return [];
      return [{}];
    },
    隠れている: attrs.hidden === true,
    dispatchEvent(ev) {
      el.配った.push(ev.type);
      if (typeof el.受けた === "function") el.受けた(ev.type);
      return true;
    },
    querySelectorAll(selector) {
      const 結果 = [];
      const 潜る = (親) =>
        親.children.forEach((c) => {
          if (selector.split(",").some((単純) => 並びで合う(c, 単純))) 結果.push(c);
          潜る(c);
        });
      潜る(el);
      return 結果;
    },
    querySelector: (selector) => el.querySelectorAll(selector)[0] || null,
  };
  子たち.forEach((c) => (c.parentElement = el));
  if (el.tagName === "SELECT") {
    el.options = 子たち;
    let 位置 = Math.max(0, 子たち.findIndex((o) => o.選んである));
    Object.defineProperty(el, "selectedIndex", { get: () => 位置, set: (i) => (位置 = i) });
    Object.defineProperty(el, "value", {
      get: () => (el.options[位置] ? el.options[位置].value : ""),
      set: (v) => (位置 = el.options.findIndex((o) => o.value === v)),
    });
  }
  return el;
}

export const 選択肢 = (value, 字 = value, 選んである = false) => Object.assign(要素("option", { value }, [], 字), { 選んである });
export const 全部 = (ページ) => ページ.querySelectorAll("*");

/**
 * 係を読み込み、「埋めて」を1回届ける。
 * @returns {{結果:object, 知らせ:object[], 確認の文:string[], 一秒後:Function}} 一秒後() は、入れたあとの見直しを走らせる
 */
export function 押す(ページ, 封筒, { url, 確認の答え = true, いま = "2026-12-27T03:00:00.000Z", pageKind = "post", workIdChecked = false, pastedBefore, 場に足す = {} } = {}) {
  let 受け口 = null;
  const 知らせ = [];
  const 確認の文 = [];
  const あとで = [];
  // いま・確認の答えは、関数でも渡せる（確認の窓のあいだに時が進む場面のため）
  const 読む値 = (v) => (typeof v === "function" ? v() : v);
  class 止めた時計 extends Date {
    constructor(...a) {
      const 今 = 読む値(いま);
      super(...(a.length === 0 ? [今] : a));
    }
    static now() {
      return new Date(読む値(いま)).getTime();
    }
  }
  const 場 = {
    console,
    Event,
    URL,
    Date: 止めた時計,
    setTimeout: (f, ms) => (ms > 0 ? あとで.push(f) : f()),
    document: ページ,
    location: new URL(url),
    window: { confirm: (文) => (確認の文.push(文), 読む値(確認の答え)) },
    HTMLInputElement: class {},
    HTMLTextAreaElement: class {},
    HTMLSelectElement: class {},
    chrome: { runtime: { onMessage: { addListener: (f) => (受け口 = f) }, sendMessage: (m) => 知らせ.push(m), lastError: undefined } },
    ...場に足す,
  };
  場.globalThis = 場;
  vm.createContext(場);
  for (const f of ["common/messages.js", "common/guard.js", "common/match.js", "common/publishAt.js", "content/sites.js", "content/fill.js"]) {
    vm.runInContext(readFileSync(join(ルート, f), "utf8"), 場, { filename: f });
  }
  受け口({ type: "fill", envelope: 封筒, workIdChecked, pageKind, pressId: "abcd1234", pastedBefore }, {}, () => {});
  return { 結果: 知らせ[0].result, 知らせ, 確認の文, 場, 一秒後: () => あとで.splice(0).forEach((f) => f()) };
}
