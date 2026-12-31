"use strict";

/**
 * ページ側の貼り込み係（content script）。
 *
 * ここが唯一、投稿ページのDOMを触る場所。守っていること：
 *
 * 1. **読み込まれただけでは何もしない**。下でメッセージの受け口を登録するだけで、
 *    DOMを見るのは、作者がアイコン（または右クリックの項目）を押してメッセージが届いたときだけ
 *    （設計書6.79.2-4「作者の明示操作1回につき1回」）。
 * 2. **送信しない**。click() も submit() も、Enterキーの合成も、このファイルには無い
 *    （6.79.2-2）。埋めるところで止め、投稿ボタンは作者が押す。
 * 3. **HTTPを1本も発しない**（6.79.2-1）。fetch / XMLHttpRequest / WebSocket は使わない。
 * 4. **ページから集めない**（6.79.2-3）。見るのは「埋める欄が在るか」「その欄が空か」だけで、
 *    中身を外（拡張の裏方・クリップボード・どこか）へ持ち出さない。1.5.0 の公開日時の画面では、日時の欄の値・
 *    丸が選ばれているか・画面の題・「作品詳細」のリンクの番号も見るが、これも比べるだけ。
 *    **例外は1つだけ**（0.20.0。作者の答え 2026-11-05「題も添える」）：話の編集画面の題の欄の字を、
 *    裏方に頼まれたときに返す（readEpisodeTitle。投稿したあとの話の番号の封筒に添える。本文は返さない）。
 * 7. **ページへ要素を差し込まない**（0.8.0）。結果は Chrome の知らせ（通知）で出す。
 *    0.7.x まではページの隅に結果の箱を差し込んでいたが、作者の裁定（2026-09-23）で
 *    「ページへHTMLを差し込まない」を約束にしたので、箱ごと外した。
 * 5. **ログイン画面では何もしない**（6.79.6-1）。パスワード欄があれば、欄を探す前に降りる。
 * 6. **欄を探す範囲は投稿フォームの中だけ**。表の formScopes で起点を決め、その配下を探す。
 *    さらに、`#body` のような汎用のセレクタで当たった欄には、**空でも一度確認を出す**
 *    ——見当違いの欄へ無確認で書き込むのが、いちばん起きてほしくない事故のため。
 */
(function () {
  // 1.2.0：note では押すたびに裏方がこのファイルを入れ直す（押したときだけ入る形）。同じページで2度読まれても、
  // 受け口は1つだけにする（2つあると、1回の押しで2回貼り込む）
  if (globalThis.NPHFillListening === true) {
    return;
  }
  globalThis.NPHFillListening = true;
  const Sites = globalThis.NPHSites;
  const Guard = globalThis.NPHGuard;
  const Messages = globalThis.NPHMessages;

  /**
   * ページ上の入力欄から、判定に要る情報「だけ」を写し取る。
   * 値（作者が書いた文字）はここに含めない——判定に不要なものは読まない。
   */
  function collectInputDescriptors() {
    const inputs = document.querySelectorAll("input");
    const descriptors = [];
    inputs.forEach((el) => {
      descriptors.push({
        type: el.type,
        autocomplete: el.getAttribute("autocomplete") || "",
        // 隠しのパスワード欄（自動入力よけ）で機能が死なないよう、見えているかを渡す。
        visible: isVisible(el),
      });
    });
    return descriptors;
  }

  function isVisible(el) {
    // getClientRects().length で足りる（display:none も visibility:hidden の親も 0 になる）。
    try {
      return el.getClientRects().length > 0;
    } catch (_e) {
      return true; // 判定できないときは「見えている」側＝安全に倒す。
    }
  }

  function describeElement(el) {
    return {
      // <button> は type を書かなくても押すと送るボタン（submit）なので、そのように扱う
      type: el.getAttribute("type") || (el.tagName === "TEXTAREA" ? "textarea" : el.tagName === "BUTTON" ? "submit" : ""),
      autocomplete: el.getAttribute("autocomplete") || "",
      readOnly: el.readOnly === true || el.getAttribute("aria-readonly") === "true",
      disabled: el.disabled === true,
    };
  }

  /**
   * 欄を探す起点を決める。
   *
   * `#title` や `div[contenteditable]` をページ全体に掛けると、投稿フォームの外
   * （検索欄、コメント欄、サイドバーの編集領域）に当たりうる。表の formScopes を
   * 上から試し、見つかった要素の**中だけ**を探すのはそのため。
   * どれも見つからなければページ全体に戻すが、そのときに当たった欄は
   * 汎用扱い（＝確認を出す）になるので、無確認で書くことにはならない。
   */
  function findScope(site) {
    if (!Array.isArray(site.formScopes)) {
      return document;
    }
    for (const selector of site.formScopes) {
      try {
        const el = document.querySelector(selector);
        if (el) {
          return el;
        }
      } catch (_e) {
        continue; // セレクタの書き間違いで全体を止めない
      }
    }
    return document;
  }

  /**
   * 起点が、投稿フォームと確かめられたものか。最後の逃げ道の「form」「main form」だけで当たったものは、
   * 問い合わせなど別のフォームかもしれないので、確かとは言わない（欄は見当扱いになり、空でも確認を出す。2026-12-23）
   */
  function scopeIsSure(site, scope) {
    if (scope === document || !Array.isArray(site.formScopes)) {
      return false;
    }
    return site.formScopes.some((selector) => {
      if (selector === "form" || selector === "main form") {
        return false;
      }
      try {
        return document.querySelector(selector) === scope;
      } catch (_e) {
        return false;
      }
    });
  }

  /**
   * 起点の中で、表のセレクタを上から試し、最初に見つかった「書いてよい欄」を返す。
   * 見つからなければ null（＝ページの形が変わった。何もしない）。
   *
   * 戻り値に kind（strict / generic）を載せるのは、**当たり方によって
   * 確認の要否が変わる**ため（guard.js の confirmationNeeded）。
   */
  function findField(fieldSpec, scope, scopeFound) {
    for (const { selector, kind } of Guard.selectorPlan(fieldSpec)) {
      let el;
      try {
        el = scope.querySelector(selector);
      } catch (_e) {
        continue; // セレクタの書き間違いで全体を止めない
      }
      if (!el) {
        continue;
      }
      if (!isVisible(el)) {
        continue;
      }
      // セレクタが思わぬ欄に当たったときの最後の関門（パスワード・隠し・読み取り専用）。
      if (!Guard.isSafeTarget(describeElement(el))) {
        continue;
      }
      // 起点が見つからずページ全体を探したときは、厳密なセレクタでも「確かとは言えない」。
      // 投稿フォームの中だと確かめられていないため、汎用へ格下げして確認を出す。
      return { el, kind: scopeFound ? kind : "generic" };
    }
    return null;
  }

  /**
   * 入れた欄が「ページのどれ」だったのかを短く表す。
   * セレクタは推測で書いてあるので、思わぬ欄に入ったときに作者が気づけるようにする。
   */
  function elementSignature(el) {
    try {
      const tag = String(el.tagName || "").toLowerCase();
      const id = el.id ? `#${el.id}` : "";
      const name = el.getAttribute && el.getAttribute("name") ? `[name=${el.getAttribute("name")}]` : "";
      return `${tag}${id}${name}`;
    } catch (_e) {
      return "";
    }
  }

  /** いまの中身。空かどうかの判定にだけ使い、外へは出さない。 */
  function currentText(el) {
    return el.isContentEditable ? el.textContent || "" : el.value || "";
  }

  /**
   * 欄へ文字を入れる。
   *
   * value を直接代入するだけでは、React などで作られた画面が変更に気づかず、
   * 投稿時に空のまま送られることがある。ネイティブの setter を通してから
   * input / change を配るのはそのため（**送信のイベントは配らない**）。
   */
  function setFieldValue(el, value) {
    if (el.isContentEditable) {
      el.textContent = value;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    const proto =
      el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
    if (descriptor && typeof descriptor.set === "function") {
      descriptor.set.call(el, value);
    } else {
      el.value = value;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  /**
   * 入れた字が、欄に残っているか（2026-12-26）。ページは input の知らせを受けて、欄を元に戻す・途中で切ることがある。
   * 見ずに「入れました」と言うと、作者は切れた本文を投稿しかねない。
   * 改行の書き方（CRLF）と前後の空白の違いは、残ったとみなす。改行が消えて1行につぶれたのは、残ったとみなさない。
   * 比べるだけで、欄の字は外へ出さない（返すのは字数だけ）
   * @returns {null|{label:string, kept:number, wanted:number}} 残っていれば null
   */
  function 残らなかった欄(label, el, value) {
    const 一行だけ = el.tagName === "INPUT";
    const そろえる = (v) => {
      const 字 = String(v).replace(/\r\n?/g, "\n");
      return (一行だけ ? 字.replace(/\n/g, "") : 字).trim();
    };
    // 書式つきの欄は、改行を要素に置き換えることがある（textContent には出ない）。空白と改行を除いて比べる
    const 比べる = (v) => (el.isContentEditable ? String(v).replace(/\s+/g, "") : そろえる(v));
    const いま = currentText(el);
    return 比べる(いま) === 比べる(value) ? null : { label, kept: いま.length, wanted: value.length };
  }

  /** 貼ったあと、欄をもう一度だけ見直すまでの間（ミリ秒）。遅れて欄を書き直すページに気づくため */
  const 見直すまでms = 1000;

  /**
   * 少し遅れてページが欄を戻した・切ったか。**そうと分かる形だけ**を返す：貼る前の字に戻っている、
   * または、貼った字の頭だけが残っている。ほかの違いは、作者がすぐ書き足した・直したのかもしれないので言わない。
   */
  function 遅れて戻った欄(label, el, value, 前の字) {
    const 違う = 残らなかった欄(label, el, value);
    if (違う === null) return null;
    const ならす = (v) => String(v).replace(/\s+/g, "");
    const いま = ならす(currentText(el));
    return いま === ならす(前の字) || ならす(value).startsWith(いま) ? 違う : null;
  }

  /** 欄に書いてある字数の上限（maxlength）を超えていれば返す。スクリプトで入れた字は、上限で止まらない */
  function 上限を超えた欄(label, el, value) {
    const max = Number(el.maxLength);
    const length = String(value).replace(/\r\n?/g, "\n").length;
    return Number.isInteger(max) && max > 0 && length > max ? { label, max, length } : null;
  }

  /**
   * 本文を貼り付けで渡すサイト（note。1.2.0）で、本文に字か画像（区切り線・図も）があるか。
   * 空の ProseMirror は空の段落1つだけを持つ。字を数えるだけで、外へは出さない
   */
  function pasteBodyOccupied(el) {
    if (String(el.textContent || "").trim() !== "") {
      return true;
    }
    try {
      return el.querySelector("img") !== null || el.querySelector("hr") !== null || el.querySelector("figure") !== null;
    } catch (_e) {
      return true; // 確かめられないときは「中身がある」側＝止める側に倒す
    }
  }

  /** 書式つきの欄の、いちばん終わりにカーソルを置く（貼り付けがそこへ入るように） */
  function caretToEnd(el) {
    try {
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      const selection = globalThis.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    } catch (_e) {
      // カーソルを置けなくても、欄の中へ貼り付けを渡せば編集欄がどこかへ入れる（空の欄なので先頭＝終わり）
    }
  }

  /**
   * 書式つきの欄（note の本文。ProseMirror）へ、本文を貼り付けの出来事で渡す（1.2.0）。
   *
   * 字をまるごと置き換えると1段落につぶれる（2026-12-06 作者の Chrome で確かめた）。貼り付けなら、
   * 見出し・段落・太字・引用・区切り線が note の形になる。HTML は受け手の物を素通しにせず、
   * common/richText.js で決めたタグだけに組み直す。封筒に html が無ければ、文字だけの本文から
   * note の改行の形（続く行は <br>、空の行で段落）で作る。
   *
   * **画像**（作者の答え 2026-12-06「1枚30秒まで待つ」。押した間だけ）。2026-12-06 の作者の Chrome での試しで分かったこと：
   * - 画像のファイルを貼ると、note のページが自分で note のサーバーへ上げる。貼った直後は上げる途中の仮の画像が置かれ、
   *   上がり終わるとアドレスが https://assets.st-note.com/… に変わる
   * - 画像のあとはカーソルが画像の出典の欄に入り、続けて貼った文はそこへ入ってしまう（受けた扱いのまま、黙って違う所へ）
   * - 段落を選んで画像を貼ると、画像はその段落の**すぐ後ろ**に入る
   * そこで、文は**全部1回で**貼り、画像の位置には目印の段落（〔画像1をここに〕）を置く。そのあと画像を1枚ずつ、
   * 目印の段落を選んで貼り、note のサーバーの画像が1枚増えるのを最大30秒待ち、増えたら目印を消して次へ進む。
   * 待つのはこの押しの間だけで、ページを見張り続ける仕組みは作らない（setTimeout で区切って数えるだけ）。
   * 30秒で上がらなければそこで止める。残った目印が、どこへ画像を入れればよいかの印になる。
   * 送信・保存のボタンには触れない（貼り付けの出来事は欄にだけ配る）。ヘルパー自身は通信しない
   *
   * @returns {Promise<{ok:boolean, imagesPlaced:number, stoppedAtImage?:number, misplaced?:boolean}>}
   *          ok は「文を欄が受けた」。受けなければ何も入っていない
   */
  async function pasteRichBody(el, envelope, まだ同じ記事か) {
    const RichText = globalThis.NPHRichText;
    const segments =
      typeof envelope.html === "string" && envelope.html !== ""
        ? RichText.sanitizeToSegments(envelope.html).segments
        : [{ kind: "html", html: RichText.plainToHtml(envelope.body) }];
    const 画像の中身 = new Map((envelope.images || []).map((i) => [i.ref, i]));
    // 文の全部と、画像の位置の目印を1つの HTML にする
    const 画像たち = [];
    let html = "";
    for (const seg of segments) {
      if (seg.kind === "html") {
        html += seg.html;
        continue;
      }
      const 中身 = 画像の中身.get(seg.ref);
      if (!中身) {
        continue; // 封筒の検査で1対1を確かめてあるので、ここには来ない
      }
      const 目印 = imageMarker(画像たち.length + 1);
      画像たち.push({ 中身, 目印 });
      html += `<p>${目印}</p>`;
    }
    if (html === "") {
      return { ok: false, imagesPlaced: 0 };
    }
    try {
      el.focus();
    } catch (_e) {
      // 欄へ合わせられなくても、出来事は欄へ直に配る
    }
    const 前の字数 = String(el.textContent || "").length;
    caretToEnd(el);
    const data = new DataTransfer();
    data.setData("text/html", html);
    data.setData("text/plain", envelope.body);
    const ev = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
    el.dispatchEvent(ev);
    // 編集欄が貼り付けを受けると、既定の動きを止めて自分で入れる。止めなかった・字が増えない＝受けていない
    if (ev.defaultPrevented !== true || String(el.textContent || "").length <= 前の字数) {
      return { ok: false, imagesPlaced: 0 };
    }
    // 途中までしか入らないことがある（字が増えただけでは、全部入ったとは言えない。2026-12-26）
    const 字だけ = (v) => String(v).replace(/\s+/g, "");
    const 渡した字 = 字だけ(RichText.textOf(html)).length;
    const 入った字 = 字だけ(el.textContent || "").length;
    const textShort = 入った字 < 渡した字 ? { wanted: 渡した字, got: 入った字 } : undefined;
    let imagesPlaced = 0;
    for (const { 中身, 目印 } of 画像たち) {
      let 結果;
      try {
        結果 = await placeImageAtMarker(el, 中身, 目印, まだ同じ記事か);
      } catch (_e) {
        // 画像を入れられなくても、文は全部入っている。例外のまま返すと「入っていない」と読める
        結果 = "not-accepted";
      }
      if (結果 !== "placed") {
        return { ok: true, imagesPlaced, stoppedAtImage: imagesPlaced + 1, stopReason: 結果, markersLeft: 残った目印(el, 画像たち, imagesPlaced), textShort };
      }
      imagesPlaced += 1;
    }
    if (imagesPlaced > 0) {
      // 目印を消したあと、すぐ前の区切り線が選ばれたまま残ることがある（2026-12-12 本物の note で見た）。
      // そのまま字を打つと区切り線が消えるので、カーソルを終わりへ戻しておく
      caretToEnd(el);
    }
    return { ok: true, imagesPlaced, markersLeft: 残った目印(el, 画像たち, imagesPlaced), textShort };
  }

  /** 画像を入れ終えたのに、消せずに残った目印の数（2026-12-26。残ったまま公開されないよう、知らせで言う） */
  function 残った目印(el, 画像たち, 入れた数) {
    return 画像たち.slice(0, 入れた数).filter(({ 目印 }) => findMarker(el, 目印) !== null).length;
  }

  /**
   * 貼り始めた記事を開いたままかを、あとから確かめる（2026-12-24）。note は読み直さずに記事を移れるので、
   * 待つ間に同じ欄が別の記事のものになりうる。記事の番号はアドレスから読む。［記事を書く］の /new は、
   * あとから番号の付いたアドレスに変わるので、番号の無い間は初めに見えた番号を貼り始めた記事とみなす。
   */
  function 記事を見張る(el) {
    const 番号を読む = () => {
      const m = /^\/notes\/(n[0-9a-z]+)(?:\/|$)/.exec(String((globalThis.location && globalThis.location.pathname) || ""));
      return m ? m[1] : null;
    };
    let 番号 = 番号を読む();
    return () => {
      if (el.isConnected === false) {
        return false;
      }
      const いま = 番号を読む();
      if (番号 === null) {
        番号 = いま;
        return true;
      }
      return いま === 番号;
    };
  }

  const 行に分ける = (v) => String(v).replace(/\r\n?/g, "\n").split("\n");

  /**
   * 書式つきの本文の欄（ネオページ。空のとき <p><br></p>）へ、1行を1段落にして入れる。
   * textContent を置き換えると段落が消えて1行につぶれ、欄の作り手が見ている合図（beforeinput）も届かない。
   * いまの中身を選んでから文書の編集の命令で入れるので、キーで打ったのと同じ合図が届き、Ctrl+Z で戻せる。
   * 渡す HTML は <p> と <br> だけで、本文の字はすべて文字として渡す
   * @returns {"ok"|"not-accepted"|"paragraphs-lost"}
   */
  function 段落で入れる(el, value) {
    const 字にする = (v) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const 行たち = 行に分ける(value);
    const 前の字 = currentText(el);
    let 受けた = false;
    try {
      el.focus();
      受けた =
        selectContents(el) &&
        document.execCommand("insertHTML", false, 行たち.map((v) => `<p>${v === "" ? "<br>" : 字にする(v)}</p>`).join("")) === true;
    } catch (_e) {
      受けた = false;
    }
    if (!受けた || (currentText(el) === 前の字 && 残らなかった欄("", el, value) !== null)) {
      return "not-accepted";
    }
    const 字のある = (v) => v.trim() !== "";
    const 段落の数 = Array.from(el.children || []).filter((c) => 字のある(String(c.textContent || ""))).length;
    return 段落の数 < 行たち.filter(字のある).length ? "paragraphs-lost" : "ok";
  }

  /** 初回の案内（introjs）が画面に出たままなら、閉じるように添える */
  function 案内の文() {
    const 案内 = document.querySelector(".introjs-tooltip");
    return 案内 && isVisible(案内) ? Messages.PAGE.guideOpen : "";
  }

  /** 画像の位置の目印（貼り込みが途中で止まったとき、作者がどこへ画像を入れればよいかの印にもなる） */
  function imageMarker(n) {
    return `〔画像${n}をここに〕`;
  }

  /** 目印の段落を探す（字がちょうど目印のもの） */
  function findMarker(el, 目印) {
    try {
      return Array.from(el.querySelectorAll("p")).find((p) => String(p.textContent || "") === 目印) || null;
    } catch (_e) {
      return null;
    }
  }

  /** 段落の中身を選ぶ */
  function selectContents(node) {
    try {
      const range = document.createRange();
      range.selectNodeContents(node);
      const selection = globalThis.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      return true;
    } catch (_e) {
      return false;
    }
  }

  /** 選び直しを編集欄が覚えるまでの間（ms） */
  const 選び直しの間ms = 150;

  /**
   * 段落の中身を選び、編集欄がその選び直しを覚えるまで少し待つ。
   * note の編集欄は、選び直しを少し遅れて覚える。選んだ直後に画像を貼ると、前に覚えていた場所（文を貼ったあとなら
   * 記事のいちばん下）へ入ってしまう（2026-12-12 作者の Chrome で起きた。0.15秒待つと目印の所へ入った）
   */
  async function selectAndSettle(el, node) {
    try {
      el.focus();
    } catch (_e) {
      // 欄へ合わせられなくても、選ぶ所までは試す。違う所に入れば、入ったあとの確かめで止まる
    }
    if (!selectContents(node)) {
      return false;
    }
    await new Promise((resolve) => setTimeout(resolve, 選び直しの間ms));
    return true;
  }

  /** 目印の段落のすぐ後ろに、上がり終えた画像があるか */
  function imageFollowsMarker(el, 目印) {
    const 子たち = Array.from(el.children || []);
    const 次 = 子たち[子たち.indexOf(findMarker(el, 目印)) + 1];
    return findMarker(el, 目印) !== null && 次 !== undefined && countUploadedImages(次) > 0;
  }

  /**
   * 目印の段落を選んで画像を1枚貼り、note のサーバーの画像が1枚増えるのを最大30秒待ち、増えたら目印を消す。
   * 目印のすぐ後ろに入ったかも見る。違う所に入ったら、目印を残して止める（続けると残りも違う所へ入る）
   * 待つ間に作者が別の記事へ移っていたら、そこで止める（移った先の記事へ画像を入れない）
   * @returns {Promise<"placed"|"no-marker"|"not-accepted"|"timeout"|"misplaced"|"moved">}
   */
  async function placeImageAtMarker(el, 中身, 目印, まだ同じ記事か) {
    if (!まだ同じ記事か()) {
      return "moved";
    }
    const 目印の段落 = findMarker(el, 目印);
    if (!目印の段落) {
      return "no-marker";
    }
    const 選べた = await selectAndSettle(el, 目印の段落);
    if (!まだ同じ記事か()) {
      return "moved";
    }
    if (!選べた) {
      return "not-accepted";
    }
    const 前の数 = countUploadedImages(el);
    const data = new DataTransfer();
    data.items.add(imageFile(中身));
    const ev = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
    el.dispatchEvent(ev);
    if (ev.defaultPrevented !== true) {
      return "not-accepted";
    }
    const 上がった = await waitForUpload(el, 前の数, まだ同じ記事か);
    if (!まだ同じ記事か()) {
      return "moved";
    }
    if (!上がった) {
      return "timeout";
    }
    if (!imageFollowsMarker(el, 目印)) {
      return "misplaced";
    }
    await removeMarker(el, 目印);
    return "placed";
  }

  /** 欄の中の、note のサーバーへ上がり終えた画像の数（アドレスの頭だけを見る。中身は読まない） */
  function countUploadedImages(el) {
    try {
      return Array.from(el.querySelectorAll("img")).filter((img) =>
        String(img.getAttribute("src") || "").startsWith("https://assets.st-note.com/")
      ).length;
    } catch (_e) {
      return 0;
    }
  }

  /** 画像の待ちの上限と、数え直す間隔（作者の答え 2026-12-06「1枚30秒まで待つ」） */
  const 画像の待ち = { 上限ms: 30000, 間隔ms: 300 };

  /** 上がり終えた画像が増えるまで、押しの間だけ待つ。増えたら true、30秒で増えなければ false */
  async function waitForUpload(el, 前の数, まだ同じ記事か) {
    for (let 待った = 0; 待った < 画像の待ち.上限ms; 待った += 画像の待ち.間隔ms) {
      await new Promise((resolve) => setTimeout(resolve, 画像の待ち.間隔ms));
      if (!まだ同じ記事か()) {
        return false;
      }
      if (countUploadedImages(el) > 前の数) {
        return true;
      }
    }
    return false;
  }

  /**
   * 目印の段落を消す。字を選んで消し、残った空の段落を後ろ向きに消す（前の段落・見出しにくっつく形で消える。
   * 2026-12-06 の試しで、前が段落でも見出しでも崩れなかった）。いちばん上の目印は空の段落が1つ残る
   */
  async function removeMarker(el, 目印) {
    const 目印の段落 = findMarker(el, 目印);
    if (!目印の段落) {
      return;
    }
    const 先頭 = Array.from(el.children || []).indexOf(目印の段落) === 0;
    if (!(await selectAndSettle(el, 目印の段落))) {
      return;
    }
    try {
      // 待つ間に選びが動いていたら消さない（目印のほかの字を消さないため）
      if (String(globalThis.getSelection()).trim() !== 目印) {
        return;
      }
      document.execCommand("delete");
      await new Promise((resolve) => setTimeout(resolve, 選び直しの間ms));
      // 目印の字が消えたのを確かめてから、残った空の段落を消す
      const 今の場所 = globalThis.getSelection().anchorNode;
      const 空の所 = !今の場所 || String(今の場所.textContent || "") === ""; // 待つ間にほかの字の所へ動いていたら消さない
      if (!先頭 && 空の所 && findMarker(el, 目印) === null) {
        document.execCommand("delete");
      }
    } catch (_e) {
      // 消せなくても画像は入っている。目印の字が残るだけ
    }
  }

  /** 封筒の画像（base64）を、貼り付けに載せるファイルにする。名前は札から作る（作者のファイルの名前は使わない） */
  function imageFile(中身) {
    const 字 = atob(中身.data);
    const bytes = new Uint8Array(字.length);
    for (let i = 0; i < 字.length; i++) {
      bytes[i] = 字.charCodeAt(i);
    }
    const 拡張子 = 中身.mime === "image/png" ? "png" : 中身.mime === "image/gif" ? "gif" : "jpg";
    return new File([bytes], `image-${中身.ref}.${拡張子}`, { type: 中身.mime });
  }

  /** 扉絵の切り抜きの画面が出るまでの待ちの上限と、見直す間隔（1.3.0。本物は 0.1 秒で出た） */
  const 扉絵の待ち = { 上限ms: 5000, 間隔ms: 100 };

  /**
   * note の扉絵（見出し画像）を、題の上の絵のボタンへ「落とし」、切り抜きの画面まで出す（1.3.0）。
   * 作者の答え（2026-12-12「その形で作る」）：**ボタンは1つも押さない**。［保存］は作者が押す。
   *
   * 2026-12-12 作者の Chrome で確かめた形：
   * - 絵のボタンは、題の欄より上にある button[data-id="ButtonIcon"] で、題の欄と横の範囲が重なるもの
   *   （左の AI アシスタントの欄にも同じ形のボタンがあるので、横の範囲で外す）。ちょうど1つでなければ何もしない
   * - 押しても一覧は開かない（人の手で押したときだけ開く）。画像のファイルを載せた drop を送ると、ページが受けて
   *   切り抜きの画面（［キャンセル］［保存］）を出す。ファイルを選ぶ窓は開かない
   * - 扉絵のある記事は、題の上に img[alt="eyecatch"] がある。そのときは入れない（置き換えると元の扉絵が戻らない）
   *
   * 画面への差し込みはしない。送るのは drag の出来事3つだけ（一線のテストが、ここだけに許す）。
   * @returns {Promise<{ok:true}|{ok:false, reason:"exists"|"not-found"|"not-accepted"|"no-crop"}>}
   */
  async function placeCover(titleEl, cover) {
    try {
      if (document.querySelector('img[alt="eyecatch"]')) {
        return { ok: false, reason: "exists" };
      }
      if (!titleEl) {
        return { ok: false, reason: "not-found" };
      }
      const 題 = titleEl.getBoundingClientRect();
      const 候補 = Array.from(document.querySelectorAll('button[data-id="ButtonIcon"]')).filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.bottom <= 題.top && r.right > 題.left && r.left < 題.right;
      });
      if (候補.length !== 1) {
        return { ok: false, reason: "not-found" };
      }
      const 落とし先 = 候補[0];
      const 字 = atob(cover.data);
      const bytes = new Uint8Array(字.length);
      for (let i = 0; i < 字.length; i++) {
        bytes[i] = 字.charCodeAt(i);
      }
      const 拡張子 = cover.mime === "image/png" ? "png" : cover.mime === "image/webp" ? "webp" : "jpg";
      const 渡し = new DataTransfer();
      渡し.items.add(new File([bytes], `cover.${拡張子}`, { type: cover.mime }));
      const r = 落とし先.getBoundingClientRect();
      const 形 = {
        bubbles: true,
        cancelable: true,
        composed: true,
        dataTransfer: 渡し,
        clientX: r.left + r.width / 2,
        clientY: r.top + r.height / 2,
      };
      落とし先.dispatchEvent(new DragEvent("dragenter", 形));
      落とし先.dispatchEvent(new DragEvent("dragover", 形));
      // ページが受けると drop の既定の動き（ファイルを開く）を止める。止めなければ受けなかった
      if (落とし先.dispatchEvent(new DragEvent("drop", 形))) {
        return { ok: false, reason: "not-accepted" };
      }
      for (let 待った = 0; 待った < 扉絵の待ち.上限ms; 待った += 扉絵の待ち.間隔ms) {
        await new Promise((resolve) => setTimeout(resolve, 扉絵の待ち.間隔ms));
        const 保存 = Array.from(document.querySelectorAll("button")).filter(
          (b) => String(b.textContent || "").trim() === "保存" && b.getBoundingClientRect().width > 0
        );
        if (保存.length > 0) {
          return { ok: true };
        }
      }
      return { ok: false, reason: "no-crop" };
    } catch (_e) {
      return { ok: false, reason: "not-found" };
    }
  }

  /**
   * 章を選ぶ（0.15.0。表に chapter の欄を持つサイト＝いまはアルファポリスだけ）。
   *
   * 呼ぶのは、題と本文を入れ終えたあとだけ。ログイン画面・本文欄が無い画面・確認で断られたときは
   * その前に fill が返っているので、章にも触らない。
   * 読むのは選択肢の字だけで、比べるのに使ったら捨てる（外へ持ち出さない。設計書2章の4）。
   *
   * @returns {undefined|{ok:true, label:string}|{ok:false, reason:string, chapter:string, count?:number}}
   *          undefined は「章のことは何も言わない」（封筒に章が無い・表に章の欄が無い）
   */
  function selectChapter(site, scope, scopeFound, chapter) {
    if (typeof chapter !== "string" || chapter.trim() === "" || !site.chapter) {
      return undefined;
    }
    const 見つからない = { ok: false, reason: "not-found", chapter };
    // 起点（投稿フォーム）が見つからないときは探さない。ページ全体の select に当てると、
    // 投稿と関係のない選択（並べ替え・絞り込みなど）を黙って変えかねないため。
    if (!scopeFound) {
      return 見つからない;
    }
    let el = null;
    for (const selector of site.chapter.selectors || []) {
      try {
        const found = scope.querySelector(selector);
        if (found && found.tagName === "SELECT") {
          el = found;
          break;
        }
      } catch (_e) {
        continue; // セレクタの書き間違いで全体を止めない
      }
    }
    if (!el) {
      return 見つからない;
    }
    // 見えているかは問わない。サイトが本物の select を隠して自前の見た目を重ねていることがあり、
    // その場合も change を配れば見た目は追いつく。選べない状態（disabled）だけは触らない。
    if (el.disabled === true) {
      return { ok: false, reason: "disabled", chapter };
    }
    const 選択肢 = Array.from(el.options || []).map((o) => ({
      // 比べるだけなので長さに上限を掛ける（封筒の章の上限より十分長く）
      label: String(o.textContent || "").slice(0, 300),
      value: typeof o.value === "string" ? o.value : "",
    }));
    const 選んだ = Guard.pickChapterOption(選択肢, chapter);
    if (!選んだ.ok) {
      return { ok: false, reason: 選んだ.reason, chapter, count: 選んだ.count };
    }
    setSelectIndex(el, 選んだ.index);
    // ページが選びを元に戻していないか（2026-12-26）
    if (el.selectedIndex !== 選んだ.index) {
      return { ok: false, reason: "reverted", chapter };
    }
    return { ok: true, label: Guard.normalizeChapterLabel(選択肢[選んだ.index].label) };
  }

  /**
   * select の項目を選ぶ。setFieldValue と同じく、ネイティブの setter を通してから
   * input / change を配る（React などで作られた画面が変更に気づくように。送信のイベントは配らない）。
   */
  function setSelectIndex(el, index) {
    const value = el.options[index].value;
    const descriptor =
      typeof HTMLSelectElement !== "undefined"
        ? Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")
        : undefined;
    if (descriptor && typeof descriptor.set === "function") {
      descriptor.set.call(el, value);
    } else {
      el.value = value;
    }
    // 同じ value の項目が2つあると value では目当ての位置にならないので、位置で合わせ直す
    if (el.selectedIndex !== index) {
      el.selectedIndex = index;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  /**
   * アドレスに作品の番号が無い画面（なろうの下書き。1.5.0）で、ページの「作品詳細」のリンクの番号と照らす。
   * 行き先の数字を比べるだけで、外へは出さない（違うときの知らせにだけ、画面の番号を書く）
   * @returns {null|object} 合っていれば null、止めるときは結果
   */
  function 作品の番号を照らす(site, workId) {
    const { linkText, linkPattern } = site.workIdOnPage;
    const 番号たち = new Set();
    for (const a of Array.from(document.querySelectorAll("a"))) {
      const m = String(a.textContent || "").trim() === linkText ? linkPattern.exec(String(a.getAttribute("href") || "")) : null;
      if (m) {
        番号たち.add(m[1]);
      }
    }
    if (番号たち.size === 1 && 番号たち.has(workId)) {
      return null;
    }
    const 結果 =
      番号たち.size === 1
        ? { ok: false, reason: "work-mismatch", expectedWorkId: workId, actualWorkId: [...番号たち][0] }
        : { ok: false, reason: "work-id-not-found" };
    return { ok: false, reason: `match-${結果.reason}`, message: Messages.messageForMatch(結果) };
  }

  /** 1回目（話の画面）の知らせに添える、公開日時と割り込みの番号のこと（1.5.0）。欄には触らない */
  function この画面では入れない物の文(site, envelope, pageKind) {
    if (envelope.publishAt === undefined && envelope.insertAt === undefined) {
      return "";
    }
    const PublishAt = globalThis.NPHPublishAt;
    const いま = new Date();
    const 日時 = envelope.publishAt === undefined ? null : PublishAt.parsePublishAt(envelope.publishAt);
    const パス = String((globalThis.location && globalThis.location.pathname) || "");
    return Messages.laterFieldsNote({
      siteId: site.id,
      siteName: site.label,
      hasSchedule: Boolean(site.schedule),
      published: (site.publishedPagePatterns || []).some((re) => re.test(パス)),
      edit: pageKind === "edit",
      publishAt: 日時 ? 日時の様子(日時, いま, site.schedule) : undefined,
      insertAt: envelope.insertAt,
    });
  }

  /** 公開日時の、画面に出す字と、入れてよいか */
  function 日時の様子(日時, いま, 決まり) {
    const PublishAt = globalThis.NPHPublishAt;
    const check = PublishAt.checkPublishAt(日時, いま, 決まり);
    if (check.lastDate) {
      check.lastLabel = PublishAt.dateLabel(check.lastDate);
    }
    return { label: PublishAt.labelOf(日時, いま), time: PublishAt.formatsOf(日時).time, check };
  }

  /* ---- 公開日時の画面（2回目。1.5.0）。題と本文の欄は探しもしない。丸の選択は、選ばれているかを見るだけ ---- */

  /** 見えていて、書いてよい欄だけを返す。手で打てない欄は、表で名指しした物（readOnlyOk）だけを許す */
  function 使える欄たち(selector, readOnlyOk) {
    return Array.from(document.querySelectorAll(selector)).filter((el) => {
      const 様子 = describeElement(el);
      return isVisible(el) && Guard.isSafeTarget(readOnlyOk === true ? { ...様子, readOnly: false } : 様子);
    });
  }

  const 題をならす = (v) => String(v || "").replace(/\s+/g, " ").trim();

  /**
   * その囲みの中に、題とちょうど同じ字の、見えている要素があるか。比べるだけで外へは出さない。
   * なろうの下書きの画面は、「下書き」の印と同じ囲みに題が裸の字で置かれている（2026-12-27 に見た）ので、
   * 囲みの字の全部だけでなく、囲みに直に置かれた字の1つずつとも比べる
   */
  function 題が出ているか(囲み, 題) {
    const 目当て = 題をならす(題);
    const 字でない = ["SCRIPT", "STYLE", "TEXTAREA", "OPTION", "SELECT"];
    return (
      目当て !== "" &&
      Array.from(囲み.querySelectorAll("*")).some(
        (el) =>
          !字でない.includes(el.tagName) &&
          (題をならす(el.textContent) === 目当て ||
            Array.from(el.childNodes).some((n) => n.nodeType === 3 && 題をならす(n.data) === 目当て)) &&
          isVisible(el)
      )
    );
  }

  /** 下書きの話ごとに欄が並ぶ画面で、その欄だけを含むいちばん大きい囲み（＝その話の行） */
  function 話の行(欄, 欄たち) {
    let 行 = 欄.parentElement;
    while (行 && 行.tagName !== "FORM") {
      const 上 = 行.parentElement;
      if (!上 || ["MAIN", "BODY", "HTML"].includes(上.tagName) || 欄たち.some((e) => e !== 欄 && 含む(上, e))) {
        break;
      }
      行 = 上;
    }
    return 行;
  }

  function 含む(囲み, el) {
    for (let e = el; e; e = e.parentElement) {
      if (e === 囲み) return true;
    }
    return false;
  }

  /**
   * 日時の欄を探す。
   * @returns {{els:Element[]}|{stop:string, count?:number}} stop は not-chosen・no-field・no-episode
   */
  function 日時の欄を探す(決まり, 題) {
    if (決まり.rowPerEpisode) {
      const 名が合う = (el) => 決まり.rowPerEpisode.test(String(el.getAttribute("name") || ""));
      const 全部 = Array.from(document.querySelectorAll(決まり.parts[0].selector)).filter(名が合う);
      const 使える = 使える欄たち(決まり.parts[0].selector).filter(名が合う);
      if (使える.length === 0) {
        return { stop: "no-field" };
      }
      const 合う行 = 使える.filter((el) => {
        const 行 = 話の行(el, 全部);
        return 行 !== null && 題が出ているか(行, 題);
      });
      return 合う行.length === 1 ? { els: 合う行 } : { stop: "no-episode", count: 合う行.length };
    }
    const 丸 = document.querySelector(決まり.chosen);
    const 見つけた = 決まり.parts.map((p) => 使える欄たち(p.selector, p.readOnlyOk));
    if (丸 && 丸.checked !== true) {
      return { stop: "not-chosen" };
    }
    if (丸 && 見つけた.every((els) => els.length === 1)) {
      return { els: 見つけた.map((els) => els[0]) };
    }
    const 出ていない = 見つけた.every((els) => els.length === 0);
    return { stop: 決まり.opensInPage === true && 出ていない ? "not-chosen" : "no-field" };
  }

  /** 欄ごとに入れる値を決める。選択肢に無ければ null（1つも触らない） */
  function 入れる値たち(決まり, els, 日時) {
    const 形 = globalThis.NPHPublishAt.formatsOf(日時);
    const 値 = 決まり.parts.map((p, i) => {
      if (p.format) {
        return { el: els[i], value: 形[p.format] };
      }
      // 選択肢の字は「8」のことも「08」のこともあるので、数で比べる。空の選択肢は 0 とみなさない
      const 当たり = Array.from(els[i].options || [])
        .map((o, index) => ({ value: String(o.value).trim(), index }))
        .filter((o) => /^\d+$/.test(o.value) && Number(o.value) === 日時[p.number]);
      return 当たり.length === 1 ? { el: els[i], index: 当たり[0].index } : null;
    });
    return 値.includes(null) ? null : 値;
  }

  const いまの値 = (x) => (x.index !== undefined ? x.el.selectedIndex : currentText(x.el));
  const 入れたい値 = (x) => (x.index !== undefined ? x.index : x.value);
  function 値を置く(x, v) {
    if (x.index === undefined) {
      setFieldValue(x.el, v);
    } else if (v >= 0) {
      setSelectIndex(x.el, v);
    } else {
      x.el.selectedIndex = -1;
    }
  }

  /** 組の欄へ全部入れる。1つでも残らなければ、全部を入れる前の値へ戻して false */
  function 組で入れる(組) {
    for (const x of 組) {
      x.前 = いまの値(x);
    }
    for (const x of 組) {
      値を置く(x, 入れたい値(x));
    }
    if (組.every((x) => x.el.isConnected !== false && いまの値(x) === 入れたい値(x))) {
      return true;
    }
    for (const x of 組) {
      値を置く(x, x.前);
    }
    return false;
  }

  /** 1秒後に、入れる前の値か空へ戻っているか（ほかの違いは、作者が直したのかもしれないので言わない） */
  function 組が戻ったか(組) {
    return 組.some((x) => {
      const いま = いまの値(x);
      return 入れたい値(x) !== x.前 && (いま === x.前 || いま === "" || いま === -1);
    });
  }

  /**
   * 公開日時の画面で押したとき。日時（なろうは割り込みの番号も）だけを入れる。予約の確定は作者が押す
   */
  function fillSchedule(site, envelope, 照らした) {
    const PublishAt = globalThis.NPHPublishAt;
    const S = Messages.SCHEDULE;
    const 決まり = site.schedule;
    const 結果 = (ok, reason, message, 足す) => ({
      ok,
      ...(ok ? {} : { reason }),
      message,
      schedule: true,
      workIdChecked: 照らした || undefined,
      ...足す,
    });
    const 日時 = envelope.publishAt === undefined ? null : PublishAt.parsePublishAt(envelope.publishAt);
    const 番号 = 決まり.insertAt ? envelope.insertAt : undefined;
    if (!日時 && 番号 === undefined) {
      return 結果(false, "schedule-nothing", S.nothing);
    }

    // 1. 欄を探し、いまの値を見る（まだ何も触らない）
    const 欄 = 日時 ? 日時の欄を探す(決まり, envelope.title) : null;
    const els = 欄 && 欄.els;
    // 日付・時・分が別の欄（なろう）と、日付と時刻が別か1つの欄（ほか）
    const 欄の字 = (els || []).map((el) => currentText(el).trim());
    const いまの日時 = PublishAt.fromFields(欄の字.length === 3 ? 欄の字[0] : 欄の字.join(" "), 欄の字[1], 欄の字[2]);
    const いまの日時の字 = 欄の字[0] || "";
    const 日時が出ている = いまの日時の字 !== "";
    const 決まりと欄 = { ...決まり };
    決まり.parts.forEach((p, i) => {
      if (els && p.maxFromField) {
        決まりと欄.maxDate = els[i].getAttribute("max") || "";
      }
    });
    const 日時を見る = () => 日時の様子(日時, new Date(), 決まりと欄);
    const 値たち = els ? 入れる値たち(決まり, els, 日時) : null;
    const 番号の欄 = 番号 === undefined ? [] : 使える欄たち(決まり.insertAt);

    // 2. 日時を入れない理由（先に言うのは、過ぎた・刻みに合わない。選び直しても入らないため）
    let 日時の失敗 = null;
    const 日時を確かめる = () => {
      if (!日時) return;
      const 様子 = 日時を見る();
      if (!様子.check.ok) {
        日時の失敗 = ["schedule-bad-time", S.badTime(様子.check, site.label, 様子.label, 様子.time, 日時が出ている)];
      } else if (欄.stop === "not-chosen") {
        日時の失敗 = ["schedule-not-chosen", S.notChosen[site.id]];
      } else if (欄.stop === "no-episode") {
        日時の失敗 = ["schedule-no-episode", S.noEpisode(題をならす(envelope.title), 欄.count)];
      } else if (欄.stop) {
        日時の失敗 = ["fields-not-found", S.notPlaced(false)];
      } else if (値たち === null) {
        日時の失敗 = ["schedule-bad-time", S.badTime({ reason: "no-option" }, site.label, 様子.label, 様子.time, 日時が出ている)];
      }
    };
    日時を確かめる();
    const 番号を入れる = 番号 !== undefined && 番号の欄.length === 1;

    // 3. 入れる物があるときだけ、確かめる
    if ((日時 && !日時の失敗) || 番号を入れる) {
      const いま = new Date();
      const 訊く = {};
      if (!決まり.rowPerEpisode && !題が出ているか(document, envelope.title)) {
        訊く.title = 題をならす(envelope.title);
      }
      const 初めの値のまま = 決まり.startsAtNextHour === true && いまの日時 && PublishAt.isUntouchedNextHour(いまの日時, いま);
      if (日時 && !日時の失敗 && 日時が出ている && !初めの値のまま && !(いまの日時 && いまの日時.time === 日時.time)) {
        訊く.dateNow = いまの日時 ? PublishAt.labelOf(いまの日時, いま) : いまの日時の字.slice(0, 40);
        訊く.dateNew = PublishAt.labelOf(日時, いま);
      }
      const いまの番号 = 番号を入れる ? currentText(番号の欄[0]).trim() : "";
      if (いまの番号 !== "" && いまの番号 !== String(番号)) {
        訊く.insertNow = いまの番号.slice(0, 20);
        訊く.insertNew = 番号;
      }
      if (Object.keys(訊く).length > 0) {
        if (!window.confirm(S.confirm(訊く))) {
          return 結果(false, "canceled", Messages.PAGE.canceled);
        }
        // 窓を開いている間に過ぎることがあるので、入れる直前の時刻でもう一度見る
        日時を確かめる();
      }
    }

    // 4. 入れる。日時と番号は別々の組で、片方だけでも入る
    const 文 = [];
    const 失敗 = [];
    const 入れた組 = [];
    const 日時も = Boolean(日時) && !日時の失敗 && 組で入れる(値たち);
    if (日時も) {
      文.push(S.filled(日時を見る().label));
      入れた組.push([値たち, S.lateDate]);
    } else if (日時) {
      失敗.push(日時の失敗 || ["not-kept", S.notPlaced(日時が出ている || currentText(els[0]).trim() !== "")]);
    }
    if (番号 !== undefined) {
      const 組 = 番号を入れる ? [{ el: 番号の欄[0], value: String(番号) }] : null;
      if (組 && 組で入れる(組)) {
        文.push(S.insertFilled(番号));
        入れた組.push([組, S.lateInsert]);
      } else {
        失敗.push(
          組 ? ["not-kept", S.insertNotPlaced] : 番号の欄.length === 0 ? ["schedule-not-chosen", S.insertNotChosen] : ["fields-not-found", S.insertNotPlaced]
        );
      }
    }
    if (日時も && 入れた組.length === 2) {
      文.push(S.bothFilled);
    }
    文.push(...失敗.map((x) => x[1]));
    if (入れた組.length > 0) {
      文.push(S.closing(日時も));
    }

    // 5. 1秒後に1回だけ見直す
    const 貼った画面 = location.href;
    const 見直す = () => {
      const 戻った = location.href === 貼った画面 ? 入れた組.filter(([組]) => 組が戻ったか(組)).map((x) => x[1]) : [];
      return 戻った.length > 0 ? 結果(false, "not-kept", 戻った.join(""), { late: true }) : null;
    };
    return 結果(失敗.length === 0, 失敗.length > 0 ? 失敗[0][0] : undefined, 文.join(""), 入れた組.length > 0 ? { 見直す } : {});
  }

  /** 題と本文のほかに、このサイトだけが持つ字の欄（1.5.0。なろうの前書き・後書き）。並びは画面の順 */
  const 足す欄の名 = ["preface", "postscript"];

  /**
   * 貼り込みの本体。拡張の裏方からのメッセージ1回につき1回だけ走る。
   */
  function fill(envelope, pageKind, 貼ったことがある) {
    // 1. ログイン画面なら、欄を探すまでもなく降りる。
    if (Guard.isLoginLikePage(collectInputDescriptors())) {
      return { ok: false, reason: "login-page", message: Messages.PAGE.loginPage };
    }

    const site = Sites.siteById(envelope.site);
    if (!site || !site.supported) {
      return { ok: false, reason: "fields-not-found", message: Messages.PAGE.fieldsNotFound };
    }

    // 1の2. いまのページのアドレスで、もう一度照合する（2026-11-27）。裏方は押した瞬間のアドレスで照合するが、
    //    クリップボードを読むあいだに同じタブが別の作品の画面へ移ることがある。画面の種類（新規作成／編集）も
    //    いまの画面のほうに合わせる（編集画面なら、置き換えの確認を毎回出す）
    const Match = globalThis.NPHMatch;
    let ページで照らした = false;
    if (Match && typeof location !== "undefined" && location && location.href) {
      const いま = Match.checkTarget(envelope, location.href, Sites.SITES);
      if (!いま.ok) {
        return { ok: false, reason: "match-" + String(いま.reason || ""), message: Messages.messageForMatch(いま) };
      }
      pageKind = いま.pageKind;
      if (いま.workIdOnPage) {
        const 違う = 作品の番号を照らす(site, envelope.workId);
        if (違う) {
          return 違う;
        }
        ページで照らした = true;
      }
      // 公開日時の画面（1.5.0）では、題と本文に触らず日時だけを入れる
      if (pageKind === "schedule") {
        return fillSchedule(site, envelope, ページで照らした);
      }
    }

    // 字数の上限（表の limits を持つサイトだけ）。超えていたら欄を探す前に止める——入れずに止めて知らせる
    // （作者の答え 2026-11-18）。確認の窓も出さず、どの欄にも触らない
    const 超え = Guard.overLimits(envelope, site.limits);
    if (超え.length > 0) {
      return { ok: false, reason: "over-limit", message: Messages.messageForOverLimit(site.label, 超え) };
    }

    // 2. 欄を探す。探すのは投稿フォームの中だけ（ページ全体を当てにいかない）。
    //    本文欄が無ければ、ここが「話の作成画面」ではないということ。
    const scope = findScope(site);
    const scopeFound = scopeIsSure(site, scope);
    if (site.scopeRequired === true && !scopeFound) {
      return { ok: false, reason: "fields-not-found", message: Messages.PAGE.fieldsNotFound };
    }
    const title = findField(site.fields.title, scope, scopeFound);
    const body = findField(site.fields.body, scope, scopeFound);
    if (!body) {
      return { ok: false, reason: "fields-not-found", message: Messages.PAGE.fieldsNotFound };
    }

    // 前に貼った原稿で、画面の本文がそのままなら、貼り直さない（1.5.0。受け口が、番号を渡す道へ回す）
    if (貼ったことがある && 残らなかった欄(site.fields.body.label, body.el, envelope.body) === null) {
      return { ok: false, reason: "same-body" };
    }

    // 2の2. 本文を貼り付けで渡すサイト（note。1.2.0）は、本文に字か画像があれば入れずに止める。
    //      自動で下書きに保存されるので、置き換えると元の原稿が消え、読み直しても戻らない。確認の窓も出さない
    const 貼り付けで渡す = site.bodyMode === "paste";
    const 段落で渡す = site.bodyMode === "paragraphs";
    if (貼り付けで渡す && pasteBodyOccupied(body.el)) {
      return { ok: false, reason: "body-not-empty", message: Messages.PAGE.pasteBodyNotEmpty };
    }

    // 3. 入れる欄を決め、それぞれ「中身があるか」「確かな当たり方か」を見る。
    const willFillTitle = title !== null && envelope.title !== "";
    const targets = [];
    if (willFillTitle) {
      targets.push({
        label: Messages.describeField(site.fields.title.label, elementSignature(title.el)),
        matchKind: title.kind,
        occupied: currentText(title.el).trim() !== "",
      });
    }
    targets.push({
      label: Messages.describeField(site.fields.body.label, elementSignature(body.el)),
      matchKind: body.kind,
      // 書式つきの欄は、字が無くても画像があることがある
      occupied: 段落で渡す ? pasteBodyOccupied(body.el) : currentText(body.el).trim() !== "",
    });

    // 前書き・後書き（1.5.0）。コピーしたデータにあり、このサイトが欄を持つときだけ
    const 足す欄 = 足す欄の名
      .filter((名) => site.fields[名] && typeof envelope[名] === "string" && envelope[名] !== "")
      .map((名) => ({ label: site.fields[名].label, value: envelope[名], found: findField(site.fields[名], scope, scopeFound) }));
    const 入れる足す欄 = 足す欄.filter((x) => x.found !== null);
    for (const x of 入れる足す欄) {
      x.前の字 = currentText(x.found.el);
      targets.push({ label: x.label, matchKind: x.found.kind, occupied: x.前の字.trim() !== "" });
    }

    // 中身がある欄（6.79.6-3。書きかけを黙って消さない）と、
    // 汎用セレクタで当たった欄（本当にその欄かを機械では確かめられない）は、確認してから。
    const 確認 = Guard.confirmationNeeded(targets);
    if (pageKind === "edit") {
      /*
        0.20.0：話の編集画面。保存済みの本文を置き換えるので、**中身があってもなくても毎回確かめる**
        （作者の答え 2026-11-04「毎回出す」）。字数と、画面の題とコピーした題が違うかを並べる。
        画面の字は比べて数えるだけで、外へは出さない（設計書2章の4）
      */
      const 画面の題 = title ? currentText(title.el) : "";
      const agreed = window.confirm(
        Messages.confirmReplace({
          currentLength: currentText(body.el).length,
          newLength: envelope.body.length,
          screenTitle: 画面の題,
          newTitle: envelope.title,
          // 中身の入った欄でも、見当で当たっていれば一文を出す（2026-11-28）
          uncertain: 確認.guessed,
          alsoReplaced: 入れる足す欄.filter((x) => x.前の字.trim() !== "").map((x) => x.label),
          pastedBefore: 貼ったことがある,
        })
      );
      if (!agreed) {
        return { ok: false, reason: "canceled", message: Messages.PAGE.canceled };
      }
    } else if (確認.needsConfirm) {
      const agreed = window.confirm(Messages.confirmFill(確認));
      if (!agreed) {
        // 断られたら、片方だけ入れることもしない。何もしない。
        return { ok: false, reason: "canceled", message: Messages.PAGE.canceled };
      }
    }

    // 4. 埋める。ここで終わり——送信はしない。
    const filled = [];
    const skipped = [];
    if (貼り付けで渡す) {
      // 本文を貼り付けで渡すサイト（note）。画像の上がり待ちがあるので、ここからは非同期で返す
      return fillByPaste(site, title, body, envelope, willFillTitle);
    }
    const 前の題 = title ? currentText(title.el) : "";
    const 前の本文 = currentText(body.el);
    // 本文を先に入れ、受けなければ題にも触らない（「入れていません」と言うのに、題だけ残さない）
    const 段落の結果 = 段落で渡す ? 段落で入れる(body.el, envelope.body) : null;
    if (段落の結果 === "not-accepted") {
      return { ok: false, reason: "paste-not-accepted", message: Messages.PAGE.bodyNotAccepted + 案内の文() };
    }
    if (willFillTitle) {
      setFieldValue(title.el, envelope.title);
      filled.push(Messages.describeField(site.fields.title.label, elementSignature(title.el)));
    } else if (title === null) {
      skipped.push(site.fields.title.label);
    } else {
      skipped.push("タイトル（コピーしたデータの題が空）");
    }
    if (!段落で渡す) {
      setFieldValue(body.el, envelope.body);
    }
    filled.push(Messages.describeField(site.fields.body.label, elementSignature(body.el)));
    for (const x of 足す欄) {
      if (x.found === null) {
        skipped.push(x.label);
        continue;
      }
      setFieldValue(x.found.el, x.value);
      filled.push(Messages.describeField(x.label, elementSignature(x.found.el)));
    }

    // 4の2. 入れた字が欄に残っているか。残っていなければ「入れました」と言わない（2026-12-26）
    const 入れた欄 = (willFillTitle ? [[site.fields.title.label, title.el, envelope.title]] : []).concat([
      [site.fields.body.label, body.el, envelope.body],
      ...入れる足す欄.map((x) => [x.label, x.found.el, x.value]),
    ]);
    const 違う欄 = 入れた欄.map((x) => 残らなかった欄(...x)).filter((x) => x !== null);
    if (違う欄.length > 0) {
      return { ok: false, reason: "not-kept", message: Messages.messageForNotKept(違う欄) + 案内の文(), workIdChecked: ページで照らした || undefined };
    }
    if (段落の結果 === "paragraphs-lost") {
      return { ok: false, reason: "not-kept", message: Messages.PAGE.paragraphsLost };
    }
    const 超えた欄 = 入れた欄.map((x) => 上限を超えた欄(...x)).filter((x) => x !== null);

    // 5. 章（0.15.0）。題と本文を入れられたときだけ。選べなくても題と本文はそのまま（知らせで言う）。
    const chapter = selectChapter(site, scope, scopeFound, envelope.chapter);

    const message = Messages.messageForFilled(filled, skipped, chapter, 超えた欄, この画面では入れない物の文(site, envelope, pageKind));
    // 6. 少しあとに1回だけ見直す（受け口が、結果を返す前に呼ぶ）。別の画面へ移っていたら見ない
    const 貼った画面 = typeof location !== "undefined" && location ? location.href : "";
    const 見直す = () => {
      if ((typeof location !== "undefined" && location ? location.href : "") !== 貼った画面) {
        return null;
      }
      const 戻った = [
        willFillTitle ? 遅れて戻った欄(site.fields.title.label, title.el, envelope.title, 前の題) : null,
        遅れて戻った欄(site.fields.body.label, body.el, envelope.body, 前の本文),
        ...入れる足す欄.map((x) => 遅れて戻った欄(x.label, x.found.el, x.value, x.前の字)),
      ].filter((x) => x !== null);
      return 戻った.length > 0 ? { ok: false, late: true, reason: "not-kept", message: Messages.messageForNotKept(戻った) } : null;
    };
    return { ok: true, message, 見直す, workIdChecked: ページで照らした || undefined };
  }

  /**
   * 本文を貼り付けで渡すサイト（note。1.2.0）の埋め方。本文を先に渡し、ページが貼り付けを受けなければ、
   * 題にも触らずに止める（「何もしませんでした」と知らせるので、題だけ入った状態を残さない）
   */
  async function fillByPaste(site, title, body, envelope, willFillTitle) {
    const filled = [];
    const skipped = [];
    const まだ同じ記事か = 記事を見張る(body.el);
    const 前の題 = willFillTitle ? currentText(title.el) : "";
    const 貼った = await pasteRichBody(body.el, envelope, まだ同じ記事か);
    if (!貼った.ok) {
      return { ok: false, reason: "paste-not-accepted", message: Messages.PAGE.fieldsNotFound };
    }
    // 画像を待つ間（1枚30秒まで）に、作者が題を書く・別の記事へ移ることがある。そのときは題に触らない
    const 移った = 貼った.stopReason === "moved" || !まだ同じ記事か();
    if (willFillTitle && 移った) {
      skipped.push("タイトル（途中で別の画面へ移ったため）");
    } else if (willFillTitle && (title.el.isConnected === false || currentText(title.el) !== 前の題)) {
      skipped.push("タイトル（貼り込む間に題が変わったので、そのままにしました）");
    } else if (willFillTitle) {
      setFieldValue(title.el, envelope.title);
      filled.push(Messages.describeField(site.fields.title.label, elementSignature(title.el)));
    } else if (title === null) {
      skipped.push(site.fields.title.label);
    } else {
      skipped.push("タイトル（コピーしたデータの題が空）");
    }
    filled.push(Messages.describeField(site.fields.body.label, elementSignature(body.el)));
    // 扉絵（1.3.0）は本文と画像のあと、最後に入れる（切り抜きの画面が開いたまま残り、作者が［保存］を押すため）
    let 扉絵の文 = Messages.coverRejectedNote(envelope.coverRejected);
    if (envelope.cover && 移った) {
      扉絵の文 = Messages.coverRejectedNote("moved");
    } else if (envelope.cover) {
      const 扉絵 = await placeCover(title && title.el, envelope.cover);
      扉絵の文 = 扉絵.ok ? Messages.coverPlacedNote : Messages.coverRejectedNote(扉絵.reason);
    }
    const message =
      Messages.filledFieldsPart(filled, skipped) +
      Messages.pasteFilledNote({
        placed: 貼った.imagesPlaced,
        stoppedAtImage: 貼った.stoppedAtImage,
        stopReason: 貼った.stopReason,
        markersLeft: 貼った.markersLeft,
        textShort: 貼った.textShort,
      }) +
      扉絵の文 +
      この画面では入れない物の文(site, envelope, "post");
    return 貼った.textShort ? { ok: false, reason: "text-short", message } : { ok: true, message };
  }

  /** タグの欄へ字を入れてから、ページがタグを決めるまで待つ間（ミリ秒） */
  const タグを見るまでms = 500;

  /** タグの欄の手前に並ぶ、決まったタグの字（ネオページは、欄の囲みの前に1つずつ並べる） */
  function 決まったタグ(欄) {
    const 並び = 欄.parentElement && 欄.parentElement.parentElement;
    return 並び
      ? Array.from(並び.children)
          .filter((c) => c !== 欄.parentElement)
          .map((c) => String(c.textContent || "").trim())
          .filter((v) => v !== "")
      : [];
  }

  /**
   * 作品の登録画面（ネオページ）へ、作品名・あらすじ・タグを入れる。登録・選択のボタンは押さない。
   * タグは「、」で区切って欄に入れ、欄から離れるところまで。1つずつに分かれたかを見て、分かれていなければそう言う。
   * ジャンルは画面の部品が選択の中身を自分で持っていて、字を入れても選んだことにならないので、作者に選んでもらう
   */
  async function fillNewWork(work) {
    const N = Messages.NEW_WORK;
    const 結果 = (ok, reason, message) => ({ ok, ...(ok ? {} : { reason }), message, newWork: true });
    if (Guard.isLoginLikePage(collectInputDescriptors())) {
      return 結果(false, "login-page", Messages.PAGE.loginPage);
    }
    const site = Sites.siteById(work.site);
    const 決まり = site && site.supported ? site.newWork : null;
    const 開いている = new URL(location.href);
    // クリップボードを読むあいだに、同じタブが別の画面へ移ることがある
    if (!決まり || !site.hosts.includes(開いている.hostname) || !globalThis.NPHMatch.isNewWorkPage(開いている.pathname, site)) {
      return 結果(false, "work-wrong-page", N.wrongPage(work.site));
    }
    const 名前 = { title: "作品名", synopsis: "あらすじ" };
    const 超え = Guard.overLimits(work, 決まり.limits);
    if (超え.length > 0) {
      return 結果(false, "over-limit", Messages.messageForOverLimit(site.label, 超え, 名前));
    }
    const tags = work.tags || [];
    if (tags.length > 決まり.limits.tags) {
      return 結果(false, "over-limit", N.tooManyTags(tags.length, 決まり.limits.tags));
    }

    const scope = document.querySelector(決まり.formScope);
    const 探す = (名) => (scope ? findField(決まり.fields[名], scope, true) : null);
    const 欄 = { title: 探す("title"), synopsis: 探す("synopsis"), tags: 探す("tags") };
    // 入れる物の欄が1つでも無ければ、画面の形が変わっている。どれにも触らない
    if (!欄.title || (work.synopsis !== undefined && !欄.synopsis) || (tags.length > 0 && !欄.tags)) {
      return 結果(false, "fields-not-found", Messages.PAGE.fieldsNotFound);
    }

    const タグがある = tags.length > 0 && 決まったタグ(欄.tags.el).length > 0;
    const タグを入れる = tags.length > 0 && !タグがある;
    const 入れる = ["title", "synopsis"]
      .filter((名) => work[名] !== undefined)
      .map((名) => ({ label: 決まり.fields[名].label, el: 欄[名].el, value: work[名], 前: currentText(欄[名].el) }));
    const 字のある欄 = 入れる.filter((x) => x.前.trim() !== "" && x.前 !== x.value).map((x) => x.label);
    if (タグを入れる && currentText(欄.tags.el).trim() !== "") {
      字のある欄.push(決まり.fields.tags.label);
    }
    if (字のある欄.length > 0 && !window.confirm(N.confirm(字のある欄))) {
      return 結果(false, "canceled", Messages.PAGE.canceled);
    }

    for (const x of 入れる) {
      setFieldValue(x.el, x.value);
    }
    if (タグを入れる) {
      const el = 欄.tags.el;
      try {
        el.focus();
      } catch (_e) {
        // 合わせられなくても、字は欄へ直に入れる
      }
      setFieldValue(el, tags.join("、"));
      try {
        el.blur();
      } catch (_e) {
        // 離れられなければ、下で「まだ決まっていない」と言う
      }
    }
    const 入れた画面 = location.href;
    await new Promise((resolve) => setTimeout(resolve, タグを見るまでms));
    if (location.href !== 入れた画面) {
      return 結果(false, "not-kept", "入れたあとで別の画面へ移ったので、欄に残ったかを確かめられませんでした。");
    }

    const 違う欄 = 入れる.map((x) => 残らなかった欄(x.label, x.el, x.value)).filter((x) => x !== null);
    if (違う欄.length > 0) {
      return 結果(false, "not-kept", Messages.messageForNotKept(違う欄));
    }
    const 文 = [Messages.filledFieldsPart(入れる.map((x) => x.label), [])];
    let タグの失敗 = false;
    if (タグがある) {
      文.push(N.tagsExist);
    } else if (タグを入れる) {
      const 決まった = 決まったタグ(欄.tags.el);
      if (tags.every((t) => 決まった.includes(t)) && 決まった.length === tags.length) {
        文.push(N.tagsDone);
      } else {
        タグの失敗 = true;
        文.push(決まった.length === 0 && currentText(欄.tags.el) === tags.join("、") ? N.tagsTyped : N.tagsLost(tags));
      }
    }
    if (work.synopsis !== undefined && Array.from(work.synopsis.trim()).length < 決まり.minSynopsis) {
      文.push(N.shortSynopsis(決まり.minSynopsis));
    }
    文.push(N.closing);
    return 結果(!タグの失敗, "work-tags", 文.join(""));
  }

  /** 題の上限（字）。受け手の封筒の title と揃える */
  const 題の上限 = 200;

  /**
   * 話の編集画面の題の欄の字を読む（0.20.0。作者の答え 2026-11-05「題も添える」）。
   *
   * **貼り込み係がページの字を外へ出す、ただ1つの道**（設計書2章の4の引き直し）。読むのは次がすべて揃ったときだけ：
   * - いまのページが、表の話の編集画面（editPagePatterns）である
   * - 頼まれた話の番号が、いまのアドレスの話と同じである（番号が届いたとき）
   * - ログイン画面ではない
   * - 投稿フォームの起点（formScopes）が見つかり、その中で**サイト固有の形（strict）**で当たった題の欄
   * 本文の欄は読まない。字は前後の空白を落として200字で切る。読めなければ null（封筒に題を付けない）。
   * 作者がアイコンを押した流れの中で、裏方から頼まれたときに1回だけ読む（開いただけでは読まない）
   */
  function readEpisodeTitle(siteId, episodeId) {
    const site = Sites.siteById(siteId);
    // なろうの画面は読まない（作者の裁定 2026-09-05。貼り込みだけ。1.5.0）
    if (!site || !site.supported || site.id === "narou" || !Array.isArray(site.editPagePatterns)) {
      return null;
    }
    const パス = String((globalThis.location && globalThis.location.pathname) || "");
    if (!site.editPagePatterns.some((re) => re.test(パス))) {
      return null;
    }
    // 押したあとに別の話へ移っていたら読まない（番号と題が別の話のものになるため）
    if (typeof episodeId === "string" && !パス.split("/").includes(episodeId)) {
      return null;
    }
    if (Guard.isLoginLikePage(collectInputDescriptors())) {
      return null;
    }
    const scope = findScope(site);
    if (!scopeIsSure(site, scope)) {
      return null;
    }
    const title = findField(site.fields.title, scope, true);
    if (!title || title.kind !== "strict") {
      return null;
    }
    const 字 = currentText(title.el).trim();
    return 字 === "" ? null : 字.slice(0, 題の上限);
  }

  /** 前に貼った原稿のとき、貼らずに話の番号を渡す道へ回す理由（1.5.0） */
  const 番号へ回す理由 = ["same-body", "canceled", "login-page", "fields-not-found", "over-limit"];

  // 受け口の登録だけを行う。ここではDOMを読まない（開いただけでは動かない）。
  chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
    if (request && request.type === "read-episode-title") {
      let title = null;
      try {
        title = readEpisodeTitle(request.site, request.episodeId);
      } catch (_e) {
        title = null;
      }
      sendResponse({ title });
      return false;
    }
    if (!request || (request.type !== "fill" && request.type !== "fill-work")) {
      return false;
    }
    /*
      **受け取ったことだけを先に返し、結果はあとから別の知らせで送る**（0.8.0）。

      貼り込みの途中で確認（window.confirm）を出すと、作者が読んで決めるまで止まる。
      0.7.x まではポップアップがその間ずっと返事を待っていた。いまの待ち手は拡張の裏方
      （service worker）で、何もしないまま30秒ほど経つと Chrome に止められることがある
      ——止められると、貼り込めたかどうかの知らせが作者に届かない。
      だから待たせずに返し、終わったら裏方を起こして結果を渡す。
      workIdChecked は裏方が照合したときの印で、ここでは使わずにそのまま返す
      （結果の前に「取り違えを機械で確かめられません」の但し書きを付けるかを、裏方が決める）。
    */
    sendResponse({ accepted: true });
    const 例外の結果 = (e) => ({
      ok: false,
      reason: "page-exception",
      message: `貼り込みの途中で問題が起きました：${e && e.message}`,
    });
    const 結果を返す = (result) => {
      try {
        chrome.runtime.sendMessage(
          // 押しの鍵（1.1.0）は、裏方が押しの記録の「結果待ち」を直すためにそのまま返す
          // 作品の番号は、裏方がアドレスで照らしたときと、ページのリンクで照らしたとき（1.5.0）に「確かめた」になる
          {
            type: "fill-result",
            result,
            workIdChecked: request.workIdChecked === true || (result && result.workIdChecked === true),
            pressId: request.pressId,
          },
          () => void chrome.runtime.lastError
        );
      } catch (_e) {
        // 拡張を入れ直した直後の古いページ。結果の知らせは出ないが、欄は画面で確かめられる
      }
    };
    setTimeout(() => {
      let result;
      try {
        const 貼ったことがある = request.pastedBefore === true;
        result = request.type === "fill-work" ? fillNewWork(request.work) : fill(request.envelope, request.pageKind === "edit" ? "edit" : "post", 貼ったことがある);
        // 前に貼った原稿で貼らなかった（本文が同じ・断った・貼れない画面だった）なら、話の番号を渡してもらう。
        // 画面の字は返さない。別の話や作品へ移っていたとき（match-…）と、入れたが残らなかったときは、そのまま知らせる
        if (貼ったことがある && 番号へ回す理由.includes(result.reason)) {
          result = { ok: false, reason: result.reason, handNumber: true };
        }
      } catch (e) {
        // 何が起きても、原稿の側は壊れない（埋める以外のことをしていないため）。
        結果を返す(例外の結果(e));
        return;
      }
      // 本文を貼り付けで渡すサイト（note）は、画像の上がり待ちがあるので結果が後から届く
      if (result && typeof result.then === "function") {
        result.then(結果を返す, (e) => 結果を返す(例外の結果(e)));
        return;
      }
      const { 見直す, ...そのまま } = result || {};
      結果を返す(そのまま);
      if (typeof 見直す === "function") {
        // 結果は先に返す（待たせると、すぐもう一度押したときに断られる）。戻っていたときだけ、知らせ直す
        setTimeout(() => {
          let 戻った = null;
          try {
            戻った = 見直す();
          } catch (_e) {
            // 見直せなくても、入れた直後の確かめは済んでいる
          }
          if (戻った) {
            結果を返す(戻った);
          }
        }, 見直すまでms);
      }
    }, 0);
    return false;
  });
})();
