/**
 * 作者の Chrome で試す写しを作る（T0129、2027-01-02）。
 *
 *   npm run trial -- <原稿と手順のフォルダー> <作る写しのフォルダー> [原稿の無い試しで通すテスト…]
 *
 * 1. 原稿のフォルダーの .txt を全部、手順と同じ順に通す（test/e2e/trial.test.js）。**1つでも落ちたら、写しを作らずに終わる**
 *    原稿の無い試し（設定の画面や小窓だけ）なら、3つ目からの引数で、代わりに通す画面のテストのファイルを渡す
 * 2. 拡張に入るファイルだけを写し、manifest に「次のバージョンの試し（コミット）」の表示を付ける
 * 3. 手順.md の「次のバージョンの試し（…）」の番号を、同じコミットに替える
 *
 * 書きかけがあると、番号と中身が食い違うので止める。
 */
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const 根 = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [原稿, 先] = process.argv.slice(2, 4).map((p) => resolve(p));
const 代わりのテスト = process.argv.slice(4);
const 止める = (文) => {
  console.error(文);
  process.exit(1);
};
if (!原稿 || !先 || 原稿 === 先) 止める("使い方：npm run trial -- <原稿と手順のフォルダー> <作る写しのフォルダー>");
const 手順 = join(原稿, "手順.md");
if (!existsSync(手順)) 止める(`手順.md がありません：${手順}`);
const git = (...a) => execFileSync("git", a, { cwd: 根, encoding: "utf8" }).trim();
if (git("status", "--porcelain") !== "") 止める("書きかけがあります。コミットしてから作ってください。");
if (existsSync(先) && readdirSync(先).length > 0) {
  const 前 = join(先, "manifest.json");
  if (!existsSync(前) || !/の試し（/.test(readFileSync(前, "utf8"))) 止める(`試しの写しでないフォルダーには書きません：${先}`);
}

const 原稿がある = readdirSync(原稿).some((n) => n.endsWith(".txt"));
if (!原稿がある && 代わりのテスト.length === 0) 止める("原稿（.txt）がありません。原稿の無い試しなら、代わりに通すテストを渡してください。");
const 通すテスト = [...(原稿がある ? ["test/e2e/trial.test.js"] : []), ...代わりのテスト];
const 結果 = spawnSync(process.execPath, [join(根, "node_modules/vitest/vitest.mjs"), "run", "--config", "vitest.e2e.config.mjs", ...通すテスト], {
  cwd: 根,
  stdio: "inherit",
  env: { ...process.env, NPH_TRIAL_DIR: 原稿 },
});
if (結果.status !== 0) 止める("試しの手順のテストが通りません。写しは作っていません。");

const 版 = git("rev-parse", "--short", "HEAD");
mkdirSync(先, { recursive: true });
const 入る物 = (n) => /^(manifest\.json|background\.js|(bubble|offscreen|options)\.[a-z]+|common|content|icons)$/.test(n);
// 前に作った写しに、もう無いファイルが残らないように（上で、試しの写しのフォルダーだと確かめてある）
for (const 名 of readdirSync(先).filter(入る物)) {
  rmSync(join(先, 名), { recursive: true });
}
for (const 名 of readdirSync(根).filter(入る物)) {
  cpSync(join(根, 名), join(先, 名), { recursive: true });
}
const m = JSON.parse(readFileSync(join(先, "manifest.json"), "utf8"));
writeFileSync(join(先, "manifest.json"), `${JSON.stringify({ ...m, version_name: `次のバージョンの試し（${版}）` }, null, 2)}\n`);
const 前の字 = readFileSync(手順, "utf8");
const 新しい字 = 前の字.replace(/次のバージョンの試し（[^）]*）/g, `次のバージョンの試し（${版}）`);
if (!新しい字.includes(`（${版}）`)) 止める("手順.md に「次のバージョンの試し（…）」がありません。");
writeFileSync(手順, 新しい字);
console.log(`作りました：${先}（${版}）`);
