import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

/**
 * note の画面から、バックアップの材料を読む係（content/noteBackupRead.js。1.4.0）。
 * 作者の直の一言（2026-12-13）「私が開いた画面で押したときだけ既存の記事とマガジンの一覧を読む」。
 * 偽のページは、2026-12-13 に作者の Chrome で読んだ形だけを真似る（docs/実装の残り.md の「本物の画面の形」）。
 */
const ルート = join(dirname(fileURLToPath(import.meta.url)), "..");

function 要素(tag, attrs = {}, 子 = [], 字 = "") {
  const el = {
    tagName: tag.toUpperCase(),
    children: 子,
    parentElement: null,
    value: attrs.value || "",
    innerHTML: attrs.innerHTML || "",
    getAttribute: (n) => (Object.prototype.hasOwnProperty.call(attrs, n) ? String(attrs[n]) : null),
    get textContent() {
      // 本物の DOM と同じく、要素の間に空白を足さない
      return 字 + 子.map((c) => c.textContent).join("");
    },
    querySelectorAll(sel) {
      const 結果 = [];
      const 合う = (c) =>
        sel.split(",").some((s) => {
          s = s.trim();
          if (s === "*") return true;
          const m = /^([a-z0-9]+)?(?:\[([a-z-]+)(?:="([^"]*)")?\])?(?:\.([\w-]+))?$/.exec(s);
          if (!m) return false;
          if (m[1] && c.tagName !== m[1].toUpperCase()) return false;
          if (m[2] && (c.getAttribute(m[2]) === null || (m[3] !== undefined && c.getAttribute(m[2]) !== m[3]))) return false;
          if (m[4] && !String(c.getAttribute("class") || "").split(" ").includes(m[4])) return false;
          return true;
        });
      const 潜る = (p) => {
        for (const c of p.children) {
          if (合う(c)) 結果.push(c);
          潜る(c);
        }
      };
      潜る(el);
      return 結果;
    },
    querySelector(sel) {
      return el.querySelectorAll(sel)[0] || null;
    },
  };
  for (const c of 子) c.parentElement = el;
  return el;
}

function 読む(ページ, url) {
  const 場 = { console, URL, document: ページ, location: new URL(url) };
  場.globalThis = 場;
  vm.createContext(場);
  for (const f of ["common/richText.js", "common/noteBackup.js", "content/noteBackupRead.js"]) {
    vm.runInContext(readFileSync(join(ルート, f), "utf8"), 場, { filename: f });
  }
  return 場.NPHNoteBackupRead.readNotePage(url);
}

const 記事の行 = (id, 題, 状態, 日, 公開 = true) =>
  要素("li", {}, [
    要素("div", {}, [
      ...(公開 ? [要素("a", { href: `https://note.com/project_hisa/n/${id}` })] : []),
      要素("div", {}, [要素("h3", {}, [], 題), 要素("div", {}, [要素("span", {}, [], 状態), 要素("span", {}, [], 日)])]),
    ]),
  ]);

describe("自分の記事の一覧（https://note.com/notes）", () => {
  it("公開中の記事だけ、番号・題・日時を読む（下書きは番号が無いので渡さない。作者の答え）", () => {
    const ページ = 要素("html", {}, [
      要素("main", {}, [
        要素("h2", {}, [], "記事一覧"),
        要素("ul", {}, [
          記事の行("ncfafbcdfc19e", "【試し】下書き", "下書き", "2026年12月12日 17:17", false),
          記事の行("n1f45b71f797f", "サポートAI常駐型ディスコード始めました", "公開中", "2026年11月28日 16:16"),
        ]),
      ]),
    ]);
    const r = 読む(ページ, "https://note.com/notes");
    expect(r).toEqual({
      ok: true,
      kind: "list",
      data: {
        account: "project_hisa",
        articles: [{ id: "n1f45b71f797f", title: "サポートAI常駐型ディスコード始めました", date: "2026年11月28日 16:16" }],
      },
    });
  });

  it("画面の頭の「52 記事」を読み、知らせのためだけに添える（data には入れない。1.5.0）。題の中の字や、数が2つに割れるときは添えない", () => {
    const 一覧 = (...頭) =>
      読む(要素("html", {}, [要素("main", {}, [...頭, 要素("ul", {}, [記事の行("n1f45b71f797f", "3 記事", "公開中", "2026年11月28日 16:16")])])]), "https://note.com/notes");
    const r = 一覧(要素("div", {}, [要素("span", {}, [], "1,052"), 要素("span", {}, [], " 記事")]));
    expect(r.screenTotal).toBe(1052);
    expect(JSON.stringify(r.data)).not.toContain("1052");
    expect("screenTotal" in 一覧()).toBe(false);
    expect("screenTotal" in 一覧(要素("p", {}, [], "52 記事"), 要素("p", {}, [], "7 記事"))).toBe(false);
  });
});

describe("マガジンの一覧（https://note.com/<アカウント>/magazines）", () => {
  it("そのアカウントのマガジンの番号・名前・件数を読む", () => {
    const ページ = 要素("html", {}, [
      要素("main", {}, [
        要素("div", {}, [要素("a", { href: "https://note.com/project_hisa/m/mff7bf9fbbecd" }), 要素("h3", {}, [], "小説論"), 要素("span", {}, [], "50件")]),
        要素("div", {}, [要素("a", { href: "https://note.com/project_hisa/m/m0051e22cf421" }), 要素("h3", {}, [], "自作小説連動企画")]),
        要素("div", {}, [要素("a", { href: "https://note.com/someone/m/m111111111111" }), 要素("h3", {}, [], "他人のマガジン")]),
      ]),
    ]);
    const r = 読む(ページ, "https://note.com/project_hisa/magazines");
    expect(r.data).toEqual({
      account: "project_hisa",
      magazines: [
        { id: "mff7bf9fbbecd", title: "小説論", count: 50 },
        { id: "m0051e22cf421", title: "自作小説連動企画" },
      ],
    });
  });
});

describe("件数「N件」は、ほかの字とくっつけて読まない（2026-12-23）", () => {
  const 一覧 = (子) =>
    読む(
      要素("html", {}, [要素("main", {}, [要素("div", {}, [要素("a", { href: "https://note.com/project_hisa/m/mff7bf9fbbecd" }), ...子])])]),
      "https://note.com/project_hisa/magazines"
    ).data.magazines[0];

  it("題の終わりの数字と「50件」が並んでいても 50 と読む（250 にしない）", () => {
    expect(一覧([要素("h3", {}, [], "短編集2"), 要素("span", {}, [], "50件")])).toEqual({ id: "mff7bf9fbbecd", title: "短編集2", count: 50 });
  });

  it("題の中の「100件」を件数にしない", () => {
    expect(一覧([要素("h3", {}, [], "感想100件の記録"), 要素("span", {}, [], "7件")]).count).toBe(7);
  });

  it("桁の区切りの「,」があっても読む（1,234件を 234 にしない）", () => {
    expect(一覧([要素("h3", {}, [], "長い"), 要素("span", {}, [], "1,234件")]).count).toBe(1234);
  });

  it("件数だけの要素が無ければ、欄ごと入れない（当て推量で読まない）", () => {
    expect(一覧([要素("h3", {}, [], "感想100件の記録")])).toEqual({ id: "mff7bf9fbbecd", title: "感想100件の記録" });
  });
});

describe("マガジン（https://note.com/<アカウント>/m/<番号>）", () => {
  const マガジン = (記事たち, 件数 = "12件") =>
    要素("html", {}, [
      要素("main", {}, [
        要素("h1", {}, [], "統合小説執筆環境"),
        要素("span", {}, [], 件数),
        ...記事たち.map(([持ち主, id, 題]) =>
          要素("div", {}, [要素("a", { href: `https://note.com/${持ち主}/n/${id}?magazine_key=m600ca8c513a9` }), 要素("h3", {}, [], 題)])
        ),
      ]),
    ]);

  it("名前・件数・記事の並び（持ち主のアカウントつき）を読む", () => {
    const r = 読む(
      マガジン([
        ["project_hisa", "n1f45b71f797f", "自分の記事"],
        ["someone_else", "n0000aaaa1111", "他人の記事"],
      ]),
      "https://note.com/project_hisa/m/m600ca8c513a9"
    );
    expect(r.ok).toBe(true);
    expect(r.data).toEqual({
      account: "project_hisa",
      id: "m600ca8c513a9",
      title: "統合小説執筆環境",
      total: 12,
      articles: [
        { id: "n1f45b71f797f", title: "自分の記事", account: "project_hisa" },
        { id: "n0000aaaa1111", title: "他人の記事", account: "someone_else" },
      ],
    });
    expect(r.partial).toBe(true); // 12件のうち2件しか並んでいない
  });

  it("件数と並んだ数が合えば partial にしない", () => {
    const r = 読む(マガジン([["project_hisa", "n1f45b71f797f", "一つ"]], "1件"), "https://note.com/project_hisa/m/m600ca8c513a9");
    expect(r.partial).toBe(false);
  });
});

describe("記事の公開画面（https://note.com/<アカウント>/n/<番号>）", () => {
  // 作者の答え（2026-12-13）「公開画面で押したときだけ、登録したアカウントの記事を読む」。形は同じ日に作者の Chrome で読んだ：
  // 題は h1・本文は div[data-name="body"]・公開日時は time[datetime]・扉絵は img[alt="見出し画像"]（書き手のアイコンも assets の画像なので alt で分ける）
  it("題・本文（組み直した HTML と画像のアドレス）・扉絵・公開日時を読む", () => {
    const ページ = 要素("html", {}, [
      要素("main", {}, [
        要素("img", { alt: "hisa", src: "https://assets.st-note.com/production/uploads/images/1/icon.png" }),
        要素("img", { alt: "見出し画像", src: "https://assets.st-note.com/production/uploads/images/9/c.png" }),
        要素("h1", {}, [], "サポートAI"),
        要素("time", { datetime: "2026-11-28T16:16:35.000+09:00" }, [], "2026年11月28日 16:16"),
        要素("div", {
          "data-name": "body",
          innerHTML: '<p>本文</p><figure><img src="https://assets.st-note.com/x/a.png" loading="lazy"></figure>',
        }),
      ]),
    ]);
    const r = 読む(ページ, "https://note.com/project_hisa/n/n1f45b71f797f");
    expect(r).toEqual({
      ok: true,
      kind: "article",
      data: {
        account: "project_hisa",
        id: "n1f45b71f797f",
        title: "サポートAI",
        html: '<p>本文</p><figure><img data-ref="1"></figure>',
        images: [{ ref: "1", url: "https://assets.st-note.com/x/a.png" }],
        cover: "https://assets.st-note.com/production/uploads/images/9/c.png",
        date: "2026-11-28T16:16:35.000+09:00",
      },
    });
  });

  it("本文が見つからなければ、読まずに「ページの形が変わった」", () => {
    const r = 読む(要素("html", {}, [要素("main", {}, [要素("h1", {}, [], "題")])]), "https://note.com/project_hisa/n/n1f45b71f797f");
    expect(r).toEqual({ ok: false, reason: "not-found" });
  });
});

/** 1.4.0 の見直し（2026-12-23）で見つけた取り違え。画面が少し違う形でも、別の物を自分の物として渡さない */
describe("取り違えを防ぐ（1.4.0 の見直し）", () => {
  const 記事の画面 = (頭, 中) =>
    読む(要素("html", {}, [...頭, 要素("main", {}, [要素("h1", {}, [], "題"), ...中])]), "https://note.com/project_hisa/n/n1f45b71f797f");
  const 本文 = 要素("div", { "data-name": "body", innerHTML: "<p>本文</p>" });
  const 正 = (href) => 要素("link", { rel: "canonical", href });

  it("ページが言う記事の番号がアドレスと違えば読まない（画面を移った直後に、前の記事の本文が残っているとき）", () => {
    expect(記事の画面([正("https://note.com/someone/n/n0000aaaa1111")], [本文])).toEqual({ ok: false, reason: "not-found" });
    expect(記事の画面([要素("meta", { property: "og:url", content: "https://note.com/someone/n/n0000aaaa1111" })], [本文]).ok).toBe(false);
    expect(記事の画面([正("https://note.com/project_hisa/n/n1f45b71f797f")], [本文]).ok).toBe(true);
    expect(記事の画面([], [本文]).ok).toBe(true);
  });

  it("扉絵は本文より前にあるものだけ（下に並ぶほかの記事の絵を付けない）", () => {
    const よそ = 要素("img", { alt: "見出し画像", src: "https://assets.st-note.com/other.png" });
    expect(記事の画面([], [本文, よそ]).data.cover).toBeUndefined();
  });

  it("写せなかった画像と埋め込みの数を返す", () => {
    const r = 記事の画面([], [要素("div", { "data-name": "body", innerHTML: '<p>a</p><img src="data:image/gif;base64,AA"><iframe src="https://example.com/x"></iframe>' })]);
    expect(r.dropped).toBe(2);
  });

  it("マガジンが1つだけでも、題はページの見出しではなくマガジンの名前", () => {
    const r = 読む(
      要素("html", {}, [
        要素("main", {}, [
          要素("h2", {}, [], "マガジン"),
          要素("div", {}, [要素("div", {}, [要素("a", { href: "https://note.com/project_hisa/m/mff7bf9fbbecd" }), 要素("h3", {}, [], "短編集")]), 要素("span", {}, [], "3件")]),
        ]),
      ]),
      "https://note.com/project_hisa/magazines"
    );
    expect(r.data.magazines).toEqual([{ id: "mff7bf9fbbecd", title: "短編集", count: 3 }]);
  });

  it("マガジンの鍵が付いた記事があれば、鍵の無い記事（脇のおすすめなど）は並びに入れない", () => {
    const 行 = (id, 鍵, 題) => 要素("div", {}, [要素("a", { href: `https://note.com/project_hisa/n/${id}${鍵}` }), 要素("h3", {}, [], 題)]);
    const r = 読む(
      要素("html", {}, [要素("main", {}, [要素("h1", {}, [], "集"), 要素("span", {}, [], "2件"), 行("n1f45b71f797f", "?magazine_key=m600ca8c513a9", "中"), 行("n0000aaaa1111", "", "脇")])]),
      "https://note.com/project_hisa/m/m600ca8c513a9"
    );
    expect(r.data.articles.map((a) => a.title)).toEqual(["中"]);
    expect(r.partial).toBe(true);
  });

  it("件数を読めなければ、全部かどうか分からないと返す", () => {
    const r = 読む(
      要素("html", {}, [要素("main", {}, [要素("h1", {}, [], "集"), 要素("div", {}, [要素("a", { href: "https://note.com/project_hisa/n/n1f45b71f797f" }), 要素("h3", {}, [], "中")])])]),
      "https://note.com/project_hisa/m/m600ca8c513a9"
    );
    expect(r.unknownTotal).toBe(true);
  });

  it("自分の記事の一覧に2つのアカウントが混じったら読まない（ほかの方を登録しない）。題の中の「公開中」では公開中と見ない", () => {
    const よそ = 要素("li", {}, [要素("a", { href: "https://note.com/other_one/n/n0000aaaa1111" }), 要素("span", {}, [], "公開中")]);
    const 自分 = 記事の行("n1f45b71f797f", "自分の記事", "公開中", "2026年11月28日 16:16");
    const 一覧 = (子) => 読む(要素("html", {}, [要素("main", {}, 子)]), "https://note.com/notes");
    expect(一覧([よそ, 自分])).toEqual({ ok: false, reason: "not-found" });
    expect(一覧([記事の行("n1f45b71f797f", "公開中の話", "予約", "2026年11月28日 16:16")]).data.articles).toEqual([]);
  });
});

describe("裏方からの頼みの受け口", () => {
  it("2度入れても受け口は1つ。read-note-backup の頼みにだけ、いまの画面を読んで返す", () => {
    let 受け口 = [];
    const 場 = {
      console,
      URL,
      location: new URL("https://note.com/project_hisa/magazines"),
      document: 要素("html", {}, [要素("main", {}, [要素("div", {}, [要素("a", { href: "https://note.com/project_hisa/m/mff7bf9fbbecd" }), 要素("h3", {}, [], "小説論")])])]),
      chrome: { runtime: { onMessage: { addListener: (f) => 受け口.push(f) } } },
    };
    場.globalThis = 場;
    vm.createContext(場);
    for (let i = 0; i < 2; i++) {
      for (const f of ["common/richText.js", "common/noteBackup.js", "content/noteBackupRead.js"]) {
        vm.runInContext(readFileSync(join(ルート, f), "utf8"), 場, { filename: f });
      }
    }
    expect(受け口).toHaveLength(1);
    const 返事 = [];
    受け口[0]({ type: "other" }, {}, (r) => 返事.push(r));
    受け口[0]({ type: "read-note-backup" }, {}, (r) => 返事.push(r));
    expect(返事).toHaveLength(1);
    expect(返事[0].data.magazines).toEqual([{ id: "mff7bf9fbbecd", title: "小説論" }]);
  });
});

describe("読まない画面", () => {
  it("決めた4つの画面のほかでは何も読まない", () => {
    expect(読む(要素("html", {}, []), "https://note.com/project_hisa")).toEqual({ ok: false, reason: "not-note-page" });
  });
});
