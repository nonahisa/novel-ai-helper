import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { 要素, 押す } from "./support/fillPage.js";

const require = createRequire(import.meta.url);
const { checkTarget } = require("../common/match.js");
const { SITES, siteById } = require("../content/sites.js");

/**
 * 小説家になろうの話の画面への貼り込み（1.5.0。作者の答え 2026-12-27）。題・本文・前書き・後書きを入れ、
 * 公開日時と割り込みの番号はこの画面では入れずに、次の手を言う。題・番号はすべて架空。
 */
const 小説番号 = "1234567";
const 新しい話 = `https://syosetu.com/draftepisode/input/ncode/${小説番号}/`;
const 下書き = "https://syosetu.com/draftepisode/updateinput/draftepisodeid/7654321/";
const 公開済み = `https://syosetu.com/usernoveldatamanage/updateinput/ncode/${小説番号}/noveldataid/8765432/`;

function 話の画面({ フォーム = "usernoveldatainputForm", 値 = {}, 作品詳細 = 小説番号, 前書きの欄 = true } = {}) {
  const 題 = 要素("input", { type: "text", name: "subtitle", value: 値.題 || "" });
  const 前 = 要素("textarea", { name: "preface", value: 値.前 || "" });
  const 本文 = 要素("textarea", { id: "novel", name: "novel", value: 値.本文 || "" });
  const 後 = 要素("textarea", { name: "postscript", value: 値.後 || "" });
  const 形 = 要素("form", { id: フォーム }, [題, ...(前書きの欄 ? [前] : []), 本文, 後, 要素("input", { type: "submit", value: "下書き保存" })]);
  const リンク = 作品詳細 ? [要素("a", { href: `/usernovelmanage/top/ncode/${作品詳細}/` }, [], "作品詳細")] : [];
  return { ページ: 要素("html", {}, [...リンク, 形]), 題, 前, 本文, 後 };
}
const 封筒 = (足す = {}) => ({ site: "narou", workId: 小説番号, title: "第1話 港", body: "　霧が出ていた。", ...足す });

describe("なろうの貼り込み先の照合（1.5.0）", () => {
  const 見る = (url, 足す) => checkTarget(封筒(足す), url, SITES);

  it("新しい話は作成画面、下書きと公開済みの直しは編集画面", () => {
    expect(見る(新しい話)).toMatchObject({ ok: true, pageKind: "post", workIdChecked: true });
    expect(見る(公開済み)).toMatchObject({ ok: true, pageKind: "edit", workIdChecked: true });
    // 下書きの画面はアドレスに小説番号が無い。ページの中で照らすまでは「確かめていない」
    expect(見る(下書き)).toMatchObject({ ok: true, pageKind: "edit", workIdChecked: false, workIdOnPage: true });
  });

  it("別の小説の番号なら止める。番号が無い・Nコードのときは、確かめていないとして通す", () => {
    expect(見る(新しい話, { workId: "999" }).reason).toBe("work-mismatch");
    expect(見る(新しい話, { workId: undefined })).toMatchObject({ ok: true, workIdChecked: false });
    expect(見る(新しい話, { workId: "n1234ab" })).toMatchObject({ ok: true, workIdChecked: false });
    expect(見る(下書き, { workId: "N1234AB" }).workIdOnPage).toBeUndefined();
  });

  it("読者のページ・ランキング・作品の管理画面には貼らない", () => {
    expect(見る("https://ncode.syosetu.com/n1234ab/1/").reason).toBe("site-mismatch");
    expect(見る("https://yomou.syosetu.com/rank/top/").reason).toBe("site-mismatch");
    expect(見る(`https://syosetu.com/usernovelmanage/top/ncode/${小説番号}/`).reason).toBe("not-post-page");
  });

  it("上限は題100字・本文7万字。どのページにもありそうな形の欄は持たない", () => {
    const n = siteById("narou");
    expect(n.limits).toEqual({ title: 100, body: 70000 });
    for (const f of Object.values(n.fields)) expect(f.selectors.generic).toEqual([]);
    expect(n.formScopes).toEqual(["form#usernoveldatainputForm", "form#usernoveldatamangeForm"]);
  });
});

describe("なろうの話の画面へ入れる（1.5.0）", () => {
  it("題・本文・前書き・後書きを入れる。空の欄なら訊かない", () => {
    const 画面 = 話の画面();
    const { 結果, 確認の文, 知らせ } = 押す(画面.ページ, 封筒({ preface: "前書き", postscript: "後書き" }), { url: 新しい話, workIdChecked: true });
    expect(結果.ok).toBe(true);
    expect([画面.題.value, 画面.本文.value, 画面.前.value, 画面.後.value]).toEqual(["第1話 港", "　霧が出ていた。", "前書き", "後書き"]);
    expect(画面.前.配った).toEqual(["input", "change"]);
    expect(確認の文).toEqual([]);
    expect(結果.message).toContain("前書き欄");
    expect(結果.message).toContain("後書き欄");
    expect(知らせ[0].workIdChecked).toBe(true);
  });

  it("前書き・後書きが無ければ、その欄に触らない", () => {
    const 画面 = 話の画面({ 値: { 前: "書いてある前書き" } });
    const { 結果, 確認の文 } = 押す(画面.ページ, 封筒(), { url: 新しい話 });
    expect(結果.ok).toBe(true);
    expect(画面.前.value).toBe("書いてある前書き");
    expect(画面.前.配った).toEqual([]);
    expect(確認の文).toEqual([]);
  });

  it("前書きの欄に文があれば訊き、断れば何も入れない", () => {
    const 画面 = 話の画面({ 値: { 前: "書いてある前書き" } });
    const { 結果, 確認の文 } = 押す(画面.ページ, 封筒({ preface: "新しい" }), { url: 新しい話, 確認の答え: false });
    expect(確認の文[0]).toContain("前書き欄");
    expect(結果.reason).toBe("canceled");
    expect(画面.本文.value).toBe("");
  });

  it("前書きの欄が無ければ、題と本文は入れて、入れていないと言う", () => {
    const 画面 = 話の画面({ 前書きの欄: false });
    const { 結果 } = 押す(画面.ページ, 封筒({ preface: "前" }), { url: 新しい話 });
    expect(結果.ok).toBe(true);
    expect(結果.message).toMatch(/前書き欄.*は入れていません/);
  });

  it("直しの画面では毎回確かめ、文のある前書きも置き換えることを言う", () => {
    const 画面 = 話の画面({ フォーム: "usernoveldatamangeForm", 値: { 題: "第1話 港", 本文: "古い", 前: "古い前書き" } });
    const { 確認の文, 結果 } = 押す(画面.ページ, 封筒({ preface: "新しい前書き", postscript: "後" }), { url: 公開済み });
    expect(確認の文).toHaveLength(1);
    expect(確認の文[0]).toContain("前書き欄に入力されている文章も置き換えます");
    expect(確認の文[0]).not.toContain("後書き欄");
    expect(結果.ok).toBe(true);
    expect(画面.前.value).toBe("新しい前書き");
  });

  it("下書きの画面は「作品詳細」のリンクの番号で照らす：合えば確かめた、違えば入れない、見つからなければ入れない", () => {
    const 開く = (作品詳細) => 話の画面({ フォーム: "usernoveldatamangeForm", 作品詳細 });
    const 合う = 押す(開く(小説番号).ページ, 封筒(), { url: 下書き });
    expect(合う.結果.ok).toBe(true);
    expect(合う.知らせ[0].workIdChecked).toBe(true);
    const 違う画面 = 開く("999");
    const 違う = 押す(違う画面.ページ, 封筒(), { url: 下書き });
    expect(違う.結果.reason).toBe("match-work-mismatch");
    expect(違う画面.本文.value).toBe("");
    expect(押す(開く(null).ページ, 封筒(), { url: 下書き }).結果.reason).toBe("match-work-id-not-found");
    // 番号の無い原稿は、確かめていないとして入れる
    const 無い = 押す(開く(null).ページ, 封筒({ workId: undefined }), { url: 下書き });
    expect(無い.結果.ok).toBe(true);
    expect(無い.知らせ[0].workIdChecked).toBe(false);
  });

  it("投稿のフォームが見つからなければ、似た名前の欄があっても入れない", () => {
    const 画面 = 話の画面({ フォーム: "contact" });
    const { 結果, 確認の文 } = 押す(画面.ページ, 封筒(), { url: 新しい話 });
    expect(結果.reason).toBe("fields-not-found");
    expect(確認の文).toEqual([]);
    expect(画面.本文.value).toBe("");
  });

  it("本文7万字・題100字を超えたら入れない", () => {
    const 画面 = 話の画面();
    expect(押す(画面.ページ, 封筒({ body: "あ".repeat(70001) }), { url: 新しい話 }).結果.reason).toBe("over-limit");
    expect(押す(画面.ページ, 封筒({ title: "あ".repeat(101) }), { url: 新しい話 }).結果.reason).toBe("over-limit");
    expect(画面.本文.value).toBe("");
  });

  it("後書きが1秒後に戻ったら知らせ直す", () => {
    const 画面 = 話の画面();
    const r = 押す(画面.ページ, 封筒({ postscript: "後書き" }), { url: 新しい話 });
    画面.後.value = "";
    r.一秒後();
    expect(r.知らせ).toHaveLength(2);
    expect(r.知らせ[1].result).toMatchObject({ ok: false, late: true, reason: "not-kept" });
    expect(r.知らせ[1].result.message).toContain("後書き欄");
  });
});

describe("1回目：公開日時はまだ入っていないと言い、次の手を言う（1.5.0）", () => {
  const なろうで = (足す, url = 新しい話) =>
    押す(話の画面(url === 新しい話 ? {} : { フォーム: "usernoveldatamangeForm" }).ページ, 封筒(足す), { url }).結果.message;

  it("なろう：下書き保存 → 投稿 → 「する」 → もう一度押す", () => {
    const 文 = なろうで({ publishAt: "2026-12-28T18:00+09:00" });
    expect(文).toContain("公開日時（12月28日（月）18:00）はまだ入っていません");
    expect(文).toMatch(/［下書き保存］.*［投稿］.*予約掲載設定を「する」.*もう一度アイコンを押してください/);
    expect(文).not.toContain("割り込み");
  });

  it("割り込みの番号だけなら、割り込み投稿を「する」にする手を言う", () => {
    const 文 = なろうで({ insertAt: 3 });
    expect(文).toContain("割り込み投稿の番号（3）はまだ入っていません");
    expect(文).toContain("割り込み投稿を「する」");
    expect(文).not.toContain("予約掲載設定");
  });

  it("過ぎた日時・刻みに合わない日時・先すぎる日時は、そう言って、すぐ公開されることを添える（題と本文は入る）", () => {
    expect(なろうで({ publishAt: "2026-12-26T18:00+09:00" })).toMatch(/本文欄.*公開日時は入れていません（12月26日（土）18:00 は過ぎています）。このまま投稿すると、すぐ公開されます。/s);
    expect(なろうで({ publishAt: "2026-12-28T18:05+09:00" })).toContain("小説家になろうは10分刻みです。コピーした日時は 18:05");
    expect(なろうで({ publishAt: "2027-05-07T18:00+09:00" })).toContain("2027年5月6日まで");
    expect(なろうで({ publishAt: "2026-12-27T12:03+09:00" })).toContain("5分");
  });

  it("公開済みの話の直しでは、触っていないと言う", () => {
    const 文 = なろうで({ publishAt: "2026-12-28T18:00+09:00", insertAt: 3 }, 公開済み);
    expect(文).toContain("公開済みの話のため、公開日時は変更していません。");
    expect(文).not.toContain("もう一度アイコンを押してください");
  });

  it("日時も番号も無ければ、何も足さない", () => {
    expect(なろうで({})).not.toMatch(/公開日時|割り込み/);
  });

  it("カクヨム・アルファポリス・それぞれの次の手", () => {
    const 欄たち = (題の属性, 本文の属性, 形) => 要素("html", {}, [要素("form", { id: 形 }, [要素("input", 題の属性), 要素("textarea", 本文の属性)])]);
    const カクヨム = 押す(
      欄たち({ type: "text", id: "episodeTitle-input" }, { id: "episodeBody-input" }, "episode-editForm"),
      { site: "kakuyomu", title: "題", body: "本文", publishAt: "2026-12-28T18:05+09:00" },
      { url: "https://kakuyomu.jp/my/works/117/episodes/new" }
    ).結果.message;
    expect(カクヨム).toMatch(/［公開に進む］.*「時間を指定」.*もう一度アイコンを押してください/);
    const アルファ = 押す(
      欄たち({ type: "text", name: "episode_title" }, { name: "body" }, "ContentBlockEpisodeNovelMypageSaveEpisodeForm"),
      { site: "alphapolis", title: "題", body: "本文", publishAt: "2026-12-28T18:00+09:00" },
      { url: "https://www.alphapolis.co.jp/mypage/novel/save_episode/123456789" }
    ).結果.message;
    expect(アルファ).toMatch(/［下書きで保存する］.*「予約公開の設定」.*もう一度アイコンを押してください/);
    expect(アルファ).toContain("［保存して公開する］を押すと、すぐ公開されます");
  });
});

describe("前に貼ったことのある原稿で、もう一度押したとき（1.5.0。作者の答え 2026-12-27「本文が違えば貼り直す」）", () => {
  const 押し直す = (画面, 様子 = {}) => 押す(画面.ページ, 封筒(), { url: 公開済み, workIdChecked: true, pageKind: "edit", pastedBefore: true, ...様子 });
  const 直しの画面 = (値) => 話の画面({ フォーム: "usernoveldatamangeForm", 値 });

  it("画面の本文が同じなら、訊かずに番号へ回す（改行の書き方と前後の空白は見ない）。欄には触らない", () => {
    const 画面 = 直しの画面({ 題: "第1話 港", 本文: "　霧が出ていた。\r\n" });
    const { 結果, 確認の文 } = 押し直す(画面);
    expect(結果).toMatchObject({ ok: false, handNumber: true });
    expect(確認の文).toEqual([]);
    expect(画面.本文.配った).toEqual([]);
  });

  it("本文が違えば確かめて貼り直す。窓には、断ると番号を渡すことを書く", () => {
    const 画面 = 直しの画面({ 題: "第1話 港", 本文: "前の本文" });
    const { 結果, 確認の文 } = 押し直す(画面);
    expect(確認の文[0]).toContain("［キャンセル］を選ぶと、貼らずに話の番号を渡します。");
    expect(確認の文[0]).not.toContain("何もしません");
    expect(結果.ok).toBe(true);
    expect(結果.handNumber).toBeUndefined();
    expect(画面.本文.value).toBe("　霧が出ていた。");
  });

  it("断る・欄が見つからないときは、欄に触らずに番号へ回す", () => {
    const 画面 = 直しの画面({ 本文: "前の本文" });
    expect(押し直す(画面, { 確認の答え: false }).結果).toMatchObject({ ok: false, handNumber: true });
    expect(画面.本文.value).toBe("前の本文");
    expect(押し直す({ ページ: 要素("html", {}, []) }).結果).toMatchObject({ ok: false, handNumber: true });
  });

  it("貼ったことの無い原稿では、断っても番号へ回さない", () => {
    const { 結果, 確認の文 } = 押し直す(直しの画面({ 本文: "前の本文" }), { pastedBefore: undefined, 確認の答え: false });
    expect(結果).toMatchObject({ ok: false, reason: "canceled" });
    expect(結果.handNumber).toBeUndefined();
    expect(確認の文[0]).toContain("何もしません");
  });
});
