import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

/** ページが開いたことの知らせ（content/announce.js）。受け手から開いた印（D0328）だけを添える */
const 中身 = readFileSync(fileURLToPath(new URL("../content/announce.js", import.meta.url)), "utf8");
function 知らせ(hash, type = "navigate") {
  const 送った = [];
  vm.runInNewContext(中身, {
    chrome: { runtime: { sendMessage: (m) => 送った.push(m), onMessage: { addListener: () => {} } } },
    location: { hash, href: `https://kakuyomu.jp/my/works/1/episodes/new${hash}` },
    performance: { getEntriesByType: () => [{ type }] },
  });
  expect(送った).toHaveLength(1);
  return { ...送った[0] };
}

describe("ページが開いた知らせ（content/announce.js）", () => {
  it("ふつうに開いたときは「開いた」だけ。アドレスも # の中身も送らない", () => {
    expect(知らせ("")).toEqual({ type: "page-opened" });
    expect(知らせ("#episode-3")).toEqual({ type: "page-opened" });
  });

  it("受け手が付けた印があれば handoff を添える。読み直し・戻る進むでは添えない", () => {
    expect(知らせ("#novelai-handoff")).toEqual({ type: "page-opened", handoff: true });
    expect(知らせ("#novelai-handoff", "reload")).toEqual({ type: "page-opened" });
    expect(知らせ("#novelai-handoff", "back_forward")).toEqual({ type: "page-opened" });
  });
});
