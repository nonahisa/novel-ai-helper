import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ルート = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * 「越えない一線」（設計書6.79.2）を、文書だけでなく**コードで**確かめる。
 *
 * 目で守る約束は、いつか忘れられる。ここでソースを走査しておけば、
 * うっかり fetch を1行足した時点でテストが落ちる。
 * （テスト自身は走査の対象に入れない——禁止語をここに書く必要があるため）
 */

/**
 * 走査から外すフォルダー。**ここを増やすときは、増やした分だけ番人が眠る**と考えること。
 *
 * .claude は開発の道具の置き場で、中に**この拡張の別の作業用の写し**（worktrees）が丸ごと入る
 * ことがある（0.8.0 の作業中、写しの側で番人を試すために禁止の書き方を置いた版が拾われて落ちた）。
 * 拡張として動くファイルではない。ここに拡張のファイルを置いて manifest から読ませたら、
 * 下の「manifest と拡張のページと裏方が読み込むJSは、すべて走査の対象に入っている」が落ちるので、番人は眠らない。
 */
const 走査から外すフォルダー = ["node_modules", "test", ".git", ".claude"];

/** 走査する拡張子。ブラウザが読むものだけを見る（.md の説明文は対象外）。 */
const 走査する拡張子 = [".js", ".html", ".css", ".json"];

/**
 * 走査するファイルの一覧を**その場で作る**。
 *
 * 以前はここが手で書いた固定の配列＋2フォルダーの直下だけで、
 * ルートに background.js を足して manifest へ登録しても、番人は何も言わなかった
 * （＝一線を越えるコードを、走査されない場所に置けば通ってしまった）。
 * 一覧を作る側を走査にしたのはそのため。**固定の配列に戻さないこと。**
 */
function ソースの一覧(起点 = ルート) {
  const 結果 = [];
  const 潜る = (絶対, 相対) => {
    for (const 項目 of readdirSync(絶対, { withFileTypes: true })) {
      const 次の相対 = 相対 === "" ? 項目.name : `${相対}/${項目.name}`;
      if (項目.isDirectory()) {
        if (走査から外すフォルダー.includes(項目.name)) {
          continue;
        }
        潜る(join(絶対, 項目.name), 次の相対);
        continue;
      }
      if (!走査する拡張子.includes(extname(項目.name))) {
        continue;
      }
      結果.push(次の相対);
    }
  };
  潜る(起点, "");
  return 結果.sort();
}

function 拡張機能のソース(起点 = ルート) {
  return ソースの一覧(起点).map((相対) => ({
    相対,
    中身: コメントを除く(readFileSync(join(起点, 相対), "utf8")),
  }));
}

/**
 * 「このファイルだけは書いてよい」という形の検査のために、許したファイルを外す。
 *
 * **許す一覧はここへ名指しで書く。** フォルダーごと許すと、隣に新しいファイルを
 * 置いた時点で番人が眠る（走査の一覧を固定の配列から作り直したのと同じ理由）。
 */
function 許したファイルを外す(ソース群, 許す) {
  return ソース群.filter(({ 相対 }) => !許す.includes(相対));
}

/**
 * 走査の前にコメントを落とす。
 * 「fetch は使わない」と**コメントに書いた**だけで落ちてしまうため
 * （実際に最初の実行で落ちた）。見逃すのはコメントアウトされた呼び出しだけで、
 * それは実行されない。
 */
function コメントを除く(中身) {
  return 中身
    .split("\n")
    .map((行) =>
      行
        .replace(/^\s*(\/\/|\*\/|\*|\/\*).*$/, "") // 行コメントとブロックコメントの各行
        .replace(/\s\/\/.*$/, "") // 行末のコメント
        .replace(/<!--.*?-->/g, "") // HTMLのコメント
    )
    .join("\n");
}

/** 与えたソースの中に、禁止の書き方があるかを調べる（走査の本体）。 */
function 違反を探す(ソース群, 禁止) {
  const 見つかった = [];
  for (const { 相対, 中身 } of ソース群) {
    for (const 規則 of 禁止) {
      if (規則.test(中身)) {
        見つかった.push(`${相対}: ${規則}`);
      }
    }
  }
  return 見つかった;
}

/**
 * 禁止の規則ごとに「架空のソースなら検出できる」ことを確かめる。
 *
 * 実ソースが0件なのは、**書いていないから**か**検査が効いていないから**か、
 * 結果だけでは見分けられない。規則を足すときは、必ず検体を対にする。
 */
function 検体で自己検査(検体) {
  for (const [規則, 架空] of 検体) {
    const 見つかった = 違反を探す([{ 相対: "架空.js", 中身: コメントを除く(架空) }], [規則]);
    expect(見つかった, `${規則} が架空のソース「${架空}」を検出しない`).toHaveLength(1);
  }
}

/** 検体の表から、規則だけを取り出す。 */
function 規則だけ(検体) {
  return 検体.map(([規則]) => 規則);
}

function manifestを読む() {
  return JSON.parse(readFileSync(join(ルート, "manifest.json"), "utf8"));
}

/** 裏方（service worker）が importScripts で読み込むファイルの一覧。 */
function 裏方が読み込むJS(裏方) {
  const 中身 = コメントを除く(readFileSync(join(ルート, 裏方), "utf8"));
  const 呼び出し = 中身.match(/importScripts\s*\(([\s\S]*?)\)/);
  if (!呼び出し) {
    return [];
  }
  return [...呼び出し[1].matchAll(/["']([^"']+)["']/g)].map((m) => m[1]);
}

describe("走査そのものが働いているか（番人の番人）", () => {
  it("あとから足したファイルも拾う（ルート直下も、深いフォルダーも）", () => {
    const 仮 = mkdtempSync(join(tmpdir(), "nph-redline-"));
    try {
      // ルート直下に足した新顔（固定の一覧だった頃に見逃していたのが、まさにこれ）
      writeFileSync(join(仮, "background.js"), "// 架空\n");
      mkdirSync(join(仮, "common"));
      writeFileSync(join(仮, "common", "新しい部品.js"), "");
      // 2階層より深いところ
      mkdirSync(join(仮, "content", "奥"), { recursive: true });
      writeFileSync(join(仮, "content", "奥", "さらに奥.js"), "");
      writeFileSync(join(仮, "manifest.json"), "{}");
      // 拾わないもの
      writeFileSync(join(仮, "README.md"), 'fetch("https://example.com");');
      mkdirSync(join(仮, "node_modules"));
      writeFileSync(join(仮, "node_modules", "他人.js"), 'fetch("https://example.com");');
      mkdirSync(join(仮, "test"));
      writeFileSync(join(仮, "test", "見本.js"), 'fetch("https://example.com");');

      expect(ソースの一覧(仮)).toEqual([
        "background.js",
        "common/新しい部品.js",
        "content/奥/さらに奥.js",
        "manifest.json",
      ]);
    } finally {
      rmSync(仮, { recursive: true, force: true });
    }
  });

  it("走査した一覧に対して、禁止の検査が実際に走る", () => {
    const 仮 = mkdtempSync(join(tmpdir(), "nph-redline-"));
    try {
      writeFileSync(join(仮, "background.js"), 'const r = await fetch("https://example.com");');
      expect(違反を探す(拡張機能のソース(仮), [/\bfetch\s*\(/])).toEqual([
        "background.js: /\\bfetch\\s*\\(/",
      ]);
    } finally {
      rmSync(仮, { recursive: true, force: true });
    }
  });

  it("いまのソースは、走査の対象が空ではない（除外を増やしすぎて全部消えていない）", () => {
    const 一覧 = ソースの一覧();
    expect(一覧.length).toBeGreaterThan(5);
    expect(一覧).toContain("manifest.json");
    // 0.8.0 でポップアップを外し、裏方（service worker）と説明のページと受け渡しのページに分けた
    expect(一覧).toContain("background.js");
    expect(一覧).toContain("offscreen.js");
    expect(一覧).toContain("options.js");
  });

  it("manifest と拡張のページと裏方が読み込むJSは、すべて走査の対象に入っている", () => {
    const manifest = manifestを読む();
    // 拡張のページ（HTML）の <script src> も、拡張機能として実行されるコード。
    // どのページがあるかは**走査の一覧から拾う**（0.8.0 でポップアップが消え、説明のページと
    // 画面に出ない受け渡しのページが増えた。名指しにすると、次に足したページが漏れる）
    const ページのJS = ソースの一覧()
      .filter((相対) => 相対.endsWith(".html"))
      .flatMap((相対) =>
        [...readFileSync(join(ルート, 相対), "utf8").matchAll(/<script\s+src="([^"]+)"/g)].map((m) => m[1])
      );
    const 裏方 = manifest.background && manifest.background.service_worker;
    const 参照 = [
      ...manifest.content_scripts.flatMap((c) => c.js || []),
      // background（サービスワーカー）。0.8.0 で足した。**ここから importScripts で読むものも**
      // 裏方の中で実行されるので、一緒に見る
      ...(裏方 ? [裏方, ...裏方が読み込むJS(裏方)] : []),
      ...ページのJS,
      ...(manifest.options_ui && manifest.options_ui.page ? [manifest.options_ui.page] : []),
    ];
    expect(参照.length).toBeGreaterThan(0);
    // 裏方があるのに参照に入っていなければ、この検査そのものが眠っている
    expect(裏方).toBe("background.js");
    expect(参照).toContain("background.js");
    expect(参照).toContain("common/actions.js");
    expect(参照).toContain("offscreen.js");

    const 一覧 = ソースの一覧();
    for (const js of 参照) {
      expect(一覧, `${js} が走査されていない`).toContain(js);
    }
  });
});

describe("越えない一線（コードで強制する）", () => {
  it("HTTPを発する呼び出しが1つも無い", () => {
    // fetch / XHR / WebSocket / ビーコン / SSE。どれも書かないのが一線（6.79.2-1）。
    const 検体 = [
      [/\bfetch\s*\(/, 'const r = await fetch("https://example.com");'],
      [/\bXMLHttpRequest\b/, "const x = new XMLHttpRequest();"],
      [/\bWebSocket\b/, 'const s = new WebSocket("wss://example.com");'],
      [/\bsendBeacon\b/, 'navigator.sendBeacon("/log", d);'],
      [/\bEventSource\b/, 'const e = new EventSource("/sse");'],
      [/\bnavigator\s*\.\s*serviceWorker\b/, 'navigator.serviceWorker.register("sw.js");'],
    ];
    expect(違反を探す(拡張機能のソース(), 規則だけ(検体))).toEqual([]);
    検体で自己検査(検体);
  });

  it("送信操作（クリック・submit・キー入力の合成）のコードが1つも無い", () => {
    // 投稿ボタンは作者が押す（6.79.2-2。なろう第14条23号の一線）。
    const 検体 = [
      [/\.click\s*\(/, 'document.querySelector("#post").click();'],
      [/\.submit\s*\(/, "form.submit();"],
      [/requestSubmit/, "form.requestSubmit();"],
      [/new\s+MouseEvent/, 'el.dispatchEvent(new MouseEvent("click"));'],
      [/new\s+PointerEvent/, 'el.dispatchEvent(new PointerEvent("pointerdown"));'],
      [/new\s+KeyboardEvent/, 'el.dispatchEvent(new KeyboardEvent("keydown"));'],
      [
        /dispatchEvent\s*\(\s*new\s+Event\s*\(\s*["']submit["']/,
        'form.dispatchEvent(new Event("submit"));',
      ],
    ];
    expect(違反を探す(拡張機能のソース(), 規則だけ(検体))).toEqual([]);
    検体で自己検査(検体);
  });

  it("ページの丸の選択・チェックを変えず、ボタンの類を欄として扱わない（1.5.0。公開日時の画面）", () => {
    /*
      公開日時の画面には「時間を指定」「予約する」の丸と、「完結にする」などのチェック、予約のボタンがある。
      丸は**選ばれているかを見るだけ**で、選ぶのは作者。ページへ入る係（content/）はどれも変えない。
      （拡張の説明のページの options.js は、自分の設定のチェックを書くので対象にしない）
    */
    const 検体 = [
      [/\.checked\s*=(?!=)/, "radio.checked = true;"],
      [/\.defaultChecked\s*=(?!=)/, "radio.defaultChecked = true;"],
      [/\.selected\s*=(?!=)/, "option.selected = true;"],
      [/["']checked["']\s*[,\])]/, 'Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "checked");'],
      [/setAttribute|toggleAttribute/, 'radio.setAttribute("checked", "");'],
      [/showPicker/, "date.showPicker();"],
    ];
    const 係 = 拡張機能のソース().filter((f) => f.相対.startsWith("content/"));
    expect(係.map((f) => f.相対)).toContain("content/fill.js");
    expect(違反を探す(係, 規則だけ(検体))).toEqual([]);
    検体で自己検査(検体);

    // 表が「値を入れる欄」として指す物は、丸・チェック・ボタンを指していない。丸を指すのは、見るだけの chosen だけ
    const { SITES } = require("../content/sites.js");
    const 日時の画面 = SITES.filter((s) => s.schedule).map((s) => s.schedule);
    expect(日時の画面).toHaveLength(3);
    for (const s of 日時の画面) {
      const 入れる欄 = s.parts.map((p) => p.selector).concat(s.insertAt || []);
      for (const 選択子 of 入れる欄) {
        expect(選択子).toMatch(/^(?:input|select)[.[]/);
        expect(選択子).not.toMatch(/radio|checkbox|submit|button|scheduleMethod|name="reserve"|name="end"/);
      }
    }
    // chosen を使うのは fill.js の1か所で、選ばれているかを見るだけ
    const 貼り込み = 係.find((f) => f.相対 === "content/fill.js").中身;
    expect(貼り込み.match(/決まり\.chosen/g)).toHaveLength(1);
    expect(貼り込み).toMatch(/const 丸 = document\.querySelector\(決まり\.chosen\);/);
    for (const 行 of 貼り込み.split("\n").filter((l) => /丸(?![ぁ-ん])/.test(l) && !/const 丸 =/.test(l))) {
      expect(行.trim()).toMatch(/^if \(丸 && (?:丸\.checked !== true|見つけた\.every\(\(els\) => els\.length === 1\))\) \{$/);
    }
    // 欄に値を入れる前の最後の関門が、丸・チェック・ボタンを断る
    const { isSafeTarget } = require("../common/guard.js");
    for (const type of ["radio", "checkbox", "submit", "button", "image", "reset", "hidden", "password"]) {
      expect(isSafeTarget({ type }), type).toBe(false);
    }
  });

  it("手で打てない（読み取り専用の）欄へ値を入れてよいのは、なろうの予約の日付だけ（1.5.0）", () => {
    // 読み取り専用の欄には書かない、という関門（guard.js）は変えていない。日付を選ぶ部品の欄だけを、表で名指しして許す
    const { SITES } = require("../content/sites.js");
    const 許す = SITES.flatMap((s) => (s.schedule ? s.schedule.parts : [])).filter((p) => p.readOnlyOk);
    expect(許す.map((p) => p.selector)).toEqual(['input[name="reserve_date"]']);
    expect(require("../common/guard.js").isSafeTarget({ type: "text", readOnly: true })).toBe(false);
  });

  it("画像を落とす出来事（DragEvent）は、note の扉絵の1か所（content/fill.js の placeCover）だけ（1.3.0）", () => {
    /*
      1.3.0 の note の扉絵（作者の答え 2026-12-12「その形で作る」）。題の上の絵のボタンへ画像を「落とし」、
      切り抜きの画面まで出す。**ボタンは1つも押さない**（押しの規則は上のまま）。［保存］は作者が押す。
      落とす出来事は投稿・保存を起こさないが、ページの部品に出来事を送ることには変わりないので、場所を1か所に絞る。
    */
    const 検体 = [[/new\s+DragEvent\b/, 'el.dispatchEvent(new DragEvent("drop", init));']];
    const ソース = 拡張機能のソース();
    // fill.js の placeCover の中を外し、ほかに1つも無いこと
    const 外した = ソース.map((f) => {
      if (f.相対 !== "content/fill.js") return f;
      const 頭 = f.中身.indexOf("async function placeCover(");
      const 尻 = f.中身.indexOf("\n  }\n", 頭);
      expect(頭, "placeCover が見つからない").toBeGreaterThan(-1);
      expect(尻).toBeGreaterThan(頭);
      const 中 = f.中身.slice(頭, 尻);
      // placeCover の中では、落とす出来事を3つだけ（dragenter・dragover・drop）。押す・送るは書かない
      expect(中.match(/new\s+DragEvent\b/g)).toHaveLength(3);
      for (const 型 of ["dragenter", "dragover", "drop"]) {
        expect(中).toContain(`new DragEvent("${型}"`);
      }
      expect(中).not.toMatch(/\.click\s*\(|\.submit\s*\(|requestSubmit|MouseEvent|PointerEvent|KeyboardEvent/);
      return { 相対: f.相対, 中身: f.中身.slice(0, 頭) + f.中身.slice(尻) };
    });
    expect(違反を探す(外した, 規則だけ(検体))).toEqual([]);
    検体で自己検査(検体);
  });

  it("読み取り係は、ページの欄を書き換えず、変更の知らせも配らない（0.17.0。アルファポリスの作品の設定の画面は投稿のフォーム）", () => {
    /*
      0.17.0 から、読み取り係（content/read.js）はアルファポリスの作品の設定の画面で、タグの欄の値と
      連載の状態の選ばれた選択肢を**読む**。そこは投稿のフォームなので、読むだけで、値を書く・選び直す・
      変更の知らせ（input／change）を配る・焦点を移す、のどれもしない。押すほうは上の規則が見張る。
    */
    const 検体 = [
      [/\.value\s*=(?!=)/, 'input.value = "x";'],
      [/\.selectedIndex\s*=(?!=)/, "select.selectedIndex = 1;"],
      [/\.selected\s*=(?!=)/, "option.selected = true;"],
      [/\.checked\s*=(?!=)/, "box.checked = true;"],
      [/dispatchEvent/, 'el.dispatchEvent(new Event("change"));'],
      [/setAttribute|removeAttribute/, 'el.setAttribute("value", "x");'],
      [/\.focus\s*\(|\.blur\s*\(/, "el.focus();"],
    ];
    const 読み取り係 = 拡張機能のソース().filter((f) => f.相対 === "content/read.js");
    expect(読み取り係).toHaveLength(1);
    expect(違反を探す(読み取り係, 規則だけ(検体))).toEqual([]);
    検体で自己検査(検体);
  });

  it("認証情報（Cookie・セッション）に触るコードが1つも無い", () => {
    const 検体 = [
      [/document\s*\.\s*cookie/, "const c = document.cookie;"],
      [/chrome\s*\.\s*cookies/, "chrome.cookies.getAll({}, f);"],
      [/chrome\s*\.\s*webRequest/, "chrome.webRequest.onBeforeRequest.addListener(f);"],
    ];
    expect(違反を探す(拡張機能のソース(), 規則だけ(検体))).toEqual([]);
    検体で自己検査(検体);
  });

  it("文字列からコードを作って実行するコードが1つも無い", () => {
    // 封筒（＝母艦から来たJSON）の中身を、うっかり「実行できるもの」として扱わないため。
    // 貼り込み係がすることは、文字を欄へ入れることだけで、コードを作る必要はどこにも無い。
    const 検体 = [
      [/\beval\s*\(/, 'eval("1 + 1");'],
      [/new\s+Function\b/, 'const f = new Function("return 1");'],
      [/\bsetTimeout\s*\(\s*["'`]/, 'setTimeout("doIt()", 100);'],
    ];
    expect(違反を探す(拡張機能のソース(), 規則だけ(検体))).toEqual([]);
    検体で自己検査(検体);
  });

  it("HTMLを組み立ててページへ差し込むコードが1つも無い", () => {
    // 本文には作者が書いた任意の文字が入る。HTMLとして差し込むと、
    // 「<script>」を含む原稿が投稿ページの中で走ることになる（そしてページも壊れる）。
    // 貼り込み係は textContent と value しか使わない。
    const 検体 = [
      [/\.innerHTML\s*=/, "box.innerHTML = text;"],
      [/\.outerHTML\s*=/, "box.outerHTML = text;"],
      [/insertAdjacentHTML/, 'box.insertAdjacentHTML("beforeend", text);'],
      [/document\s*\.\s*write/, 'document.write("<b>x</b>");'],
    ];
    expect(違反を探す(拡張機能のソース(), 規則だけ(検体))).toEqual([]);
    検体で自己検査(検体);
  });

  it("ページへ要素を差し込むコードが1つも無い（0.8.0）", () => {
    // 作者の裁定（2026-09-23）：結果は Chrome の知らせで出し、**ページへHTMLを差し込まない**。
    // 0.7.x まではページの隅に結果の箱を差し込んでいた（content/fill.js の toast）。
    // 拡張のページ（説明のページ・受け渡しのページ）も、部品は HTML に書いておき、作らない。
    const 検体 = [
      [/createElement\s*\(/, 'const box = document.createElement("div");'],
      [/\.appendChild\s*\(/, "document.body.appendChild(box);"],
      [/\.insertBefore\s*\(/, "parent.insertBefore(box, first);"],
      [/insertAdjacentElement/, 'el.insertAdjacentElement("afterend", box);'],
      [/\.attachShadow\s*\(/, 'host.attachShadow({ mode: "closed" });'],
      [/\.(?:append|prepend|replaceWith|replaceChildren)\s*\(/, "document.body.append(box);"],
    ];
    expect(違反を探す(拡張機能のソース(), 規則だけ(検体))).toEqual([]);
    検体で自己検査(検体);
  });

  it("新しいタブや窓を開かない（0.8.0）", () => {
    // VS Code を呼ぶのは、いまのタブを vscode:// へ向けるだけ（background.js）。
    // タブや窓を増やす道は使わない——作者の画面を勝手に増やさない
    const 検体 = [
      [/chrome\s*\.\s*tabs\s*\.\s*create/, "chrome.tabs.create({ url });"],
      [/chrome\s*\.\s*windows\s*\.\s*create/, "chrome.windows.create({ url });"],
      [/window\s*\.\s*open\s*\(/, "window.open(url);"],
    ];
    /*
      1つだけの例外（作者の決定 2026-12-25「ヘルパーにも付ける」「お知らせにボタンを付ける」、決定の台帳 D0031・D0032。設計書11.3）：
      作者がお知らせの［Xで告知］を押したとき、文の入った X の公式の投稿画面を開く。広げないよう、その1行を字のまま名指しで外す。
      2027-01-02 に、アイコンの下の小窓の［Xで告知］を足した（作者の決定「アイコンの下の小窓にも出す」、D0397）。押す所は、この2つだけ。
    */
    const 許した行 = "chrome.tabs.create({ url: XPost.composeUrl(告知の文) }, () => void chrome.runtime.lastError);";
    const 裏方 = 拡張機能のソース().find((f) => f.相対 === "background.js").中身;
    expect(裏方.split(許した行)).toHaveLength(2);
    // その行は 告知を開く の中にだけあり、呼ぶのは、お知らせのボタンの受け口と、小窓のボタンの受け口の2か所だけ
    const 中 = (頭, 終わり) => 裏方.slice(裏方.indexOf(頭), 裏方.indexOf(終わり, 裏方.indexOf(頭)));
    expect(中("function 告知を開く(告知の文) {", "\n}")).toContain(許した行);
    expect(裏方.match(/告知を開く\(/g)).toHaveLength(3);
    expect(中("chrome.notifications.onButtonClicked.addListener(", "\n});")).toContain("告知を開く(告知の文);");
    expect(中('if (request.type === "bubble-xpost" && 拡張のページからか(sender, "bubble.html")', "\n  }")).toContain("告知を開く(request.text);");
    // 小窓が頼むのは、ボタンを押したときだけ
    const 小窓 = 拡張機能のソース().find((f) => f.相対 === "bubble.js").中身;
    expect(小窓.match(/bubble-xpost/g)).toHaveLength(1);
    expect(小窓).toMatch(/addEventListener\("click", \(\) => \{\s*chrome\.runtime\.sendMessage\(\{ type: "bubble-xpost"/);
    // 開く先は X の投稿画面だけ（組み立てる所は1か所）
    const 告知の係 = 拡張機能のソース().find((f) => f.相対 === "common/xPost.js").中身;
    expect([...告知の係.matchAll(/"https:\/\/[^"]*"/g)].map((m) => m[0])).toEqual(['"https://x.com/intent/tweet"']);
    const 外した = 拡張機能のソース().map((f) => (f.相対 === "background.js" ? { ...f, 中身: f.中身.replace(許した行, "") } : f));
    expect(違反を探す(外した, 規則だけ(検体))).toEqual([]);
    検体で自己検査(検体);
  });

  it("外へのリンクは統合小説執筆環境の案内（Marketplace と Open VSX）と問い合わせ先（Discord）だけで、押したときだけ開き、データを載せない（0.10.0。Open VSX は 0.14.2、Discord は 1.0.1）", () => {
    /*
      0.10.0 で、集計の下に統合小説執筆環境（Visual Studio Marketplace のページ）への案内を置いた
      （作者の方針、2026-09-23「詳しい分析は統合執筆開発環境に誘導」）。

      リンクを開くのは**作者が押したとき**のブラウザの動きで、この拡張がデータを送るのではない
      ——ただしそれが言えるのは、次の3つが守られているあいだだけなので、ここで見張る。
        - 外の場所を指すのは、決めた1本のリンクだけ（HTML・CSS の中の http(s):// はそれ以外に無い。
          外の字体・画像・スクリプト・スタイルを読み込めば、開いただけで通信が起きる）
        - そのリンクに、作者のデータ（作品ID・数）を載せない（URL は固定の文字で、スクリプトが組み立てない）
        - スクリプトからリンクの行き先・読み込み先を書き換えない（.href・.src への代入、location の書き換え）
    */
    /*
      0.14.2 で、同じ拡張機能の Open VSX のページを隣に並べた（作者の頼み 2026-10-31）。
      見張る決まりは変えない——外を指すのは**決めた固定の URL だけ**で、どちらも同じ作り（押したときだけ
      新しいタブ・どこから来たかを渡さない・データを載せない）。3本目を足すときは、ここで足す理由を書く。
    */
    /*
      1.0.1 で、3本目に問い合わせ先の Discord のサーバー「小説執筆部屋」の招待（期限なし、決まった1つ）を足した
      （作者の答え 2026-11-26「1.0.1 で説明のページにも足す」、母艦経由。全製品で問い合わせ先をそろえる）。
      作りは前の2本と同じ——押したときだけ新しいタブ・どこから来たかを渡さない・データを載せない。
    */
    /*
      1.1.0 で、4本目に同じサーバーの #不具合報告 のチャンネル（決まった1つ）を足した。障害報告用の記録を
      書き出したあとの［Discord で報告する］（作者の答え 2026-11-28「#不具合報告 へのリンクを足す」、母艦経由）。
      作りは前の3本と同じ。押したときにファイル名をクリップボードへ置くのは裏方の受け渡しのページの道で、リンクには載せない。
    */
    const 案内 = [
      "https://marketplace.visualstudio.com/items?itemName=nonahisa.novel-ai-assistant",
      "https://open-vsx.org/extension/nonahisa/novel-ai-assistant",
      "https://discord.gg/6pcuUaCMax",
      "https://discord.com/channels/1561045589142142976/1561059988237983790",
    ];
    const ページと見た目 = 拡張機能のソース().filter(({ 相対 }) => /\.(html|css)$/.test(相対));
    const 外の場所 = ページと見た目.flatMap(({ 相対, 中身 }) =>
      [...中身.matchAll(/https?:\/\/[^\s"'()<>]+/g)].map((m) => `${相対}: ${m[0]}`)
    );
    expect(外の場所).toEqual(案内.map((u) => `options.html: ${u.replace(/&/g, "&amp;")}`));
    // 決めたリンクは、どれも新しいタブで開き、どのページから来たかを渡さない
    const 説明のページ = ページと見た目.find((f) => f.相対 === "options.html").中身;
    for (const 先 of ["marketplace", "open-vsx", "discord\\.gg", "discord\\.com"]) {
      const リンク = 説明のページ.match(new RegExp(`<a\\s[^>]*href="https:\\/\\/${先}[^>]*>`));
      expect(リンク, 先).not.toBeNull();
      expect(リンク[0]).toMatch(/target="_blank"/);
      expect(リンク[0]).toMatch(/rel="noopener noreferrer"/);
    }
    // 新しいタブで開くリンクは、この4本だけ
    expect(ページと見た目.flatMap(({ 中身 }) => [...中身.matchAll(/target="_blank"/g)])).toHaveLength(4);

    const 書き換え = [
      [/\.href\s*=[^=]/, 'link.href = "https://example.com/?id=" + id;'],
      [/\.src\s*=[^=]/, 'img.src = "https://example.com/p.gif?d=" + d;'],
      [/\blocation\s*(?:\.\s*href\s*)?=[^=]/, 'location.href = "https://example.com/";'],
      [/\blocation\s*\.\s*(?:assign|replace)\s*\(/, 'location.assign("https://example.com/");'],
      [/@import\b|url\(\s*["']?https?:/, '@import url("https://fonts.example.com/a.css");'],
    ];
    // 1.1.0：障害報告用の記録の保存のリンクだけは、行き先に「拡張の中で作ったファイル」（blob:）を入れる。
    // 外の場所ではなく、作者が押したときにダウンロードのフォルダーへ保存されるだけ（下の「保存のリンク」が見張る）
    const 保存の行 = /\.href\s*=\s*URL\.createObjectURL\(/;
    const 外した = 拡張機能のソース().map((f) =>
      f.相対 === "options.js" ? Object.assign({}, f, { 中身: f.中身.split("\n").filter((l) => !保存の行.test(l)).join("\n") }) : f
    );
    expect(違反を探す(外した, 規則だけ(書き換え))).toEqual([]);
    検体で自己検査(書き換え);
  });

  it("保存のリンク（1.1.0。障害報告用の記録）：拡張の中で作ったファイルだけを、作者が押したときに保存させる", () => {
    /*
      作者の答え（2026-11-28「3つとも作る」、母艦経由。案は `<a download>` に Blob の URL）。downloads の権限は足さない。
        - Blob の URL を作るのは説明のページ（options.js）の1か所だけ
        - そのリンクは HTML に書いた download つきの <a> で、新しいタブで開かない。押すのは作者（.click() は上の規則が止める）
        - 中身は裏方が組んだ記録の字だけ（common/issueReport.js。数・札・決まった名前だけ）
    */
    const 作る = [[/URL\s*\.\s*createObjectURL/, "const u = URL.createObjectURL(blob);"]];
    expect(違反を探す(許したファイルを外す(拡張機能のソース(), ["options.js"]), 規則だけ(作る))).toEqual([]);
    検体で自己検査(作る);
    const 説明 = 拡張機能のソース().find((f) => f.相対 === "options.js").中身;
    expect([...説明.matchAll(/URL\s*\.\s*createObjectURL\s*\(/g)]).toHaveLength(1);
    expect([...説明.matchAll(/\.href\s*=\s*URL\.createObjectURL\(/g)]).toHaveLength(1);
    const ページ = 拡張機能のソース().find((f) => f.相対 === "options.html").中身;
    const リンク = ページ.match(/<a\s[^>]*id="save-issue-report"[^>]*>/);
    expect(リンク).not.toBeNull();
    expect(リンク[0]).toMatch(/\sdownload[\s=>]/);
    expect(リンク[0]).not.toMatch(/target=/);
    expect(リンク[0]).not.toMatch(/href=/);
  });

  it("拡張のページ（説明と集計）を開くのは裏方だけ（入れた直後と、作者が押した・選んだとき。0.10.0、0.11.0）", () => {
    const 開く = [[/openOptionsPage/, "chrome.runtime.openOptionsPage();"]];
    expect(違反を探す(許したファイルを外す(拡張機能のソース(), ["background.js"]), 規則だけ(開く))).toEqual([]);
    検体で自己検査(開く);
    const 裏方 = 拡張機能のソース().find((f) => f.相対 === "background.js").中身;
    // 開くのは2か所（入れた直後と、集計を開く関数）。3か所目が増えたら、勝手に開く道が増えたかを考え直す
    expect([...裏方.matchAll(/openOptionsPage\s*\(/g)]).toHaveLength(2);
    // 集計を開く関数を呼ぶのは2か所（0.11.0）：アイコンの右クリックの「集計を見る」と、
    // 「統合小説執筆環境へ渡す」を切っているときにアイコン・右クリックの項目を押したとき。どちらも作者の操作
    expect([...裏方.matchAll(/集計を開く\s*\(\s*\)/g)]).toHaveLength(3); // 定義の1つと、呼ぶ2か所
  });

  it("VS Code を呼ぶ場所は1つで、リンクにデータを載せない（0.8.0）", () => {
    // リンクは common/actions.js にだけ書き、タブを向けるのは background.js だけ。
    // リンクに ? や # を付けてデータを載せ始めたら、それは「通信しない」の引き直しである
    // （リンクは OS を通って VS Code へ渡り、履歴やログにも残る）
    const リンクの検体 = [[/vscode:\/\//, 'const u = "vscode://x/y";']];
    expect(
      違反を探す(許したファイルを外す(拡張機能のソース(), ["common/actions.js"]), 規則だけ(リンクの検体))
    ).toEqual([]);
    検体で自己検査(リンクの検体);

    const 向ける検体 = [[/chrome\s*\.\s*tabs\s*\.\s*update/, "chrome.tabs.update(id, { url });"]];
    expect(
      違反を探す(許したファイルを外す(拡張機能のソース(), ["background.js"]), 規則だけ(向ける検体))
    ).toEqual([]);
    検体で自己検査(向ける検体);

    const { VSCODE_IMPORT_URL } = require("../common/actions.js");
    expect(VSCODE_IMPORT_URL).toBe("vscode://nonahisa.novel-ai-assistant/import-reader-stats");
    expect(VSCODE_IMPORT_URL).not.toMatch(/[?#]/);
  });

  it("ページへコードを注入する仕組みは、押したタブへ同梱の係を入れる1か所だけ（1.2.0）", () => {
    // ページへ入る道は2つだけ：
    // 1. content_scripts（manifest の matches で範囲が見える形）
    // 2. 1.2.0 から：作者が押したときに Chrome がそのタブにだけくれる一時の許し（activeTab）で、
    //    裏方が押したタブへ**拡張に同梱したファイル**を入れる（chrome.scripting.executeScript の files）。
    //    作者の答え 2026-12-06「押したときだけ入る形」（note。入る範囲にサイトを足すと、使っている人の拡張が止まるため）。
    //    サイトへの許可（host_permissions）を持たないので、押していないタブ・ほかのページへは入れない。
    // 文字列のコード（code・func）・ページの世界での実行（world）・後から登録する道（registerContentScripts）・
    // デバッガは使わない。
    const ソース = 拡張機能のソース();
    const 使った所 = ソース.filter(({ 中身 }) => /chrome\s*\.\s*scripting/.test(中身)).map(({ 相対 }) => 相対);
    expect(使った所).toEqual(["background.js"]);
    const 裏方 = ソース.find(({ 相対 }) => 相対 === "background.js").中身;
    expect((裏方.match(/chrome\s*\.\s*scripting\s*\.\s*executeScript\s*\(/g) || []).length).toBe(1);
    const 呼び出し = /chrome\s*\.\s*scripting\s*\.\s*executeScript\s*\(\s*\{([\s\S]*?)\}\s*\)/.exec(裏方)[1];
    expect(呼び出し).toMatch(/\bfiles\s*:/);
    expect(呼び出し).not.toMatch(/\b(func|code|args|world|injectImmediately)\s*:/);
    // 入れるのは拡張の中のファイルだけ（外のアドレスを書かない）
    for (const f of 呼び出し.match(/"([^"]+)"/g) || []) {
      expect(f).toMatch(/^"(common|content)\/[\w]+\.js"$/);
    }
    // 1.4.0：入れるファイルの並びは、名前つきの1か所（押したときに入れる係。貼り込み用・note のバックアップ用）に置いた。
    // 呼び出しの files はその並びを受けるだけなので、並びの中身も拡張の中のファイルだけかを見る
    const 並び = /const 押したときに入れる係 = \{([\s\S]*?)\n\};/.exec(裏方);
    expect(並び).not.toBeNull();
    const 並びの名 = 並び[1].match(/"([^"]+)"/g) || [];
    expect(並びの名.length).toBeGreaterThan(0);
    for (const f of 並びの名) {
      expect(f).toMatch(/^"(common|content)\/[\w]+\.js"$/);
    }
    expect(呼び出し).toMatch(/\bfiles\s*:\s*押したときに入れる係\s*\[/);
    const 検体 = [
      [/chrome\s*\.\s*scripting\s*\.\s*(registerContentScripts|updateContentScripts|insertCSS)/, "chrome.scripting.registerContentScripts([]);"],
      [/tabs\s*\.\s*executeScript/, "browser.tabs.executeScript({ code });"],
      [/chrome\s*\.\s*debugger/, "chrome.debugger.attach(t, v);"],
    ];
    expect(違反を探す(ソース, 規則だけ(検体))).toEqual([]);
    検体で自己検査(検体);
    // サイトへの許可を持たない（持つと、押していないタブへも入れられてしまう）
    const manifest = manifestを読む();
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.optional_host_permissions).toBeUndefined();
  });

  it("ページと窓越しにやり取りするコードが1つも無い", () => {
    // postMessage はページ側のスクリプトと会話する口。
    // 送れば原稿がページのJavaScriptへ渡り（＝集めない約束が崩れ）、
    // 受ければページ側から貼り込みを起こせてしまう（＝作者の明示操作1回の約束が崩れる）。
    const 検体 = [
      [/postMessage\s*\(/, 'window.postMessage({ body }, "*");'],
      [
        /addEventListener\s*\(\s*["']message["']/,
        'window.addEventListener("message", (e) => fill(e.data));',
      ],
      [/\bonmessage\s*=/, "window.onmessage = (e) => fill(e.data);"],
      [/chrome\s*\.\s*runtime\s*\.\s*connect/, 'chrome.runtime.connect({ name: "x" });'],
    ];
    expect(違反を探す(拡張機能のソース(), 規則だけ(検体))).toEqual([]);
    検体で自己検査(検体);
  });

  it("権限は最小のまま（増やすときは、この期待値ごと考え直す）", () => {
    const manifest = manifestを読む();
    /*
      0.2.0 で clipboardWrite が増えた。**意図して増やした**もので、
      読者の反応（6.79.7）を母艦へ渡す道がクリップボードしか無いため
      ——通信を1本も発しない約束を保ったまま渡すには、これが唯一の口である。
      増やすときは、この期待値と README の権限の表を必ず一緒に直すこと。

      0.8.0 で3つ増えた（作者の依頼、2026-09-23「アイコンクリック、もしくは右クリックメニュー
      だけで実行」「終わったら通知」）。
        - notifications … 押した結果を Chrome の知らせで出すため（作者の依頼）。ポップアップが
                          無くなり、ページの中にも出さない（ページへHTMLを差し込まない約束）ので、
                          ほかに出す場所が無い
        - contextMenus  … 右クリックの項目のため（作者の依頼）
        - offscreen     … 実装の都合で足した（作者の依頼には無い。リーダーの判断待ち）。
                          ポップアップが無くなると、クリップボードに触れる拡張のページが無くなる。
                          裏方（service worker）はクリップボードに触れないので、画面に出ない
                          拡張のページ（offscreen.html）を押したときだけ開いて、そこで読み書きする。
                          インストール時の警告に出ない権限で、ページにもサイトにも入らない
      **tabs は足していない**（全部のタブのURLが読める）。アイコンの印は、この拡張が入るページ
      （content_scripts の matches）からの「開いた」の知らせで付ける。

      0.9.0 で storage が増えた（作者の依頼、2026-09-23「キャッシュして渡すことはできないでしょうか？」）。
        - storage       … ご自分の作品の読者の反応を、拡張の中（chrome.storage.local）へ溜めるため。
                          **拡張の中の保存で、通信ではない**。使ってよいのは local だけで、sync（Google の
                          アカウントを通って別のパソコンへ届く＝送ることになる）と session は使わない
                          （下の「溜めるのは、拡張の中の保存だけ」が見張る）。インストール時の警告に出ない権限
      unlimitedStorage は足さない——溜める量は common/stash.js の上限で抑える。

      1.2.0 で scripting が増えた（作者の答え 2026-12-06「押したときだけ入る形」。note）。
        - scripting     … 作者が押したタブにだけ、拡張に同梱した貼り込みの係を入れるため（background.js の1か所。
                          上の「ページへコードを注入する仕組みは…1か所だけ」が見張る）。入れる先は activeTab が
                          押したタブにだけくれる一時の許しで決まり、host_permissions を持たないので、ほかのページへは入れない。
                          入る範囲（content_scripts.matches）に note を足すと、使っている人の拡張が承認し直すまで止まるため、
                          こちらを選んだ。インストール時の警告に出ない権限
    */
    expect(manifest.permissions).toEqual([
      "clipboardRead",
      "clipboardWrite",
      "activeTab",
      "notifications",
      "contextMenus",
      "offscreen",
      "storage",
      "scripting",
    ]);
    // 足さないと決めた権限（0.8.0 の見直しで、名指しでも確かめる。0.9.0 で storage を外し unlimitedStorage を足した。
    // 1.2.0 で scripting を外した——足したのは作者の答えによる）
    for (const 足さない of ["tabs", "<all_urls>", "unlimitedStorage", "cookies", "webRequest", "debugger"]) {
      expect(manifest.permissions, 足さない).not.toContain(足さない);
    }
    // host_permissions は置かない。ページへ入る範囲は content_scripts の matches が唯一の指定。
    expect(manifest.host_permissions).toBeUndefined();
    // 外のサイトやページから、この拡張へ話しかけられる口を開けない。
    expect(manifest.externally_connectable).toBeUndefined();
    // 拡張の中のファイルを、ページから読める場所に置かない。
    expect(manifest.web_accessible_resources).toBeUndefined();
  });

  it("ページへ入る範囲は、対応サイトの投稿まわりだけ", () => {
    const manifest = manifestを読む();
    const matches = manifest.content_scripts.flatMap((c) => c.matches);
    expect(matches.length).toBeGreaterThan(0);
    for (const m of matches) {
      // 全サイト（<all_urls> や https://*/*）へ入らない。
      expect(m).not.toBe("<all_urls>");
      expect(m.startsWith("https://")).toBe(true);
      expect(/^https:\/\/\*/.test(m)).toBe(false);
    }
  });
});

describe("ページから集めない（6.79.7 の枠に言い直した一線）", () => {
  /*
    0.1.0 の約束は「ページから何も集めない」だった。0.2.0 で、設計書6.79.7 が
    許した**作者自身の管理画面の読み取り**を足したので、言い直す。

      集めてよいのは content/read.js だけ／読むのはラベルと数の組だけ／
      読んだものの行き先はクリップボードだけ（保存もしない・送らないは従来どおり）

    0.9.0 で作者の依頼により、行き先に「拡張の中の溜まり（chrome.storage.local）」が加わった。
    送らないは従来どおり。溜めるのは裏方だけで、sync は使わない。

    「読み取りを足した」を口実に、他のファイルがページの文字を読み始めていないか、
    読んだものが別の行き先へ流れていないかを、ここで見張る。
  */

  it("封筒（novelai-stats）を組み立てるのは、読み取り係だけ", () => {
    /*
      0.9.0 で common/stash.js を許した。溜めるときに「読み取り係が作ったデータか」を目印で確かめ、
      渡すときに**束の目印（novelai-stats-bundle）で包む**ためで、1件ずつのデータ（数の中身）は作らない
      ——読み取り係が作ったものを、そのまま並べるだけ（test/stash.test.js が束の中身を見る）。
    */
    const 検体 = [[/novelai-stats/, 'const e = { "novelai-stats": 1 };']];
    expect(
      違反を探す(許したファイルを外す(拡張機能のソース(), ["content/read.js", "common/stash.js"]), 規則だけ(検体))
    ).toEqual([]);
    検体で自己検査(検体);
    // 束の係は、1件ずつのデータの中身（行の scope・数の metrics）を組み立てていない
    const 束の係 = 拡張機能のソース().find((f) => f.相対 === "common/stash.js");
    expect(束の係).toBeDefined();
    expect(束の係.中身).not.toMatch(/\b(scope|metrics)\s*:/);
  });

  it("公募の一覧の封筒（novelai-contests）を組み立てるのは、公募の読み取り係だけ（0.12.0）", () => {
    const 検体 = [[/novelai-contests/, 'const e = { "novelai-contests": 1 };']];
    expect(
      違反を探す(許したファイルを外す(拡張機能のソース(), ["content/contestRead.js"]), 規則だけ(検体))
    ).toEqual([]);
    検体で自己検査(検体);
  });

  it("章立ての封筒（novelai-chapters）を組み立てるのは、章立ての読み取り係だけ（0.13.0）", () => {
    const 検体 = [[/novelai-chapters/, 'const e = { "novelai-chapters": 1 };']];
    expect(
      違反を探す(許したファイルを外す(拡張機能のソース(), ["content/chapterRead.js"]), 規則だけ(検体))
    ).toEqual([]);
    検体で自己検査(検体);
  });

  it("自分の作品の一覧の封筒を組み立てるのは1か所だけで、なろう本体・ネオページは読まない（D0215）", () => {
    const 検体 = [[/novelai-own-works/, 'const e = { "novelai-own-works": 1 };']];
    // messages.js は説明の注記だけ、background.js は案内の注記だけ（組み立ては common/ownWorks.js）
    expect(違反を探す(許したファイルを外す(拡張機能のソース(), ["common/ownWorks.js", "common/actions.js", "background.js"]), 規則だけ(検体))).toEqual([]);
    検体で自己検査(検体);
    // 一覧を読める画面は、本人しか開けないアルファポリスの作品管理の一覧だけ
    const 一覧 = require("../content/statsSites.js").STATS_SITES.flatMap((s) => (s.readPages || []).filter((p) => p.multiWork).map((p) => [s.id, p.kind, p.ownerOnly]));
    expect(一覧).toEqual([["alphapolis", "list", true]]);
  });

  it("章立ての読み取り係は、カクヨムの作品管理の画面にだけ入り、数（PV・応援）を封筒へ入れない（0.13.0）", () => {
    const manifest = manifestを読む();
    const 入る = manifest.content_scripts.filter((c) => (c.js || []).includes("content/chapterRead.js"));
    expect(入る).toHaveLength(1);
    expect(入る[0].matches).toEqual(["https://kakuyomu.jp/my/works/*"]);
    // 章立ての組には、ほかの係を入れない（貼り込み・読者の反応の読み取りは1つ目の組の仕事）
    expect(入る[0].js).toEqual(["content/chapterRead.js"]);
    // 封筒に入れるのは題と大見出しだけ。数の欄の名前を書いていない
    const 係 = 拡張機能のソース().find((f) => f.相対 === "content/chapterRead.js");
    expect(係).toBeDefined();
    expect(係.中身).not.toMatch(/\b(metrics|pv|likes|bookmarks|comments)\s*:/);
    // 保存にも触れない（溜めない）
    expect(係.中身).not.toMatch(/chrome\s*\.\s*storage/);
  });

  it("公募の読み取り係は、公募の一覧の3ページにだけ入る（投稿サイト・管理画面には入らない。0.12.0）", () => {
    const manifest = manifestを読む();
    const 入る = manifest.content_scripts.filter((c) => (c.js || []).includes("content/contestRead.js"));
    expect(入る).toHaveLength(1);
    expect(入る[0].matches).toEqual([
      "https://creative-story.net/bungakusyou/",
      "https://creative-story.net/bungakusyou/?*",
      "https://creative-story.net/202111contest/",
      "https://creative-story.net/202111contest/?*",
      "https://tsukuritemirai.com/kobo/novel/",
      "https://tsukuritemirai.com/kobo/novel/?*",
    ]);
    // 投稿画面の貼り込み係・読者の反応の読み取り係は、公募の一覧のページへ入らない
    expect(入る[0].js).not.toContain("content/fill.js");
    expect(入る[0].js).not.toContain("content/read.js");
  });

  it("貼り込み係が外へ出すのは、話の編集画面の題の欄の字だけ（0.20.0。一線の引き直し）", () => {
    /*
      0.20.0 で引き直した（作者の答え 2026-11-05「題も添える」）：投稿したあとの話の番号の封筒（novelai-posted）に、
      話の編集画面の**題の欄の字**を添える。読むのは貼り込み係（content/fill.js）の readEpisodeTitle だけで、
      編集画面のアドレス・投稿フォームの中・サイト固有の形で当たった題の欄・200字まで、のときだけ。本文の欄は読まない。
      ここでは、貼り込み係が裏方へ返す・送るものが次の3つに限られることを見張る：
        - 受け取ったことの返事 { accepted: true }
        - 貼り込みの結果 { type: "fill-result", … }（文は自分の文言）
        - 題の欄の字 { title }
    */
    const 係 = 拡張機能のソース().find((f) => f.相対 === "content/fill.js");
    expect(係).toBeTruthy();
    const 返事 = 係.中身.match(/sendResponse\([^)]*\)/g) || [];
    expect(返事.sort()).toEqual(["sendResponse({ accepted: true })", "sendResponse({ title })"].sort());
    const 送り = 係.中身.match(/sendMessage\(\s*\{\s*type:\s*"[^"]+"/g) || [];
    expect(送り.map((x) => /"([^"]+)"/.exec(x)[1])).toEqual(["fill-result"]);
    // 題を読む関数は本文の欄に触れない・200字で切る・strict の当たりだけ
    const 始め = 係.中身.indexOf("function readEpisodeTitle(");
    const 終わり = 係.中身.indexOf("chrome.runtime.onMessage.addListener", 始め);
    expect(始め).toBeGreaterThan(-1);
    const 本体 = 係.中身.slice(始め, 終わり);
    expect(本体).not.toMatch(/fields\.body/);
    expect(本体).toMatch(/editPagePatterns/);
    expect(本体).toMatch(/kind !== "strict"/);
    expect(本体).toMatch(/slice\(0, 題の上限\)/);
    expect(係.中身).toMatch(/const 題の上限 = 200;/);
  });

  it("note のバックアップの係は、読むだけ（書き換え・押す・送る・見張る・ページを開く を持たない。1.4.0）", () => {
    const 係 = 拡張機能のソース().filter((f) => f.相対 === "content/noteBackupRead.js");
    expect(係).toHaveLength(1);
    const 検体 = [
      [/\.value\s*=(?!=)/, 'input.value = "x";'],
      [/dispatchEvent/, 'el.dispatchEvent(new Event("change"));'],
      [/\.click\s*\(/, "a.click();"],
      [/setAttribute|removeAttribute|appendChild|insertBefore|\.remove\s*\(/, 'el.setAttribute("x", "y");'],
      [/scrollTo|scrollBy|scrollIntoView/, "window.scrollTo(0, 9999);"],
      [/location\s*\.\s*(?:href\s*=|assign|replace)|window\s*\.\s*open/, 'location.href = "x";'],
      [/MutationObserver|setInterval|setTimeout/, "setInterval(f, 100);"],
      [/chrome\s*\.\s*(?:storage|runtime\s*\.\s*sendMessage)/, "chrome.storage.local.set({});"],
    ];
    expect(違反を探す(係, 規則だけ(検体))).toEqual([]);
    検体で自己検査(検体);
  });

  it("ページの文字を読むのは、読み取り係と貼り込み係だけ", () => {
    /*
      貼り込み係（fill.js）が読むのは「欄が空か」の判定だけで、外へは出さない。
      読み取り係（read.js）だけが、読んだ数を封筒にして持ち出す。
      ここに3つ目のファイルが増えたら、それは一線の引き直しであって、
      「ついでの実装」ではない。
    */
    /*
      代入（`el.textContent = "…"`）は読み取りではないので外す。
      **空白を否定の先読みの中へ入れておく**——外に出すと、`\s*` が0文字に
      戻れてしまい、代入まで「読み取り」として拾ってしまう（最初に書いたとき、
      実際に popup.js の `status.textContent = text;` で落ちた）。
    */
    /*
      0.12.0 で3つ目を足した：公募の一覧の読み取り係（content/contestRead.js。作者の依頼 2026-09-23
      「コンテストの読み込み機能が欲しい」）。**一線の引き直しとして足した**——読むのは
      誰でも見られる公募の一覧のページ（manifest の2つ目の content_scripts の3ページだけ）の、
      公募の枠の中の文で、作者が押したときに1回だけ読み、クリップボードへ置くだけ（溜めない）。
      読者の反応の読み取り係（read.js）の「ラベルと数の組だけ」の枠は、そのまま変えていない。

      0.13.0 で4つ目を足した：章立ての読み取り係（content/chapterRead.js。作者の問い 2026-09-23
      「なろうやカクヨムのバックアップから章立ては読み取れませんでしたか？」）。**一線の引き直しとして足した**
      ——読むのはご自分の作品の管理画面（カクヨムの /my/works/作品ID。ログインした本人しか開けない）の、
      **話の題と大見出しの字だけ**。作者が右クリックの項目を押したときに1回だけ読み、クリップボードへ置くだけ
      （溜めない）。数は読まない（下の「章立ての読み取り係は…」が見張る）。

      1.4.0 で5つ目を足した：note のバックアップの読み取り係（content/noteBackupRead.js）。**一線の引き直しとして足した**
      ——作者の直の一言（2026-12-13）「私が開いた画面で押したときだけ既存の記事とマガジンの一覧を読む」。読むのは note の4つの画面
      （自分の記事の一覧・マガジンの一覧・マガジン・記事の公開画面。common/noteBackup.js の classifyNotePage）の1画面だけで、
      作者が押したときに1回だけ読み、クリップボードへ置くだけ（溜めない）。下の「note のバックアップの係は…」が見張る。
    */
    const 読み取りの形 = /\.(?:textContent|innerText)(?!\s*=[^=])/;
    const 検体 = [[読み取りの形, 'const t = el.textContent;']];
    expect(
      違反を探す(
        許したファイルを外す(拡張機能のソース(), [
          "content/read.js",
          "content/fill.js",
          "content/contestRead.js",
          "content/chapterRead.js",
          "content/noteBackupRead.js",
        ]),
        規則だけ(検体)
      )
    ).toEqual([]);
    検体で自己検査(検体);
    // 書き込み（画面に文字を出す）は禁じていない——出すのは自分の文言だけなので
    expect(読み取りの形.test("status.textContent = text;")).toBe(false);
  });

  it("読んだものの行き先は、拡張の中の溜まりとクリップボードだけ", () => {
    // クリップボードへ置くのは、画面に出ない受け渡しのページ（offscreen.js）だけ（0.8.0。
    // 0.7.x まではポップアップだった）。作者がアイコンか右クリックを押した流れの中でだけ開く。
    // 0.9.0 から、拡張の中の溜まり（chrome.storage.local）にも行く。そちらは下の「溜めるのは…」が見張る
    const 検体 = [
      [/execCommand\s*\(\s*["']copy["']/, 'document.execCommand("copy");'],
      [/execCommand\s*\(\s*["']paste["']/, 'document.execCommand("paste");'],
    ];
    expect(違反を探す(許したファイルを外す(拡張機能のソース(), ["offscreen.js"]), 規則だけ(検体))).toEqual(
      []
    );
    検体で自己検査(検体);
    // navigator.clipboard は、どこでも使わない（受け渡しのページは execCommand で足りる）。
    // 使う場所を増やすと、ページの中（content script）からクリップボードへ触れる道が開く
    const どこでも = [
      [/navigator\s*\.\s*clipboard\s*\.\s*writeText/, "navigator.clipboard.writeText(json);"],
      [/navigator\s*\.\s*clipboard\s*\.\s*readText/, "navigator.clipboard.readText();"],
    ];
    expect(違反を探す(拡張機能のソース(), 規則だけ(どこでも))).toEqual([]);
    検体で自己検査(どこでも);
  });

  it("溜めるのは、拡張の中の保存（chrome.storage.local）だけ。触るのは裏方だけ（0.9.0）", () => {
    /*
      0.8.x までは「どこにも溜めない」だった。0.9.0 で作者の依頼（2026-09-23「キャッシュして渡す」）により、
      ご自分の作品の読者の反応を拡張の中へ溜めるようにした。一線を引き直す：
        - 溜める場所は chrome.storage.local だけ。**sync は使わない**（Google のアカウントを通って
          ほかのパソコンへ届く＝送ることになる）。session・managed も使わない
        - ページの保存（localStorage・sessionStorage・indexedDB・Cache）は使わない。投稿サイトの
          ページの中の保存は、そのサイトのスクリプトから読めてしまう
        - 保存に触るのは裏方（background.js）だけ。説明のページもページ側も、裏方へ頼む
    */
    const どこでも = [
      [/\blocalStorage\b/, 'localStorage.setItem("stats", json);'],
      [/\bsessionStorage\b/, 'sessionStorage.setItem("stats", json);'],
      [/\bindexedDB\b/, 'const db = indexedDB.open("stats");'],
      [/\bcaches\s*\.\s*open\b/, 'caches.open("stats");'],
      [/chrome\s*\.\s*storage\s*\.\s*(?!local\b)\w+/, "chrome.storage.sync.set({ stats });"],
      [/chrome\s*\.\s*storage\s*\[/, 'chrome.storage["sync"].set({ stats });'],
    ];
    expect(違反を探す(拡張機能のソース(), 規則だけ(どこでも))).toEqual([]);
    検体で自己検査(どこでも);
    // local を「使ってよい」側に分けていること（sync だけを拾い、local は拾わない）
    expect(/chrome\s*\.\s*storage\s*\.\s*(?!local\b)\w+/.test("chrome.storage.local.get(k)")).toBe(false);

    // local でも、読み書きするのは裏方だけ
    const 裏方だけ = [[/chrome\s*\.\s*storage/, "chrome.storage.local.set({ stats });"]];
    expect(違反を探す(許したファイルを外す(拡張機能のソース(), ["background.js"]), 規則だけ(裏方だけ))).toEqual([]);
    検体で自己検査(裏方だけ);
    // 裏方は、local を実際に使っている（使っていないのに許しているなら、許す理由が無い）
    const 裏方 = 拡張機能のソース().find((f) => f.相対 === "background.js");
    expect(裏方.中身).toMatch(/chrome\.storage\.local\.(get|set)\(/);
  });

  it("ページを見張らない（作者の操作1回につき1回だけ動く）", () => {
    // 開いているだけで数字を拾い続ける作りは、6.79.2-4 の一線を越える。
    const 検体 = [
      [/\bMutationObserver\b/, "new MutationObserver(f).observe(document.body, {});"],
      [/\bsetInterval\s*\(/, "setInterval(read, 1000);"],
      [/\brequestIdleCallback\s*\(/, "requestIdleCallback(read);"],
    ];
    expect(違反を探す(拡張機能のソース(), 規則だけ(検体))).toEqual([]);
    検体で自己検査(検体);
  });
});

describe("サイトの表", () => {
  const { SITES, siteById } = require("../content/sites.js");

  it("対応サイトはカクヨム・アルファポリス・note・なろう・ネオページ。なろうとネオページは押したときだけ入り、投稿の画面のほかには何もしない", () => {
    // note は 1.2.0（作者の答え 2026-12-06「規約を確かめた上で作ってください」。規約の原文は設計書3章）
    expect(SITES.map((s) => s.id)).toEqual(["kakuyomu", "alphapolis", "note", "narou", "neopage"]);
    // ネオページ（作者の決定 2026-11-17・2026-12-30）。なろうと同じ形で、開いただけでは入らず、読み取りの表にも無い
    const ネオページ = siteById("neopage");
    expect([ネオページ.injectOnPress, ネオページ.scopeRequired, ネオページ.exactHost]).toEqual([true, true, true]);
    expect([ネオページ, ネオページ.newWork].flatMap((x) => Object.values(x.fields)).flatMap((f) => f.selectors.generic)).toEqual([]);
    expect(JSON.stringify(manifestを読む().content_scripts)).not.toContain("neopage");
    expect(JSON.stringify(require("../content/statsSites.js").STATS_SITES.map((s) => s.hosts))).not.toContain("neopage");
    expect(siteById("kakuyomu").supported).toBe(true);
    expect(siteById("alphapolis").supported).toBe(true);
    expect(siteById("note").supported).toBe(true);
    // 1.5.0 で、なろうの貼り込みを作った（作者の決定 2026-12-27。それまでは supported: false の枠だけだった。設計書3章）。
    // 枠を外した代わりに、入り方と範囲をここで固定する
    const なろう = siteById("narou");
    expect(なろう.supported).toBe(true);
    expect(なろう.injectOnPress).toBe(true);
    expect(なろう.scopeRequired).toBe(true);
    // 読者のページ（ncode）・ランキング（yomou）など、下位のドメインは含めない
    expect(なろう.hosts).toEqual(["syosetu.com"]);
    expect(なろう.exactHost).toBe(true);
    // どのページにもありそうな形の見当を持たない
    expect(Object.values(なろう.fields).flatMap((f) => f.selectors.generic)).toEqual([]);
    // 開いただけで入る範囲には足さない。読み取りの表にも無い
    expect(JSON.stringify(manifestを読む().content_scripts)).not.toContain("syosetu.com");
    expect(JSON.stringify(require("../content/statsSites.js").STATS_SITES.map((s) => s.hosts))).not.toContain("syosetu.com");
  });

  it("対応サイトには本文欄の指定が要る（欄の指定漏れで黙って違う欄に入れない）", () => {
    for (const site of SITES.filter((s) => s.supported)) {
      expect(site.fields.body.selectors.strict.length).toBeGreaterThan(0);
      expect(site.postPagePatterns.length).toBeGreaterThan(0);
    }
  });

  it("欄のセレクタは、厳密と汎用に分けてある（汎用で当たったら確認を出すため）", () => {
    for (const site of SITES.filter((s) => s.supported)) {
      for (const 欄 of Object.values(site.fields)) {
        expect(Array.isArray(欄.selectors.strict)).toBe(true);
        expect(Array.isArray(欄.selectors.generic)).toBe(true);
      }
    }
  });

  it("欄を探す起点が決めてある（ページ全体を当てにいかない）", () => {
    for (const site of SITES.filter((s) => s.supported)) {
      expect(Array.isArray(site.formScopes)).toBe(true);
      expect(site.formScopes.length).toBeGreaterThan(0);
    }
  });
});
