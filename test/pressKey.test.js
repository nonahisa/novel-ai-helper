import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const Messages = require("../common/messages.js");
const ルート = join(dirname(fileURLToPath(import.meta.url)), "..");
const 読む = (名) => readFileSync(join(ルート, 名), "utf8");

/**
 * ヘルパーをキー1つで押す（1.4.0。作者の選択 2026-12-23）。
 * キーは「アイコンを押す」と同じ入口（_execute_action → action.onClicked）だけに割り当てる。
 */
describe("ヘルパーをキーで押す", () => {
  it("割り当てるのは「アイコンを押す」の1つだけで、全画面共通（global）のキーは取らない", () => {
    const { commands, action } = JSON.parse(読む("manifest.json"));
    expect(commands).toEqual({ _execute_action: { suggested_key: { default: "Alt+P" } } });
    // popup を付けると action.onClicked が起きなくなり、アイコンもキーも効かなくなる
    expect(action.default_popup).toBeUndefined();
  });

  it("キーのための別の入口を裏方に作らない（アイコンを押したときと同じ守りを通す）", () => {
    expect(読む("background.js")).not.toMatch(/commands\s*\.\s*onCommand/);
  });

  it("説明のページに出す文は、いまの割り当てを言い、無いときは入れ方を言う", () => {
    const 割り当て = (shortcut) => [{ name: "ほか", shortcut: "Alt+1" }, { name: "_execute_action", shortcut }];
    expect(Messages.describePressKey(割り当て("Alt+P"))).toContain("Alt+P");
    expect(Messages.describePressKey(割り当て("Alt+P"))).not.toContain("割り当たっていません");
    for (const 無い of [割り当て(""), [], null, undefined]) {
      const 文 = Messages.describePressKey(無い);
      expect(文).toContain("割り当たっていません");
      expect(文).toContain("chrome://extensions/shortcuts");
      expect(文).not.toMatch(/undefined|null/);
    }
  });
});
