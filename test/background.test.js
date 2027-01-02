import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ルート = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * 裏方（background.js。service worker）を、Chrome の代わりの作り物の中で動かす（0.8.0、0.9.0 で溜まりを足した）。
 *
 * 本物の Chrome で押して確かめるのは実機の領分だが、**つなぎ方**——どの画面で押したら
 * どの処理へ入り、何を知らせ、いつ VS Code を呼び、何を溜めるか——は、ここで確かめられる。
 * 作り物は、裏方が使う chrome.* を記録するだけ（ページにもクリップボードにも触れない）。
 * 保存（chrome.storage.local）は、作り物の中の入れ物に置く。
 */

/**
 * 渡す … 「統合小説執筆環境へ渡す」の設定（0.11.0）。これまでのテストは入っている前提なので、既定は true。
 *        null なら設定を保存に置かない（入れたとき・更新したときの決め方を確かめるため）。
 */
/**
 * 承認 … 開いたときの自動取得の答え（0.14.0。保存の鍵 autoReadConsent の pages）。これまでのテストは
 *        「読者の反応の画面は開いたら読む」前提なので、既定は読者の反応の3種類が auto、公募の一覧は manual
 *        （0.13.x までの動きと同じ）。null なら答えを保存に置かない（まだ決めていない）。
 * 吹き出し … true なら chrome.action.openPopup／setPopup を持つ Chrome（127 以降）として振る舞う。
 *           "断る" なら持っているが openPopup が断る（タブが前に出ていない等）。既定は持たない（古い Chrome）。
 */
const 既定の承認 = {
  "kakuyomu|work": { choice: "auto", by: "update", at: "2026-10-12T00:00:00.000Z" },
  "kakuyomu|accesses": { choice: "auto", by: "update", at: "2026-10-12T00:00:00.000Z" },
  "narouFun|narouFun": { choice: "auto", by: "update", at: "2026-10-12T00:00:00.000Z" },
  "novelportal|contests": { choice: "manual", by: "author", at: "2026-10-12T00:00:00.000Z" },
  "tsukuritemirai|contests": { choice: "manual", by: "author", at: "2026-10-12T00:00:00.000Z" },
};

function 作り物のChrome({
  クリップボード = "",
  ページの返事 = {},
  置けるか = true,
  保存 = {},
  渡す = true,
  承認 = 既定の承認,
  吹き出し = false,
  入れられるか = true,
} = {}) {
  const 記録 = {
    入れた: [],
    知らせ: [],
    問い: [],
    向けたURL: [],
    ページへ: [],
    印: [],
    全体の印: [],
    説明: [],
    右クリック: [],
    置いた: undefined,
    開いた: 0,
    閉じた: 0,
    作った項目たち: [],
    吹き出し: [],
    結び付け: [],
  };
  const 入れ物 = JSON.parse(JSON.stringify(保存));
  if (渡す !== null && !("helperSettings" in 入れ物)) {
    入れ物.helperSettings = { handToIde: 渡す, decidedBy: "author" };
  }
  if (承認 !== null && !("autoReadConsent" in 入れ物)) {
    入れ物.autoReadConsent = { pages: JSON.parse(JSON.stringify(承認)) };
  }
  // 吹き出し（0.14.0）：結び付けたページを覚えておき、openPopup で「出した」と記録する
  const 結び付いた = new Map();
  const 吹き出しの道 = 吹き出し
    ? {
        setPopup: async ({ tabId, popup }) => {
          記録.結び付け.push({ tabId, popup });
          結び付いた.set(tabId, popup);
        },
        openPopup: async () => {
          if (吹き出し === "断る") {
            throw new Error("作り物：吹き出しを出せません");
          }
          const 出す = [...結び付いた.values()].filter((p) => p !== "").at(-1);
          記録.吹き出し.push(Object.fromEntries(new URLSearchParams(出す.split("?")[1] || "")));
        },
      }
    : {};
  const 受け口 = {};
  const 足す = (名) => ({ addListener: (f) => (受け口[名] = f) });
  const 返事を作る = (依頼, tabId) => {
    const r = ページの返事[依頼.type];
    return typeof r === "function" ? r(tabId, 依頼) : r;
  };
  const chrome = {
    runtime: {
      id: "self",
      lastError: undefined,
      getURL: (p) => `chrome-extension://self/${p}`,
      getManifest: () => JSON.parse(readFileSync(join(ルート, "manifest.json"), "utf8")),
      getContexts: async () => [],
      sendMessage: async (依頼) => {
        if (依頼.target !== "offscreen-clipboard") {
          return undefined;
        }
        if (依頼.type === "read") {
          記録.読んだ回数 = (記録.読んだ回数 || 0) + 1;
          // テストの途中で作者がコピーし直したときは、記録.次のクリップボード に置く
          return { ok: true, text: 記録.次のクリップボード !== undefined ? 記録.次のクリップボード : クリップボード };
        }
        記録.置いた = 依頼.text;
        return 置けるか ? { ok: true } : { ok: false, detail: "作り物" };
      },
      onMessage: 足す("message"),
      onInstalled: 足す("installed"),
      openOptionsPage: () => (記録.開いた += 1),
    },
    storage: {
      local: {
        // 本物と同じく、鍵は1つ（文字列）・配列・既定値つきの物・null（全部）のどれでも読める
        get: async (鍵) => {
          // 読み出しの失敗（2026-12-24）：記録.読めない鍵 に置いた鍵は、1度も読めない
          if ((記録.読めない鍵 || []).includes(鍵)) {
            throw new Error("作り物：保存を読めません");
          }
          const 写す = (v) => JSON.parse(JSON.stringify(v));
          if (鍵 === null || 鍵 === undefined) {
            return 写す(入れ物);
          }
          const 既定 = typeof 鍵 === "string" ? { [鍵]: undefined } : Array.isArray(鍵) ? Object.fromEntries(鍵.map((k) => [k, undefined])) : 鍵;
          const 返す = {};
          for (const [k, d] of Object.entries(既定)) {
            if (k in 入れ物) 返す[k] = 写す(入れ物[k]);
            else if (d !== undefined) 返す[k] = 写す(d);
          }
          return 返す;
        },
        set: async (値) => {
          // 書き込みの失敗（2026-12-26）：記録.書けない鍵 に置いた鍵は、1度も書けない（保存の持ち分が一杯など）
          if (Object.keys(値).some((k) => (記録.書けない鍵 || []).includes(k))) {
            throw new Error("作り物：保存へ書けません");
          }
          // 本物の書き込みは、頼んだその場では終わらない
          await new Promise((r) => setTimeout(r, 0));
          for (const [k, v] of Object.entries(値)) {
            入れ物[k] = JSON.parse(JSON.stringify(v));
          }
        },
        remove: async (鍵) => {
          for (const k of Array.isArray(鍵) ? 鍵 : [鍵]) {
            delete 入れ物[k];
          }
        },
      },
    },
    offscreen: {
      createDocument: async () => {},
      closeDocument: async () => (記録.閉じた += 1),
    },
    notifications: {
      // 知らせは create(内容, cb)、問いは create(ID, 内容, cb) で呼ばれる
      create: (a, b, c) => {
        if (typeof a === "string" && a.startsWith("novelai-helper-xpost|")) {
          記録.知らせ.push(Object.assign({ id: a }, b)); // 答えを待つ問いではなく、ボタン付きのお知らせ
          if (c) c();
          return;
        }
        if (typeof a === "string") {
          記録.問い.push(Object.assign({ id: a }, b));
          if (c) c();
          return;
        }
        記録.知らせ.push(a);
        if (b) b();
      },
      clear: (_id, cb) => cb && cb(),
      onButtonClicked: 足す("button"),
    },
    tabs: {
      sendMessage: (tabId, 依頼, cb) => {
        記録.ページへ.push(Object.assign({ tabId }, 依頼));
        cb(返事を作る(依頼, tabId));
      },
      update: (tabId, 変更, cb) => (記録.向けたURL.push(変更.url), cb && cb()),
      create: (中身, cb) => ((記録.開いたタブ = 記録.開いたタブ || []).push(中身), cb && cb()),
      get: async () => ({}),
      query: (_q, cb) => cb([]),
      onUpdated: 足す("updated"),
      onActivated: 足す("activated"),
      onRemoved: 足す("removed"),
    },
    windows: { WINDOW_ID_NONE: -1, onFocusChanged: 足す("focus") },
    // 1.2.0：押したときだけページへ係を入れる（activeTab＋scripting。note）
    scripting: {
      executeScript: async (o) => {
        記録.入れた.push(o);
        if (!入れられるか) {
          throw new Error("作り物：入れられません");
        }
        return [];
      },
    },
    action: {
      ...吹き出しの道,
      onClicked: 足す("clicked"),
      setBadgeText: async (o) => ("tabId" in o ? 記録.印.push(o) : 記録.全体の印.push(o.text)),
      setBadgeBackgroundColor: async () => {},
      setTitle: async (o) => 記録.説明.push(o),
    },
    contextMenus: {
      onClicked: 足す("menu"),
      update: (id, o, cb) => (記録.右クリック.push(o), cb && cb()),
      removeAll: (cb) => cb(),
      // 項目は2つ作る（ページの上の項目と、アイコンの右クリックの「集計を見る」。0.10.0）
      create: (o, cb) => {
        記録.作った項目たち.push(o);
        if (o.id === "novelai-helper-run") 記録.作った項目 = o;
        if (cb) cb();
      },
    },
  };
  // 開いてから読むまでの待ち（1.5秒）を、テストでは待たない
  const すぐ = (f) => setTimeout(f, 0);
  const 場 = { chrome, console, setTimeout: すぐ, URL, URLSearchParams, Date, TextEncoder };
  場.globalThis = 場;
  場.importScripts = (...files) => {
    for (const f of files) {
      vm.runInContext(readFileSync(join(ルート, f), "utf8"), 場, { filename: f });
    }
  };
  vm.createContext(場);
  vm.runInContext(readFileSync(join(ルート, "background.js"), "utf8"), 場, { filename: "background.js" });
  const 状態 = () => 入れ物.helperState || { items: [], ownWorks: [] };
  const 集計の記録 = () => 入れ物.readerHistory || { works: [] };
  const 設定 = () => 入れ物.helperSettings;
  const 答え = () => 入れ物.autoReadConsent;
  const 棚 = () => 入れ物.contestShelf;
  const 診断 = () => 入れ物.pressLog;
  const 貼った控え = () => 入れ物.lastPastes || {};
  return { 記録, 受け口, 状態, 集計の記録, 設定, 答え, 棚, 診断, 貼った控え };
}

/** 押したあとの非同期の処理が片付くまで待つ。 */
const 片付くまで = async (回 = 12) => {
  for (let i = 0; i < 回; i += 1) {
    await new Promise((r) => setTimeout(r, 0));
  }
};

const 作品ID = "1177354054934574437";
const 話の作成画面 = `https://kakuyomu.jp/my/works/${作品ID}/episodes/new`;
const 作品管理 = `https://kakuyomu.jp/my/works/${作品ID}`;
const アクセス数 = `https://kakuyomu.jp/works/${作品ID}/accesses`;
const 他人のアクセス数 = "https://kakuyomu.jp/works/16816927859000000000/accesses";
const 自分のNarouFun = "https://db.narou.fun/novels/n1234ab";
const 他人のNarouFun = "https://db.narou.fun/novels/n9999zz";

/** 読み取り係の返事（読んだURLを添える形）。 */
function 読めた(url, site, workId, counts) {
  return {
    ok: true,
    url,
    json: JSON.stringify({
      "novelai-stats": 1,
      site,
      workId,
      readAt: "2026-09-23T05:00:00.000Z",
      entries: [{ scope: "work", metrics: { pv: 1 } }],
    }),
    counts: counts || { work: 1, day: 0, episode: 0 },
    hasNextPage: false,
  };
}

const 開いた = (受け口, tabId, url) =>
  受け口.message({ type: "page-opened" }, { id: "self", tab: { id: tabId, active: true }, url });

describe("開いたら溜める（0.9.0）", () => {
  it("カクヨムの作品管理を開くと、読んで溜め、その作品を覚える。全体の印は「読1」", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({
      ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) },
    });
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    expect(記録.ページへ.map((r) => r.type)).toEqual(["read"]);
    expect(状態().items).toHaveLength(1);
    expect(状態().ownWorks.map((w) => w.workId)).toEqual([作品ID]);
    expect(記録.全体の印).toContain("読1");
    // 0.14.0：「自動で取得する」と答えた種類では、取得したことを知らせる（吹き出しが出せない Chrome ではお知らせ）。
    // VS Code は呼ばない
    expect(記録.知らせ.map((n) => n.title)).toEqual(["取得しました（受け渡し待ち 1画面）"]);
    expect(記録.向けたURL).toEqual([]);
    // クリップボードにも触れない
    expect(記録.置いた).toBeUndefined();
  });

  it("他人の Narou.fun のページを開いても、ページへ読みに行かず、何も溜まらない。印は「?」", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({
      ページの返事: { read: 読めた(他人のNarouFun, "narou", "n9999zz") },
    });
    開いた(受け口, 3, 他人のNarouFun);
    await 片付くまで();
    expect(記録.ページへ).toEqual([]);
    expect(状態().items).toEqual([]);
    expect(記録.印.at(-1)).toEqual({ tabId: 3, text: "?" });
  });

  it("覚えていない作品のカクヨムのアクセス数も、開いても溜まらない（誰の作品でも開けるため）", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({
      ページの返事: { read: 読めた(他人のアクセス数, "kakuyomu", "16816927859000000000") },
    });
    開いた(受け口, 3, 他人のアクセス数);
    await 片付くまで();
    expect(記録.ページへ).toEqual([]);
    expect(状態().items).toEqual([]);
  });

  it("同じ画面を2度開いても1件（置き換え）。アクセス数の2ページ目は別の1件", async () => {
    let 何回目 = 0;
    const { 受け口, 状態 } = 作り物のChrome({
      ページの返事: {
        read: (tabId) => {
          何回目 += 1;
          if (tabId === 4) return 読めた(`${アクセス数}?page=2`, "kakuyomu", 作品ID);
          if (tabId === 5) return 読めた(アクセス数, "kakuyomu", 作品ID);
          return 読めた(作品管理, "kakuyomu", 作品ID);
        },
      },
    });
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    開いた(受け口, 6, 作品管理);
    await 片付くまで();
    開いた(受け口, 5, アクセス数);
    await 片付くまで();
    開いた(受け口, 4, `${アクセス数}?page=2`);
    await 片付くまで();
    expect(何回目).toBe(4);
    expect(状態().items.map((i) => i.key).sort()).toEqual([
      `kakuyomu|accesses|${作品ID}|1`,
      `kakuyomu|accesses|${作品ID}|2`,
      `kakuyomu|work|${作品ID}|1`,
    ]);
  });

  it("どの画面の分かは、読み取り係が添えた「読んだURL」で決める（頼んだあとにURLが変わっても取り違えない）", async () => {
    const { 受け口, 状態 } = 作り物のChrome({
      保存: { helperState: { items: [], ownWorks: [{ siteId: "kakuyomu", workId: 作品ID }] } },
      ページの返事: { read: 読めた(`${アクセス数}?page=3`, "kakuyomu", 作品ID) },
    });
    開いた(受け口, 3, アクセス数);
    await 片付くまで();
    expect(状態().items.map((i) => i.page)).toEqual([3]);
  });

  it("頼んでから読むまでに、自動を承認していない種類の画面へ移っていたら、溜めない（知らせも出さない）", async () => {
    // 作品管理は「自動」、アクセス数はまだ決めていない。作品管理を開いて、読む前にアクセス数へ移った
    const { 記録, 受け口, 状態 } = 作り物のChrome({
      保存: { helperState: { items: [], ownWorks: [{ siteId: "kakuyomu", workId: 作品ID }] } },
      承認: { "kakuyomu|work": { choice: "auto", by: "author", at: "2026-10-12T00:00:00.000Z" } },
      ページの返事: { read: 読めた(アクセス数, "kakuyomu", 作品ID) },
    });
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    expect(状態().items).toEqual([]);
    expect(記録.知らせ.filter((n) => /取得しました/.test(n.title || ""))).toEqual([]);
  });

  it("読めなかったときは何も溜めない（知らせも出さない）", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({ ページの返事: { read: { ok: false, reason: "no-data" } } });
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    expect(状態().items).toEqual([]);
    expect(記録.知らせ).toEqual([]);
  });
});

describe("自分の作品か訊く（0.9.0）", () => {
  it("覚えていない Narou.fun のページで押すと、ボタンつきの知らせで訊く（読まない・渡さない）", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({
      ページの返事: { read: 読めた(自分のNarouFun, "narou", "N1234AB") },
    });
    受け口.clicked({ id: 7, url: 自分のNarouFun });
    await 片付くまで();
    expect(記録.問い).toHaveLength(1);
    expect(記録.問い[0].title).toBe("ご自分の作品ですか？");
    // 見せる Nコードは大文字（0.12.1）。訊きかけの記録（pending）は小文字に揃えたまま
    expect(記録.問い[0].message).toContain("なろうファンDB の作品 N1234AB");
    expect(記録.問い[0].message).not.toContain("n1234ab");
    expect(記録.問い[0].buttons.map((b) => b.title)).toEqual(["登録する", "登録しない"]);
    expect(記録.ページへ).toEqual([]);
    expect(記録.置いた).toBeUndefined();
    expect(記録.向けたURL).toEqual([]);
    expect(状態().pending).toMatchObject({ siteId: "narouFun", workId: "n1234ab" });
  });

  it("「登録する」を押すと覚え、訊いた画面を読んで溜める。以後はその作品だけ、開いたら溜まる", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({
      ページの返事: {
        read: (tabId) =>
          tabId === 9 ? 読めた(他人のNarouFun, "narou", "n9999zz") : 読めた(自分のNarouFun, "narou", "N1234AB"),
      },
    });
    受け口.clicked({ id: 7, url: 自分のNarouFun });
    await 片付くまで();
    受け口.button(記録.問い[0].id, 0);
    await 片付くまで();
    expect(状態().ownWorks.map((w) => `${w.siteId}:${w.workId}:${w.how}`)).toEqual(["narouFun:n1234ab:approved"]);
    expect(状態().pending).toBe(null);
    expect(状態().items).toHaveLength(1);
    expect(記録.知らせ.at(-1).title).toBe("ご自分の作品として登録しました");
    expect(記録.知らせ.at(-1).message).toContain("いま 1件");
    expect(記録.知らせ.at(-1).message).toContain("なろうファンDB の作品 N1234AB");

    // 他人の作品は、覚えた作品があっても溜まらない
    開いた(受け口, 9, 他人のNarouFun);
    await 片付くまで();
    expect(状態().items).toHaveLength(1);
  });

  it("「登録しない」を押すと、覚えず、訊きかけの印だけ外す", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome();
    受け口.clicked({ id: 7, url: 自分のNarouFun });
    await 片付くまで();
    受け口.button(記録.問い[0].id, 1);
    await 片付くまで();
    expect(状態().ownWorks).toEqual([]);
    expect(状態().pending).toBe(null);
    expect(状態().items).toEqual([]);
  });

  it("ほかの知らせのボタンには反応しない", async () => {
    const { 受け口, 状態 } = 作り物のChrome();
    受け口.button("なにか別の知らせ", 0);
    await 片付くまで();
    expect(状態().ownWorks).toEqual([]);
  });
});

describe("まとめて渡す（0.9.0）", () => {
  const 溜まった = () => ({
    helperState: {
      items: [
        {
          key: `kakuyomu|accesses|${作品ID}|2`,
          siteId: "kakuyomu",
          pageKind: "accesses",
          pageLabel: "アクセス数",
          workId: 作品ID,
          page: 2,
          storedAt: "2026-09-23T04:00:00.000Z",
          size: 10,
          counts: { work: 0, day: 0, episode: 50 },
          envelope: { "novelai-stats": 1, site: "kakuyomu", workId: 作品ID, readAt: "x", entries: [{}] },
        },
      ],
      ownWorks: [{ siteId: "kakuyomu", workId: 作品ID, how: "owner-page", addedAt: "x" }],
    },
  });

  it("読者の反応の画面で押すと、その画面を読み直して溜め、溜まった分を束にしてクリップボードへ置き、VS Code を呼ぶ", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({
      保存: 溜まった(),
      ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID, { work: 2, day: 30, episode: 219 }) },
    });
    受け口.clicked({ id: 7, url: 作品管理 });
    await 片付くまで();
    expect(記録.ページへ.map((r) => r.type)).toEqual(["read", "read-outline"]);
    const 束 = JSON.parse(記録.置いた);
    expect(束.kind).toBe("novelai-stats-bundle");
    expect(束.version).toBe(1);
    expect(typeof 束.handedAt).toBe("string");
    // 前に溜まっていたアクセス数の2ページ目と、いま読み直した作品管理（溜めた順）
    expect(束.items).toHaveLength(2);
    expect(束.items.every((i) => i["novelai-stats"] === 1)).toBe(true);
    expect(記録.知らせ.at(-1).title).toBe("読者の反応をまとめて渡しました");
    expect(記録.知らせ.at(-1).message).toContain("2画面・1作品・301件");
    expect(記録.知らせ.at(-1).message).toContain("この画面からは 251件");
    expect(記録.向けたURL).toEqual(["vscode://nonahisa.novel-ai-assistant/import-reader-stats"]);
    // 渡したら溜まりは空、控えに残る。全体の印は消える
    expect(状態().items).toEqual([]);
    expect(状態().handed.items).toHaveLength(2);
    expect(記録.全体の印.at(-1)).toBe("");
    // 受け渡しのページは、用が済んだら閉じる
    expect(記録.閉じた).toBe(1);
  });

  it("クリップボードへ置けなかったときは、溜まりを消さず、VS Code を呼ばない", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({
      置けるか: false,
      保存: 溜まった(),
      ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) },
    });
    受け口.clicked({ id: 7, url: 作品管理 });
    await 片付くまで();
    expect(記録.知らせ.at(-1).title).toBe("渡せませんでした");
    expect(記録.知らせ.at(-1).message).toContain("まだ渡していない分はそのまま残してあります");
    expect(記録.向けたURL).toEqual([]);
    expect(状態().items).toHaveLength(2);
    expect(状態().handed == null).toBe(true);
  });

  it("押した画面が読めなかったときは、渡さない（この画面の分が入ったと思われないように）", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({
      保存: 溜まった(),
      ページの返事: { read: { ok: false, reason: "no-data" } },
    });
    受け口.clicked({ id: 7, url: 作品管理 });
    await 片付くまで();
    expect(記録.知らせ.at(-1).title).toBe("渡せませんでした");
    expect(記録.知らせ.at(-1).message).toContain("ページの形が変わったようです");
    expect(記録.置いた).toBeUndefined();
    expect(記録.向けたURL).toEqual([]);
    expect(状態().items).toHaveLength(1);
  });

  it("溜まりがあれば、ほかの画面で押しても渡す（ページへは触れない）", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({ 保存: 溜まった() });
    受け口.clicked({ id: 7, url: "https://example.com/" });
    await 片付くまで();
    expect(記録.ページへ).toEqual([]);
    expect(JSON.parse(記録.置いた).items).toHaveLength(1);
    expect(記録.向けたURL).toEqual(["vscode://nonahisa.novel-ai-assistant/import-reader-stats"]);
    expect(状態().items).toEqual([]);
  });

  it("溜まりが無ければ、できることの無い画面では理由を知らせる（ページへも VS Code へも触れない）", async () => {
    const { 記録, 受け口 } = 作り物のChrome();
    受け口.clicked({ id: 7, url: "https://example.com/" });
    await 片付くまで();
    expect(記録.ページへ).toHaveLength(0);
    expect(記録.向けたURL).toEqual([]);
    expect(記録.置いた).toBeUndefined();
    expect(記録.知らせ[0].title).toBe("この画面では使える機能がありません");
  });

  it("話の作成画面では、溜まりがあっても貼り込み（渡さない）", async () => {
    const 封 = JSON.stringify({ "novelai-post": 1, site: "kakuyomu", workId: 作品ID, title: "題", body: "本文" });
    const { 記録, 受け口, 状態 } = 作り物のChrome({
      保存: 溜まった(),
      クリップボード: 封,
      ページの返事: { fill: { accepted: true } },
    });
    受け口.clicked({ id: 7, url: 話の作成画面 });
    await 片付くまで();
    expect(記録.ページへ.map((r) => r.type)).toEqual(["fill"]);
    expect(記録.置いた).toBeUndefined();
    expect(状態().items).toHaveLength(1);
  });
});

describe("説明のページからの頼み（0.9.0）", () => {
  const 説明のページ = { id: "self", tab: { id: 11, active: true }, url: "chrome-extension://self/options.html" };
  const 頼む = (受け口, 依頼, 送り手 = 説明のページ) =>
    new Promise((resolve) => {
      const 待つ = 受け口.message(依頼, 送り手, resolve);
      if (待つ !== true) resolve("返事なし");
    });

  it("溜まりの様子を返す（一覧は文になっている）", async () => {
    const { 受け口 } = 作り物のChrome({
      保存: {
        helperState: {
          items: [
            {
              key: "k",
              siteId: "kakuyomu",
              pageLabel: "作品管理",
              workId: 作品ID,
              page: 1,
              storedAt: "2026-09-23T04:00:00.000Z",
              counts: { work: 2, day: 30, episode: 219 },
              envelope: { entries: [{}] },
            },
          ],
          ownWorks: [{ siteId: "narouFun", workId: "n1234ab" }],
        },
      },
    });
    const 様子 = await 頼む(受け口, { type: "options-status" });
    expect(様子.ok).toBe(true);
    // 0.19.0：溜まった順位の件数も添える（ここでは 0）
    expect(様子.summary).toEqual({ pages: 1, works: 1, entries: 251, rankings: 0 });
    expect(様子.items[0]).toContain("カクヨム 作品管理");
    expect(様子.items[0]).toContain(作品ID);
    expect(様子.ownWorks).toHaveLength(1);
    expect(様子.limits.maxItems).toBe(50);
  });

  it("溜まりの一覧の Nコードは大文字で見せ、覚えた作品の値は小文字のまま返す（0.12.1）", async () => {
    const { 受け口 } = 作り物のChrome({
      保存: {
        helperState: {
          items: [
            {
              key: "k",
              siteId: "narouFun",
              pageLabel: "作品のページ",
              workId: "n1234ab",
              page: 1,
              storedAt: "2026-09-23T04:00:00.000Z",
              counts: { work: 1 },
              envelope: { entries: [{}] },
            },
          ],
          ownWorks: [{ siteId: "narouFun", workId: "n1234ab" }],
        },
      },
    });
    const 様子 = await 頼む(受け口, { type: "options-status" });
    expect(様子.items[0]).toContain("N1234AB");
    expect(様子.items[0]).not.toContain("n1234ab");
    // 大文字にするのは説明のページ（options.js）が見せるときだけ。受け渡しの値は揃えたまま
    expect(様子.ownWorks.map((w) => w.workId)).toEqual(["n1234ab"]);
  });

  it("もう一度渡す：控えを束にして置き、VS Code を呼ぶ（控えは消さない）", async () => {
    const 控え = {
      key: "k",
      siteId: "kakuyomu",
      workId: 作品ID,
      storedAt: "2026-09-23T04:00:00.000Z",
      counts: { work: 1 },
      envelope: { "novelai-stats": 1, entries: [{}] },
    };
    const { 記録, 受け口, 状態 } = 作り物のChrome({
      保存: { helperState: { items: [], handed: { handedAt: new Date().toISOString(), items: [控え] } } },
    });
    const 返事 = await 頼む(受け口, { type: "options-hand-again" });
    expect(返事.ok).toBe(true);
    expect(JSON.parse(記録.置いた).items).toHaveLength(1);
    expect(記録.向けたURL).toEqual(["vscode://nonahisa.novel-ai-assistant/import-reader-stats"]);
    expect(記録.知らせ.at(-1).message).toContain("もう一度");
    expect(状態().handed.items).toHaveLength(1);
  });

  it("覚えた作品を直す：形の合わない行があれば保存しない", async () => {
    const { 受け口, 状態 } = 作り物のChrome();
    const 悪い = await 頼む(受け口, { type: "options-save-own-works", texts: { narouFun: "なろう", kakuyomu: "" } });
    expect(悪い).toEqual({ ok: false, bad: ["なろう"] });
    expect(状態().ownWorks).toEqual([]);
    const 良い = await 頼む(受け口, { type: "options-save-own-works", texts: { narouFun: "N1234AB", kakuyomu: 作品ID } });
    expect(良い.ok).toBe(true);
    expect(状態().ownWorks.map((w) => w.workId).sort()).toEqual([作品ID, "n1234ab"].sort());
  });

  it("覚えた作品の欄に大文字で書いても小文字で書いても、保存は小文字に揃う（0.12.1。欄には大文字で見せるため）", async () => {
    for (const 書いた字 of ["N1234AB", "n1234ab", "N1234ab"]) {
      const { 受け口, 状態 } = 作り物のChrome();
      const 返事 = await 頼む(受け口, { type: "options-save-own-works", texts: { narouFun: 書いた字, kakuyomu: "" } });
      expect(返事.ok).toBe(true);
      expect(状態().ownWorks.map((w) => `${w.siteId}:${w.workId}`)).toEqual(["narouFun:n1234ab"]);
    }
    // 大文字で見せた欄をそのまま保存し直しても、別の作品として増えない
    const { 受け口, 状態 } = 作り物のChrome({
      保存: { helperState: { items: [], ownWorks: [{ siteId: "narouFun", workId: "n1234ab", how: "approved", addedAt: "x" }] } },
    });
    await 頼む(受け口, { type: "options-save-own-works", texts: { narouFun: "N1234AB", kakuyomu: "" } });
    expect(状態().ownWorks).toEqual([{ siteId: "narouFun", workId: "n1234ab", how: "approved", addedAt: "x" }]);
  });

  it("訊きかけの作品を、説明のページから覚えられる", async () => {
    const { 受け口, 状態 } = 作り物のChrome({
      保存: { helperState: { items: [], pending: { siteId: "narouFun", workId: "n1234ab", askedAt: "x" } } },
    });
    const 返事 = await 頼む(受け口, { type: "options-approve-pending" });
    expect(返事.ok).toBe(true);
    expect(状態().ownWorks.map((w) => w.workId)).toEqual(["n1234ab"]);
    expect(状態().pending).toBe(null);
  });

  it("説明のページ以外（投稿サイトのページ）から同じ頼みが来ても受けない", async () => {
    const { 受け口, 状態 } = 作り物のChrome();
    const 返事 = await 頼む(
      受け口,
      { type: "options-save-own-works", texts: { narouFun: "n9999zz", kakuyomu: "" } },
      { id: "self", tab: { id: 3 }, url: 他人のNarouFun }
    );
    expect(返事).toBe("返事なし");
    expect(状態().ownWorks).toEqual([]);
  });
});

describe("これまでの動き（0.8.0）", () => {
  it("話の作成画面：クリップボードの原稿を照合してから、ページへ渡す。VS Code は呼ばない", async () => {
    const 封 = JSON.stringify({ "novelai-post": 1, site: "kakuyomu", workId: 作品ID, title: "題", body: "本文" });
    const { 記録, 受け口 } = 作り物のChrome({ クリップボード: 封, ページの返事: { fill: { accepted: true } } });
    受け口.clicked({ id: 7, url: 話の作成画面 });
    await 片付くまで();
    expect(記録.ページへ).toHaveLength(1);
    expect(記録.ページへ[0].type).toBe("fill");
    expect(記録.ページへ[0].envelope.body).toBe("本文");
    expect(記録.ページへ[0].workIdChecked).toBe(true);
    // 結果はページ側から "fill-result" で届くまで知らせない
    expect(記録.知らせ).toHaveLength(0);
    expect(記録.向けたURL).toEqual([]);

    受け口.message(
      { type: "fill-result", result: { ok: true, message: "本文欄を入れました。" }, workIdChecked: true },
      { id: "self", tab: { id: 7, active: true }, url: 話の作成画面 }
    );
    expect(記録.知らせ[0].title).toBe("貼り込みました");
    expect(記録.知らせ[0].message).toBe("本文欄を入れました。");
  });

  it("別の作品の原稿なら、ページへ渡さずに理由を知らせる", async () => {
    const 封 = JSON.stringify({ "novelai-post": 1, site: "kakuyomu", workId: "999", title: "題", body: "本文" });
    const { 記録, 受け口 } = 作り物のChrome({ クリップボード: 封 });
    受け口.clicked({ id: 7, url: 話の作成画面 });
    await 片付くまで();
    expect(記録.ページへ).toHaveLength(0);
    expect(記録.知らせ[0].title).toBe("入れられませんでした");
    expect(記録.知らせ[0].message).toContain("作品「999」の投稿画面ではないようです");
  });

  it("アルファポリスの章つきの原稿は、照合が通れば章ごとページへ渡す（0.15.0）", async () => {
    const 封 = JSON.stringify({
      "novelai-post": 1,
      site: "alphapolis",
      workId: "123456789",
      title: "題",
      body: "本文",
      chapter: "第一章『白い港』",
    });
    const { 記録, 受け口 } = 作り物のChrome({ クリップボード: 封, ページの返事: { fill: { accepted: true } } });
    受け口.clicked({ id: 7, url: "https://www.alphapolis.co.jp/mypage/novel/save_episode/123456789" });
    await 片付くまで();
    expect(記録.ページへ).toHaveLength(1);
    expect(記録.ページへ[0].envelope.chapter).toBe("第一章『白い港』");
  });

  it("章つきの原稿でも、別の作品の投稿画面ならページへ渡さない（章にも触らない。0.15.0）", async () => {
    const 封 = JSON.stringify({
      "novelai-post": 1,
      site: "alphapolis",
      workId: "999999999",
      title: "題",
      body: "本文",
      chapter: "第一章『白い港』",
    });
    const { 記録, 受け口 } = 作り物のChrome({ クリップボード: 封 });
    受け口.clicked({ id: 7, url: "https://www.alphapolis.co.jp/mypage/novel/save_episode/123456789" });
    await 片付くまで();
    expect(記録.ページへ).toHaveLength(0);
    expect(記録.知らせ[0].title).toBe("入れられませんでした");
  });

  it("右クリックの項目からも、同じ処理へ入る（タブのURLが無いときはページのURLを使う）", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ ページの返事: { read: { ok: false, reason: "login" } } });
    受け口.menu({ menuItemId: "novelai-helper-run", pageUrl: 作品管理 }, { id: 7 });
    await 片付くまで();
    expect(記録.ページへ.map((r) => r.type)).toEqual(["read"]);
  });

  it("ページが開いた知らせで、そのタブに印を付け、選ばれているタブなら右クリックも合わせる", async () => {
    const { 記録, 受け口 } = 作り物のChrome();
    開いた(受け口, 3, 話の作成画面);
    await 片付くまで();
    expect(記録.印).toEqual([{ tabId: 3, text: "貼" }]);
    expect(記録.右クリック).toEqual([{ title: "本文貼り込み", visible: true }]);
  });

  it("できることの無いページでは、このタブだけの印を消し（全体の印が出る）、右クリックの項目を隠す", async () => {
    const { 記録, 受け口 } = 作り物のChrome();
    開いた(受け口, 3, `https://kakuyomu.jp/works/${作品ID}`);
    await 片付くまで();
    expect(記録.印).toEqual([{ tabId: 3, text: null }]);
    expect(記録.右クリック[0].visible).toBe(false);
  });

  it("ほかの拡張から届いた知らせは受けない", async () => {
    const { 記録, 受け口 } = 作り物のChrome();
    受け口.message({ type: "page-opened" }, { id: "other", tab: { id: 3, active: true }, url: 作品管理 });
    受け口.message(
      { type: "fill-result", result: { ok: true, message: "x" } },
      { id: "other", tab: { id: 3 }, url: 話の作成画面 }
    );
    await 片付くまで();
    expect(記録.印).toEqual([]);
    expect(記録.知らせ).toEqual([]);
    expect(記録.ページへ).toEqual([]);
  });

  it("入れた直後：右クリックの項目を隠した状態で作り、説明のページを1回だけ開く", () => {
    const { 記録, 受け口 } = 作り物のChrome();
    受け口.installed({ reason: "install" });
    expect(記録.作った項目.visible).toBe(false);
    expect(記録.作った項目.documentUrlPatterns).toContain("https://db.narou.fun/novels/*");
    expect(記録.作った項目.documentUrlPatterns).toContain("https://kakuyomu.jp/works/*/accesses?*");
    expect(記録.開いた).toBe(1);
    受け口.installed({ reason: "update" });
    expect(記録.開いた).toBe(1);
  });

  it("裏方が起きたとき、溜まりの件数を全体の印へ戻す", async () => {
    const { 記録 } = 作り物のChrome({
      保存: {
        helperState: {
          items: [
            { key: "a", storedAt: "2026-09-23T00:00:00.000Z", envelope: {} },
            { key: "b", storedAt: "2026-09-23T00:00:00.000Z", envelope: {} },
          ],
        },
      },
    });
    await 片付くまで();
    expect(記録.全体の印).toEqual(["読2"]);
  });
});

describe("集計のための記録（0.10.0）", () => {
  const 説明のページ = { id: "self", tab: { id: 11, active: true }, url: "chrome-extension://self/options.html" };
  const 頼む = (受け口, 依頼, 送り手 = 説明のページ) =>
    new Promise((resolve) => {
      const 待つ = 受け口.message(依頼, 送り手, resolve);
      if (待つ !== true) resolve("返事なし");
    });

  it("自分の作品の画面を開くと、溜まりとは別に記録にも残る", async () => {
    const { 受け口, 集計の記録 } = 作り物のChrome({
      ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) },
    });
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    expect(集計の記録().works.map((w) => `${w.siteId}:${w.workId}`)).toEqual([`kakuyomu:${作品ID}`]);
    expect(集計の記録().works[0].latest.pv.value).toBe(1);
  });

  it("他人の作品の画面を開いても、記録に残らない", async () => {
    const { 受け口, 集計の記録 } = 作り物のChrome({
      ページの返事: { read: 読めた(他人のNarouFun, "narou", "n9999zz") },
    });
    開いた(受け口, 3, 他人のNarouFun);
    await 片付くまで();
    開いた(受け口, 4, 他人のアクセス数);
    await 片付くまで();
    expect(集計の記録().works).toEqual([]);
  });

  it("まとめて渡しても、記録は消えない（溜まりだけが空になる）", async () => {
    const { 受け口, 状態, 集計の記録 } = 作り物のChrome({
      ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) },
    });
    受け口.clicked({ id: 7, url: 作品管理 });
    await 片付くまで();
    expect(状態().items).toEqual([]);
    expect(状態().handed.items).toHaveLength(1);
    expect(集計の記録().works).toHaveLength(1);
  });

  it("「溜まりを空にする」でも、記録は消えない", async () => {
    const { 受け口, 集計の記録 } = 作り物のChrome({
      ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) },
    });
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    await 頼む(受け口, { type: "options-clear" });
    expect(集計の記録().works).toHaveLength(1);
  });

  it("説明のページへ、覚えた作品だけの集計を字で返す", async () => {
    const { 受け口 } = 作り物のChrome({
      ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) },
    });
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    const 返事 = await 頼む(受け口, { type: "options-report" });
    expect(返事.ok).toBe(true);
    expect(返事.text).toContain(`作品ID ${作品ID}`);
    expect(返事.text).toContain("PV 1");
    expect(返事.limits.maxWorks).toBe(20);
  });

  it("読み取り係が作品名を添えたら、記録に残し、集計の見出しは作品名になる（0.13.1）", async () => {
    const { 受け口, 状態, 集計の記録 } = 作り物のChrome({
      ページの返事: { read: Object.assign(読めた(作品管理, "kakuyomu", 作品ID), { title: "潮騒の灯台守" }) },
    });
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    expect(集計の記録().works[0].title).toBe("潮騒の灯台守");
    // 溜まり（統合小説執筆環境へ渡す封筒）には作品名を入れない
    expect(JSON.stringify(状態().items)).not.toContain("潮騒の灯台守");
    const 返事 = await 頼む(受け口, { type: "options-report" });
    expect(返事.text).toContain(`潮騒の灯台守（作品ID ${作品ID}）`);
  });

  it("作品名が読めなかった回も、前に覚えた作品名は消さない（0.13.1）", async () => {
    let 回 = 0;
    const { 受け口, 集計の記録 } = 作り物のChrome({
      ページの返事: {
        read: () => {
          回 += 1;
          const r = 読めた(作品管理, "kakuyomu", 作品ID);
          return 回 === 1 ? Object.assign(r, { title: "潮騒の灯台守" }) : r;
        },
      },
    });
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    開いた(受け口, 4, 作品管理);
    await 片付くまで();
    expect(回).toBe(2);
    expect(集計の記録().works[0].title).toBe("潮騒の灯台守");
  });

  it("覚えていない作品の作品名は残さない（0.13.1）", async () => {
    const { 受け口, 集計の記録 } = 作り物のChrome({
      ページの返事: { read: Object.assign(読めた(他人のNarouFun, "narou", "n9999zz"), { title: "ほかの方の作品" }) },
    });
    開いた(受け口, 3, 他人のNarouFun);
    await 片付くまで();
    expect(JSON.stringify(集計の記録())).not.toContain("ほかの方の作品");
  });

  it("覚えた作品から外すと、その作品の記録も消える", async () => {
    const { 受け口, 集計の記録 } = 作り物のChrome({
      ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) },
    });
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    const 返事 = await 頼む(受け口, { type: "options-save-own-works", texts: { kakuyomu: "", narouFun: "n1234ab" } });
    expect(返事.ok).toBe(true);
    expect(集計の記録().works).toEqual([]);
  });

  it("2作品を溜めてから1作品を外すと、集計の記録も溜まり（次に渡す束）も、その作品の分だけ消える（2章13。作者の答え 2026-11-12「消す」）", async () => {
    // 2章13：作者は「外したら1作品になった」と見た。字「N作品」は溜まりの欄と前に渡した分の行にしか出ない（集計の表は見出しが並ぶだけ）。
    // 0.20.0 までは外しても溜まりに触らず、外した作品の分も次の束で受け手へ渡っていた。作者の答え（2026-11-12）で、溜まりからも消す
    const { 受け口, 状態, 集計の記録 } = 作り物のChrome({
      保存: {
        helperState: {
          items: [],
          ownWorks: [
            { siteId: "kakuyomu", workId: 作品ID, how: "owner-page", addedAt: "x" },
            { siteId: "narouFun", workId: "n1234ab", how: "approved", addedAt: "x" },
          ],
        },
      },
      ページの返事: {
        read: (tabId) => (tabId === 4 ? 読めた(自分のNarouFun, "narou", "N1234AB") : 読めた(作品管理, "kakuyomu", 作品ID)),
      },
    });
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    開いた(受け口, 4, 自分のNarouFun);
    await 片付くまで();
    expect((await 頼む(受け口, { type: "options-status" })).summary.works).toBe(2);
    expect(集計の記録().works).toHaveLength(2);

    const 返事 = await 頼む(受け口, { type: "options-save-own-works", texts: { kakuyomu: 作品ID, narouFun: "" } });
    expect(返事.ok).toBe(true);
    // 集計の記録は外した作品だけ消える
    expect(集計の記録().works.map((w) => w.siteId)).toEqual(["kakuyomu"]);
    expect((await 頼む(受け口, { type: "options-report" })).text).not.toContain("n1234ab");
    // 溜まりからも外した作品の分を消す（間違えて覚えたほかの方の作品を、受け手へ渡さないため）
    expect(状態().items.map((i) => i.siteId)).toEqual(["kakuyomu"]);
    expect((await 頼む(受け口, { type: "options-status" })).summary.works).toBe(1);
  });

  it("「集計の記録を消す」で、記録だけが空になる（覚えた作品は残る）", async () => {
    const { 受け口, 状態, 集計の記録 } = 作り物のChrome({
      ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) },
    });
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    await 頼む(受け口, { type: "options-clear-history" });
    expect(集計の記録().works).toEqual([]);
    expect(状態().ownWorks).toHaveLength(1);
  });

  it("アイコンの右クリックに「集計を表示」を作り、選ぶと説明のページを開く", async () => {
    const { 記録, 受け口 } = 作り物のChrome();
    受け口.installed({ reason: "update" });
    const 集計の項目 = 記録.作った項目たち.find((o) => o.id === "novelai-helper-report");
    expect(集計の項目).toEqual({ id: "novelai-helper-report", title: "集計表示", contexts: ["action"] });
    expect(記録.開いた).toBe(0);
    受け口.menu({ menuItemId: "novelai-helper-report" }, { id: 3, url: "https://example.com/" });
    await 片付くまで();
    expect(記録.開いた).toBe(1);
    // ページへは触れず、知らせも出さない
    expect(記録.ページへ).toEqual([]);
    expect(記録.知らせ).toEqual([]);
  });
});

describe("「統合小説執筆環境へ渡す」を切っているとき（0.11.0）", () => {
  const 説明のページ = { id: "self", tab: { id: 11, active: true }, url: "chrome-extension://self/options.html" };
  const 頼む = (受け口, 依頼, 送り手 = 説明のページ) =>
    new Promise((resolve) => {
      const 待つ = 受け口.message(依頼, 送り手, resolve);
      if (待つ !== true) resolve("返事なし");
    });
  const 溜まり2件 = () => ({
    helperState: {
      items: [
        { key: "a", siteId: "kakuyomu", workId: 作品ID, storedAt: "2026-09-23T00:00:00.000Z", envelope: { entries: [{}] } },
        { key: "b", siteId: "kakuyomu", workId: 作品ID, storedAt: "2026-09-23T00:00:00.000Z", envelope: { entries: [{}] } },
      ],
      ownWorks: [{ siteId: "kakuyomu", workId: 作品ID }],
    },
  });

  it("自分の作品の画面を開くと、記録には残し、溜まりには溜めない（作品は覚える）。印は件数の無い「読」", async () => {
    const { 記録, 受け口, 状態, 集計の記録 } = 作り物のChrome({
      渡す: false,
      ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) },
    });
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    expect(記録.ページへ.map((r) => r.type)).toEqual(["read"]);
    expect(状態().items).toEqual([]);
    expect(状態().ownWorks.map((w) => w.workId)).toEqual([作品ID]);
    expect(集計の記録().works.map((w) => w.workId)).toEqual([作品ID]);
    expect(記録.全体の印.every((t) => t === "")).toBe(true);
    expect(記録.印.at(-1)).toEqual({ tabId: 3, text: "読" });
    // 0.14.0：取得した知らせは出すが、溜まりの数は言わない（渡さない分を数えて見せない）
    expect(記録.知らせ.map((n) => n.title)).toEqual(["取得しました"]);
    expect(記録.知らせ[0].message).toContain("集計に記録しました");
    expect(記録.知らせ[0].message).not.toContain("溜まり");
  });

  it("読者の反応の画面で押すと、読み直して記録し、集計（説明のページ）を開く。VS Code もクリップボードも使わない", async () => {
    const { 記録, 受け口, 状態, 集計の記録 } = 作り物のChrome({
      渡す: false,
      保存: 溜まり2件(),
      ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) },
    });
    受け口.clicked({ id: 7, url: 作品管理 });
    await 片付くまで();
    expect(記録.ページへ.map((r) => r.type)).toEqual(["read"]);
    expect(集計の記録().works).toHaveLength(1);
    expect(記録.開いた).toBe(1);
    expect(記録.置いた).toBeUndefined();
    expect(記録.向けたURL).toEqual([]);
    expect(記録.知らせ).toEqual([]);
    // 溜まっていた分は消さない（入れ直せば渡せる）
    expect(状態().items).toHaveLength(2);
  });

  it("ほかの画面で押すと、溜まりがあっても渡さず、集計を開く", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({ 渡す: false, 保存: 溜まり2件() });
    受け口.clicked({ id: 7, url: "https://example.com/" });
    await 片付くまで();
    expect(記録.開いた).toBe(1);
    expect(記録.ページへ).toEqual([]);
    expect(記録.置いた).toBeUndefined();
    expect(記録.向けたURL).toEqual([]);
    expect(記録.知らせ).toEqual([]);
    expect(状態().items).toHaveLength(2);
  });

  it("話の作成画面では、切っていても貼り込む（0.11.1。集計は開かず、VS Code も呼ばない）", async () => {
    const 封 = JSON.stringify({ "novelai-post": 1, site: "kakuyomu", workId: 作品ID, title: "題", body: "本文" });
    const { 記録, 受け口 } = 作り物のChrome({ 渡す: false, クリップボード: 封, ページの返事: { fill: { accepted: true } } });
    受け口.clicked({ id: 7, url: 話の作成画面 });
    await 片付くまで();
    expect(記録.ページへ.map((r) => r.type)).toEqual(["fill"]);
    expect(記録.ページへ[0].envelope.body).toBe("本文");
    expect(記録.開いた).toBe(0);
    expect(記録.向けたURL).toEqual([]);
    expect(記録.置いた).toBeUndefined();
  });

  it("まだ覚えていない作品の画面では、これまでどおり訊く。覚えたら記録し、「まとめて渡す」の案内は出さない", async () => {
    const { 記録, 受け口, 状態, 集計の記録 } = 作り物のChrome({
      渡す: false,
      ページの返事: { read: 読めた(自分のNarouFun, "narou", "N1234AB") },
    });
    受け口.clicked({ id: 7, url: 自分のNarouFun });
    await 片付くまで();
    expect(記録.問い).toHaveLength(1);
    expect(記録.開いた).toBe(0);
    受け口.button(記録.問い[0].id, 0);
    await 片付くまで();
    expect(状態().ownWorks.map((w) => w.workId)).toEqual(["n1234ab"]);
    expect(状態().items).toEqual([]);
    expect(集計の記録().works).toHaveLength(1);
    expect(記録.知らせ.at(-1).message).toContain("記録しました");
    expect(記録.知らせ.at(-1).message).not.toContain("まとめて渡");
  });

  it("右クリックの項目：読者の反応の画面では「集計を表示」、話の作成画面では「本文を貼り込み」、ほかの画面では出さない", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ 渡す: false, 保存: 溜まり2件(), ページの返事: { read: { ok: false } } });
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    expect(記録.右クリック.at(-1)).toEqual({ title: "集計表示", visible: true });
    開いた(受け口, 4, 話の作成画面);
    await 片付くまで();
    expect(記録.右クリック.at(-1)).toEqual({ title: "本文貼り込み", visible: true });
    expect(記録.印.at(-1)).toEqual({ tabId: 4, text: "貼" });
    開いた(受け口, 5, `https://kakuyomu.jp/works/${作品ID}`);
    await 片付くまで();
    expect(記録.右クリック.at(-1).visible).toBe(false);
    expect(記録.印.at(-1)).toEqual({ tabId: 5, text: null });
  });

  it("右クリックの「集計を見る」を選ぶと、集計を開く（まとめて渡さない）", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({ 渡す: false, 保存: 溜まり2件(), ページの返事: { read: { ok: false } } });
    受け口.menu({ menuItemId: "novelai-helper-run", pageUrl: 作品管理 }, { id: 7 });
    await 片付くまで();
    expect(記録.開いた).toBe(1);
    expect(記録.置いた).toBeUndefined();
    expect(状態().items).toHaveLength(2);
  });

  it("裏方が起きたとき、溜まりがあっても全体の印を出さない", async () => {
    const { 記録 } = 作り物のChrome({ 渡す: false, 保存: 溜まり2件() });
    await 片付くまで();
    expect(記録.全体の印).toEqual([""]);
  });

  it("説明のページの「まとめて渡す」「もう一度渡す」も断る（クリップボードも VS Code も使わない）", async () => {
    const 保存 = 溜まり2件();
    保存.helperState.handed = { handedAt: new Date().toISOString(), items: 保存.helperState.items.slice() };
    const { 記録, 受け口, 状態 } = 作り物のChrome({ 渡す: false, 保存 });
    const 返事 = await 頼む(受け口, { type: "options-hand" });
    expect(返事.ok).toBe(false);
    expect(返事.detail).toContain("統合小説執筆環境へ渡す");
    const もう一度 = await 頼む(受け口, { type: "options-hand-again" });
    expect(もう一度.ok).toBe(false);
    expect(記録.置いた).toBeUndefined();
    expect(記録.向けたURL).toEqual([]);
    expect(状態().items).toHaveLength(2);
  });
});

describe("「統合小説執筆環境へ渡す」の切り替え（0.11.0）", () => {
  const 説明のページ = { id: "self", tab: { id: 11, active: true }, url: "chrome-extension://self/options.html" };
  const 頼む = (受け口, 依頼, 送り手 = 説明のページ) =>
    new Promise((resolve) => {
      const 待つ = 受け口.message(依頼, 送り手, resolve);
      if (待つ !== true) resolve("返事なし");
    });
  const 溜まり1件 = () => ({
    helperState: {
      items: [{ key: "a", siteId: "kakuyomu", workId: 作品ID, storedAt: "2026-09-23T00:00:00.000Z", envelope: { entries: [{}] } }],
      ownWorks: [{ siteId: "kakuyomu", workId: 作品ID }],
    },
  });

  it("説明のページへ、いまの設定を返す", async () => {
    const { 受け口 } = 作り物のChrome({ 渡す: false });
    expect((await 頼む(受け口, { type: "options-status" })).handToIde).toBe(false);
    const 入り = 作り物のChrome({ 渡す: true });
    expect((await 頼む(入り.受け口, { type: "options-status" })).handToIde).toBe(true);
  });

  it("入れると溜まりの件数が印に出る。切ると印は消え、溜まりは残る", async () => {
    const { 記録, 受け口, 状態, 設定 } = 作り物のChrome({ 渡す: false, 保存: 溜まり1件() });
    await 片付くまで();
    const 入れた = await 頼む(受け口, { type: "options-set-hand-to-ide", on: true });
    expect(入れた).toEqual({ ok: true, handToIde: true });
    expect(設定()).toEqual({ handToIde: true, decidedBy: "author" });
    expect(記録.全体の印.at(-1)).toBe("読1");
    const 切った = await 頼む(受け口, { type: "options-set-hand-to-ide", on: false });
    expect(切った).toEqual({ ok: true, handToIde: false });
    expect(設定()).toEqual({ handToIde: false, decidedBy: "author" });
    expect(記録.全体の印.at(-1)).toBe("");
    expect(状態().items).toHaveLength(1);
  });

  it("形の合わない頼み（入・切が真偽でない）は受けない", async () => {
    const { 受け口, 設定 } = 作り物のChrome({ 渡す: false });
    const 返事 = await 頼む(受け口, { type: "options-set-hand-to-ide", on: "yes" });
    expect(返事.ok).toBe(false);
    expect(設定().handToIde).toBe(false);
  });

  it("新しく入れたときは、切った状態で始まる", async () => {
    const { 受け口, 設定, 記録 } = 作り物のChrome({ 渡す: null });
    受け口.installed({ reason: "install" });
    await 片付くまで();
    expect(設定()).toEqual({ handToIde: false, decidedBy: "install" });
    expect(記録.開いた).toBe(1);
  });

  it("更新で入ったときは、入ったまま（溜まりがあれば印も出る）", async () => {
    const { 受け口, 設定, 記録 } = 作り物のChrome({ 渡す: null, 保存: 溜まり1件() });
    受け口.installed({ reason: "update" });
    await 片付くまで();
    expect(設定()).toEqual({ handToIde: true, decidedBy: "update" });
    expect(記録.全体の印.at(-1)).toBe("読1");
    expect(記録.開いた).toBe(0);
  });

  it("作者が切った設定は、更新しても入らない", async () => {
    const { 受け口, 設定 } = 作り物のChrome({ 渡す: false, 保存: 溜まり1件() });
    受け口.installed({ reason: "update" });
    await 片付くまで();
    expect(設定()).toEqual({ handToIde: false, decidedBy: "author" });
  });

  it("設定が保存に無くても、渡していた形跡（溜まり・覚えた作品）があれば、入っているものとして動く", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ 渡す: null, 保存: 溜まり1件() });
    await 片付くまで();
    expect(記録.全体の印).toEqual(["読1"]);
    受け口.clicked({ id: 7, url: "https://example.com/" });
    await 片付くまで();
    expect(記録.開いた).toBe(0);
    expect(JSON.parse(記録.置いた).items).toHaveLength(1);
  });

  it("設定も形跡も無ければ、切っているものとして動く（押すと集計を開く）", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ 渡す: null });
    受け口.clicked({ id: 7, url: "https://example.com/" });
    await 片付くまで();
    expect(記録.開いた).toBe(1);
    expect(記録.知らせ).toEqual([]);
  });
});

describe("公募の一覧（0.12.0）", () => {
  const 公募の一覧 = "https://creative-story.net/bungakusyou/";
  const 公募の封筒 = JSON.stringify({
    "novelai-contests": 1,
    source: "novelportal",
    pageUrl: 公募の一覧,
    readAt: "2026-09-23T10:00:00.000+09:00",
    items: [{ name: "第3回 みずうみ文学賞", url: "https://example.com/mizuumi", section: null, text: "締切：2026年10月31日" }],
  });
  const 読めた公募 = { ok: true, envelope: 公募の封筒, count: 1, skipped: 0, siteId: "novelportal", paged: false };

  it("押すと公募を読み、クリップボードへ置いて、公募の取り込み口で VS Code を呼ぶ（溜まりには入れない）", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({ ページの返事: { "read-contests": 読めた公募 } });
    受け口.clicked({ id: 7, url: 公募の一覧 });
    await 片付くまで();
    expect(記録.ページへ.map((r) => r.type)).toEqual(["read-contests"]);
    expect(記録.置いた).toBe(公募の封筒);
    expect(記録.知らせ.at(-1).title).toBe("公募の一覧を読みました");
    expect(記録.知らせ.at(-1).message).toContain("公募 1件");
    expect(記録.向けたURL).toEqual(["vscode://nonahisa.novel-ai-assistant/import-contests"]);
    expect(状態().items).toEqual([]);
  });

  it("1件も読めなければ、クリップボードに触れず、貼り付けの道を添えて読めなかったと言う（VS Code も呼ばない）", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ ページの返事: { "read-contests": { ok: false, reason: "no-cards" } } });
    受け口.clicked({ id: 7, url: 公募の一覧 });
    await 片付くまで();
    expect(記録.置いた).toBeUndefined();
    expect(記録.知らせ.at(-1).title).toBe("公募の一覧を読み取れませんでした");
    expect(記録.知らせ.at(-1).message).toContain("全部選んでコピー");
    expect(記録.向けたURL).toEqual([]);
  });

  it("読み取り係が動いていなければ、開き直すよう言う", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ ページの返事: {} });
    受け口.clicked({ id: 7, url: 公募の一覧 });
    await 片付くまで();
    expect(記録.置いた).toBeUndefined();
    expect(記録.知らせ.at(-1).message).toContain("再読み込み");
  });

  it("「統合小説執筆環境へ渡す」を切っていれば、コピーだけして VS Code は呼ばない（集計も開かない）", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ 渡す: false, ページの返事: { "read-contests": 読めた公募 } });
    受け口.clicked({ id: 7, url: 公募の一覧 });
    await 片付くまで();
    expect(記録.置いた).toBe(公募の封筒);
    expect(記録.知らせ.at(-1).message).toContain("クリップボードにコピーしました");
    expect(記録.向けたURL).toEqual([]);
    expect(記録.開いた).toBe(0);
  });

  it("開いただけでは読まない（ページへ頼まない）。印は「募」", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ ページの返事: { "read-contests": 読めた公募 } });
    開いた(受け口, 7, 公募の一覧);
    await 片付くまで();
    expect(記録.ページへ).toEqual([]);
    expect(記録.印.at(-1)).toMatchObject({ tabId: 7, text: "募" });
  });
});

describe("カクヨムの章立て（0.13.0）", () => {
  const 作品管理の画面 = "https://kakuyomu.jp/my/works/1177354054000000000";
  const 章立ての封筒 = JSON.stringify({
    "novelai-chapters": 1,
    site: "kakuyomu",
    workId: "1177354054000000000",
    pageUrl: 作品管理の画面,
    readAt: "2026-09-24T09:00:00.000+09:00",
    episodes: [{ heading: "１話　潮の匂い", part: "第一章『岬』" }],
  });
  const 読めた章立て = { ok: true, envelope: 章立ての封筒, count: 1, chapters: 1, subHeadings: 0 };

  it("右クリックの項目は、カクヨムの作品管理の画面にだけ作る", () => {
    const { 記録, 受け口 } = 作り物のChrome();
    受け口.installed({ reason: "update" });
    const 項目 = 記録.作った項目たち.find((o) => o.id === "novelai-helper-chapters");
    expect(項目).toMatchObject({
      title: "章立て取得",
      documentUrlPatterns: ["https://kakuyomu.jp/my/works/*"],
    });
  });

  it("選ぶと章立てを読み、クリップボードへ置いて、章立ての取り込み口で VS Code を呼ぶ（溜まりには入れない）", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({ ページの返事: { "read-chapters": 読めた章立て } });
    受け口.menu({ menuItemId: "novelai-helper-chapters", pageUrl: 作品管理の画面 }, { id: 7 });
    await 片付くまで();
    expect(記録.ページへ.map((r) => r.type)).toEqual(["read-chapters"]);
    expect(記録.置いた).toBe(章立ての封筒);
    expect(記録.知らせ.at(-1).title).toBe("章立てを読みました");
    expect(記録.向けたURL).toEqual(["vscode://nonahisa.novel-ai-assistant/import-chapters"]);
    expect(状態().items).toEqual([]);
  });

  it("大見出しが無ければ、クリップボードに触れず、VS Code も呼ばない", async () => {
    const { 記録, 受け口 } = 作り物のChrome({
      ページの返事: { "read-chapters": { ok: false, reason: "no-chapters", count: 3 } },
    });
    受け口.menu({ menuItemId: "novelai-helper-chapters", pageUrl: 作品管理の画面 }, { id: 7 });
    await 片付くまで();
    expect(記録.置いた).toBeUndefined();
    expect(記録.知らせ.at(-1).title).toBe("章立てを読み取れませんでした");
    expect(記録.向けたURL).toEqual([]);
  });

  it("「統合小説執筆環境へ渡す」を切っていれば、コピーだけして VS Code は呼ばない", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ 渡す: false, ページの返事: { "read-chapters": 読めた章立て } });
    受け口.menu({ menuItemId: "novelai-helper-chapters", pageUrl: 作品管理の画面 }, { id: 7 });
    await 片付くまで();
    expect(記録.置いた).toBe(章立ての封筒);
    expect(記録.知らせ.at(-1).message).toContain("コピーしました");
    expect(記録.向けたURL).toEqual([]);
  });

  describe("アイコンを押して渡すとき、話の題と番号も添える（D0137）", () => {
    const 並び = [{ heading: "１話　潮の匂い", part: null, episodeId: "1177354054000000001" }];
    const 作品 = "1177354054000000000";
    const 返事 = (足す) => ({ read: 読めた(作品管理の画面, "kakuyomu", 作品), "read-outline": { ok: true, workId: 作品, episodes: 並び }, ...足す });

    it("束のその作品の1件に outline が付き、拡張の中には題を残さない", async () => {
      const { 記録, 受け口, 状態 } = 作り物のChrome({ ページの返事: 返事() });
      受け口.clicked({ id: 7, url: 作品管理の画面 });
      await 片付くまで(30);
      const 束 = JSON.parse(記録.置いた);
      expect(束.items).toHaveLength(1);
      expect(束.items[0].outline).toEqual(並び);
      expect(記録.知らせ.at(-1).message).toContain("話の題と番号（1話）も添えました");
      expect(状態().handed.items).toHaveLength(1);
      expect(JSON.stringify(状態())).not.toContain("潮の匂い");
    });

    it("話の並びを読めない・違う作品の番号が返ったときは、添えずに読者の反応だけを渡す", async () => {
      for (const だめ of [undefined, { ok: false, reason: "no-episodes" }, { ok: true, workId: "999", episodes: 並び }]) {
        const { 記録, 受け口 } = 作り物のChrome({ ページの返事: 返事({ "read-outline": だめ }) });
        受け口.clicked({ id: 7, url: 作品管理の画面 });
        await 片付くまで(30);
        expect(JSON.parse(記録.置いた).items[0]).not.toHaveProperty("outline");
        expect(記録.知らせ.at(-1).title).toBe("読者の反応をまとめて渡しました");
        expect(記録.知らせ.at(-1).message).not.toContain("話の題と番号");
      }
    });

    it("「渡す」を切っていれば、話の並びは読まない", async () => {
      const { 記録, 受け口 } = 作り物のChrome({ 渡す: false, ページの返事: 返事() });
      受け口.clicked({ id: 7, url: 作品管理の画面 });
      await 片付くまで(30);
      expect(記録.ページへ.map((r) => r.type)).not.toContain("read-outline");
    });
  });

  it("アイコンを押したときは、これまでどおり読者の反応の行い（章立ての封筒は作らない）", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ ページの返事: { "read-chapters": 読めた章立て } });
    受け口.clicked({ id: 7, url: 作品管理の画面 });
    await 片付くまで();
    expect(記録.ページへ.map((r) => r.type)).not.toContain("read-chapters");
  });

  /*
    0.13.2：2026-10-11、作者の Chrome で、作品管理の画面の右クリック「›」から章立てを選んだつもりが、
    ヘルパーの保存には「渡した（handed）」の記録が付き、VS Code には何も届かなかった。
    **保存の handed を書くのは、読者の反応をまとめて渡す道だけ**（章立ては拡張の中に何も残さない）。
    この取り決めが崩れると、保存の記録から「どの項目を押したか」を読み分けられなくなるので、ここで見張る。
  */
  it("同じタブで読者の反応→章立ての順に選ぶと、VS Code を2回呼ぶ。保存の「渡した」は読者の反応の分だけ（0.13.2）", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({
      保存: { helperState: { items: [], ownWorks: [{ siteId: "kakuyomu", workId: 作品ID, how: "owner-page", addedAt: "x" }] } },
      ページの返事: {
        read: 読めた(作品管理, "kakuyomu", 作品ID),
        "read-chapters": 読めた章立て,
      },
    });
    受け口.menu({ menuItemId: "novelai-helper-run", pageUrl: 作品管理 }, { id: 7, url: 作品管理 });
    await 片付くまで();
    const 読者の反応の渡し = 状態().handed;
    expect(読者の反応の渡し.items).toHaveLength(1);
    expect(読者の反応の渡し.items[0].envelope["novelai-stats"]).toBe(1);
    expect(記録.知らせ.at(-1).message).toContain("VS Code が前面に表示されない場合は、もう一度アイコンを押してください。");

    受け口.menu({ menuItemId: "novelai-helper-chapters", pageUrl: 作品管理 }, { id: 7, url: 作品管理 });
    await 片付くまで();
    // 2回目も、同じタブを章立ての取り込み口へ向ける（前に向けたかで止めない）
    expect(記録.向けたURL).toEqual([
      "vscode://nonahisa.novel-ai-assistant/import-reader-stats",
      "vscode://nonahisa.novel-ai-assistant/import-chapters",
    ]);
    expect(記録.知らせ.at(-1).message).toContain("VS Code が前面に表示されない場合は、もう一度同じ項目を選んでください。");
    // 章立ては「渡した」の記録を書き換えない（中身は読者の反応のまま）
    expect(状態().handed).toEqual(読者の反応の渡し);
  });
});

describe("開いたときの自動取得をページの種類ごとに訊く（0.14.0）", () => {
  const 吹き出しから = { id: "self", url: "chrome-extension://self/bubble.html?mode=ask" };
  const 説明のページ = { id: "self", tab: { id: 11, active: true }, url: "chrome-extension://self/options.html" };
  const 頼む = (受け口, 依頼, 送り手) =>
    new Promise((resolve) => {
      const 待つ = 受け口.message(依頼, 送り手, resolve);
      if (待つ !== true) resolve("返事なし");
    });
  const 公募の一覧 = "https://creative-story.net/bungakusyou/";
  const 公募の封筒 = JSON.stringify({
    "novelai-contests": 1,
    source: "novelportal",
    pageUrl: 公募の一覧,
    readAt: "2026-10-12T10:00:00.000+09:00",
    items: [{ name: "第3回 みずうみ文学賞", url: "https://example.com/mizuumi", section: null, text: "締切：2026年10月31日" }],
  });
  const 読めた公募 = { ok: true, envelope: 公募の封筒, count: 1, skipped: 0, siteId: "novelportal", paged: false };
  const アクセス数だけ未決 = Object.fromEntries(Object.entries(既定の承認).filter(([k]) => k !== "kakuyomu|accesses"));

  it("まだ決めていない種類は、開いたときに一度だけ訊き、答えるまで読まない（二度目に開いても訊かない）", async () => {
    const { 記録, 受け口, 状態, 答え } = 作り物のChrome({
      承認: null,
      ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) },
    });
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    開いた(受け口, 4, 作品管理);
    await 片付くまで();
    expect(記録.問い.map((q) => q.title)).toEqual(["開いたときに自動で取得しますか？"]);
    expect(記録.問い[0].id).toBe("novelai-helper-autoread#kakuyomu|work#3");
    expect(記録.問い[0].message).toContain("カクヨムの作品管理");
    expect(記録.問い[0].buttons.map((b) => b.title)).toEqual(["自動取得", "押したときだけ取得"]);
    expect(記録.ページへ).toEqual([]);
    expect(状態().items).toEqual([]);
    expect(答え().pages["kakuyomu|work"].choice).toBe("asked");
  });

  it("同じ種類の画面を2つ同時に開いても、問いは1つ", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ 承認: null, ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) } });
    開いた(受け口, 3, 作品管理);
    開いた(受け口, 4, 作品管理);
    await 片付くまで();
    expect(記録.問い).toHaveLength(1);
  });

  it("「自動で取得する」と答えると、訊いた画面をすぐ取得し、以後は開いたときに取得して「取得しました（受け渡し待ち N画面）」と出す。VS Code は呼ばない", async () => {
    const { 記録, 受け口, 状態, 答え } = 作り物のChrome({
      承認: null,
      ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID), where: { url: 作品管理 } },
    });
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    受け口.button(記録.問い[0].id, 0);
    await 片付くまで(20);
    expect(答え().pages["kakuyomu|work"]).toMatchObject({ choice: "auto", by: "author" });
    expect(記録.ページへ.map((r) => r.type)).toEqual(["where", "read"]);
    expect(状態().items).toHaveLength(1);
    expect(記録.知らせ.map((n) => n.title).sort()).toEqual(["取得しました（受け渡し待ち 1画面）", "回答を保存しました"].sort());
    expect(記録.向けたURL).toEqual([]);
    expect(記録.置いた).toBeUndefined();

    // 次に開いたときは、訊かずに取得する
    開いた(受け口, 5, `https://kakuyomu.jp/my/works/${作品ID}/`);
    await 片付くまで(20);
    expect(記録.問い).toHaveLength(1);
    expect(記録.ページへ.filter((r) => r.type === "read")).toHaveLength(2);
    expect(記録.向けたURL).toEqual([]);
  });

  it("「今までどおり押して取得する」と答えると、開いても取得しない（押せばこれまでどおり読み直して渡す）", async () => {
    const { 記録, 受け口, 状態, 答え } = 作り物のChrome({
      承認: null,
      ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID), where: { url: 作品管理 } },
    });
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    受け口.button(記録.問い[0].id, 1);
    await 片付くまで();
    expect(答え().pages["kakuyomu|work"].choice).toBe("manual");
    開いた(受け口, 4, 作品管理);
    await 片付くまで();
    expect(記録.ページへ).toEqual([]);
    expect(状態().items).toEqual([]);
    // 押したときは、これまでどおり読み直して溜め、まとめて渡す
    受け口.clicked({ id: 4, url: 作品管理 });
    await 片付くまで();
    expect(記録.ページへ.map((r) => r.type)).toEqual(["read", "read-outline"]);
    expect(記録.向けたURL).toEqual(["vscode://nonahisa.novel-ai-assistant/import-reader-stats"]);
  });

  it("覚えていない作品の画面（「?」）では、訊きもしないし取得もしない", async () => {
    const { 記録, 受け口, 答え } = 作り物のChrome({
      承認: null,
      ページの返事: { read: 読めた(他人のNarouFun, "narou", "n9999zz") },
    });
    開いた(受け口, 3, 他人のNarouFun);
    開いた(受け口, 4, 他人のアクセス数);
    await 片付くまで();
    expect(記録.問い).toEqual([]);
    expect(記録.ページへ).toEqual([]);
    expect(答え()).toBeUndefined();
    expect(記録.印.at(-1).text).toBe("?");
  });

  it("「自動」でも、覚えていない作品の画面は取得しない", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({ ページの返事: { read: 読めた(他人のNarouFun, "narou", "n9999zz") } });
    開いた(受け口, 3, 他人のNarouFun);
    await 片付くまで();
    expect(記録.ページへ).toEqual([]);
    expect(状態().items).toEqual([]);
    expect(記録.知らせ).toEqual([]);
  });

  it("「統合小説執筆環境へ渡す」を切っているときは、取得して記録するところまで同じで、溜まりにも VS Code にも渡さない", async () => {
    const { 記録, 受け口, 状態, 集計の記録 } = 作り物のChrome({
      渡す: false,
      承認: null,
      ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID), where: { url: 作品管理 } },
    });
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    受け口.button(記録.問い[0].id, 0);
    await 片付くまで(20);
    expect(集計の記録().works.map((w) => w.workId)).toEqual([作品ID]);
    expect(状態().items).toEqual([]);
    expect(記録.知らせ.map((n) => n.title)).toContain("取得しました");
    expect(記録.向けたURL).toEqual([]);
    expect(記録.置いた).toBeUndefined();
  });

  it("吹き出しが出せる Chrome では、問いも「取得しました」もアイコンの吹き出しで出し、出したらすぐ結び付けを外す", async () => {
    const { 記録, 受け口 } = 作り物のChrome({
      吹き出し: true,
      承認: アクセス数だけ未決,
      ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) },
    });
    開いた(受け口, 3, 作品管理);
    await 片付くまで(20);
    expect(記録.吹き出し).toEqual([
      { mode: "got", title: "取得しました（受け渡し待ち 1画面）", text: expect.stringContaining("まとめて統合小説執筆環境へ渡します") },
    ]);
    expect(記録.知らせ).toEqual([]);
    // 出したあとは外す（次にアイコンを押したら、これまでどおり実行する）
    expect(記録.結び付け.at(-1)).toEqual({ tabId: 3, popup: "" });

    開いた(受け口, 4, アクセス数);
    await 片付くまで(20);
    expect(記録.吹き出し.at(-1)).toMatchObject({ mode: "ask", key: "kakuyomu|accesses", tab: "4" });
    expect(記録.問い).toEqual([]);
    expect(記録.結び付け.at(-1)).toEqual({ tabId: 4, popup: "" });
  });

  it("吹き出しを断られたら（タブが前に出ていない等）、Chrome のお知らせで出す", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ 吹き出し: "断る", ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) } });
    開いた(受け口, 3, 作品管理);
    await 片付くまで(20);
    expect(記録.吹き出し).toEqual([]);
    expect(記録.知らせ.map((n) => n.title)).toEqual(["取得しました（受け渡し待ち 1画面）"]);
    expect(記録.結び付け.at(-1)).toEqual({ tabId: 3, popup: "" });
  });

  it("前に出ていないタブで取得したときは、吹き出しを試さずお知らせで出す", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ 吹き出し: true, ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) } });
    受け口.message({ type: "page-opened" }, { id: "self", tab: { id: 3, active: false }, url: 作品管理 });
    await 片付くまで(20);
    expect(記録.結び付け).toEqual([]);
    expect(記録.知らせ.map((n) => n.title)).toEqual(["取得しました（受け渡し待ち 1画面）"]);
  });

  it("吹き出しの答え（bubble-answer）を受けて残し、答えを受けた文を返す", async () => {
    const { 記録, 受け口, 答え } = 作り物のChrome({
      承認: null,
      ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID), where: { url: 作品管理 } },
    });
    const 返事 = await 頼む(受け口, { type: "bubble-answer", key: "kakuyomu|work", choice: "auto", tabId: 3 }, 吹き出しから);
    await 片付くまで(20);
    expect(返事).toEqual({ ok: true, message: "カクヨムの作品管理を開いたときに、自動で取得します。" });
    expect(答え().pages["kakuyomu|work"].choice).toBe("auto");
    expect(記録.ページへ.map((r) => r.type)).toEqual(["where", "read"]);
    // 知らない種類・知らない答えは受けない
    expect(await 頼む(受け口, { type: "bubble-answer", key: "x|y", choice: "auto" }, 吹き出しから)).toEqual({ ok: false });
    expect(await 頼む(受け口, { type: "bubble-answer", key: "kakuyomu|work", choice: "x" }, 吹き出しから)).toEqual({ ok: false });
    // 吹き出し以外の拡張のページからは受けない
    expect(
      await 頼む(
        受け口,
        { type: "bubble-answer", key: "kakuyomu|work", choice: "manual" },
        { id: "self", url: "chrome-extension://self/offscreen.html" }
      )
    ).toBe("返事なし");
    expect(答え().pages["kakuyomu|work"].choice).toBe("auto");
  });

  it("ランキングの画面で「自動で取得する」と答えたら、押せばお祝いが出ることまで言う（答えの吹き出しが開いている間は「祝」の印だけになるため。0.19.0）", async () => {
    const { 受け口 } = 作り物のChrome({ 承認: null });
    const 返事 = await 頼む(受け口, { type: "bubble-answer", key: "kakuyomu|rankings", choice: "auto" }, 吹き出しから);
    expect(返事).toEqual({
      ok: true,
      message:
        "カクヨムのランキングを開いたときに、自動で取得します。この画面にご自分の作品が載っていれば、アイコンに「祝」が付きます。押すとお祝いします。",
    });
    const 手で = await 頼む(受け口, { type: "bubble-answer", key: "alphapolis|rankings", choice: "manual" }, 吹き出しから);
    expect(手で).toEqual({ ok: true, message: "アルファポリスのランキングは、これまでどおりアイコンを押したときに取得します。" });
  });

  it("公募の一覧：「自動」なら開いたときに読んで棚に置き、「取得しました」と出す。VS Code もクリップボードも使わない", async () => {
    const { 記録, 受け口, 棚, 状態 } = 作り物のChrome({
      承認: { ...既定の承認, "novelportal|contests": { choice: "auto", by: "author", at: "x" } },
      ページの返事: { "read-contests": 読めた公募 },
    });
    開いた(受け口, 7, 公募の一覧);
    await 片付くまで(20);
    expect(記録.ページへ.map((r) => r.type)).toEqual(["read-contests"]);
    expect(棚().items.map((i) => i.key)).toEqual(["creative-story.net/bungakusyou/"]);
    expect(状態().items).toEqual([]);
    expect(記録.知らせ.map((n) => n.title)).toEqual(["取得しました（公募 1件）"]);
    expect(記録.置いた).toBeUndefined();
    expect(記録.向けたURL).toEqual([]);
  });

  it("公募の一覧：まだ決めていなければ一度だけ訊き、読まない（ノベルポータルの2ページは同じ種類）", async () => {
    const { 記録, 受け口, 棚 } = 作り物のChrome({ 承認: null, ページの返事: { "read-contests": 読めた公募 } });
    開いた(受け口, 7, 公募の一覧);
    await 片付くまで();
    開いた(受け口, 8, "https://creative-story.net/202111contest/");
    await 片付くまで();
    expect(記録.問い.map((q) => q.id)).toEqual(["novelai-helper-autoread#novelportal|contests#7"]);
    expect(記録.問い[0].message).toContain("ノベルポータルの公募の一覧");
    // 公募の一覧は作品の画面ではないので、「覚えた作品の画面だけ」の但し書きは付けない
    expect(記録.問い[0].message).not.toContain("登録した作品");
    expect(記録.ページへ).toEqual([]);
    expect(棚()).toBeUndefined();
  });

  it("公募の一覧：押したときに画面を読めなければ、棚の分を渡す（その旨を言う）", async () => {
    let 読める = true;
    const { 記録, 受け口 } = 作り物のChrome({
      承認: { ...既定の承認, "novelportal|contests": { choice: "auto", by: "author", at: "x" } },
      ページの返事: { "read-contests": () => (読める ? 読めた公募 : { ok: false, reason: "no-cards" }) },
    });
    開いた(受け口, 7, 公募の一覧);
    await 片付くまで(20);
    読める = false;
    受け口.clicked({ id: 7, url: 公募の一覧 });
    await 片付くまで(20);
    expect(記録.置いた).toBe(公募の封筒);
    expect(記録.知らせ.at(-1).message).toContain("開いたときに取得した分を使います");
    expect(記録.向けたURL).toEqual(["vscode://nonahisa.novel-ai-assistant/import-contests"]);
  });

  it("説明のページで、ページの種類ごとの答えを見せ、変えられる（まだ決めていないに戻すと、次に開いたら訊く）", async () => {
    const { 記録, 受け口, 答え } = 作り物のChrome({ ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) } });
    const 様子 = await 頼む(受け口, { type: "options-status" }, 説明のページ);
    expect(様子.autoRead.map((t) => [t.key, t.label, t.choice])).toEqual([
      ["kakuyomu|work", "カクヨムの作品管理", "auto"],
      ["kakuyomu|accesses", "カクヨムのアクセス数", "auto"],
      ["alphapolis|list", "アルファポリスの作品管理の一覧", "undecided"],
      ["alphapolis|detail", "アルファポリスの作品の管理画面", "undecided"],
      ["alphapolis|settings", "アルファポリスの作品の設定の画面", "undecided"],
      ["narouFun|narouFun", "なろうファンDB の作品ページ", "auto"],
      ["novelportal|contests", "ノベルポータルの公募の一覧", "manual"],
      ["tsukuritemirai|contests", "ツクリテミライの公募の一覧", "manual"],
      // 0.19.0：ランキングの画面（更新しただけでは「自動」にしない）
      ["kakuyomu|rankings", "カクヨムのランキング", "undecided"],
      ["alphapolis|rankings", "アルファポリスのランキング", "undecided"],
    ]);
    const 変えた = await 頼む(受け口, { type: "options-set-auto-read", key: "kakuyomu|work", choice: "undecided" }, 説明のページ);
    expect(変えた.ok).toBe(true);
    expect(答え().pages["kakuyomu|work"]).toBeUndefined();
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    expect(記録.問い).toHaveLength(1);
    expect(await 頼む(受け口, { type: "options-set-auto-read", key: "kakuyomu|work", choice: "x" }, 説明のページ)).toEqual({
      ok: false,
    });
  });

  it("更新して入った方は、読者の反応の3種類を「自動」で始め（訊かずにこれまでどおり読む）、公募の一覧は訊く", async () => {
    const { 受け口, 答え } = 作り物のChrome({ 承認: null });
    受け口.installed({ reason: "update" });
    await 片付くまで();
    const 行 = 答え().pages;
    expect(Object.keys(行).sort()).toEqual(["kakuyomu|accesses", "kakuyomu|work", "narouFun|narouFun"]);
    expect(Object.values(行).every((v) => v.choice === "auto" && v.by === "update")).toBe(true);
  });

  it("更新でも、作者が答えた種類は変えない", async () => {
    const { 受け口, 答え } = 作り物のChrome({
      承認: { "kakuyomu|work": { choice: "manual", by: "author", at: "x" } },
    });
    受け口.installed({ reason: "update" });
    await 片付くまで();
    expect(答え().pages["kakuyomu|work"].choice).toBe("manual");
    expect(答え().pages["kakuyomu|accesses"].choice).toBe("auto");
  });

  it("新しく入れた方には、どの種類も決めずに始める（開いたときに訊く）", async () => {
    const { 受け口, 答え } = 作り物のChrome({ 承認: null });
    受け口.installed({ reason: "install" });
    await 片付くまで();
    expect(答え()).toEqual({ pages: {} });
  });
});

describe("アルファポリスの数・タグ・連載の状態（0.17.0）", () => {
  const 一覧 = "https://www.alphapolis.co.jp/mypage/content";
  const 設定 = "https://www.alphapolis.co.jp/mypage/novel/save/111111111";
  const アの承認 = Object.assign({}, 既定の承認, {
    "alphapolis|list": { choice: "auto", by: "author", at: "2026-11-01T00:00:00.000Z" },
    "alphapolis|settings": { choice: "auto", by: "author", at: "2026-11-01T00:00:00.000Z" },
  });
  const 作品の封筒 = (workId, points) =>
    JSON.stringify({
      "novelai-stats": 1,
      site: "alphapolis",
      workId,
      readAt: "2026-11-01T05:00:00.000Z",
      entries: [{ scope: "work", metrics: { points, bookmarks: 3 } }],
    });
  const 一覧の返事 = {
    ok: true,
    url: 一覧,
    works: [
      { workId: "111111111", json: 作品の封筒("111111111", 10), counts: { work: 1, day: 0, episode: 0 }, title: "架空A" },
      { workId: "222222222", json: 作品の封筒("222222222", 20), counts: { work: 1, day: 0, episode: 0 } },
    ],
    counts: { work: 2, day: 0, episode: 0 },
    hasNextPage: false,
  };
  const 設定の返事 = {
    ok: true,
    url: 設定,
    factsOnly: true,
    siteId: "alphapolis",
    workId: "111111111",
    facts: { tags: ["幽霊"], completion: "ongoing" },
    readAt: "2026-11-01T06:00:00.000Z",
  };

  it("作品管理の一覧を開くと、作品ごとに別の1件を溜め、どの作品も本人の画面で覚える", async () => {
    const { 受け口, 状態, 集計の記録 } = 作り物のChrome({ ページの返事: { read: 一覧の返事 }, 承認: アの承認 });
    開いた(受け口, 3, 一覧);
    await 片付くまで(20);
    expect(状態().items.map((i) => i.key)).toEqual(["alphapolis|list|111111111|1", "alphapolis|list|222222222|1"]);
    expect(状態().ownWorks.map((w) => [w.workId, w.how])).toEqual([
      ["111111111", "owner-page"],
      ["222222222", "owner-page"],
    ]);
    expect(集計の記録().works.map((w) => w.workId).sort()).toEqual(["111111111", "222222222"]);
  });

  it("設定の画面を開いても溜まりの件は増えず、押して渡す束で、同じ作品の件にだけタグと連載の状態が載る", async () => {
    let 返事 = 一覧の返事;
    const { 受け口, 状態, 記録 } = 作り物のChrome({ ページの返事: { read: () => 返事 }, 承認: アの承認 });
    開いた(受け口, 3, 一覧);
    await 片付くまで(20);
    返事 = 設定の返事;
    開いた(受け口, 4, 設定);
    await 片付くまで(20);
    expect(状態().items).toHaveLength(2);
    expect(状態().workFacts).toEqual([
      expect.objectContaining({ siteId: "alphapolis", workId: "111111111", tags: ["幽霊"], completion: "ongoing" }),
    ]);
    返事 = 一覧の返事;
    受け口.clicked({ id: 3, url: 一覧 });
    await 片付くまで(30);
    const 束 = JSON.parse(記録.置いた);
    const A = 束.items.find((i) => i.workId === "111111111");
    const B = 束.items.find((i) => i.workId === "222222222");
    expect(A).toMatchObject({ tags: ["幽霊"], completion: "ongoing", ownedVia: "owner-page" });
    expect("tags" in B).toBe(false);
    expect(B.ownedVia).toBe("owner-page");
  });

  it("設定の画面で押したとき、まだ数が溜まっていなければ、覚えたことだけを知らせ、何も渡さない", async () => {
    const { 受け口, 記録 } = 作り物のChrome({ ページの返事: { read: 設定の返事 }, 承認: アの承認 });
    受け口.clicked({ id: 4, url: 設定 });
    await 片付くまで(20);
    expect(記録.置いた).toBeUndefined();
    expect(記録.知らせ.at(-1).title).toBe("タグと連載の状態を記録しました");
  });

  it("更新して入れても、アルファポリスの画面は訊かずに読まない（初めて開いたときに訊く）", async () => {
    const { 受け口, 記録, 状態 } = 作り物のChrome({ ページの返事: { read: 一覧の返事 }, 承認: 既定の承認 });
    開いた(受け口, 3, 一覧);
    await 片付くまで(20);
    expect(記録.ページへ.map((r) => r.type)).not.toContain("read");
    expect(状態().items).toEqual([]);
  });
});

/**
 * 0.19.0：ランキングの画面に覚えた作品が載っていたらお祝いし、順位を取得して渡す（作者の指示 2026-11-02）。
 * つなぎ方（ページへ何を頼むか・いつ鳴らすか・何を溜めて渡すか）を確かめる。読み方は test/rankings.test.js。
 */
describe("ランキングの画面（0.19.0）", () => {
  const 順位の画面 = "https://kakuyomu.jp/rankings/fantasy/weekly?work_variation=long";
  const 自分の作品ID = "16816927861924296900";
  const 覚えた作品 = { ownWorks: [{ siteId: "kakuyomu", workId: 自分の作品ID, how: "owner-page", addedAt: "2026-10-01T00:00:00.000Z" }] };
  const 自動の承認 = Object.assign({}, 既定の承認, {
    "kakuyomu|rankings": { choice: "auto", by: "author", at: "2026-11-02T00:00:00.000Z" },
  });

  /** 読み取り係の返事。頼まれた作品IDのうち、載っている作品の順位を返す（他の作品は返さない）。 */
  function 順位の返事(rank, 足す) {
    return (_tabId, 依頼) => ({
      ok: true,
      siteId: "kakuyomu",
      url: 順位の画面,
      rows: 110,
      rankings: (依頼.workIds || []).includes(自分の作品ID)
        ? [
            Object.assign(
              {
                site: "kakuyomu",
                workId: 自分の作品ID,
                title: "架空の題",
                board: "rankings/fantasy/weekly/long",
                boardLabel: "週間異世界ファンタジーの長編ランキング",
                span: "weekly",
                genre: "異世界ファンタジー",
                rank,
                date: "2026-11-02",
                readAt: "2026-11-02T12:03:00.000Z",
              },
              足す || {}
            ),
          ]
        : [],
    });
  }

  const 順位で開いた = (受け口, tabId, active = true) =>
    受け口.message({ type: "page-opened" }, { id: "self", tab: { id: tabId, active }, url: 順位の画面 });

  it("そのサイトの覚えた作品が無ければ、ページへ頼まず、自動で取得するかも訊かない", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ 吹き出し: true, 承認: 既定の承認, ページの返事: { "read-rankings": 順位の返事(12) } });
    順位で開いた(受け口, 3);
    await 片付くまで(20);
    expect(記録.ページへ.map((r) => r.type)).not.toContain("read-rankings");
    expect(記録.吹き出し).toEqual([]);
    expect(記録.問い).toEqual([]);
    // 印は「位」
    expect(記録.印.at(-1)).toEqual({ tabId: 3, text: "位" });
  });

  it("覚えた作品があり、まだ決めていなければ、一度だけ訊いて、答えるまで読まない", async () => {
    const { 記録, 受け口, 答え } = 作り物のChrome({ 保存: { helperState: 覚えた作品 }, 吹き出し: true, ページの返事: { "read-rankings": 順位の返事(12) } });
    順位で開いた(受け口, 3);
    await 片付くまで(20);
    expect(記録.ページへ.map((r) => r.type)).not.toContain("read-rankings");
    expect(記録.吹き出し.at(-1)).toMatchObject({ mode: "ask", key: "kakuyomu|rankings" });
    expect(記録.吹き出し.at(-1).text).toContain("ご自分の作品として登録した作品の順位だけ");
    expect(答え().pages["kakuyomu|rankings"].choice).toBe("asked");
  });

  it("「自動」なら開いたときに読み、覚えた作品の作品IDだけを添えて頼み、溜めて、お祝いの吹き出しを出す（VS Code は呼ばない）", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({
      保存: { helperState: 覚えた作品 },
      承認: 自動の承認,
      吹き出し: true,
      ページの返事: { "read-rankings": 順位の返事(12) },
    });
    順位で開いた(受け口, 3);
    await 片付くまで(30);
    const 頼んだ = 記録.ページへ.filter((r) => r.type === "read-rankings");
    expect(頼んだ).toHaveLength(1);
    expect(頼んだ[0].workIds).toEqual([自分の作品ID]);
    expect(状態().rankings).toHaveLength(1);
    expect(状態().rankings[0]).toMatchObject({ workId: 自分の作品ID, rank: 12, board: "rankings/fantasy/weekly/long" });
    const 祝い = 記録.吹き出し.at(-1);
    expect(祝い).toMatchObject({ mode: "celebrate", title: "ランキングに入っています", effect: "balloons" });
    expect(祝い.text).toContain("「架空の題」が週間異世界ファンタジーの長編ランキングで 12 位に入っています。おめでとうございます！");
    expect(記録.向けたURL).toEqual([]);
    expect(記録.置いた).toBeUndefined();
    // 「読3」の印は画面の数のまま（順位は数えない）
    expect(記録.全体の印.filter((t) => t !== "")).toEqual([]);
  });

  it("同じ日に同じ順位の画面を開き直しても、二度は鳴らさない。順位が動けばもう一度鳴らし、規模も変わる", async () => {
    let 返事 = 順位の返事(12);
    const { 記録, 受け口, 状態 } = 作り物のChrome({
      保存: { helperState: 覚えた作品 },
      承認: 自動の承認,
      吹き出し: true,
      ページの返事: { "read-rankings": (t, r) => 返事(t, r) },
    });
    順位で開いた(受け口, 3);
    await 片付くまで(30);
    順位で開いた(受け口, 4);
    await 片付くまで(30);
    expect(記録.吹き出し.filter((b) => b.mode === "celebrate")).toHaveLength(1);
    返事 = 順位の返事(1, { readAt: "2026-11-02T13:00:00.000Z" });
    順位で開いた(受け口, 5);
    await 片付くまで(30);
    const 祝い = 記録.吹き出し.filter((b) => b.mode === "celebrate");
    expect(祝い).toHaveLength(2);
    expect(祝い[1].effect).toBe("grand");
    expect(祝い[1].text).toContain("（前に見たときは 12 位）");
    // 同じ鍵（サイト＋作品ID＋区分＋日付）は上書き
    expect(状態().rankings.map((r) => r.rank)).toEqual([1]);
  });

  it("タブが前に無ければ鳴らさず（お知らせにも回さず）、アイコンに「祝」の印だけ。そのタブで押すとお祝いを出す", async () => {
    const { 記録, 受け口 } = 作り物のChrome({
      保存: { helperState: 覚えた作品 },
      承認: 自動の承認,
      吹き出し: true,
      ページの返事: { "read-rankings": 順位の返事(3) },
    });
    順位で開いた(受け口, 3, false);
    await 片付くまで(30);
    expect(記録.吹き出し).toEqual([]);
    expect(記録.知らせ).toEqual([]);
    expect(記録.印.at(-1)).toEqual({ tabId: 3, text: "祝" });
    受け口.clicked({ id: 3, url: 順位の画面 });
    await 片付くまで(30);
    expect(記録.吹き出し.at(-1)).toMatchObject({ mode: "celebrate", effect: "fireworks" });
    // お祝いを出した回は渡さない（VS Code を前に出すと、吹き出しがすぐ閉じるため）
    expect(記録.置いた).toBeUndefined();
    expect(記録.印.at(-1)).toEqual({ tabId: 3, text: "位" });
  });

  it("タブは前にあるのに吹き出しを出せないときは、お知らせで文だけ出し、鳴らしたことにする", async () => {
    const { 記録, 受け口 } = 作り物のChrome({
      保存: { helperState: 覚えた作品 },
      承認: 自動の承認,
      吹き出し: "断る",
      ページの返事: { "read-rankings": 順位の返事(12) },
    });
    順位で開いた(受け口, 3);
    await 片付くまで(30);
    expect(記録.知らせ.map((n) => n.title)).toEqual(["ランキングに入っています"]);
    順位で開いた(受け口, 4);
    await 片付くまで(30);
    expect(記録.知らせ).toHaveLength(1);
  });

  it("押したとき：1回目はお祝い、2回目（もうお祝いした順位だけ）は、順位だけの束を渡して VS Code を呼ぶ", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({
      保存: { helperState: 覚えた作品 },
      吹き出し: true,
      ページの返事: { "read-rankings": 順位の返事(12) },
    });
    受け口.clicked({ id: 3, url: 順位の画面 });
    await 片付くまで(30);
    expect(記録.吹き出し.at(-1).mode).toBe("celebrate");
    expect(記録.吹き出し.at(-1).text).toContain("アイコンをもう一度押すと");
    expect(記録.置いた).toBeUndefined();
    受け口.clicked({ id: 3, url: 順位の画面 });
    await 片付くまで(30);
    const 束 = JSON.parse(記録.置いた);
    expect(束.items).toEqual([]);
    expect(束.rankings).toEqual([expect.objectContaining({ site: "kakuyomu", workId: 自分の作品ID, rank: 12, date: "2026-11-02" })]);
    expect(記録.向けたURL).toEqual(["vscode://nonahisa.novel-ai-assistant/import-reader-stats"]);
    expect(記録.知らせ.at(-1).message).toContain("まだ渡していないランキングの順位をまとめて渡しました（順位 1件）");
    // 渡したら溜まりから控えへ
    expect(状態().rankings).toEqual([]);
    expect(状態().handed.rankings).toHaveLength(1);
  });

  it("もう一度渡すと、控えの順位も束に入る", async () => {
    const { 記録, 受け口 } = 作り物のChrome({
      保存: { helperState: 覚えた作品 },
      吹き出し: true,
      ページの返事: { "read-rankings": 順位の返事(12) },
    });
    受け口.clicked({ id: 3, url: 順位の画面 });
    await 片付くまで(30);
    受け口.clicked({ id: 3, url: 順位の画面 });
    await 片付くまで(30);
    記録.置いた = undefined;
    const 説明のページ = { id: "self", tab: { id: 11, active: true }, url: "chrome-extension://self/options.html" };
    await new Promise((resolve) => {
      const 待つ = 受け口.message({ type: "options-hand-again" }, 説明のページ, resolve);
      if (待つ !== true) resolve();
    });
    await 片付くまで(20);
    expect(JSON.parse(記録.置いた).rankings).toHaveLength(1);
  });

  it("順位だけ溜まっていれば、ほかの画面で押しても渡せる", async () => {
    const 溜まった順位 = {
      site: "kakuyomu",
      workId: 自分の作品ID,
      board: "rankings/all/daily/long",
      boardLabel: "日間総合の長編ランキング",
      span: "daily",
      rank: 30,
      date: "2026-11-02",
      readAt: "2026-11-02T12:00:00.000Z",
    };
    const { 記録, 受け口 } = 作り物のChrome({ 保存: { helperState: Object.assign({}, 覚えた作品, { rankings: [溜まった順位] }) } });
    受け口.clicked({ id: 3, url: "https://example.com/" });
    await 片付くまで(20);
    expect(JSON.parse(記録.置いた)).toMatchObject({ items: [], rankings: [溜まった順位] });
  });

  it("「統合小説執筆環境へ渡す」を切っていれば、順位は溜めないが、お祝いはする", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({
      保存: { helperState: 覚えた作品 },
      渡す: false,
      吹き出し: true,
      ページの返事: { "read-rankings": 順位の返事(12) },
    });
    受け口.clicked({ id: 3, url: 順位の画面 });
    await 片付くまで(30);
    expect(記録.吹き出し.at(-1).mode).toBe("celebrate");
    expect(記録.吹き出し.at(-1).text).not.toContain("アイコンをもう一度押すと");
    expect(状態().rankings || []).toEqual([]);
    // 2回目はお知らせで順位を言うだけ（渡さない）
    受け口.clicked({ id: 3, url: 順位の画面 });
    await 片付くまで(30);
    expect(記録.置いた).toBeUndefined();
    expect(記録.知らせ.at(-1).title).toBe("順位を取得しました");
  });

  it("押したのに載っていなければ、そう知らせる（何作品を確かめたかを添える）", async () => {
    const { 記録, 受け口 } = 作り物のChrome({
      保存: { helperState: { ownWorks: [{ siteId: "kakuyomu", workId: "999", how: "approved" }] } },
      吹き出し: true,
      ページの返事: { "read-rankings": 順位の返事(12) },
    });
    受け口.clicked({ id: 3, url: 順位の画面 });
    await 片付くまで(30);
    expect(記録.吹き出し).toEqual([]);
    expect(記録.知らせ.at(-1).title).toBe("順位を取得できませんでした");
    expect(記録.知らせ.at(-1).message).toContain("110作品を確認しました");
  });

  it("押したのに覚えた作品が無ければ、ページへ頼まずに、作品の覚え方を知らせる", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ ページの返事: { "read-rankings": 順位の返事(12) } });
    受け口.clicked({ id: 3, url: "https://www.alphapolis.co.jp/novel/ranking/hot" });
    await 片付くまで(30);
    expect(記録.ページへ.map((r) => r.type)).not.toContain("read-rankings");
    expect(記録.知らせ.at(-1).message).toContain("www.alphapolis.co.jp/mypage/content");
  });

  it("読み取り係が覚えていない作品の順位を返しても、溜めない・鳴らさない（ページ側を信じきらない）", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({
      保存: { helperState: 覚えた作品 },
      承認: 自動の承認,
      吹き出し: true,
      ページの返事: {
        "read-rankings": () => ({
          ok: true,
          url: 順位の画面,
          rows: 2,
          rankings: [{ site: "kakuyomu", workId: "1177354054934574437", board: "b", boardLabel: "l", span: "daily", rank: 1, date: "2026-11-02", readAt: "2026-11-02T12:00:00.000Z" }],
        }),
      },
    });
    順位で開いた(受け口, 3);
    await 片付くまで(30);
    expect(状態().rankings || []).toEqual([]);
    expect(記録.吹き出し).toEqual([]);
  });

  it("押して順位を読めなかったときは、読めなかった理由の札を押した記録に残す（覚えた作品が無い・読めなかったを「そのほか」にしない）", async () => {
    const 無い = 作り物のChrome({ ページの返事: { "read-rankings": 順位の返事(12) } });
    無い.受け口.clicked({ id: 3, url: 順位の画面 });
    await 片付くまで(30);
    expect(無い.診断().entries.at(-1)).toMatchObject({ result: "stopped", reason: "rankings-no-own-works" });
    const 失敗 = 作り物のChrome({ 保存: { helperState: 覚えた作品 }, ページの返事: { "read-rankings": () => ({ ok: false, reason: "no-table" }) } });
    失敗.受け口.clicked({ id: 3, url: 順位の画面 });
    await 片付くまで(30);
    expect(失敗.診断().entries.at(-1)).toMatchObject({ result: "stopped", reason: "rankings-read" });
  });
});

/** 貼ったことのある原稿で、ページが「貼らずに番号を渡して」と返した（1.5.0。本文が同じか、貼り直しを断った） */
const 番号へ = (受け口, tab, url) =>
  受け口.message({ type: "fill-result", result: { ok: false, reason: "same-body", handNumber: true }, workIdChecked: true }, { id: "self", tab, url });

describe("投稿したあとの話の番号（0.20.0）", () => {
  it("貼ったことのある原稿を貼り直したら、控えも新しくし、番号は渡さない（1.5.0）", async () => {
    const { 記録, 受け口, 貼った控え } = 作り物のChrome({ クリップボード: 原稿({ postRef: "r1" }), ページの返事: { fill: { accepted: true } } });
    const 送り手 = { id: "self", tab: { id: 7, active: true }, url: 話の編集画面 };
    for (let 回 = 0; 回 < 2; 回 += 1) {
      受け口.clicked({ id: 7, url: 話の編集画面 });
      await 片付くまで();
      受け口.message({ type: "fill-result", result: { ok: true, message: "入れました。" }, workIdChecked: true }, 送り手);
      await 片付くまで();
    }
    expect(記録.ページへ.map((r) => r.type)).toEqual(["fill", "fill"]);
    expect(記録.置いた).toBeUndefined();
    expect(Object.keys(貼った控え())).toHaveLength(1);
  });

  it("貼ったことのある原稿で、ページに頼めなければ、今までどおり番号を渡す（1.5.0）", async () => {
    const 返事 = { fill: { accepted: true } };
    const { 記録, 受け口 } = 作り物のChrome({ クリップボード: 原稿({ postRef: "r1" }), ページの返事: 返事 });
    受け口.clicked({ id: 7, url: 話の編集画面 });
    await 片付くまで();
    受け口.message({ type: "fill-result", result: { ok: true, message: "" }, workIdChecked: true }, { id: "self", tab: { id: 7, active: true }, url: 話の編集画面 });
    await 片付くまで();
    delete 返事.fill;
    受け口.clicked({ id: 7, url: 話の編集画面 });
    await 片付くまで();
    expect(JSON.parse(記録.置いた)).toMatchObject({ "novelai-posted": 1, episodeId: "16816927859000000123" });
  });

  const 話の編集画面 = `https://kakuyomu.jp/my/works/${作品ID}/episodes/16816927859000000123`;
  const 原稿 = (extra) =>
    JSON.stringify(Object.assign({ "novelai-post": 1, site: "kakuyomu", workId: 作品ID, title: "第5話", body: "直した本文" }, extra));

  it("話の編集画面で、まだ貼っていない原稿があれば貼り込む（編集画面として頼み、クリップボードは1回だけ読む）", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ クリップボード: 原稿({ postRef: "r1" }), ページの返事: { fill: { accepted: true } } });
    受け口.clicked({ id: 7, url: 話の編集画面 });
    await 片付くまで();
    expect(記録.ページへ.map((r) => r.type)).toEqual(["fill"]);
    expect(記録.ページへ[0].pageKind).toBe("edit");
    expect(記録.ページへ[0].envelope.postRef).toBe("r1");
    expect(記録.置いた).toBeUndefined();
  });

  describe("受け手から開いた投稿画面の吹き出し（D0328）", () => {
    const 新しい話 = `https://kakuyomu.jp/my/works/${作品ID}/episodes/new`;
    const 渡されて開いた = async (url, 足す = {}, タブ = { active: true, windowId: 1 }, 知らせ = { handoff: true }) => {
      const 場 = 作り物のChrome({ 吹き出し: true, ...足す });
      場.受け口.message({ type: "page-opened", ...知らせ }, { id: "self", tab: { id: 7, ...タブ }, url });
      await 片付くまで(30);
      return 場.記録;
    };

    it("カクヨム・アルファポリスの、話の作成画面と編集画面で出す。クリップボードは読まず、ページにも頼まない", async () => {
      for (const url of [
        `${新しい話}#novelai-helper`,
        `${話の編集画面}#novelai-helper`,
        "https://www.alphapolis.co.jp/mypage/novel/save_episode/600000001#novelai-helper",
        "https://www.alphapolis.co.jp/mypage/novel/save_episode/600000001/12345678#novelai-helper",
      ]) {
        const 記録 = await 渡されて開いた(url);
        expect(記録.吹き出し, url).toHaveLength(1);
        expect(記録.吹き出し[0].title, url).toBe("アイコンを押すと、原稿が入ります");
        expect(記録.ページへ, url).toEqual([]);
        expect(記録.読んだ回数 || 0, url).toBe(0);
      }
    });

    it("自分で開いた画面（印なし）と、貼り込みの画面でない所では出さない", async () => {
      expect((await 渡されて開いた(新しい話, {}, undefined, {})).吹き出し).toEqual([]);
      expect((await 渡されて開いた(作品管理)).吹き出し).toEqual([]);
    });

    it("タブが前に出ていなければ、お知らせで出す", async () => {
      const 記録 = await 渡されて開いた(新しい話, {}, { active: false });
      expect(記録.吹き出し).toEqual([]);
      expect(記録.知らせ.at(-1).title).toBe("アイコンを押すと、原稿が入ります");
    });
  });

  describe("［Xで告知］（設計書11.3。作者の決定 2026-12-25）", () => {
    const 作品の記録 = { readerHistory: { works: [{ siteId: "kakuyomu", workId: 作品ID, title: "霧の港", titleAt: "2026-12-01T00:00:00.000Z", firstReadAt: "2026-12-01T00:00:00.000Z", lastReadAt: "2026-12-01T00:00:00.000Z" }] } };
    const 渡す = async (足す, url = 話の編集画面) => {
      const 場 = 作り物のChrome({ ページの返事: { "read-episode-title": { title: "第5話 雨の日" } }, ...足す });
      番号へ(場.受け口, { id: 7, active: true }, url);
      await 片付くまで();
      return 場;
    };

    it("カクヨムの話の番号のお知らせにボタンが付き、押したときだけ、文の入った X の投稿画面を1つ開く", async () => {
      const { 記録, 受け口 } = await 渡す({ 保存: 作品の記録 });
      const 知らせ = 記録.知らせ.at(-1);
      expect(知らせ.title).toBe("話の番号を読みました");
      expect(知らせ.buttons).toEqual([{ title: "Xで告知" }]);
      expect(知らせ.message).toContain("公開したあとなら");
      expect(記録.開いたタブ).toBeUndefined();
      受け口.button(知らせ.id, 0);
      await 片付くまで();
      expect(記録.開いたタブ).toHaveLength(1);
      const u = new URL(記録.開いたタブ[0].url);
      expect(u.host).toBe("x.com");
      expect(u.searchParams.get("text")).toBe(`霧の港\n第5話 雨の日\nhttps://kakuyomu.jp/works/${作品ID}`);
    });

    it("アイコンの下の小窓にも［Xで告知］を出し、小窓のボタンでも同じ X の投稿画面を開く（D0397）", async () => {
      const { 記録, 受け口 } = await 渡す({ 保存: 作品の記録, 吹き出し: true });
      expect(記録.知らせ.at(-1).buttons).toEqual([{ title: "Xで告知" }]);
      const 小窓 = 記録.吹き出し.at(-1);
      const 文 = `霧の港\n第5話 雨の日\nhttps://kakuyomu.jp/works/${作品ID}`;
      expect(小窓).toMatchObject({ mode: "xpost", post: 文 });
      expect(記録.開いたタブ).toBeUndefined();
      const から = (url) => ({ id: "self", url });
      // 説明のページやサイトのページからの頼みでは開かない
      受け口.message({ type: "bubble-xpost", text: 文 }, から("chrome-extension://self/options.html"));
      受け口.message({ type: "bubble-xpost", text: 文 }, { id: "self", tab: { id: 7 }, url: 話の編集画面 });
      受け口.message({ type: "bubble-xpost", text: "" }, から("chrome-extension://self/bubble.html?mode=xpost"));
      expect(記録.開いたタブ).toBeUndefined();
      受け口.message({ type: "bubble-xpost", text: 文 }, から("chrome-extension://self/bubble.html?mode=xpost"));
      expect(記録.開いたタブ).toHaveLength(1);
      expect(new URL(記録.開いたタブ[0].url).searchParams.get("text")).toBe(文);
    });

    it("作品名の記録が無い・読めないときも番号は渡し、作品名の行だけを省く", async () => {
      const { 記録, 受け口 } = await 渡す({});
      受け口.button(記録.知らせ.at(-1).id, 0);
      expect(new URL(記録.開いたタブ[0].url).searchParams.get("text")).toBe(`第5話 雨の日\nhttps://kakuyomu.jp/works/${作品ID}`);
    });

    it("なろうの画面と、題も作品名も分からないときは、ボタンを出さない", async () => {
      const なろう = await 渡す({}, "https://syosetu.com/usernoveldatamanage/top/ncode/1234567/noveldataid/890/");
      expect(なろう.記録.知らせ.every((n) => n.buttons === undefined)).toBe(true);
      const 題なし = await 渡す({ ページの返事: {} });
      expect(題なし.記録.知らせ.at(-1).title).toBe("話の番号を読みました");
      expect(題なし.記録.知らせ.at(-1).buttons).toBeUndefined();
    });
  });

  describe("原稿を入れて保存したあとの編集画面で、告知へ進める（T0129）", () => {
    const 新しい話 = `https://kakuyomu.jp/my/works/${作品ID}/episodes/new`;
    const 番号なしの原稿 = JSON.stringify({ "novelai-post": 1, site: "kakuyomu", title: "第5話", body: "本文です" });
    /** 新しい話の画面に貼り、入ったと返すところまで */
    const 貼る = async (画面の題, 文 = 番号なしの原稿) => {
      const 場 = 作り物のChrome({ クリップボード: 文, ページの返事: { fill: { accepted: true }, "read-episode-title": { title: 画面の題 } } });
      場.受け口.clicked({ id: 7, url: 新しい話 });
      await 片付くまで();
      場.受け口.message({ type: "fill-result", result: { ok: true, message: "" }, workIdChecked: false }, { id: "self", tab: { id: 7, active: true }, url: 新しい話 });
      await 片付くまで();
      return 場;
    };

    it("作品の番号の無い原稿でも、貼ったことのある原稿として扱う（押すたびに貼り直しにならない）", async () => {
      const { 記録, 受け口 } = await 貼る("第5話");
      受け口.clicked({ id: 7, url: 話の編集画面 });
      await 片付くまで();
      expect(記録.ページへ.filter((r) => r.type === "fill").map((r) => r.pastedBefore)).toEqual([undefined, true]);
    });

    it("写真やほかの文字をコピーしたあとでも、［Xで告知］を出す。クリップボードは替えず、番号も渡さない", async () => {
      const { 記録, 受け口 } = await 貼る("第5話");
      記録.次のクリップボード = "ほかの文字";
      受け口.clicked({ id: 7, url: 話の編集画面, active: true });
      await 片付くまで();
      const 知らせ = 記録.知らせ.at(-1);
      expect(知らせ.title).toBe("この話には、もう原稿を入れてあります");
      expect(知らせ.buttons).toEqual([{ title: "Xで告知" }]);
      expect(知らせ.message).toContain("クリップボードの中身はそのまま");
      expect(記録.置いた).toBeUndefined();
      expect(記録.向けたURL || []).toEqual([]);
      受け口.button(知らせ.id, 0);
      expect(new URL(記録.開いたタブ[0].url).searchParams.get("text")).toBe(`第5話\nhttps://kakuyomu.jp/works/${作品ID}`);
    });

    it("貼った話と分からない画面（題が違う）では、今までどおり「原稿がありません」", async () => {
      const { 記録, 受け口 } = await 貼る("別の話");
      記録.次のクリップボード = "ほかの文字";
      受け口.clicked({ id: 7, url: 話の編集画面, active: true });
      await 片付くまで();
      expect(記録.知らせ.at(-1).message).toContain("原稿がありません");
      expect(記録.知らせ.at(-1).buttons).toBeUndefined();
    });
  });

  it("貼り込めたあとにもう一度押すと、同じ原稿なので話の番号を渡す（札つき）。受け手の /import-posted を呼ぶ", async () => {
    const { 記録, 受け口 } = 作り物のChrome({
      クリップボード: 原稿({ postRef: "r1" }),
      ページの返事: { fill: { accepted: true }, "read-episode-title": { title: "第5話 雨の日" } },
    });
    受け口.clicked({ id: 7, url: 話の編集画面 });
    await 片付くまで();
    受け口.message(
      { type: "fill-result", result: { ok: true, message: "本文欄を入れました。" }, workIdChecked: true },
      { id: "self", tab: { id: 7, active: true }, url: 話の編集画面 }
    );
    await 片付くまで();
    受け口.clicked({ id: 7, url: 話の編集画面 });
    await 片付くまで();
    // 1.5.0：貼ったことのある原稿でも、画面の本文が違えば貼り直せるように、先にページへ頼む
    expect(記録.ページへ.map((r) => [r.type, r.pastedBefore])).toEqual([["fill", undefined], ["fill", true]]);
    expect(記録.置いた).toBeUndefined();
    const 知らせの数 = 記録.知らせ.length;
    番号へ(受け口, { id: 7, active: true }, 話の編集画面);
    await 片付くまで();
    expect(記録.ページへ.map((r) => r.type)).toEqual(["fill", "fill", "read-episode-title"]);
    expect(記録.知らせ).toHaveLength(知らせの数 + 1);
    const 封筒 = JSON.parse(記録.置いた);
    expect(封筒).toMatchObject({ "novelai-posted": 1, site: "kakuyomu", workId: 作品ID, episodeId: "16816927859000000123", postRef: "r1" });
    expect(封筒.readAt).toMatch(/\+09:00$/);
    // 0.20.0（作者の答え 2026-11-05「題も添える」）：話の編集画面の題の欄の字
    expect(封筒.title).toBe("第5話 雨の日");
    expect(new URL(記録.向けたURL.at(-1).url || 記録.向けたURL.at(-1)).pathname).toBe("/import-posted");
    expect(記録.知らせ.at(-1).title).toBe("話の番号を読みました");
  });

  it("2つのタブで続けて貼り、先のタブだけ入れて後のタブで断ると、断った作品の控えは残らない（控えはタブごと）", async () => {
    const 作品B = "1177354054934579999";
    const 作品Bの編集画面 = `https://kakuyomu.jp/my/works/${作品B}/episodes/16816927859000000456`;
    const { 記録, 受け口 } = 作り物のChrome({ クリップボード: 原稿({ postRef: "rA" }), ページの返事: { fill: { accepted: true } } });
    受け口.clicked({ id: 7, url: 話の編集画面 });
    await 片付くまで();
    // タブ7の確認の窓が出ているあいだに、作品Bの原稿をコピーして、タブ8で押す
    記録.次のクリップボード = 原稿({ workId: 作品B, postRef: "rB" });
    受け口.clicked({ id: 8, url: 作品Bの編集画面 });
    await 片付くまで();
    受け口.message(
      { type: "fill-result", result: { ok: true, message: "本文欄を入れました。" }, workIdChecked: true },
      { id: "self", tab: { id: 7, active: true }, url: 話の編集画面 }
    );
    await 片付くまで();
    受け口.message(
      { type: "fill-result", result: { ok: false, message: "何もしませんでした。" }, workIdChecked: true },
      { id: "self", tab: { id: 8, active: true }, url: 作品Bの編集画面 }
    );
    await 片付くまで();
    // 作品Bの編集画面でもう一度押すと、貼っていないのだから、また貼り込みになる（番号を渡さない）
    受け口.clicked({ id: 8, url: 作品Bの編集画面 });
    await 片付くまで();
    expect(記録.ページへ.map((r) => r.type)).toEqual(["fill", "fill", "fill"]);
    expect(記録.置いた).toBeUndefined();
    // 作品Aの控えは残っている（同じ原稿でもう一度押すと番号を渡す）
    記録.次のクリップボード = 原稿({ postRef: "rA" });
    受け口.clicked({ id: 7, url: 話の編集画面 });
    await 片付くまで();
    番号へ(受け口, { id: 7, active: true }, 話の編集画面);
    await 片付くまで();
    expect(JSON.parse(記録.置いた)).toMatchObject({ "novelai-posted": 1, workId: 作品ID, postRef: "rA" });
  });

  it("確認で断られた貼り込みの控えは残さない（次に押すと、同じ原稿でもまた貼り込みになる）", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ クリップボード: 原稿({ postRef: "r1" }), ページの返事: { fill: { accepted: true } } });
    受け口.clicked({ id: 7, url: 話の編集画面 });
    await 片付くまで();
    受け口.message(
      { type: "fill-result", result: { ok: false, message: "何もしませんでした。" }, workIdChecked: true },
      { id: "self", tab: { id: 7, active: true }, url: 話の編集画面 }
    );
    await 片付くまで();
    受け口.clicked({ id: 7, url: 話の編集画面 });
    await 片付くまで();
    expect(記録.ページへ.map((r) => r.type)).toEqual(["fill", "fill"]);
    expect(記録.置いた).toBeUndefined();
  });

  it("原稿でない文がコピーされていれば、話の編集画面でも上書きせず「原稿がありません」と知らせる（作者の答え 2026-11-28）", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ クリップボード: "ふつうの文" });
    受け口.clicked({ id: 7, url: 話の編集画面 });
    await 片付くまで();
    expect(記録.ページへ).toEqual([]);
    expect(記録.置いた).toBeUndefined();
    expect(記録.向けたURL).toEqual([]);
    expect(記録.知らせ.at(-1).title).toBe("入れられませんでした");
    expect(記録.知らせ.at(-1).message).toContain("原稿がありません");
    expect(記録.知らせ.at(-1).message).toContain("そのまま");
  });

  it("別のサイトの原稿がコピーされていても、上書きせずに止める", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ クリップボード: 原稿({ site: "alphapolis", workId: "123456789" }) });
    受け口.clicked({ id: 7, url: 話の編集画面 });
    await 片付くまで();
    expect(記録.ページへ).toEqual([]);
    expect(記録.置いた).toBeUndefined();
    expect(記録.知らせ.at(-1).title).toBe("入れられませんでした");
  });

  it("この話の番号をすでに渡していれば（クリップボードに残っていれば）、もう一度押すと、もう一度渡す（VS Code が前に出なかったとき）", async () => {
    const 渡した = JSON.stringify({
      "novelai-posted": 1,
      site: "kakuyomu",
      workId: 作品ID,
      episodeId: "16816927859000000123",
      readAt: "2026-11-28T10:00:00+09:00",
    });
    const { 記録, 受け口 } = 作り物のChrome({ クリップボード: 渡した });
    受け口.clicked({ id: 7, url: 話の編集画面 });
    await 片付くまで();
    expect(JSON.parse(記録.置いた)).toMatchObject({ "novelai-posted": 1, episodeId: "16816927859000000123" });
    expect(記録.知らせ.at(-1).title).toBe("話の番号を読みました");
  });

  it("ほかの話の番号がクリップボードにあれば、この話の番号で上書きしない", async () => {
    const 渡した = JSON.stringify({
      "novelai-posted": 1,
      site: "kakuyomu",
      workId: 作品ID,
      episodeId: "16816927859000000999",
      readAt: "2026-11-28T10:00:00+09:00",
    });
    const { 記録, 受け口 } = 作り物のChrome({ クリップボード: 渡した });
    受け口.clicked({ id: 7, url: 話の編集画面 });
    await 片付くまで();
    expect(記録.置いた).toBeUndefined();
    expect(記録.知らせ.at(-1).message).toContain("原稿がありません");
  });

  it("別の作品の原稿なら、番号を渡さずに取り違えを言う", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ クリップボード: 原稿({ workId: "999" }) });
    受け口.clicked({ id: 7, url: 話の編集画面 });
    await 片付くまで();
    expect(記録.ページへ).toEqual([]);
    expect(記録.置いた).toBeUndefined();
    expect(記録.知らせ.at(-1).title).toBe("入れられませんでした");
    expect(記録.知らせ.at(-1).message).toContain("999");
  });

  it("なろうの作品の管理画面：URL の小説番号だけを渡す。ページへは何も頼まない。「渡す」を切っていれば受け手を呼ばない", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ 渡す: false });
    受け口.clicked({ id: 7, url: "https://syosetu.com/usernovelmanage/top/ncode/1234567/" });
    await 片付くまで();
    expect(記録.ページへ).toEqual([]);
    expect(JSON.parse(記録.置いた)).toMatchObject({ "novelai-posted": 1, site: "narou", novelNo: "1234567" });
    expect(JSON.parse(記録.置いた)).not.toHaveProperty("workId");
    expect(記録.向けたURL).toEqual([]);
    expect(記録.知らせ.at(-1).message).toContain("クリップボードにコピーしました");
  });
});

describe("押したときの診断の記録（0.21.0）", () => {
  const 説明のページ = { id: "self", tab: { id: 11, active: true }, url: "chrome-extension://self/options.html" };
  const 頼む = (受け口, 依頼, 送り手 = 説明のページ) =>
    new Promise((resolve) => {
      const 待つ = 受け口.message(依頼, 送り手, resolve);
      if (待つ !== true) resolve("返事なし");
    });

  it("開いただけでは残さない。押したときだけ、アドレスの形と押して何をしたかを残す（数字は伏せる）", async () => {
    const { 受け口, 診断 } = 作り物のChrome({ ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) } });
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    expect(診断()).toBeUndefined();

    受け口.clicked({ id: 3, url: 作品管理 });
    await 片付くまで(30);
    expect(診断().entries).toHaveLength(1);
    expect(診断().entries[0]).toMatchObject({ shape: "/my/works/#", posted: false });
    expect(JSON.stringify(診断())).not.toContain(作品ID);
  });

  it("なろうの作品の管理画面で押すと、話の番号を読む画面として残る", async () => {
    const { 受け口, 診断 } = 作り物のChrome();
    受け口.clicked({ id: 7, url: "https://syosetu.com/usernovelmanage/top/ncode/1234567/" });
    await 片付くまで(30);
    expect(診断().entries.at(-1)).toMatchObject({ shape: "/usernovelmanage/top/ncode/#/", did: "posted", posted: true });
  });

  it("説明のページへ字で返し、［診断の記録を消す］で消える。溜まりと集計の記録には触らない", async () => {
    const { 受け口, 診断, 状態, 集計の記録 } = 作り物のChrome({ ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) } });
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    受け口.clicked({ id: 7, url: "https://syosetu.com/usernovelmanage/top/ncode/1234567/" });
    await 片付くまで(30);
    const 返事 = await 頼む(受け口, { type: "options-press-log" });
    expect(返事.ok).toBe(true);
    expect(返事.count).toBe(1);
    expect(返事.text).toContain("/usernovelmanage/top/ncode/#/（話の番号を読む画面）　→ 話の番号を渡す");
    const 溜まり = 状態().items.length;
    await 頼む(受け口, { type: "options-clear-press-log" });
    expect(診断()).toBeUndefined();
    expect(状態().items).toHaveLength(溜まり);
    expect(集計の記録().works).toHaveLength(1);
  });

  it("止めたときは、結果と失敗の種類の札を残す。知らせの文やクリップボードの字は残さない（1.1.0）", async () => {
    const { 受け口, 診断 } = 作り物のChrome({ クリップボード: "ただの本文。pixiv" });
    受け口.clicked({ id: 7, url: 話の作成画面 });
    await 片付くまで(30);
    const 行 = 診断().entries.at(-1);
    expect(行).toMatchObject({ did: "fill", result: "stopped", reason: "envelope-not-json" });
    expect(JSON.stringify(診断())).not.toContain("pixiv");
    expect(JSON.stringify(診断())).not.toContain("ありません");
  });

  it("別の作品の原稿で止めたら、照合の札を残す", async () => {
    const 封 = JSON.stringify({ "novelai-post": 1, site: "kakuyomu", workId: "999", title: "題", body: "本文" });
    const { 受け口, 診断 } = 作り物のChrome({ クリップボード: 封 });
    受け口.clicked({ id: 7, url: 話の作成画面 });
    await 片付くまで(30);
    expect(診断().entries.at(-1)).toMatchObject({ did: "fill", result: "stopped", reason: "match-work-mismatch" });
  });

  it("ページへ渡した貼り込みは「結果待ち」で残し、ページ側の結果が届いたら同じ1件を直す", async () => {
    const 封 = JSON.stringify({ "novelai-post": 1, site: "kakuyomu", workId: 作品ID, title: "題", body: "本文" });
    const { 記録, 受け口, 診断 } = 作り物のChrome({ クリップボード: 封, ページの返事: { fill: { accepted: true } } });
    受け口.clicked({ id: 7, url: 話の作成画面 });
    await 片付くまで(30);
    const 待ち = 診断().entries.at(-1);
    expect(待ち).toMatchObject({ did: "fill", result: "waiting" });
    expect(待ち.id).toMatch(/^[a-z0-9]{8}$/);
    // 鍵はページへ持ち回らせる（裏方が止められても、結果の知らせで同じ1件に戻れる）
    expect(記録.ページへ[0].pressId).toBe(待ち.id);
    受け口.message(
      { type: "fill-result", result: { ok: false, reason: "fields-not-found", message: "欄が見つかりません" }, workIdChecked: true, pressId: 待ち.id },
      { id: "self", tab: { id: 7, active: true }, url: 話の作成画面 }
    );
    await 片付くまで(30);
    expect(診断().entries.at(-1)).toMatchObject({ result: "stopped", reason: "fields-not-found" });
    expect("id" in 診断().entries.at(-1)).toBe(false);
  });

  it("貼り込めたら「済み」に直す。ページが札の無い失敗を返しても、文は残さず「そのほか」にする", async () => {
    const 封 = JSON.stringify({ "novelai-post": 1, site: "kakuyomu", workId: 作品ID, title: "題", body: "本文" });
    const { 受け口, 診断 } = 作り物のChrome({ クリップボード: 封, ページの返事: { fill: { accepted: true } } });
    受け口.clicked({ id: 7, url: 話の作成画面 });
    await 片付くまで(30);
    const id = 診断().entries.at(-1).id;
    受け口.message(
      { type: "fill-result", result: { ok: false, reason: "本文の字", message: "思わぬ文" }, pressId: id },
      { id: "self", tab: { id: 7, active: true }, url: 話の作成画面 }
    );
    await 片付くまで(30);
    expect(診断().entries.at(-1)).toMatchObject({ result: "stopped", reason: "other" });
    expect(JSON.stringify(診断())).not.toContain("本文の字");
  });

  it("障害報告用の記録：説明のページから頼まれたときだけ組み立て、作品の番号・Nコードは入れず数だけを書く（1.1.0）", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) } });
    開いた(受け口, 3, 作品管理);
    await 片付くまで();
    受け口.clicked({ id: 7, url: "https://syosetu.com/usernovelmanage/top/ncode/1234567/" });
    await 片付くまで(30);
    const 置く前 = 記録.置いた;
    const 返事 = await 頼む(受け口, { type: "options-issue-report" });
    expect(返事.detail).toBeUndefined();
    expect(返事.ok).toBe(true);
    const r = 返事.report;
    expect(r.fileName).toMatch(/^NAI-\d{8}-[a-z0-9]{4}\.md$/);
    expect(r.document).toContain("製品: 投稿ヘルパー");
    expect(r.document).toContain("登録した作品: カクヨム 1");
    expect(r.document).toContain("受け渡し待ち: 1件");
    expect(r.document).toContain("入れ方: 手動で読み込み");
    expect(r.document).toContain("/usernovelmanage/top/ncode/#/");
    for (const 目印 of [作品ID, "1234567", "n1234ab"]) {
      expect(r.document, 目印).not.toContain(目印);
    }
    // 組み立てただけでは、クリップボードに触らない
    expect(記録.置いた).toBe(置く前);
  });

  it("障害報告用の記録のファイル名・要約は、説明のページから頼まれたときだけクリップボードへ置く。投稿サイトのページからは受けない", async () => {
    const { 記録, 受け口 } = 作り物のChrome();
    const 返事 = await 頼む(受け口, { type: "options-copy-text", text: "NAI-20261128-ab12.md" });
    expect(返事.ok).toBe(true);
    expect(記録.置いた).toBe("NAI-20261128-ab12.md");
    記録.置いた = undefined;
    const よそ = await 頼む(受け口, { type: "options-copy-text", text: "x" }, { id: "self", tab: { id: 3 }, url: 作品管理 });
    expect(よそ).toBe("返事なし");
    expect(記録.置いた).toBeUndefined();
    expect((await 頼む(受け口, { type: "options-copy-text", text: "" })).ok).toBe(false);
  });

  it("障害報告用の記録のコピーは、ほかの押しの途中なら受けず、受け渡しのページを重ねない（二度押し・アイコンの押しと重なったとき）", async () => {
    const { 記録, 受け口 } = 作り物のChrome();
    const 一つ目 = 頼む(受け口, { type: "options-copy-text", text: "NAI-20261128-ab12.md" });
    const 二つ目 = 頼む(受け口, { type: "options-copy-text", text: "要約" });
    const [一, 二] = await Promise.all([一つ目, 二つ目]);
    expect(一.ok).toBe(true);
    expect(二.ok).toBe(false);
    expect(二.busy).toBe(true);
    expect(記録.置いた).toBe("NAI-20261128-ab12.md");
  });

  it("確認の窓が開いているタブでもう一度押しても、ページへ頼まず「窓で答えてから」と言う。結果が届くか、ページを読み直したら、また頼む（1.1.3）", async () => {
    const 封 = JSON.stringify({ "novelai-post": 1, site: "kakuyomu", workId: 作品ID, title: "題", body: "本文" });
    const { 記録, 受け口, 診断 } = 作り物のChrome({ クリップボード: 封, ページの返事: { fill: { accepted: true } } });
    const 貼る頼み = () => 記録.ページへ.filter((r) => r.type === "fill").length;
    受け口.clicked({ id: 7, url: 話の作成画面 });
    await 片付くまで(30);
    const id = 診断().entries.at(-1).id;
    expect(貼る頼み()).toBe(1);
    受け口.clicked({ id: 7, url: 話の作成画面 });
    await 片付くまで(30);
    expect(貼る頼み()).toBe(1);
    expect(診断().entries.at(-1)).toMatchObject({ did: "fill", result: "stopped", reason: "fill-waiting" });
    expect(記録.知らせ.at(-1).message).toContain("確認の画面");
    // 別のタブなら、いつもどおり頼む
    受け口.clicked({ id: 8, url: 話の作成画面 });
    await 片付くまで(30);
    expect(貼る頼み()).toBe(2);
    // 結果が届いたら、同じタブでまた頼める
    受け口.message(
      { type: "fill-result", result: { ok: true, message: "本文欄を入れました。" }, workIdChecked: true, pressId: id },
      { id: "self", tab: { id: 7, active: true }, url: 話の作成画面 }
    );
    await 片付くまで(30);
    受け口.clicked({ id: 7, url: 話の作成画面 });
    await 片付くまで(30);
    expect(貼る頼み()).toBe(3);
    // 結果が届く前にページを読み直したら（窓ごと消える）、また頼める
    受け口.updated(7, { status: "loading" }, { id: 7 });
    受け口.clicked({ id: 7, url: 話の作成画面 });
    await 片付くまで(30);
    expect(貼る頼み()).toBe(4);
  });

  it("1回目の途中で2回目を押しても、1回目の記録は書き換わらない（2回目は「前の処理の途中」で別に残す）", async () => {
    const 封 = JSON.stringify({ "novelai-post": 1, site: "kakuyomu", workId: 作品ID, title: "題", body: "本文" });
    const { 受け口, 診断 } = 作り物のChrome({ クリップボード: 封, ページの返事: { fill: { accepted: true } } });
    受け口.clicked({ id: 7, url: 話の作成画面 });
    受け口.clicked({ id: 7, url: 話の作成画面 });
    await 片付くまで(30);
    const 行 = 診断().entries;
    expect(行.find((e) => e.reason === "busy")).toBeTruthy();
    const 一回目 = 行.find((e) => e.did === "fill");
    expect(一回目).toMatchObject({ result: "waiting" });
  });

  it("押しの外から届いた失敗の知らせ（別のタブの貼り込みの結果）は、進んでいる押しの記録に混ざらない", async () => {
    const 封 = JSON.stringify({ "novelai-post": 1, site: "kakuyomu", workId: 作品ID, title: "題", body: "本文" });
    const { 受け口, 診断 } = 作り物のChrome({ クリップボード: 封, ページの返事: { fill: { accepted: true } } });
    受け口.clicked({ id: 7, url: 話の作成画面 });
    受け口.message(
      { type: "fill-result", result: { ok: false, reason: "canceled", message: "取りやめ" }, pressId: "zzzz9999" },
      { id: "self", tab: { id: 9, active: true }, url: 話の作成画面 }
    );
    await 片付くまで(30);
    expect(診断().entries.at(-1)).toMatchObject({ did: "fill", result: "waiting" });
  });

  it("うまくいった押しは「済み」で残す", async () => {
    const { 受け口, 診断 } = 作り物のChrome();
    受け口.clicked({ id: 7, url: "https://syosetu.com/usernovelmanage/top/ncode/1234567/" });
    await 片付くまで(30);
    expect(診断().entries.at(-1)).toMatchObject({ did: "posted", result: "done" });
  });
});

describe("note は押したときだけ係を入れてから貼り込む（1.2.0。作者の答え 2026-12-06「押したときだけ入る形」）", () => {
  const note = "https://editor.note.com/notes/n1fc4142b07db/edit/";
  const 封 = JSON.stringify({ "novelai-post": 1, site: "note", title: "題", body: "本文" });

  it("押したタブにだけ、貼り込みの係を入れてから頼む", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ クリップボード: 封, ページの返事: { fill: { accepted: true } } });
    受け口.clicked({ id: 7, url: note });
    await 片付くまで();
    expect(記録.入れた).toHaveLength(1);
    expect(記録.入れた[0].target).toEqual({ tabId: 7 });
    expect(記録.入れた[0].files).toEqual([
      "common/messages.js",
      "common/guard.js",
      "common/match.js",
      "common/publishAt.js",
      "common/richText.js",
      "content/sites.js",
      "content/fill.js",
    ]);
    expect(記録.ページへ.map((r) => r.type)).toEqual(["fill"]);
  });

  it("入れられなければ頼まず、開き直しを言う", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ クリップボード: 封, ページの返事: { fill: { accepted: true } }, 入れられるか: false });
    受け口.clicked({ id: 7, url: note });
    await 片付くまで();
    expect(記録.ページへ).toHaveLength(0);
    expect(記録.知らせ.at(-1).message).toContain("再読み込み");
  });

  it("カクヨムでは係を入れない（manifest で入っている）", async () => {
    const 封k = JSON.stringify({ "novelai-post": 1, site: "kakuyomu", workId: 作品ID, title: "題", body: "本文" });
    const { 記録, 受け口 } = 作り物のChrome({ クリップボード: 封k, ページの返事: { fill: { accepted: true } } });
    受け口.clicked({ id: 7, url: 話の作成画面 });
    await 片付くまで();
    expect(記録.入れた).toEqual([]);
    expect(記録.ページへ.map((r) => r.type)).toEqual(["fill"]);
  });
});

describe("小説家になろうの貼り込みと、話の番号を渡す動きの見分け（1.5.0）", () => {
  const 小説番号 = "1234567";
  const 話の編集画面 = `https://syosetu.com/usernoveldatamanage/updateinput/ncode/${小説番号}/noveldataid/8765432/`;
  const 新しい話 = `https://syosetu.com/draftepisode/input/ncode/${小説番号}/`;
  const 下書き = "https://syosetu.com/draftepisode/updateinput/draftepisodeid/7654321/";
  const 原稿 = (足す) => JSON.stringify({ "novelai-post": 2, site: "narou", title: "第1話", body: "本文", ...足す });
  const 起こす = (クリップボード) => 作り物のChrome({ クリップボード, ページの返事: { fill: { accepted: true } } });
  const 押す = async (受け口, url) => {
    受け口.clicked({ id: 7, url });
    await 片付くまで();
  };
  const 入れ終える = async (受け口, url, result = { ok: true, message: "" }) => {
    受け口.message({ type: "fill-result", result, workIdChecked: false }, { id: "self", tab: { id: 7, active: true }, url });
    await 片付くまで();
  };
  const 渡した番号 = { "novelai-posted": 1, site: "narou", novelNo: 小説番号, episodeId: "8765432" };

  it("新しい話の画面：押したタブにだけ係を入れてから頼む", async () => {
    const { 記録, 受け口 } = 起こす(原稿({ workId: 小説番号 }));
    await 押す(受け口, 新しい話);
    expect(記録.入れた.map((o) => o.target)).toEqual([{ tabId: 7 }]);
    expect(記録.ページへ).toHaveLength(1);
    expect(記録.ページへ[0]).toMatchObject({ type: "fill", pageKind: "post", workIdChecked: true });
  });

  it("話の編集画面で、まだ貼っていない原稿があれば貼り込み、番号は渡さない", async () => {
    const { 記録, 受け口 } = 起こす(原稿({ workId: 小説番号 }));
    await 押す(受け口, 話の編集画面);
    expect(記録.ページへ.map((r) => [r.type, r.pageKind])).toEqual([["fill", "edit"]]);
    expect(記録.置いた).toBeUndefined();
  });

  for (const [どこ, 貼った画面] of [["話の編集画面", 話の編集画面], ["新しい話の画面", 新しい話], ["下書きの画面", 下書き]]) {
    for (const [名, 足す] of [["小説番号つき", { workId: 小説番号 }], ["番号なし", {}], ["札つき・Nコード", { workId: "n1234ab", postRef: "r1" }]]) {
      it(`${どこ}に貼ったあと、話の編集画面で押すと番号を渡す（${名}の原稿）`, async () => {
        const { 記録, 受け口 } = 起こす(原稿(足す));
        await 押す(受け口, 貼った画面);
        await 入れ終える(受け口, 貼った画面);
        await 押す(受け口, 話の編集画面);
        expect(記録.ページへ.map((r) => [r.type, r.pastedBefore])).toEqual([["fill", undefined], ["fill", true]]);
        番号へ(受け口, { id: 7, active: true }, 話の編集画面);
        await 片付くまで();
        // 番号を渡すときに、題は頼まない（なろうの画面は読まない）
        expect(記録.ページへ).toHaveLength(2);
        const 渡した = JSON.parse(記録.置いた);
        expect(渡した).toMatchObject(渡した番号);
        // 受け手との約束：なろうでは題も札も付けない
        expect("title" in 渡した || "postRef" in 渡した || "workId" in 渡した).toBe(false);
      });
    }
  }

  it("貼ったのと別の原稿をコピーしていれば、また貼り込む", async () => {
    const { 記録, 受け口 } = 起こす(原稿({ workId: 小説番号 }));
    await 押す(受け口, 話の編集画面);
    await 入れ終える(受け口, 話の編集画面);
    記録.次のクリップボード = 原稿({ workId: 小説番号, title: "第2話" });
    await 押す(受け口, 話の編集画面);
    expect(記録.ページへ.map((r) => r.type)).toEqual(["fill", "fill"]);
    expect(記録.置いた).toBeUndefined();
  });

  it("手で貼って投稿したあと（コピーしてあるのは普通の文）は、0.20.0 と同じに番号を渡す。ページへは何も頼まない", async () => {
    for (const 中身 of ["手で貼った本文", "", '{"ほかの":"データ"}']) {
      const { 記録, 受け口 } = 起こす(中身);
      await 押す(受け口, 話の編集画面);
      expect(JSON.parse(記録.置いた), 中身).toMatchObject(渡した番号);
      expect(記録.ページへ).toEqual([]);
      expect(記録.入れた).toEqual([]);
    }
  });

  it("別のサイト・別の作品の原稿なら、上書きせずに取り違えを言う", async () => {
    for (const 足す of [{ site: "kakuyomu" }, { workId: "999" }]) {
      const { 記録, 受け口 } = 起こす(原稿(足す));
      await 押す(受け口, 話の編集画面);
      expect(記録.置いた).toBeUndefined();
      expect(記録.ページへ).toEqual([]);
      expect(記録.知らせ.at(-1).title).toBe("入れられませんでした");
    }
  });

  it("1秒後に欄が戻っていたら「貼った」控えを消し、次に押すとまた貼り込む", async () => {
    for (const 足す of [{ workId: 小説番号 }, {}]) {
      const { 記録, 受け口 } = 起こす(原稿(足す));
      await 押す(受け口, 話の編集画面);
      await 入れ終える(受け口, 話の編集画面);
      await 入れ終える(受け口, 話の編集画面, { ok: false, late: true, reason: "not-kept", message: "" });
      await 押す(受け口, 話の編集画面);
      expect(記録.ページへ.map((r) => r.type)).toEqual(["fill", "fill"]);
    }
  });

  it("作品の管理画面は、原稿をコピーしていても番号を渡すだけ", async () => {
    const { 記録, 受け口 } = 起こす(原稿({ workId: 小説番号 }));
    await 押す(受け口, `https://syosetu.com/usernovelmanage/top/ncode/${小説番号}/`);
    expect(JSON.parse(記録.置いた)).toMatchObject({ "novelai-posted": 1, novelNo: 小説番号 });
    expect(記録.ページへ).toEqual([]);
  });
});

describe("公開日時の画面で押したとき（2回目。1.5.0）", () => {
  const カクヨムの日時 = `https://kakuyomu.jp/my/works/${作品ID}/episodes/16816927859000000123/publish`;
  const 話の編集画面 = `https://kakuyomu.jp/my/works/${作品ID}/episodes/16816927859000000123`;
  const アルファの日時 = "https://www.alphapolis.co.jp/mypage/content/schedule/123456789";
  const 原稿 = (足す) =>
    JSON.stringify({ "novelai-post": 2, site: "kakuyomu", workId: 作品ID, title: "第5話", body: "本文", publishAt: "2026-12-28T18:00+09:00", ...足す });
  const 起こす = (クリップボード) => 作り物のChrome({ クリップボード, ページの返事: { fill: { accepted: true } } });
  const 押す = async (受け口, url) => {
    受け口.clicked({ id: 7, url });
    await 片付くまで();
  };
  const 結果が届く = async (受け口, url, result) => {
    受け口.message({ type: "fill-result", result, workIdChecked: true }, { id: "self", tab: { id: 7, active: true }, url });
    await 片付くまで();
  };

  it("カクヨムは manifest で入っているので、係を入れずに頼む", async () => {
    const { 記録, 受け口 } = 起こす(原稿());
    await 押す(受け口, カクヨムの日時);
    expect(記録.入れた).toEqual([]);
    expect(記録.ページへ).toHaveLength(1);
    expect(記録.ページへ[0]).toMatchObject({ type: "fill", pageKind: "schedule", workIdChecked: true });
    expect(記録.ページへ[0].envelope.publishAt).toBe("2026-12-28T18:00+09:00");
  });

  it("アルファポリスの予約の画面には、押したタブにだけ係を入れる。話の作成画面には入れない（manifest で入っている）", async () => {
    const { 記録, 受け口 } = 起こす(原稿({ site: "alphapolis", workId: "123456789" }));
    await 押す(受け口, アルファの日時);
    expect(記録.入れた.map((o) => o.target)).toEqual([{ tabId: 7 }]);
    expect(記録.入れた[0].files).toContain("common/publishAt.js");
    await 結果が届く(受け口, アルファの日時, { ok: true, schedule: true, message: "" });
    await 押す(受け口, "https://www.alphapolis.co.jp/mypage/novel/save_episode/123456789");
    expect(記録.入れた).toHaveLength(1);
    expect(記録.ページへ.map((r) => r.pageKind)).toEqual(["schedule", "post"]);
  });

  it("日時を入れても「貼った」控えにしない（本文はまだ貼っていないので、話の編集画面では貼り込む）", async () => {
    const { 記録, 受け口, 貼った控え } = 起こす(原稿());
    await 押す(受け口, カクヨムの日時);
    await 結果が届く(受け口, カクヨムの日時, { ok: true, schedule: true, message: "" });
    expect(貼った控え()).toEqual({});
    await 押す(受け口, 話の編集画面);
    expect(記録.ページへ.map((r) => r.pageKind)).toEqual(["schedule", "edit"]);
  });

  it("本文を貼った控えは、日時の結果（失敗・1秒後の戻り）では消えない", async () => {
    const { 記録, 受け口 } = 起こす(原稿());
    await 押す(受け口, 話の編集画面);
    await 結果が届く(受け口, 話の編集画面, { ok: true, message: "" });
    await 押す(受け口, カクヨムの日時);
    await 結果が届く(受け口, カクヨムの日時, { ok: false, schedule: true, reason: "schedule-not-chosen", message: "選んでから" });
    await 結果が届く(受け口, カクヨムの日時, { ok: false, late: true, schedule: true, reason: "not-kept", message: "戻った" });
    await 押す(受け口, 話の編集画面);
    expect(記録.ページへ.at(-1).pastedBefore).toBe(true);
    番号へ(受け口, { id: 7, active: true }, 話の編集画面);
    await 片付くまで();
    expect(JSON.parse(記録.置いた)).toMatchObject({ "novelai-posted": 1, episodeId: "16816927859000000123" });
  });

  it("日時の画面で原稿がコピーされていなければ、そう言って止める", async () => {
    const { 記録, 受け口 } = 起こす("ほかの文");
    await 押す(受け口, カクヨムの日時);
    expect(記録.ページへ).toEqual([]);
    expect(記録.知らせ.at(-1).message).toContain("もう一度");
    expect(記録.置いた).toBeUndefined();
  });

  it("止めた理由の札が、押した記録に残る", async () => {
    const { 受け口, 診断, 記録 } = 起こす(原稿());
    await 押す(受け口, カクヨムの日時);
    受け口.message(
      { type: "fill-result", result: { ok: false, schedule: true, reason: "schedule-bad-time", message: "" }, workIdChecked: true, pressId: 記録.ページへ[0].pressId },
      { id: "self", tab: { id: 7, active: true }, url: カクヨムの日時 }
    );
    await 片付くまで();
    expect(診断().entries.at(-1)).toMatchObject({ did: "fill", shape: "/my/works/#/episodes/#/publish", result: "stopped", reason: "schedule-bad-time" });
  });
});

describe("note のバックアップ（1.4.0。作者の直の一言 2026-12-13「私が開いた画面で押したときだけ既存の記事とマガジンの一覧を読む」）", () => {
  const 一覧 = "https://note.com/notes";
  const 記事 = "https://note.com/project_hisa/n/n1f45b71f797f";
  const マガジン = "https://note.com/project_hisa/m/m1a2b3c4d5e6f";
  const 登録済み = { noteAccounts: { accounts: [{ name: "project_hisa", at: "2026-12-13T00:00:00.000Z" }] } };
  const 一覧の返事 = {
    ok: true,
    kind: "list",
    data: { account: "project_hisa", articles: [{ id: "n1f45b71f797f", title: "第一話", date: "2026年12月12日 17:17" }] },
  };
  const 記事の返事 = {
    ok: true,
    kind: "article",
    data: { account: "project_hisa", id: "n1f45b71f797f", title: "第一話", html: "<p>本文</p>", images: [] },
  };
  const 係の並び = ["common/richText.js", "common/noteBackup.js", "content/noteBackupRead.js"];

  it("自分の記事の一覧で押すと、係を入れて読み、封筒をクリップボードへ置き、アカウントを登録する（「渡す」を切っていれば VS Code は呼ばない）", async () => {
    const { 記録, 受け口, 診断 } = 作り物のChrome({ 渡す: false, ページの返事: { "read-note-backup": 一覧の返事 } });
    受け口.clicked({ id: 7, url: 一覧 });
    await 片付くまで();
    expect(記録.入れた).toHaveLength(1);
    expect(記録.入れた[0].target).toEqual({ tabId: 7 });
    expect(記録.入れた[0].files).toEqual(係の並び);
    expect(記録.ページへ.map((r) => r.type)).toEqual(["read-note-backup"]);
    const 封 = JSON.parse(記録.置いた);
    expect(封).toMatchObject({ "novelai-note-backup": 1, kind: "list", account: "project_hisa" });
    expect(封.articles).toEqual([{ id: "n1f45b71f797f", title: "第一話", date: "2026年12月12日 17:17" }]);
    expect(記録.知らせ.at(-1).title).toBe("note から読みました");
    expect(記録.知らせ.at(-1).message).toContain("公開中の記事 1件");
    expect(記録.知らせ.at(-1).message).toContain("登録しました");
    expect(記録.向けたURL).toEqual([]);
    await 片付くまで();
    expect(診断().entries.at(-1)).toMatchObject({ did: "note-backup", result: "done" });
    // 診断の記録にアカウント名を残さない
    expect(JSON.stringify(診断())).not.toContain("project_hisa");
  });

  // 作者の答え（2026-12-17 夕）「note の4つの画面では、アイコンの説明も『note から読む』にそろえる」。
  // 押す前の note のタブは、拡張が URL を知れない（note.com に入らない）ので既定の説明のまま。押したあとから付ける
  it("押したあとは、そのタブのアイコンの説明を「note の記事のバックアップ」にする（溜まりがあっても、まとめて渡すとは言わない）", async () => {
    const 溜まり = {
      helperState: {
        items: [
          {
            key: `kakuyomu|accesses|${作品ID}|2`,
            siteId: "kakuyomu",
            pageKind: "accesses",
            pageLabel: "アクセス数",
            workId: 作品ID,
            page: 2,
            storedAt: "2026-09-23T04:00:00.000Z",
            size: 10,
            counts: { work: 0, day: 0, episode: 50 },
            envelope: { "novelai-stats": 1, site: "kakuyomu", workId: 作品ID, readAt: "x", entries: [{}] },
          },
        ],
        ownWorks: [{ siteId: "kakuyomu", workId: 作品ID, how: "owner-page", addedAt: "x" }],
      },
    };
    const { 記録, 受け口 } = 作り物のChrome({ 保存: 溜まり, ページの返事: { "read-note-backup": 一覧の返事 } });
    受け口.clicked({ id: 7, url: 一覧 });
    await 片付くまで();
    expect(記録.説明.filter((o) => o.tabId === 7).at(-1)).toEqual({
      tabId: 7,
      title: "統合小説執筆環境ヘルパー：note の記事のバックアップ",
    });
  });

  it("押したあとに note の中で画面を移ったときも、説明は「note の記事のバックアップ」（URL が見えたときだけ付け直る）", async () => {
    const { 記録, 受け口 } = 作り物のChrome({});
    受け口.updated(7, { url: マガジン }, { id: 7, active: true });
    await 片付くまで();
    expect(記録.説明.at(-1)).toEqual({ tabId: 7, title: "統合小説執筆環境ヘルパー：note の記事のバックアップ" });
    expect(記録.印.at(-1)).toEqual({ tabId: 7, text: null });
  });

  it("「統合小説執筆環境へ渡す」が入っていれば、置いたあと import-note を呼ぶ", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ ページの返事: { "read-note-backup": 一覧の返事 } });
    受け口.clicked({ id: 7, url: 一覧 });
    await 片付くまで();
    expect(JSON.parse(記録.置いた)).toMatchObject({ "novelai-note-backup": 1 });
    expect(JSON.stringify(記録.向けたURL)).toContain("vscode://nonahisa.novel-ai-assistant/import-note");
    expect(記録.知らせ.at(-1).message).toContain("統合小説執筆環境へ渡しました");
  });

  it("読めなかったときは、「渡す」が入っていても VS Code を呼ばない", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ ページの返事: { "read-note-backup": 記事の返事 } });
    受け口.clicked({ id: 7, url: 記事 });
    await 片付くまで();
    expect(記録.向けたURL).toEqual([]);
  });

  it("一覧で登録したあとは、そのアカウントの記事の公開画面で押すと読める", async () => {
    let 返事 = 一覧の返事;
    const { 記録, 受け口 } = 作り物のChrome({ ページの返事: { "read-note-backup": () => 返事 } });
    受け口.clicked({ id: 7, url: 一覧 });
    await 片付くまで();
    返事 = 記事の返事;
    受け口.clicked({ id: 7, url: 記事 });
    await 片付くまで();
    const 封 = JSON.parse(記録.置いた);
    expect(封).toMatchObject({ kind: "article", id: "n1f45b71f797f", html: "<p>本文</p>", account: "project_hisa" });
    expect(記録.知らせ.at(-1).message).toContain("第一話");
    expect(記録.知らせ.at(-1).message).not.toContain("登録しました");
  });

  it("登録が無ければ、記事の画面では係を入れず読まず、一覧で一度押すよう言う（クリップボードは消さない）", async () => {
    const { 記録, 受け口, 診断 } = 作り物のChrome({ ページの返事: { "read-note-backup": 記事の返事 } });
    受け口.clicked({ id: 7, url: 記事 });
    await 片付くまで();
    expect(記録.入れた).toEqual([]);
    expect(記録.ページへ).toEqual([]);
    expect(記録.置いた).toBeUndefined();
    expect(記録.知らせ.at(-1).title).toBe("note から読み取れませんでした");
    expect(記録.知らせ.at(-1).message).toContain("自分の記事の一覧（note.com/notes）で一度押してください");
    await 片付くまで();
    expect(診断().entries.at(-1)).toMatchObject({ did: "note-backup", result: "stopped", reason: "note-no-account" });
    // アドレスにアカウント名がある画面でも、診断の記録に名を残さない
    expect(JSON.stringify(診断())).not.toContain("project_hisa");
  });

  it("登録したのと別のアカウントの画面では、係を入れず読まない", async () => {
    const { 記録, 受け口, 診断 } = 作り物のChrome({
      保存: { noteAccounts: { accounts: [{ name: "other_one" }] } },
      ページの返事: { "read-note-backup": 記事の返事 },
    });
    受け口.clicked({ id: 7, url: 記事 });
    await 片付くまで();
    expect(記録.入れた).toEqual([]);
    expect(記録.ページへ).toEqual([]);
    expect(記録.置いた).toBeUndefined();
    await 片付くまで();
    expect(診断().entries.at(-1)).toMatchObject({ reason: "note-other-account" });
  });

  it("マガジンで、まだ全部が並んでいなければ、置いたうえで「下まで送ってからもう一度押してください」を添える", async () => {
    const { 記録, 受け口 } = 作り物のChrome({
      保存: 登録済み,
      ページの返事: {
        "read-note-backup": {
          ok: true,
          kind: "magazine",
          partial: true,
          data: {
            account: "project_hisa",
            id: "m1a2b3c4d5e6f",
            title: "連載",
            total: 50,
            articles: [{ id: "n1f45b71f797f", title: "第一話", account: "project_hisa" }],
          },
        },
      },
    });
    受け口.clicked({ id: 7, url: マガジン });
    await 片付くまで();
    expect(JSON.parse(記録.置いた)).toMatchObject({ kind: "magazine", id: "m1a2b3c4d5e6f", total: 50 });
    expect(記録.知らせ.at(-1).message).toContain("下までスクロールしてから、もう一度アイコンを押してください");
  });

  it("本文が上限を超えれば、置かずに理由を言う", async () => {
    const { 記録, 受け口, 診断 } = 作り物のChrome({
      保存: 登録済み,
      ページの返事: {
        "read-note-backup": { ...記事の返事, data: { ...記事の返事.data, html: "<p>" + "あ".repeat(2000001) + "</p>" } },
      },
    });
    受け口.clicked({ id: 7, url: 記事 });
    await 片付くまで();
    expect(記録.置いた).toBeUndefined();
    expect(記録.知らせ.at(-1).message).toContain("200万字");
    await 片付くまで();
    expect(診断().entries.at(-1)).toMatchObject({ reason: "note-too-large" });
  });

  it("画像が多すぎれば、置かずに理由を言う", async () => {
    const images = Array.from({ length: 21 }, (_, i) => ({ ref: `img${i}`, url: `https://assets.st-note.com/${i}.png` }));
    const { 記録, 受け口, 診断 } = 作り物のChrome({
      保存: 登録済み,
      ページの返事: { "read-note-backup": { ...記事の返事, data: { ...記事の返事.data, images } } },
    });
    受け口.clicked({ id: 7, url: 記事 });
    await 片付くまで();
    expect(記録.置いた).toBeUndefined();
    expect(記録.知らせ.at(-1).message).toContain("20枚");
    await 片付くまで();
    expect(診断().entries.at(-1)).toMatchObject({ reason: "note-too-many-images" });
  });

  it("一覧の記事の番号が崩れていて封筒にならなければ、アカウントを登録しない", async () => {
    let 返事 = { ok: true, kind: "list", data: { account: "project_hisa", articles: [{ id: "崩れ", title: "x" }] } };
    const { 記録, 受け口, 診断 } = 作り物のChrome({ ページの返事: { "read-note-backup": () => 返事 } });
    受け口.clicked({ id: 7, url: 一覧 });
    await 片付くまで();
    expect(記録.置いた).toBeUndefined();
    expect(記録.知らせ.at(-1).message).not.toContain("登録しました");
    返事 = 記事の返事;
    受け口.clicked({ id: 7, url: 記事 });
    await 片付くまで();
    expect(記録.置いた).toBeUndefined();
    await 片付くまで();
    expect(診断().entries.at(-1)).toMatchObject({ reason: "note-no-account" });
  });

  it("登録は字のとおりに照らす（大文字と小文字が違えば読まない）", async () => {
    const { 記録, 受け口 } = 作り物のChrome({
      保存: { noteAccounts: { accounts: [{ name: "Project_Hisa" }] } },
      ページの返事: { "read-note-backup": 記事の返事 },
    });
    受け口.clicked({ id: 7, url: 記事 });
    await 片付くまで();
    expect(記録.入れた).toEqual([]);
    expect(記録.置いた).toBeUndefined();
  });

  it("一覧に公開中の記事が無ければ、置かず、登録もしない", async () => {
    const { 記録, 受け口, 診断 } = 作り物のChrome({
      ページの返事: { "read-note-backup": { ok: true, kind: "list", data: { articles: [] } } },
    });
    受け口.clicked({ id: 7, url: 一覧 });
    await 片付くまで();
    expect(記録.置いた).toBeUndefined();
    expect(記録.知らせ.at(-1).message).toContain("公開中の記事");
    await 片付くまで();
    expect(診断().entries.at(-1)).toMatchObject({ reason: "note-empty" });
  });

  it("画面の形が変わって読めなければ（not-found）、置かずにそう言う", async () => {
    const { 記録, 受け口, 診断 } = 作り物のChrome({
      保存: 登録済み,
      ページの返事: { "read-note-backup": { ok: false, reason: "not-found" } },
    });
    受け口.clicked({ id: 7, url: 記事 });
    await 片付くまで();
    expect(記録.置いた).toBeUndefined();
    expect(記録.知らせ.at(-1).message).toContain("ページの形が変わったようです");
    await 片付くまで();
    expect(診断().entries.at(-1)).toMatchObject({ reason: "note-read" });
  });

  it("返事のアカウントや番号がアドレスと違えば、置かない", async () => {
    const { 記録, 受け口 } = 作り物のChrome({
      保存: 登録済み,
      ページの返事: { "read-note-backup": { ...記事の返事, data: { ...記事の返事.data, account: "other_one" } } },
    });
    受け口.clicked({ id: 7, url: 記事 });
    await 片付くまで();
    expect(記録.置いた).toBeUndefined();
  });

  it("係を入れられなければ、頼まずに開き直しを言う", async () => {
    const { 記録, 受け口, 診断 } = 作り物のChrome({ 入れられるか: false, ページの返事: { "read-note-backup": 一覧の返事 } });
    受け口.clicked({ id: 7, url: 一覧 });
    await 片付くまで();
    expect(記録.ページへ).toEqual([]);
    expect(記録.置いた).toBeUndefined();
    expect(記録.知らせ.at(-1).message).toContain("再読み込み");
    await 片付くまで();
    expect(診断().entries.at(-1)).toMatchObject({ reason: "note-not-ready" });
  });

  it("クリップボードへ置けなければ、そう言う（登録は残る）", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ 置けるか: false, ページの返事: { "read-note-backup": 一覧の返事 } });
    受け口.clicked({ id: 7, url: 一覧 });
    await 片付くまで();
    expect(記録.知らせ.at(-1).message).toContain("クリップボードにコピーできませんでした");
  });
});

/**
 * 保存の読み出しが失敗したとき（2026-12-24。Windows 版の設計の見直しからの知らせで見つけた）。
 * 失敗を「まだ何も無い」と取り違えて書くと、半年分の記録が、いま読んだ1日分だけになる。
 */
describe("保存を読めなかったときは、書かない", () => {
  const 前の記録 = {
    works: [
      {
        siteId: "kakuyomu",
        site: "カクヨム",
        workId: 作品ID,
        lastReadAt: "2026-09-01T05:00:00.000Z",
        latest: { pv: { value: 100, readAt: "2026-09-01T05:00:00.000Z" } },
        snapshots: [{ date: "2026-09-01", readAt: "2026-09-01T05:00:00.000Z", metrics: { pv: 100 } }],
      },
    ],
  };
  const 前の状態 = {
    items: [],
    ownWorks: [
      { siteId: "kakuyomu", workId: 作品ID },
      { siteId: "narouFun", workId: "n1234ab" },
    ],
  };
  const 頼む = (受け口, 依頼) =>
    new Promise((r) => 受け口.message(依頼, { id: "self", tab: { id: 9 }, url: "chrome-extension://self/options.html" }, r));
  const 始める = (保存) => 作り物のChrome({ 保存: JSON.parse(JSON.stringify(保存)), ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) } });

  it("集計の記録：1日分だけで上書きしない。次に読めたときは、前の分に足す", async () => {
    const { 記録, 受け口, 集計の記録 } = 始める({ readerHistory: 前の記録, helperState: 前の状態 });
    記録.読めない鍵 = ["readerHistory"];
    開いた(受け口, 7, 作品管理);
    await 片付くまで(30);
    expect(集計の記録()).toEqual(前の記録);
    記録.読めない鍵 = [];
    開いた(受け口, 8, 作品管理); // 同じタブは続けて読まない決まりなので、別のタブで
    await 片付くまで(30);
    expect(集計の記録().works[0].snapshots.map((s) => s.date)).toEqual(["2026-09-01", "2026-09-23"]);
  });

  it("溜まりと登録した作品：1作品だけで上書きしない。集計の記録にも触らない", async () => {
    const { 記録, 受け口, 状態, 集計の記録 } = 始める({ readerHistory: 前の記録, helperState: 前の状態 });
    記録.読めない鍵 = ["helperState"];
    開いた(受け口, 7, 作品管理);
    await 片付くまで(30);
    expect(状態()).toEqual(前の状態);
    expect(集計の記録()).toEqual(前の記録);
  });

  it("説明のページ：一覧や集計を「空」と返さない（空の欄のまま保存すると、登録も記録も消えるため）", async () => {
    const { 記録, 受け口 } = 始める({ readerHistory: 前の記録, helperState: 前の状態 });
    記録.読めない鍵 = ["helperState"];
    expect((await 頼む(受け口, { type: "options-status" })).ok).toBe(false);
    記録.読めない鍵 = ["readerHistory"];
    expect((await 頼む(受け口, { type: "options-report" })).ok).toBe(false);
  });

  it("自動取得の答え：1種類を変えようとして読めなければ、ほかの答えを消さない", async () => {
    const { 記録, 受け口, 答え } = 始める({ helperState: 前の状態 });
    const 前 = 答え();
    記録.読めない鍵 = ["autoReadConsent"];
    const 返事 = await 頼む(受け口, { type: "options-set-auto-read", key: "kakuyomu|work", choice: "manual" });
    expect(返事.ok).toBe(false);
    expect(答え()).toEqual(前);
  });

  it("設定：読めないときに、推した値で作者の切り替えを上書きしない", async () => {
    const { 記録, 受け口, 設定 } = 始める({ helperState: 前の状態 });
    const 前 = 設定();
    記録.読めない鍵 = ["helperSettings"];
    開いた(受け口, 7, 作品管理);
    受け口.installed({ reason: "update" });
    await 片付くまで(30);
    expect(設定()).toEqual(前);
  });
});

describe("できていないのに「できた」と言わない・渡した分を失わない（2026-12-26 の点検）", () => {
  const 記録を開いた = (受け口, tabId, url) => 開いた(受け口, tabId, url);
  const 説明のページ = { id: "self", tab: { id: 11, active: true }, url: "chrome-extension://self/options.html" };
  const 全部の知らせ = (記録) => 記録.知らせ.map((n) => `${n.title}\n${n.message}`).join("\n");

  it("「VS Code が前に出なければ、もう一度押してください」のとおりに押し直しても、先に渡した画面の分が束と控えから消えない", async () => {
    let いま = 読めた(作品管理, "kakuyomu", 作品ID);
    const { 記録, 受け口, 状態 } = 作り物のChrome({ ページの返事: { read: () => いま } });
    記録を開いた(受け口, 3, 作品管理);
    await 片付くまで(30);
    いま = 読めた(アクセス数, "kakuyomu", 作品ID, { work: 0, day: 0, episode: 50 });
    受け口.clicked({ id: 3, url: アクセス数 });
    await 片付くまで(30);
    expect(JSON.parse(記録.置いた).items).toHaveLength(2);
    受け口.clicked({ id: 3, url: アクセス数 });
    await 片付くまで(30);
    expect(JSON.parse(記録.置いた).items).toHaveLength(2);
    expect(状態().handed.items).toHaveLength(2);
    expect(状態().items).toEqual([]);
    expect(記録.知らせ.at(-1).message).toContain("少し前に渡した 1画面の分も");
  });

  describe("読者の反応の画面でない所で、渡した直後にもう一度押したとき（点検 2026-12-26 の残り）", () => {
    const ほかの画面 = "https://example.com/";
    const 控え = (分前) => ({
      items: [],
      handed: {
        handedAt: new Date(Date.now() - 分前 * 60 * 1000).toISOString(),
        items: [{ key: "k", siteId: "kakuyomu", workId: 作品ID, storedAt: "2026-09-23T04:00:00.000Z", counts: { work: 1 }, envelope: { "novelai-stats": 1, entries: [{}] } }],
      },
    });

    it("案内のとおり、渡した分をもう一度渡して VS Code を呼ぶ", async () => {
      const { 記録, 受け口 } = 作り物のChrome({ ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) } });
      記録を開いた(受け口, 3, 作品管理);
      await 片付くまで(30);
      受け口.clicked({ id: 4, url: ほかの画面 });
      await 片付くまで(30);
      expect(記録.知らせ.at(-1).message).toContain("もう一度アイコンを押してください");
      const 一回目 = JSON.parse(記録.置いた).items;
      const 呼んだ数 = 記録.向けたURL.length;
      記録.置いた = null;
      受け口.clicked({ id: 4, url: ほかの画面 });
      await 片付くまで(30);
      expect(記録.知らせ.at(-1).title).toBe("読者の反応をまとめて渡しました");
      expect(JSON.parse(記録.置いた).items).toEqual(一回目);
      expect(記録.向けたURL).toHaveLength(呼んだ数 + 1);
    });

    it("10分を過ぎていれば、今までどおり「できることがありません」", async () => {
      const { 記録, 受け口 } = 作り物のChrome({ 保存: { helperState: 控え(11) } });
      受け口.clicked({ id: 4, url: ほかの画面 });
      await 片付くまで(30);
      expect(記録.知らせ.at(-1).title).toBe("この画面では使える機能がありません");
      expect(記録.向けたURL).toEqual([]);
    });

    it("「渡す」を切っていれば、控えがあっても渡さない", async () => {
      const { 記録, 受け口 } = 作り物のChrome({ 渡す: false, 保存: { helperState: 控え(1) } });
      受け口.clicked({ id: 4, url: ほかの画面 });
      await 片付くまで(30);
      expect(記録.向けたURL).toEqual([]);
    });
  });

  it("前に渡してから時間がたっていれば、新しい分だけを渡す（控えの決まりは今までどおり）", async () => {
    const 前の = { key: "k", siteId: "kakuyomu", workId: 作品ID, storedAt: "2026-09-23T04:00:00.000Z", counts: { work: 1 }, envelope: { "novelai-stats": 1, entries: [{}] } };
    const { 記録, 受け口 } = 作り物のChrome({
      保存: { helperState: { items: [], handed: { handedAt: new Date(Date.now() - 11 * 60 * 1000).toISOString(), items: [前の] } } },
      ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) },
    });
    受け口.clicked({ id: 3, url: 作品管理 });
    await 片付くまで(30);
    expect(JSON.parse(記録.置いた).items).toHaveLength(1);
    expect(記録.知らせ.at(-1).message).not.toContain("少し前に渡した");
  });

  it("「渡す」を切っていて集計の記録を残せなかったら、「記録しました」と言わない", async () => {
    const { 記録, 受け口, 集計の記録 } = 作り物のChrome({ 渡す: false, ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) } });
    記録.書けない鍵 = ["readerHistory"];
    記録を開いた(受け口, 3, 作品管理);
    await 片付くまで(30);
    expect(集計の記録().works).toEqual([]);
    expect(全部の知らせ(記録)).not.toContain("集計に記録しました");
    expect(記録.知らせ.at(-1).title).toBe("記録できませんでした");
  });

  it("「渡す」を切っていて押したときも、記録を残せなければそう言う", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ 渡す: false, ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) } });
    記録.書けない鍵 = ["readerHistory"];
    受け口.clicked({ id: 3, url: 作品管理 });
    await 片付くまで(30);
    expect(記録.知らせ.at(-1).title).toBe("記録できませんでした");
  });

  it("「渡す」が入っていて溜まりには入ったが、集計の記録を残せなかったら、そう添える", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({ ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) } });
    記録.書けない鍵 = ["readerHistory"];
    記録を開いた(受け口, 3, 作品管理);
    await 片付くまで(30);
    expect(状態().items).toHaveLength(1);
    expect(記録.知らせ.at(-1).message).toContain("集計の記録には残せませんでした");
  });

  it("「登録」と答えて記録を残せなかったら、「記録しました」と言わない", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ ページの返事: { read: 読めた(他人のNarouFun, "narou", "n9999zz") } });
    受け口.clicked({ id: 3, url: 他人のNarouFun });
    await 片付くまで();
    記録.書けない鍵 = ["readerHistory"];
    受け口.button(記録.問い[0].id, 0);
    await 片付くまで(30);
    expect(記録.知らせ.at(-1).message).toContain("登録しました");
    expect(記録.知らせ.at(-1).message).not.toContain("反応を記録しました");
  });

  it("「登録」と答えたのに保存できなかったら、黙って終わらずに知らせる", async () => {
    const { 記録, 受け口, 状態 } = 作り物のChrome({ ページの返事: { read: 読めた(他人のNarouFun, "narou", "n9999zz") } });
    受け口.clicked({ id: 3, url: 他人のNarouFun });
    await 片付くまで();
    記録.書けない鍵 = ["helperState"];
    const 前の数 = 記録.知らせ.length;
    受け口.button(記録.問い[0].id, 0);
    await 片付くまで(30);
    expect(状態().ownWorks).toEqual([]);
    expect(記録.知らせ.length).toBeGreaterThan(前の数);
    expect(記録.知らせ.at(-1).title).toBe("予期しない問題が発生しました");
  });

  it("公募の一覧を棚に置けなかったら、「取得しました」と言わない", async () => {
    const 公募 = "https://creative-story.net/bungakusyou/";
    const { 記録, 受け口 } = 作り物のChrome({
      承認: { "novelportal|contests": { choice: "auto", by: "author", at: "2026-10-12T00:00:00.000Z" } },
      ページの返事: { "read-contests": { ok: true, envelope: "{}", count: 3, skipped: 0 } },
    });
    記録.書けない鍵 = ["contestShelf"];
    記録を開いた(受け口, 3, 公募);
    await 片付くまで(30);
    expect(記録.ページへ.map((r) => r.type)).toContain("read-contests");
    expect(全部の知らせ(記録)).not.toContain("取得しました");
  });

  it("溜まりが上限を越えて、まだ渡していない古い画面が消えたら、そう知らせる", async () => {
    const 溜まり = Array.from({ length: 50 }, (_, i) => ({
      key: `k${i}`, siteId: "kakuyomu", workId: 作品ID, storedAt: `2026-09-22T04:00:${String(i).padStart(2, "0")}.000Z`, counts: { work: 1 }, envelope: { "novelai-stats": 1, entries: [{}] },
    }));
    const { 記録, 受け口, 状態 } = 作り物のChrome({ 保存: { helperState: { items: 溜まり } }, ページの返事: { read: 読めた(作品管理, "kakuyomu", 作品ID) } });
    記録を開いた(受け口, 3, 作品管理);
    await 片付くまで(30);
    expect(状態().items).toHaveLength(50);
    expect(記録.知らせ.at(-1).message).toContain("古い 1画面");
  });

  it("貼った話と違う話の編集画面で押したら、貼った話の札を付けない（番号が別の話に付くのを防ぐ）", async () => {
    const 前の話 = `https://kakuyomu.jp/my/works/${作品ID}/episodes/16816927859000000111`;
    const 原稿 = JSON.stringify({ "novelai-post": 1, site: "kakuyomu", workId: 作品ID, title: "第13話 星の夜", body: "本文", postRef: "r13" });
    const { 記録, 受け口 } = 作り物のChrome({
      クリップボード: 原稿,
      ページの返事: { fill: { accepted: true }, "read-episode-title": { title: "第12話 雨の日" } },
    });
    受け口.clicked({ id: 7, url: 話の作成画面 });
    await 片付くまで();
    受け口.message({ type: "fill-result", result: { ok: true, message: "入れました。" }, workIdChecked: true }, { id: "self", tab: { id: 7, active: true }, url: 話の作成画面 });
    await 片付くまで();
    受け口.clicked({ id: 7, url: 前の話 });
    await 片付くまで();
    番号へ(受け口, { id: 7, active: true }, 前の話);
    await 片付くまで();
    const 封筒 = JSON.parse(記録.置いた);
    expect(封筒).toMatchObject({ episodeId: "16816927859000000111", title: "第12話 雨の日" });
    expect(封筒.postRef).toBeUndefined();
  });

  it("新しい話に貼って投稿したあと、その話の編集画面で押せば、今までどおり札を付ける（題の空白の違いはならす）", async () => {
    const 原稿 = JSON.stringify({ "novelai-post": 1, site: "kakuyomu", workId: 作品ID, title: "第13話　星の夜", body: "本文", postRef: "r13" });
    const { 記録, 受け口 } = 作り物のChrome({
      クリップボード: 原稿,
      ページの返事: { fill: { accepted: true }, "read-episode-title": { title: "第13話 星の夜" } },
    });
    受け口.clicked({ id: 7, url: 話の作成画面 });
    await 片付くまで();
    受け口.message({ type: "fill-result", result: { ok: true, message: "入れました。" }, workIdChecked: true }, { id: "self", tab: { id: 7, active: true }, url: 話の作成画面 });
    await 片付くまで();
    受け口.clicked({ id: 7, url: `https://kakuyomu.jp/my/works/${作品ID}/episodes/16816927859000000113` });
    await 片付くまで();
    番号へ(受け口, { id: 7, active: true }, `https://kakuyomu.jp/my/works/${作品ID}/episodes/16816927859000000113`);
    await 片付くまで();
    expect(JSON.parse(記録.置いた).postRef).toBe("r13");
  });

  it("2つのタブの貼り込みの結果が同時に届いても、どちらの控えも残る", async () => {
    const もう一つ = "1177354054934570000";
    const 原稿 = (workId, postRef) => JSON.stringify({ "novelai-post": 1, site: "kakuyomu", workId, title: "題", body: "本文", postRef });
    const 場 = 作り物のChrome({ ページの返事: { fill: { accepted: true } } });
    場.記録.次のクリップボード = 原稿(作品ID, "r1");
    場.受け口.clicked({ id: 7, url: 話の作成画面 });
    await 片付くまで();
    場.記録.次のクリップボード = 原稿(もう一つ, "r2");
    const 別の画面 = `https://kakuyomu.jp/my/works/${もう一つ}/episodes/new`;
    場.受け口.clicked({ id: 8, url: 別の画面 });
    await 片付くまで();
    const 届く = (id, url) => 場.受け口.message({ type: "fill-result", result: { ok: true, message: "" }, workIdChecked: true }, { id: "self", tab: { id, active: true }, url });
    届く(7, 話の作成画面);
    届く(8, 別の画面);
    await 片付くまで(30);
    expect(Object.values(場.貼った控え()).map((c) => c.postRef).sort()).toEqual(["r1", "r2"]);
  });

  it("note のアカウントを登録できなかったら、そう言う（次に記事で押すと「登録していない」で止まるため）", async () => {
    const { 記録, 受け口 } = 作り物のChrome({
      ページの返事: { "read-note-backup": { ok: true, kind: "list", data: { account: "project_hisa", articles: [{ id: "n1f45b71f797f", title: "第一話" }] } } },
    });
    記録.書けない鍵 = ["noteAccounts"];
    受け口.clicked({ id: 7, url: "https://note.com/notes" });
    await 片付くまで();
    expect(記録.知らせ.at(-1).message).toContain("アカウントを登録できませんでした");
  });
});

describe("「入れました」のあとで、ページが欄を戻したとき（2026-12-26）", () => {
  it("知らせ直し、話の編集画面でもう一度押すと、話の番号を渡さずに貼り直す", async () => {
    const 画面 = `https://kakuyomu.jp/my/works/${作品ID}/episodes/16816927859000000123`;
    const { 記録, 受け口, 貼った控え } = 作り物のChrome({
      クリップボード: JSON.stringify({ "novelai-post": 1, site: "kakuyomu", workId: 作品ID, title: "第5話", body: "本文", postRef: "r1" }),
      ページの返事: { fill: { accepted: true }, "read-episode-title": { title: "第5話" } },
    });
    const 送り手 = { id: "self", tab: { id: 7, active: true }, url: 画面 };
    受け口.clicked({ id: 7, url: 画面 });
    await 片付くまで();
    受け口.message({ type: "fill-result", result: { ok: true, message: "入れました。" }, workIdChecked: true }, 送り手);
    受け口.message({ type: "fill-result", result: { ok: false, late: true, reason: "not-kept", message: "違います" }, workIdChecked: true }, 送り手);
    await 片付くまで(20);
    expect(記録.知らせ.at(-1).message).toBe("違います");
    expect(貼った控え()).toEqual({});
    受け口.clicked({ id: 7, url: 画面 });
    await 片付くまで();
    expect(記録.ページへ.map((r) => r.type)).toEqual(["fill", "fill"]);
  });
});

describe("自分の作品の一覧（D0215）", () => {
  const 一覧 = "https://www.alphapolis.co.jp/mypage/content";
  const 読めた一覧 = { ok: true, siteId: "alphapolis", hasMore: false, works: [{ workId: "600000001", title: "霧の港" }] };
  const 登録 = { helperState: { items: [], ownWorks: [{ siteId: "kakuyomu", workId: "11", how: "owner-page", addedAt: "2026-12-01T00:00:00.000Z" }], pending: null, handed: null } };

  it("右クリックの項目は、アルファポリスの作品管理の一覧と、アイコンのほうにだけ作る", () => {
    const { 記録, 受け口 } = 作り物のChrome();
    受け口.installed({ reason: "update" });
    const 項目 = (id) => 記録.作った項目たち.find((o) => o.id === id);
    expect(項目("novelai-helper-own-works").documentUrlPatterns).toEqual([一覧, `${一覧}?*`]);
    for (const s of ["kakuyomu", "alphapolis", "narouFun"]) {
      expect(項目(`novelai-helper-registered-${s}`)).toMatchObject({ parentId: "novelai-helper-registered", contexts: ["action"] });
    }
  });

  it("一覧で選ぶと読んで置き、VS Code を呼ぶ。読めなければ何も置かない", async () => {
    const 良い = 作り物のChrome({ ページの返事: { "read-own-works": 読めた一覧 } });
    良い.受け口.menu({ menuItemId: "novelai-helper-own-works" }, { id: 7, url: 一覧 });
    await 片付くまで();
    expect(JSON.parse(良い.記録.置いた)).toMatchObject({ "novelai-own-works": 1, site: "alphapolis", source: "list", works: 読めた一覧.works });
    expect(良い.記録.向けたURL).toEqual(["vscode://nonahisa.novel-ai-assistant/import-own-works"]);
    expect(良い.状態().items).toEqual([]);

    const 悪い = 作り物のChrome({ ページの返事: { "read-own-works": { ok: false, reason: "no-works" } } });
    悪い.受け口.menu({ menuItemId: "novelai-helper-own-works" }, { id: 7, url: 一覧 });
    await 片付くまで();
    expect(悪い.記録.置いた).toBeUndefined();
    expect(悪い.記録.向けたURL).toEqual([]);
  });

  it("登録した作品はページに頼まずに並べる。題が分からなければ、置かずにそう言う", async () => {
    const { 記録, 受け口 } = 作り物のChrome({ 保存: 登録 });
    受け口.menu({ menuItemId: "novelai-helper-registered-kakuyomu" }, { id: 7, url: "https://example.com/" });
    await 片付くまで();
    expect(記録.ページへ).toEqual([]);
    expect(記録.置いた).toBeUndefined();
    expect(記録.知らせ.at(-1).message).toContain("題が分からない");
  });
});
