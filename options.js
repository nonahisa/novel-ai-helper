"use strict";

/**
 * 説明のページ（options.html）。
 *
 * - 見出しの脇へ版を入れる。版は **manifest から読む**（作者の依頼、2026-09-22。0.7.x ではポップアップがしていた）
 *   ——ここへ書き写すと、版を上げた日に画面だけが古い版を言い続ける
 * - 溜まっている読者の反応と、ご自分の作品として覚えた作品を見せ、直せるようにする（作者の依頼、2026-09-23）
 * - 覚えた作品ごとの読者の反応の集計を見せる（作者の方針、2026-09-23「単体でも使えたほうがよい」）。
 *   集計の文は裏方が common/history.js で組んで返す。ここは <pre> へ入れるだけ
 * - 「統合小説執筆環境へ渡す」の切り替え（作者の裁定、2026-09-23）。切っている間は、渡す分の欄を隠す
 *
 * **保存には触れない。** 溜まりの読み書きは裏方（background.js）だけがする（test/redLine.test.js が見張る）。
 * このページは裏方へ頼み、返ってきた文字を欄へ入れるだけ。部品は options.html に書いてあり、ここでは作らない。
 *
 * 作品IDの見せ方（Nコードは大文字）は common/messages.js の displayWorkId で決める。
 * 保存に送るのは作者が書いた字のままで、揃える（小文字にする）のは裏方。
 */
(function () {
  const 欄 = (id) => document.getElementById(id);
  const 文言 = globalThis.NPHMessages;

  /** 欄に出していた作品（保存のとき一緒に送る。開いている間に別のタブで登録された分を、外したとみなさないため）。 */
  let 出していた = null;

  /** 覚えた作品の欄を、作者が書きかけているか（書きかけを、読み直しで消さないため）。 */
  let 書きかけ = false;

  /** まとめて変える欄と、投稿サイトの見出しの横に、今の値を出す（D0399）。そろっていなければ「画面ごとに違います」。 */
  function 自動取得のまとめを映す() {
    const まとめた値 = (元) => {
      const 値 = new Set(Array.from(元.querySelectorAll("select[data-auto-read]"), (s) => s.value));
      return 値.size === 1 ? [...値][0] : "mixed";
    };
    const 短い名 = { auto: "自動取得", manual: "押したときだけ取得", undecided: "未設定", asked: "未回答", mixed: "画面ごとに違います" };
    for (const 組 of document.querySelectorAll("details.auto-read-site")) {
      組.querySelector(".now").textContent = 短い名[まとめた値(組)] || "";
    }
    欄("auto-read-all").value = まとめた値(document);
    欄("auto-read-all").disabled = false;
  }

  const versionSlot = 欄("version");
  if (versionSlot && chrome.runtime && chrome.runtime.getManifest) {
    const 版 = chrome.runtime.getManifest().version;
    if (版) versionSlot.textContent = "v" + 版;
  }

  /** アイコンを押す代わりのキー。ほかの画面で変えて戻ってきたときも、いまの割り当てを出す。 */
  async function キーを映す() {
    let 割り当て = null;
    try {
      割り当て = await chrome.commands.getAll();
    } catch (e) {
      return; // 読み取れないときは何も言わない（割り当てが無いとは言えない）
    }
    欄("press-key").textContent = 文言.describePressKey(割り当て);
  }
  キーを映す();
  window.addEventListener("focus", キーを映す);

  /** 裏方へ頼む。返事が無いときも、ページが止まらないよう形を揃える。 */
  async function 頼む(依頼) {
    try {
      const 返事 = await chrome.runtime.sendMessage(依頼);
      return 返事 || { ok: false };
    } catch (e) {
      return { ok: false, detail: e && e.message };
    }
  }

  function 日時(iso) {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("ja-JP");
  }

  /**
   * 読者の反応の集計を読み直して、欄へ入れる。
   * 表も棒も裏方が字で組んだものを、そのまま入れる（ページで要素を作らない約束）。
   */
  async function 集計を映す() {
    const 返事 = await 頼む({ type: "options-report" });
    if (!返事.ok) {
      欄("report").textContent = "集計を読み取れませんでした。拡張を再読み込みしてから、このページを開き直してください。";
      return;
    }
    欄("report").textContent = 返事.text || "";
    const 上限 = 返事.limits || {};
    欄("history-limits").textContent = `${上限.maxWorks}作品・${上限.maxDays}日ぶんまで（全体で${Math.round((上限.maxChars || 0) / 10000)}万字まで）`;
    欄("clear-history").disabled = false;
  }

  /** 押したときの診断の記録を読み直して、欄へ入れる（版の数字はここに書かない——test/optionsVersion.test.js）。 */
  async function 診断を映す() {
    const 返事 = await 頼む({ type: "options-press-log" });
    if (!返事.ok) {
      欄("press-log").textContent = "診断の記録を読み取れませんでした。拡張を再読み込みしてから、このページを開き直してください。";
      return;
    }
    欄("press-log").textContent = 返事.text || "";
    欄("press-log-max").textContent = String(返事.max || "");
    欄("clear-press-log").disabled = !(返事.count > 0);
  }

  /** 受け渡し待ちの状態を読み直して、欄へ入れる。 */
  async function 映す() {
    await 集計を映す();
    await 診断を映す();
    const 様子 = await 頼む({ type: "options-status" });
    if (!様子.ok) {
      欄("stash-count").textContent = "受け渡し待ちの状態を読み取れませんでした。拡張を再読み込みしてから、このページを開き直してください。";
      return;
    }
    // 「統合小説執筆環境へ渡す」。切っている間は、渡す分の欄を隠す（溜まりは消さない）
    const 渡す = 様子.handToIde === true;
    欄("hand-to-ide").checked = 渡す;
    欄("hand-to-ide").disabled = false;
    欄("hand-section").hidden = !渡す;

    // 開いたときの自動取得（作者の依頼、2026-10-12）。欄は options.html に種類の数だけ書いてある
    for (const 行 of 様子.autoRead || []) {
      const 選ぶ = document.querySelector(`select[data-auto-read="${行.key}"]`);
      if (選ぶ) {
        選ぶ.value = 行.choice;
        選ぶ.disabled = false;
      }
    }
    自動取得のまとめを映す();

    const s = 様子.summary || { pages: 0, works: 0, entries: 0 };
    // ランキングの順位も溜まる（ランキングの画面のお祝いと一緒に入れた）。順位だけでも渡せる
    // （このファイルには版の数字を書かない——test/optionsVersion.test.js が見張る）
    const 順位 = Number(s.rankings) || 0;
    const 順位の文 = 順位 > 0 ? `ランキングの順位が ${順位}件、受け渡し待ちです。` : "";
    欄("stash-count").textContent =
      s.pages > 0
        ? `いま ${s.pages}画面ぶん（${s.works}作品・${s.entries}件）が受け渡し待ちです。${順位の文}`
        : 順位の文 || "受け渡し待ちの読者の反応はありません。";
    欄("stash-list").textContent = (様子.items || []).join("\n");
    欄("hand-now").disabled = s.pages === 0 && 順位 === 0;
    欄("clear-stash").disabled = s.pages === 0 && 順位 === 0;
    欄("limit-items").textContent = String((様子.limits && 様子.limits.maxItems) || "");

    if (様子.handed) {
      const h = 様子.handed.summary;
      const 渡した順位 = Number(h.rankings) || 0;
      欄("handed-summary").textContent =
        `前に渡した分：${日時(様子.handed.handedAt)}に ${h.pages}画面ぶん（${h.works}作品・${h.entries}件）` +
        (渡した順位 > 0 ? `・ランキングの順位 ${渡した順位}件。` : "。");
      欄("hand-again").disabled = false;
    } else {
      欄("handed-summary").textContent = "もう一度渡せる分はありません。";
      欄("hand-again").disabled = true;
    }

    const 訊きかけ = 様子.pending;
    欄("pending").hidden = !訊きかけ;
    欄("approve-pending").disabled = false;
    欄("decline-pending").disabled = false;
    if (訊きかけ) {
      欄("pending-text").textContent = `${文言.workLabel(訊きかけ.siteId, 訊きかけ.workId)}を、ご自分の作品として登録しますか？（${日時(訊きかけ.askedAt)}にお尋ねしました）`;
    }

    // 一覧を読めてから保存を許す（読めないまま空の欄を保存すると、登録も集計の記録も消えるため）
    欄("save-own").disabled = false;
    const 覚えた = 様子.ownWorks || [];
    // 保存は小文字に揃えてあるが、見せるのは大文字（Narou.fun は大文字の Nコードでしか作品のページを開かないため）
    欄("own-narou").value = 覚えた
      .filter((w) => w.siteId === "narouFun")
      .map((w) => 文言.displayWorkId(w.siteId, w.workId))
      .join("\n");
    欄("own-kakuyomu").value = 覚えた.filter((w) => w.siteId === "kakuyomu").map((w) => w.workId).join("\n");
    出していた = { narouFun: 欄("own-narou").value, kakuyomu: 欄("own-kakuyomu").value };
  }

  async function 押した(ボタン, 依頼, 結果の欄) {
    ボタン.disabled = true;
    const 返事 = await 頼む(依頼);
    if (結果の欄) {
      結果の欄.textContent = 返事.ok ? "" : 返事.detail || "";
    }
    await 映す();
    return 返事;
  }

  欄("hand-to-ide").addEventListener("change", async () => {
    const チェック = 欄("hand-to-ide");
    チェック.disabled = true;
    const 返事 = await 頼む({ type: "options-set-hand-to-ide", on: チェック.checked });
    欄("toggle-result").textContent = 返事.ok
      ? 返事.handToIde
        ? "オンにしました。開いているページの印は、ページを開き直すと切り替わります。"
        : "オフにしました。まだ渡していない分は残っています（オンに戻すと渡せます）。開いているページの印は、ページを開き直すと切り替わります。"
      : `切り替えられませんでした。${返事.detail || ""}`;
    await 映す();
  });
  for (const 選ぶ of document.querySelectorAll("select[data-auto-read]")) {
    選ぶ.addEventListener("change", async () => {
      選ぶ.disabled = true;
      const 返事 = await 頼む({ type: "options-set-auto-read", key: 選ぶ.dataset.autoRead, choice: 選ぶ.value });
      欄("auto-read-result").textContent = 返事.ok
        ? "変更しました。次にその画面を開いたときから反映されます。"
        : `変更できませんでした。${返事.detail || ""}`;
      await 映す();
    });
  }
  欄("auto-read-all").addEventListener("change", async () => {
    欄("auto-read-all").disabled = true;
    const 返事 = await 頼む({ type: "options-set-auto-read-all", choice: 欄("auto-read-all").value });
    欄("auto-read-result").textContent = 返事.ok
      ? "すべての画面の設定を変更しました。次にそれぞれの画面を開いたときから反映されます。"
      : `変更できませんでした。${返事.detail || ""}`;
    await 映す();
  });
  欄("refresh-report").addEventListener("click", () => 集計を映す());
  欄("clear-press-log").addEventListener("click", async () => {
    if (!window.confirm("押したときの診断の記録を削除します。よろしいですか？（集計の記録と、渡す分は残ります）")) {
      return;
    }
    欄("clear-press-log").disabled = true;
    const 返事 = await 頼む({ type: "options-clear-press-log" });
    欄("press-log-result").textContent = 返事.ok ? "消しました。" : `消せませんでした。${返事.detail || ""}`;
    await 診断を映す();
  });
  /*
    障害報告用の記録。押したときだけ裏方が組み立てる（common/issueReport.js。数・札・決まった名前だけ）。
    保存は、HTML に書いた download つきのリンクの行き先に、この中で作ったファイルを入れ、作者が押す
    （downloads の権限は使わない。どこへも送らない。test/redLine.test.js の「保存のリンク」）
  */
  let 記録 = null;
  let 保存の先 = null;
  欄("make-issue-report").addEventListener("click", async () => {
    欄("make-issue-report").disabled = true;
    欄("issue-report-copy-result").textContent = "";
    const 返事 = await 頼む({ type: "options-issue-report" });
    欄("make-issue-report").disabled = false;
    if (!返事.ok || !返事.report || typeof 返事.report.document !== "string") {
      欄("issue-report-result").textContent = `記録を作れませんでした。${返事.detail || ""}`;
      欄("issue-report-next").hidden = true;
      return;
    }
    記録 = 返事.report;
    if (保存の先) {
      URL.revokeObjectURL(保存の先);
    }
    const 保存 = 欄("save-issue-report");
    保存.href = URL.createObjectURL(new Blob([記録.document], { type: "text/markdown;charset=utf-8" }));
    保存の先 = 保存.href;
    保存.download = 記録.fileName;
    欄("issue-report-preview").textContent = 記録.document;
    欄("issue-report-result").textContent =
      `記録 ${記録.fileName} を作りました。下に中身を出しています。` +
      "［ファイル保存］を押すと、ブラウザの「ダウンロード」のフォルダーに保存されます。";
    欄("issue-report-next").hidden = false;
  });
  欄("copy-issue-summary").addEventListener("click", async () => {
    if (!記録) return;
    const 返事 = await 頼む({ type: "options-copy-text", text: 記録.summary });
    欄("issue-report-copy-result").textContent = 返事.ok
      ? "要約をコピーしました。Discord の入力欄へ1つずつ貼ってください。"
      : 返事.busy
        ? "ほかの処理の途中のため、要約をコピーできませんでした。少し待ってから、もう一度お試しください。"
        : "要約をコピーできませんでした。";
  });
  // ［Discord で報告］は決まった1本のリンク（押すと新しいタブで開く）。開く前に、ファイルの名前だけを写す
  欄("report-on-discord").addEventListener("click", () => {
    if (!記録) return;
    頼む({ type: "options-copy-text", text: 記録.fileName }).then((返事) => {
      欄("issue-report-copy-result").textContent = 返事.ok
        ? `ファイルの名前（${記録.fileName}）をコピーしました。ファイルを選ぶ画面の名前の欄に Ctrl+V で貼れます。`
        : "ファイルの名前をコピーできませんでした。ファイルを選ぶ画面で、ダウンロードの中の同じ名前のファイルを選んでください。";
    });
  });
  欄("clear-history").addEventListener("click", () => {
    // 記録は消すと戻らない（サイトは過去の日の数を出さないことが多い）。押し間違いで消さないよう、一度だけ確かめる
    if (!window.confirm("集計の記録（日ごとの数と、登録した作品名）を削除します。削除した分は元に戻せません（作品名は、その作品の画面をもう一度開くと戻ります）。よろしいですか？（登録した作品と、統合小説執筆環境への受け渡し待ちの分は残ります）")) {
      return;
    }
    押した(欄("clear-history"), { type: "options-clear-history" }, 欄("report-result"));
  });
  欄("hand-now").addEventListener("click", () => 押した(欄("hand-now"), { type: "options-hand" }, 欄("action-result")));
  欄("hand-again").addEventListener("click", () =>
    押した(欄("hand-again"), { type: "options-hand-again" }, 欄("action-result"))
  );
  欄("clear-stash").addEventListener("click", () => {
    // 溜まりを消すと、画面を開き直すまで戻らない。押し間違いで消さないよう、一度だけ確かめる
    if (!window.confirm("受け渡し待ちの読者の反応を削除します。よろしいですか？（渡した分のバックアップは残ります）")) {
      return;
    }
    押した(欄("clear-stash"), { type: "options-clear" }, 欄("action-result"));
  });
  欄("approve-pending").addEventListener("click", () =>
    押した(欄("approve-pending"), { type: "options-approve-pending" }, 欄("own-result"))
  );
  欄("decline-pending").addEventListener("click", () =>
    押した(欄("decline-pending"), { type: "options-decline-pending" }, 欄("own-result"))
  );
  欄("save-own").addEventListener("click", async () => {
    欄("save-own").disabled = true;
    const 返事 = await 頼む({
      type: "options-save-own-works",
      texts: { narouFun: 欄("own-narou").value, kakuyomu: 欄("own-kakuyomu").value },
      shown: 出していた,
    });
    欄("save-own").disabled = false;
    if (返事.ok) {
      書きかけ = false;
      欄("own-result").textContent = "保存しました。";
      await 映す();
      return;
    }
    // 保存できなかったときは、欄を読み直さない（作者が書きかけた行を消さないため）
    欄("own-result").textContent = 返事.bad && 返事.bad.length > 0
      ? `形の合わない行があるため、保存しませんでした：${返事.bad.join("、")}（Nコードは N と4桁の数字と英字1〜2字、カクヨムの作品IDは数字だけです）`
      : `保存できませんでした。${返事.detail || ""}`;
  });

  // ほかのタブで溜まったあとに、このページへ戻ってきたとき。覚えた作品の欄を書きかけのときは
  // 読み直さない（書きかけを消さないため。保存すれば読み直す）
  for (const id of ["own-narou", "own-kakuyomu"]) {
    欄(id).addEventListener("input", () => (書きかけ = true));
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && !書きかけ) {
      映す();
    }
  });

  映す();
})();
