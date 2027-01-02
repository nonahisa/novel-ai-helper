import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const X = require("../common/xPost.js");

/** ［Xで告知］の文と URL（common/xPost.js。設計書11.3） */
const 作品 = { site: "kakuyomu", workId: "1177354054000000000" };
const 作品のURL = "https://kakuyomu.jp/works/1177354054000000000";
/** X の数え方（URL は 23） */
const 数える = (文) => X.weightOf(文.replace(作品のURL, "")) + 23;

describe("［Xで告知］の文", () => {
  it("作品名・話の題・作品の URL を1行ずつ。改行の混ざった題は1行にする", () => {
    expect(X.composeText({ ...作品, workTitle: "霧の港", episodeTitle: " 第5話\n雨の日 " })).toBe(`霧の港\n第5話 雨の日\n${作品のURL}`);
  });

  it("作品名だけが無い・話の題だけが無いときは、その行を省く。どちらも無ければ出さない", () => {
    expect(X.composeText({ ...作品, episodeTitle: "第5話" })).toBe(`第5話\n${作品のURL}`);
    expect(X.composeText({ ...作品, workTitle: "霧の港", episodeTitle: null })).toBe(`霧の港\n${作品のURL}`);
    expect(X.composeText(作品)).toBeNull();
  });

  it("作品の URL を番号から組めないサイト（アルファポリス・なろう）と、数字でない番号では出さない", () => {
    for (const x of [{ site: "alphapolis", workId: "600000001" }, { site: "narou", workId: "123" }, { site: "kakuyomu", workId: "1/../x" }]) {
      expect(X.composeText({ ...x, workTitle: "霧の港", episodeTitle: "第5話" })).toBeNull();
    }
  });

  it("長いときは話の題から縮め、足りなければ作品名も縮める。URL は切らず、280 に収まる", () => {
    const 題だけ長い = X.composeText({ ...作品, workTitle: "霧の港", episodeTitle: "雨".repeat(200) });
    expect(題だけ長い.startsWith("霧の港\n雨")).toBe(true);
    expect(題だけ長い.endsWith(`…\n${作品のURL}`)).toBe(true);
    expect(数える(題だけ長い)).toBeLessThanOrEqual(280);
    expect(数える(題だけ長い)).toBeGreaterThan(275);
    const 両方長い = X.composeText({ ...作品, workTitle: "港".repeat(200), episodeTitle: "雨".repeat(200) });
    expect(両方長い).toMatch(new RegExp(`^港+…\\n${作品のURL}$`));
    expect(数える(両方長い)).toBeLessThanOrEqual(280);
  });

  it("URL は引数 text の1つだけ。「#」「&」や改行が切れずに戻る", () => {
    const 文 = `霧&港 #1\n第5話\n${作品のURL}`;
    const u = new URL(X.composeUrl(文));
    expect(u.origin + u.pathname).toBe("https://x.com/intent/tweet");
    expect([...u.searchParams.keys()]).toEqual(["text"]);
    expect(u.searchParams.get("text")).toBe(文);
    expect(u.hash).toBe("");
  });

  it("お知らせの ID から同じ文が戻る（「|」や改行があっても）。ほかのお知らせの ID は読まない。長さは 500 字まで", () => {
    const 文 = `霧|港\n第5話\n${作品のURL}`;
    expect(X.textFromId(X.notificationId(文, new Date()))).toBe(文);
    for (const id of ["", "novelai-helper-approve|kakuyomu|1|7", "novelai-helper-xpost|x|y", undefined]) {
      expect(X.textFromId(id)).toBeNull();
    }
    // 改行は Windows の通知の属性で空白に変わりうるので、ID には入れない（T0129）
    expect(X.notificationId(文, new Date())).not.toMatch(/[\r\n]/);
    const 最長 = X.composeText({ ...作品, workTitle: "a".repeat(400), episodeTitle: "b".repeat(400) });
    expect(X.notificationId(最長, new Date()).length).toBeLessThanOrEqual(500);
  });
});
