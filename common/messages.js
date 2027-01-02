"use strict";

/**
 * 画面に出す日本語の文言を、ここ1か所にまとめる。
 *
 * 文言をロジック側（envelope.js / match.js）へ埋め込まないのは、
 * 判定の理由（reason）だけをテストで確かめられるようにするため。
 * 「なぜ止まったか」を作者に伝える文は、この表だけを直せば変えられる。
 */
(function (global) {
  /** サイトの表示名。理由の文に混ぜる。 */
  const SITE_LABELS = {
    kakuyomu: "カクヨム",
    narou: "小説家になろう",
    alphapolis: "アルファポリス",
    neopage: "ネオページ",
    // 読み取りの表の id（0.9.0。溜まりの一覧で、どこで読んだかを言うため）
    narouFun: "なろうファンDB",
  };

  function siteLabel(site) {
    return SITE_LABELS[site] || String(site);
  }

  /**
   * 画面に出す作品ID（0.12.1）。**Nコードは大文字で見せる。**
   *
   * 0.12.1 のころの Narou.fun（db.narou.fun/works/…）は大文字の Nコードでしか作品のページを開かず、
   * 小文字だとなろう本体へ転送された（2026-09-23 に確かめた）。2026-11-01 のリニューアル後は
   * db.narou.fun/novels/{小文字の Nコード} で開くが、ページの「Nコード」の欄は大文字
   * （N2600GO の形）なので、見せるのはこれまでどおり大文字にする（作者が画面と見比べやすい形）。
   *
   * 保存・照合・統合小説執筆環境へ渡す値は、これまでどおり小文字に揃えたまま
   * （common/stash.js の normalizeWorkId、common/history.js の 作品IDを揃える）。
   * ここを通すのは**見せるときだけ**——保存の値に使うと、揃えた照合が崩れる。
   *
   * @param {string} siteId 読み取りの表の id（"narouFun"｜"kakuyomu"）
   * @param {string} workId 作品ID
   */
  function displayWorkId(siteId, workId) {
    const id = String(workId == null ? "" : workId);
    return siteId === "narouFun" ? id.toUpperCase() : id;
  }

  /** 「Narou.fun の作品 N1234AB」「カクヨムの作品 1177…」。知らせと説明のページで同じ言い方にする。 */
  function workLabel(siteId, workId) {
    const id = displayWorkId(siteId, workId);
    if (siteId === "alphapolis") {
      return `アルファポリスの作品 ${id}`;
    }
    return siteId === "narouFun" ? `なろうファンDB の作品 ${id}` : `カクヨムの作品 ${id}`;
  }

  /**
   * 封筒の読み取り結果（envelope.js の reason）を文にする。
   *
   * 「クリップボードに貼り込み用のデータがありません」は、
   * 中身が空・JSONでない・封筒の形でない、のすべてで同じ文言にしている。
   * 作者から見れば原因はどれも同じ（母艦側でコピーし直す）ため。
   */
  function messageForEnvelope(result) {
    if (result.ok) {
      return "";
    }
    switch (result.reason) {
      case "empty":
      case "not-json":
      case "not-object":
      case "not-envelope":
      case "bad-body":
        // 長すぎる本文だけは、作者の取るべき次の手が違う（コピーし直しでは直らない）。
        if (typeof result.detail === "string" && result.detail.startsWith("too-long")) {
          return `貼り込もうとしている本文が長すぎます（${
            result.detail.split(":")[1]
          }字）。1話分だけをコピーし直してください。`;
        }
        return "クリップボードに貼り込み用のデータがありません。VS Code の拡張機能「統合小説執筆環境」の投稿キットで、ヘルパーへ渡す形のコピーを実行してから、もう一度アイコンを押してください。";
      case "bad-title":
        if (typeof result.detail === "string" && result.detail.startsWith("too-long")) {
          return `貼り込もうとしている題が長すぎます（${
            result.detail.split(":")[1]
          }字）。題の欄に本文が入っていないかを VS Code で確認して、コピーし直してください。`;
        }
        return "クリップボードに貼り込み用のデータがありません。VS Code の拡張機能「統合小説執筆環境」の投稿キットで、ヘルパーへ渡す形のコピーを実行してから、もう一度アイコンを押してください。";
      case "bad-workId":
        // 作品の番号が数で届いた（2026-11-28）。コピーし直しでは直らず、送る側を新しくする必要がある
        if (result.detail === "number") {
          return "貼り込みデータの作品の番号の形が合っていません（文字でなく数で届きました）。番号の桁が落ちて作品を取り違えるおそれがあるため、貼り込みは行いません。VS Code の拡張機能「統合小説執筆環境」を更新してから、もう一度コピーしてください。";
        }
        return "クリップボードに貼り込み用のデータがありません。VS Code の拡張機能「統合小説執筆環境」の投稿キットで、ヘルパーへ渡す形のコピーを実行してから、もう一度アイコンを押してください。";
      case "bad-chapter":
      case "bad-postRef":
        return "クリップボードに貼り込み用のデータがありません。VS Code の拡張機能「統合小説執筆環境」の投稿キットで、ヘルパーへ渡す形のコピーを実行してから、もう一度アイコンを押してください。";
      case "bad-html":
        if (typeof result.detail === "string" && result.detail.startsWith("too-long")) {
          return "貼り込もうとしている本文が長すぎます。1話分だけをコピーし直してください。";
        }
        return "貼り込みデータの書式つきの本文の形が合っていません。VS Code の拡張機能「統合小説執筆環境」を更新してから、もう一度コピーしてください。";
      case "bad-images":
        if (typeof result.detail === "string" && result.detail.startsWith("too-many")) {
          return `貼り込みデータの画像が多すぎます（${result.detail.split(":")[1]}枚。20枚まで）。画像を減らすか、話を分けてコピーし直してください。`;
        }
        if (result.detail === "total-too-large") {
          return "貼り込みデータの画像が、合わせて 25MB を超えています。画像を小さくするか、話を分けてコピーし直してください。";
        }
        if (typeof result.detail === "string" && result.detail.startsWith("too-large")) {
          return "貼り込みデータに 10MB を超える画像があります（note に載せられる画像は1枚 10MB まで）。画像を小さくしてから、もう一度コピーし直してください。";
        }
        return "貼り込みデータの画像の形が合っていません（JPEG・PNG・GIF だけを渡せます）。VS Code の拡張機能「統合小説執筆環境」を更新してから、もう一度コピーしてください。";
      case "bad-publishAt":
      case "bad-preface":
      case "bad-postscript":
      case "bad-insertAt": {
        // 1.5.0。送る側の作りの崩れなので、コピーし直すだけでは直らない
        const 欄の名 = {
          "bad-publishAt": "公開日時",
          "bad-preface": "前書き",
          "bad-postscript": "後書き",
          "bad-insertAt": "割り込み投稿の番号",
        }[result.reason];
        if (typeof result.detail === "string" && result.detail.startsWith("too-long")) {
          return `貼り込もうとしている${欄の名}が長すぎます（${Number(result.detail.split(":")[1]).toLocaleString("ja-JP")}字。2万字まで）。短くしてから、もう一度コピーし直してください。`;
        }
        return `貼り込みデータの${欄の名}の形が合っていないため、何もしませんでした。コピーした側のアプリを更新してから、もう一度コピーしてください。`;
      }
      case "bad-version":
        // どちらが古いかはここでは決められない（データが新しすぎても古すぎても
        // 同じ失敗になる）ので、両方を新しくしてもらう
        return `この貼り込みデータのバージョン（${result.detail}）には対応していません。統合小説執筆環境ヘルパーと、VS Code の拡張機能「統合小説執筆環境」のどちらかが古いバージョンの可能性があります。両方を更新してから、もう一度コピーしてください。`;
      case "unknown-site":
        return `対応していないサイト（${result.detail}）宛てのデータです。統合小説執筆環境ヘルパーが対応しているのはカクヨム・アルファポリス・小説家になろう・ネオページ・note です。`;
      default:
        return "クリップボードに貼り込み用のデータがありません。";
    }
  }

  /**
   * 貼り込み先の照合結果（match.js の reason）を文にする。
   */
  function messageForMatch(result) {
    if (result.ok) {
      return "";
    }
    switch (result.reason) {
      case "bad-url":
        return "いま開いているページのURLを読み取れませんでした。投稿画面のタブを選んでから押してください。";
      case "site-mismatch":
        return `この画面は${siteLabel(result.expectedSite)}の投稿画面ではないようです。${siteLabel(
          result.expectedSite
        )}の話の作成画面を開いてから押してください。`;
      case "unsupported-site":
        // 表に枠だけ置いてあるサイト（いまは無い）。
        return `${siteLabel(
          result.expectedSite
        )}への貼り込みには、まだ対応していません。統合小説執筆環境で本文をコピーして、投稿画面の欄へご自分で貼り付けてください。`;
      case "not-post-page":
        return `${siteLabel(
          result.expectedSite
        )}の話の作成画面ではないようです。新しい話を書く画面か、話の編集画面を開いてから押してください。`;
      case "work-mismatch":
        return `この画面は作品「${result.expectedWorkId}」の投稿画面ではないようです（開いているのは「${result.actualWorkId}」）。作品を取り違えていないか確認してください。`;
      case "work-id-not-found":
        return "投稿画面のURLから作品IDが読み取れませんでした。取り違えを防げないため、貼り込みは行いません。";
      default:
        return "この画面には貼り込めません。";
    }
  }

  /** 作品の登録画面（ネオページ）の文言 */
  const NEW_WORK = {
    /** その画面で押したが、クリップボードが作品の情報でない */
    noWork:
      "ここは作品の登録画面です。クリップボードに、この画面へ入れる作品の情報（作品名・あらすじ・タグ）がありません。話の原稿は、作品を作ったあと、話を書く画面で押してください。",
    badWork: "コピーされた作品の情報の形が合いません。統合小説執筆環境ヘルパーと、VS Code の拡張機能「統合小説執筆環境」のどちらかが古いバージョンの可能性があります。両方を更新してから、もう一度コピーしてください。",
    wrongPage: (siteId) => `コピーされているのは、作品の情報です。${siteLabel(siteId)}の、新しい作品を作る画面を開いてから押してください。`,
    tooManyTags: (n, max) => `タグは${max}個までですが、コピーした作品には${n}個あります。何もしませんでした。減らしてから、もう一度コピーして押してください。`,
    confirm: (欄たち) => 名乗る(`${欄たち.join("と")}には、すでに文字が入力されています。置き換えますか？`),
    tagsDone: "タグも決まりました。",
    tagsTyped:
      "タグは欄に文字を入れましたが、まだ決まっていません。タグの欄を押し、最後に Enter を押すなどして、1つずつに分かれたかを見てください。分かれないときは、ご自分で入れ直してください。",
    tagsExist: "タグはもう付いているため、変更していません。",
    tagsLost: (tags) => `タグは入れられませんでした。ご自分で入れてください（${tags.join("、")}）。`,
    shortSynopsis: (min) => `あらすじが${min}字より短いため、このままでは登録できません。`,
    closing: "ジャンル・作品形式・セルフレーティング・表紙は、ご自分で選んでください。中身を確認してから、登録のボタンもご自分で押してください。",
  };

  /** ページ側（content script）から返る結果の文言。 */
  const PAGE = {
    /** 6.79.6-1：認証情報には触れない。ログイン画面では即座に何もしない。 */
    loginPage: "ログイン画面では動きません。ログインを済ませ、話の作成画面を開いてから押してください。",
    /** 6.79.3：欄が見つからないときは、黙って違う欄に入れない。 */
    fieldsNotFound:
      "ページの形が変わったようです。安全のため何もしませんでした。統合小説執筆環境ヘルパーを更新すると解消することがあります。解消しない場合は、ヘルパーの開発者へご連絡ください。",
    canceled: "何もしませんでした。",
    notReady:
      "この画面の中では、統合小説執筆環境ヘルパーがまだ読み込まれていません。投稿画面を再読み込みしてから、もう一度アイコンを押してください。",
    /**
     * 作品IDの照合を飛ばしたときの但し書き（match.js の workIdChecked が false）。
     * 「照合した」と誤解させないために、結果の前に必ず付ける。
     */
    workIdUnchecked:
      "【このサイトでは作品の取り違えを自動では確認できません。開いている画面が目当ての作品かどうか、ご自分で確認してください】\n",
    /**
     * 本文を貼り付けで渡すサイト（note。1.2.0）で、本文に字か画像があったとき。
     * note は自動で下書きに保存するので、置き換えると元の原稿が消え、読み直しても戻らない
     */
    /** 本文を1行1段落で入れるサイト（ネオページ）で、本文の欄が受けなかったとき。題には触っていない */
    bodyNotAccepted: "本文の欄が文章を受け付けなかったため、題も入れていません。欄を一度クリックしてから、もう一度お試しください。問題が続く場合は、ご自分で貼り付けてください。",
    /** 段落がつぶれたとき（字は入っている） */
    paragraphsLost: "本文の文字は入りましたが、改行の入り方がコピーした本文と違います。このまま投稿や保存をせず、段落を確認してください。",
    /** 初回の案内が画面に出たまま入れられなかったとき */
    guideOpen: "画面に出ている案内を閉じてから、もう一度アイコンを押してください。",
    pasteBodyNotEmpty:
      "この記事の本文には、すでに文字か画像が入っています。note は書いた中身を自動で下書きに保存するため、置き換えると元の文が戻らなくなります。安全のため何もしませんでした。新しい記事を開いてから、もう一度アイコンを押してください。",
  };

  /**
   * 本文を貼り付けで渡したとき（note。1.2.0）に、知らせの終わりに添える文。
   * note は保存のボタンを押さなくても中身を自動で下書きに保存する。公開は作者が押す
   */
  function pasteFilledNote({ placed = 0, stoppedAtImage, stopReason, markersLeft = 0, textShort } = {}) {
    const misplaced = stopReason === "misplaced";
    // 画像は note のページが note のサーバーへ上げる（作者の答え 2026-12-06「送られることは、画面の案内にも一言出して」）
    const 送った数 = placed + (misplaced ? 1 : 0); // 違う所に入った画像も、note のサーバーへは送られている
    const 送った = 送った数 > 0 ? `画像（${送った数}枚）は、note の画面を通して note のサーバーへ送られました。` : "";
    const 違う所 = `${stoppedAtImage}枚目の画像が、目印と違う所に入ったため、そこで止めました。文章は全部入っています。違う所に入った画像を本文から消し、「〔画像${stoppedAtImage}をここに〕」から後ろの目印の所へ、画像をご自分で入れてください（入れたら目印の文字は消してください）。`;
    const 残りは手で = `文章は全部入っています。本文の「〔画像${stoppedAtImage}をここに〕」から後ろの目印の所へ、画像をご自分で入れてください（入れたら目印の文字は消してください）。`;
    // 止まった理由ごとの文（待っていないのに「30秒」と言わない。2026-12-24）
    const 理由ごと = {
      misplaced: 違う所,
      timeout: `${stoppedAtImage}枚目の画像が30秒たっても入らなかったため、そこで止めました。${残りは手で}`,
      "not-accepted": `${stoppedAtImage}枚目の画像をページが受け付けなかったため、そこで止めました。${残りは手で}`,
      "no-marker": `${stoppedAtImage}枚目の画像の目印が本文に見つからなかったため、そこで止めました。文章は貼ってあります。残りの画像はご自分で入れ、目印の文字が残っていれば消してください。`,
      moved: `途中で別の画面へ移ったため、${stoppedAtImage}枚目の画像の所で止めました。貼り始めた記事には文章が入っています。開き直して、「〔画像${stoppedAtImage}をここに〕」の目印から後ろの画像を確認してください。`,
    };
    const 止めた = stoppedAtImage !== undefined ? 理由ごと[stopReason] || 理由ごと["not-accepted"] : "";
    // 画像は入ったのに目印を消せなかったとき（2026-12-26）。黙っていると、目印の字のまま公開される
    const 目印 =
      markersLeft > 0
        ? `入れ終えた画像の目印の文字が残っています（${markersLeft}か所。「〔画像1をここに〕」の形）。公開の前に消してください。`
        : "";
    // 文が全部は入っていないとき（2026-12-26）。ほかの文より先に言い、「全部入っています」とは言わない
    const 短い = textShort
      ? `本文の一部しか入っていないようです（コピーした ${Number(textShort.wanted).toLocaleString("ja-JP")}字のうち ${Number(textShort.got).toLocaleString("ja-JP")}字。空白と改行は数えていません）。公開の前に、終わりまで入っているかを確認してください。`
      : "";
    const 続き = `${送った}${止めた}${目印}note は書いた中身を自動で下書きに保存します。見出しや改行を確認してから、公開はご自分で押してください。`;
    return 短い + (textShort ? 続き.replace(/文章は全部入っています。/g, "") : 続き);
  }

  /** 扉絵を捨てた理由の種類（common/envelope.js の coverRejected）ごとの、短い理由 */
  const 扉絵の理由 = {
    "bad-shape": "扉絵のデータの形が違います",
    "bad-mime": "JPEG・PNG・WebP の画像ではありません",
    "bad-data": "画像のデータが破損しています",
    "too-large": "10MB を超えています",
    "total-too-large": "本文の画像と合わせて 25MB を超えています",
    mismatch: "画像の中身が種類と合っていません",
    // ここから下は、貼り込み係が note の画面で落とせなかったとき（content/fill.js の placeCover）
    exists: "この記事にはもう扉絵があります",
    "not-found": "扉絵を入れる所が見つかりません。ページの形が変わったようです",
    "not-accepted": "ページが画像を受け付けませんでした",
    "no-crop": "切り抜きの画面が出ませんでした",
    moved: "途中で別の画面へ移りました",
  };

  /**
   * 扉絵を切り抜きの画面まで出せたときに添える文（1.3.0）。［保存］は作者が押す。
   * 扉絵の画像は［保存］のあと note のページが note のサーバーへ上げる（本文の画像と同じく一言出す）
   */
  const coverPlacedNote =
    "扉絵は切り抜きの画面まで出しました。位置を決めて［保存］を押してください（［保存］を押すと、扉絵の画像は note の画面を通して note のサーバーへ送られます）。";

  /**
   * 扉絵を入れられなかったときに添える文（1.3.0）。本文は貼ったうえで出す。
   * 作者の答え（2026-12-12、母艦経由）：「扉絵は入れませんでした（理由）」と理由を短く添える。
   * 捨てていなければ空の文字列
   */
  function coverRejectedNote(reason) {
    if (reason === undefined) {
      return "";
    }
    const 理由 = Object.prototype.hasOwnProperty.call(扉絵の理由, reason) ? 扉絵の理由[reason] : undefined;
    return 理由 === undefined ? "扉絵は入れませんでした。" : `扉絵は入れませんでした（${理由}）。`;
  }

  /**
   * 読者の反応の読み取り（設計書6.79.7）の文言。
   *
   * 読み取りは**押したのに何も起きない**のが一番困る（貼り込みと違い、画面に痕跡が
   * 残らない）。だから、読めなかったときは必ず理由と、次にどうすればよいかを出す。
   */
  const STATS = {
    /** 読み取れる管理画面の道案内。理由の文の末尾に何度も出るのでまとめておく。 */
    道案内:
      "カクヨムの作品管理（kakuyomu.jp/my/works/作品ID）か、アクセス数（kakuyomu.jp/works/作品ID/accesses）、" +
      "アルファポリスならマイページの作品管理の一覧（www.alphapolis.co.jp/mypage/content）、" +
      "なろうの作品ならご自分の作品のなろうファンDB のページ（db.narou.fun/novels/Nコード）を開いてから押してください。",
    notReady:
      "この画面の中では、読者の反応を読み取る機能がまだ読み込まれていません。管理画面を再読み込みしてから、もう一度アイコンを押してください。",
    /** まとめたが、クリップボードへ置けなかった（0.9.0）。溜まりは消していないことまで言う。 */
    clipboardFailed: (detail) =>
      `読者の反応をクリップボードにコピーできませんでした（${detail}）。まだ渡していない分はそのまま残してあります。ブラウザの許可を確認してから、もう一度お試しください。`,
    /** 渡すものが無い（0.9.0。説明のページの「まとめて渡す」「もう一度渡す」から）。 */
    nothingToHand: "まだ渡していない読者の反応はありません。ご自分の作品の管理画面やなろうファンDB のページを開くと記録されます（「開いたときの自動取得」で「自動取得」にした画面だけ）。",
    nothingToHandAgain: "もう一度渡せる分がありません（渡した分のバックアップは、次に渡すまで、長くても7日で消えます）。",
    /** 「統合小説執筆環境へ渡す」を切っているのに、説明のページから渡そうとした（0.11.0）。 */
    handIsOff: "「統合小説執筆環境へ渡す」がオフのため、渡しませんでした。渡す場合は、このページでオンにしてください。",
    /** 集計の記録を保存に残せなかった（2026-12-26）。溜まり（渡す分）には入っているとき */
    recordFailedToo: "この画面の数は、集計の記録には残せませんでした。",
    /** 同じく、「渡す」を切っていて、どこにも残らなかったとき */
    recordFailed:
      "この画面の読者の反応を読みましたが、集計の記録に残せませんでした。Chrome を開き直してから、この画面をもう一度開いてください。問題が続く場合は、ヘルパーの開発者へご連絡ください。",
    /** 数の無い画面（アルファポリスの作品の設定の画面。0.17.0）で読み、まだ渡す数が溜まっていない */
    factsKept:
      "この作品のタグと連載の状態を記録しました（欄は書き換えていません）。作品管理の一覧か作品の管理画面を開くと、その数と一緒に渡します。",
  };

  /**
   * いま押した画面に、次のページがあるときの但し書き（0.2.2。0.9.0 で溜める形に言い直した）。
   *
   * カクヨムのアクセス数は50話ずつのページ送りで、219話の作品では5ページある。
   * 0.9.0 からは、ご自分の作品のページなら**開くだけで溜まる**ので、「次へ」で開けばよい、と言う。
   * 「二重にはなりません」まで言うのは、**繰り返してよいと分からないと作者が手を止める**から
   * ——同じページは溜まりの中で置き換わり、統合小説執筆環境の取り込みも追記（同じ話の同じ数字は上書き）。
   */
  /**
   * VS Code が前に出なかったときの、最初の一手（0.13.2）。
   *
   * この拡張には、VS Code が開いたかを知る道が無い（`vscode://` へタブを向けたら、あとは Chrome と OS の領分）。
   * 2026-10-11、作者の Chrome で「渡しました」と出たのに VS Code に届かなかったことがあった
   * （Chrome の「Visual Studio Code を開きますか」の確認で止まった見込み。原因は確かめきれていない）。
   * クリップボードには入っているので、**もう一度押せば、もう一度呼ぶ**——それを先に言い、貼り付けの道はその次に置く。
   * アイコン・右クリックの「…まとめて渡す」は「押す」、章立ての右クリックの項目は「選ぶ」と言う。
   */
  const もう一度押す = "VS Code が前面に表示されない場合は、もう一度アイコンを押してください。";
  const もう一度選ぶ = "VS Code が前面に表示されない場合は、もう一度同じ項目を選んでください。";

  const 次のページの但し書き =
    "\nこの画面はこのページの分だけです。「次へ」で次のページを開くと、そのページも記録します（同じページを何度開いても二重にはなりません）。";

  /*
    0.7.0〜0.14.1 には、Narou.fun の日ごとの表が10行ずつのときの但し書き（「表示件数」を30にしてから
    もう一度押す）があった。2026-11-01 のリニューアルで、日ごとの表は7日・14日・全期間（直近30日）が
    はじめから全部ページに載る形になり、ページ送りも表示件数も無くなったので、文も条件も外した（0.14.2）。
    いまは全期間の表を毎回読むので、作者が何かを切り替えてから押し直す必要は無い。
  */

  /**
   * 1つの画面から読めた件数の内訳（「作品全体 2・日ごと 30・話ごと 219」）。
   *
   * @param {{work:number, day?:number, episode:number}} counts 読めた件数の内訳
   *        （work と day は重ならない。day は日ごとの件数。0.5.0）
   */
  function 内訳の文(counts) {
    const work = (counts && counts.work) || 0;
    const day = (counts && counts.day) || 0;
    const episode = (counts && counts.episode) || 0;
    const 内訳 = [];
    if (work > 0) {
      内訳.push(`作品全体 ${work}`);
    }
    if (day > 0) {
      // 日のグラフの材料が何日ぶん入ったか。少なければ、作者が統合小説執筆環境のグラフの欠けに気づける
      内訳.push(`日ごと ${day}`);
    }
    if (episode > 0) {
      // 「話ごと」と言い切る（0.4.0）。作品管理では作品全体と話ごとが同じ画面から
      // 同時に入るので、「話 219」だと**どちらの数え方なのか**が読み取れない
      内訳.push(`話ごと ${episode}`);
    }
    return { 合計: work + day + episode, 括弧: 内訳.length > 0 ? `（${内訳.join("・")}）` : "" };
  }

  /**
   * まとめて渡したことを伝える（0.9.0）。**何を渡し、次に何が起きるか**まで言う。
   *
   * @param {{pages:number, works:number, entries:number}} summary 渡した分（common/stash.js の summarize）
   * @param {{counts?:object, hasNextPage?:boolean, nextPageKind?:string}|null} [current]
   *        押した画面を読み直したときの結果（読者の反応の画面で押したときだけ）。
   *        その画面の内訳と、次のページの但し書きを足す
   * @param {boolean} [again] 説明のページの「もう一度渡す」か
   */
  function messageForHanded(summary, current, again) {
    const s = summary || {};
    // 0.19.0：ランキングの順位も束に入る。順位だけのときに「0画面」と言わない
    const 順位 = Number(s.rankings) || 0;
    const 順位だけ = 順位 > 0 && !(s.pages > 0);
    const もの = 順位だけ ? "ランキングの順位" : "読者の反応";
    const 頭 = again ? `前に渡した${もの}を、もう一度` : `まだ渡していない${もの}を`;
    const 内訳 = 順位だけ
      ? `順位 ${順位}件`
      : `${s.pages || 0}画面・${s.works || 0}作品・${s.entries || 0}件` + (順位 > 0 ? `・順位 ${順位}件` : "");
    let 文 = `${頭}まとめて渡しました（${内訳}）。VS Code の統合小説執筆環境が取り込みます。${もう一度押す}それでも表示されない場合は、統合小説執筆環境の「読者の反応を貼り付けて取り込む」を実行してください（クリップボードに入っています）。`;
    if (current && current.counts) {
      const 内 = 内訳の文(current.counts);
      文 += `\nこの画面からは ${内.合計}件${内.括弧}。`;
    }
    if (current && Number(current.outline) > 0) {
      文 += `\n話の題と番号（${Number(current.outline)}話）も添えました。`;
    }
    // 話数が分からず渡さなかった話（2026-12-26）。黙っていると、全部の話が入ったように見える
    if (current && Number(current.unnumbered) > 0) {
      文 += `\n題に話数の無い ${Number(current.unnumbered)}話は、どの話の数か分からないので入れていません。`;
    }
    if (current && current.hasNextPage === true) {
      文 += 次のページの但し書き;
    }
    // 押し直しで、少し前に渡した分も入れ直したとき（2026-12-26）
    const 直前 = s.again || {};
    const 直前の数 = [
      Number(直前.pages) > 0 ? `${Number(直前.pages)}画面` : "",
      Number(直前.rankings) > 0 ? `順位 ${Number(直前.rankings)}件` : "",
    ].filter((x) => x !== "").join("・");
    if (直前の数 !== "") {
      文 += `\n少し前に渡した ${直前の数}の分も、もう一度入れました（もう届いていれば、二重にはなりません）。`;
    }
    if (current && current.recorded === false) {
      文 += `\n${STATS.recordFailedToo}`;
    }
    return 文;
  }

  /**
   * 「ご自分の作品ですか？」の問い（0.9.0。作者の裁定、2026-09-23「他人の作品の履歴はたまらないですよね？」）。
   *
   * 誰の作品のページでも開ける画面（Narou.fun・カクヨムのアクセス数）では、この拡張には
   * 作者の作品かどうかが分からない。だから**作者に1回だけ訊き**、認めた作品だけを以後自動で溜める。
   *
   * @param {string} siteId 表の id（"narouFun"｜"kakuyomu"）
   * @param {string} workId 作品ID（Nコード・カクヨムの作品ID）
   * @returns {{title:string, message:string}}
   */
  function approveQuestion(siteId, workId) {
    const 作品 = workLabel(siteId, workId);
    const 補い =
      siteId === "kakuyomu"
        ? "アクセス数の画面は、どなたの作品でも開けるためお尋ねしています（作品管理の画面を読むと、自動で登録します）。"
        : "なろうファンDB は、どなたの作品のページでも開けるためお尋ねしています。";
    return {
      title: "ご自分の作品ですか？",
      message: `${作品}を、ご自分の作品として登録しますか？登録すると、この作品の画面を開いたときに読者の反応を記録します。ほかの方の作品なら「登録しない」を選んでください。${補い}`,
    };
  }

  /**
   * 溜められなかったとき（0.9.0。common/stash.js の makeItem・stashDecision の reason）。
   */
  function messageForStashFailed(reason) {
    switch (reason) {
      case "too-large":
        return "この画面の読者の反応はデータが大きすぎるため保存できませんでした。統合小説執筆環境ヘルパーの開発者へご連絡ください。";
      case "not-own":
        return "ご自分の作品として登録していないため、保存しませんでした。";
      default:
        return messageForStatsRead({ ok: false, reason: "no-data" });
    }
  }

  /**
   * 溜まっている1件を、説明のページの一覧の1行にする（0.9.0）。
   * 「カクヨム 作品管理 1177…（9/23 14:20・作品全体 2・日ごと 30・話ごと 219）」
   */
  function describeStashItem(item) {
    const ページ = item.page && item.page > 1 ? ` ${item.page}ページ目` : "";
    const 日時 = new Date(item.storedAt);
    const いつ = Number.isNaN(日時.getTime())
      ? ""
      : `${日時.getMonth() + 1}/${日時.getDate()} ${String(日時.getHours()).padStart(2, "0")}:${String(日時.getMinutes()).padStart(2, "0")}`;
    const 内 = 内訳の文(item.counts);
    const 括弧の中 = [いつ, 内.括弧.replace(/^（|）$/g, "")].filter((x) => x !== "").join("・");
    return `${siteLabel(item.siteId)} ${item.pageLabel || ""}${ページ} ${displayWorkId(item.siteId, item.workId)}${括弧の中 ? `（${括弧の中}）` : ""}`;
  }

  /** 問いのボタン（通知のボタン）。0 番目が「登録する」。名前は作者の決定 D0355（2027-01-02） */
  const APPROVE_BUTTONS = ["登録する", "登録しない"];

  /**
   * 覚えたあとの知らせ（0.9.0）。覚えた直後にその画面を読めたら、溜まった件数まで言う。
   * @param {number|null} stashCount 読めて溜めたなら溜まりの件数、読めなかったら null
   * @param {boolean} [handToIde] 「統合小説執筆環境へ渡す」が入っているか（0.11.0。指定が無ければ入っている扱い）
   */
  function messageForApproved(siteId, workId, stashCount, handToIde) {
    const 作品 = workLabel(siteId, workId);
    // 0.11.0：切っているときは溜めていないので、溜まりの件数も「まとめて渡す」も言わない。アイコンを押せば集計が開く
    if (typeof stashCount === "number" && handToIde === false) {
      return `${作品}を、ご自分の作品として登録し、この画面の読者の反応を記録しました。集計は、アイコンを押すと表示できます。`;
    }
    // 0.10.0：統合小説執筆環境を持たない方にも分かるよう、集計の見方を先に言い、「まとめて渡す」は持っている方向けと分かる形にする
    if (typeof stashCount === "number") {
      return `${作品}を、ご自分の作品として登録し、この画面の読者の反応を記録しました。集計は、アイコンを右クリックして「${REPORT_MENU_TITLE}」で確認できます。統合小説執筆環境をお使いなら、もう一度アイコンを押すと、まだ渡していない分（いま ${stashCount}件）をまとめて渡します。`;
    }
    return `${作品}を、ご自分の作品として登録しました。次にこの作品の画面を開いたときから記録します。`;
  }

  /**
   * 読み取りが止まった理由（statsSites.js / read.js の reason）を文にする。
   */
  function messageForStatsRead(result) {
    if (result.ok) {
      return "";
    }
    switch (result.reason) {
      case "bad-url":
        return `いま開いているページのURLを読み取れませんでした。${STATS.道案内}`;
      case "unknown-site":
        // なろう本体（syosetu.com）と KASASAGI もここへ落ちる——読まないと決めたサイト（6.79.7）
        return `このサイトの読者の反応には対応していません（いまはカクヨム・アルファポリスの管理画面と、なろうの作品のなろうファンDB のページだけです）。${STATS.道案内}`;
      case "unsupported-site":
        // アルファポリス。規約の判定は済んでいるが、管理画面を実機で見られていない。
        return `${siteLabel(
          result.siteId
        )}の読者の反応の読み取りには、まだ対応していません（管理画面の形を実機で確認できていないため）。`;
      case "not-read-page":
        return `この画面は、読者の反応を読み取れる管理画面ではありません。${STATS.道案内}`;
      case "login":
        return PAGE.loginPage;
      case "no-episode-numbers":
        return "この画面の話の題に話数（「第51話」など）が無く、どの話の数か分からないため、読みませんでした。話の題に話数を入れると読み取れます。作品全体の数は、作品管理の画面で読み取れます。";
      case "no-data":
        return "ページの形が変わったようです。読み取れる数字が1つも見つからないため、何も読みませんでした。統合小説執筆環境ヘルパーを更新すると解消することがあります。解消しない場合は、ヘルパーの開発者へご連絡ください。";
      case "failed":
        return `読み取りの途中で問題が発生しました：${result.detail}`;
      default:
        return `この画面からは、読者の反応を読み取れませんでした。${STATS.道案内}`;
    }
  }

  /**
   * 「どこでなら使えるか」の道案内（0.3.0）。押せないボタンの下には、必ずこれを出す。
   * **できないことだけを言って終わらない**——作者が次にどの画面を開けばよいかまで言う。
   */
  const 使える画面 = {
    貼り込み: "話の作成画面で使えます。",
    読み取り: "作品管理・アクセス数の画面で使えます。",
  };

  /** 対応していないサイト。2つのボタンで言うことが同じなので、1つにまとめる。 */
  const 使えないサイト = "統合小説執筆環境ヘルパーが使える画面ではありません。";

  /**
   * 貼り込みは使えるが、**読み取りは止めてある**サイト（いまはアルファポリス）。
   *
   * ここで「作品管理・アクセス数の画面で使えます」と言うと、**いつまで歩いても
   * 着かない道案内**になる——使えないと言うより悪い。だから、このサイトでは
   * 読めないことと、**代わりの道（母艦の手入力）**を言う。
   *
   * 母艦が同じ場面で言う文（`core/readerStatsEnvelope.ts`：「◯◯の読者の反応は、
   * 貼り付けでは取り込みません（…）。『読者の反応を手入力する』からご記入ください。」）と
   * **向きを揃えてある**。両側で言うことが食い違うと、作者はどちらを信じればよいか分からない。
   * 写しではなく短くしてあるのは、ここがボタンの下の1行だから。
   *
   * **止めている理由は書かない。** 母艦の「規約の判断により」に対して、拡張の側で
   * アルファポリスを止めているのは**管理画面を実機で見られていないから**で、理由が違う
   * （`content/statsSites.js` の supported: false）。片方の理由をもう片方に書くと嘘になる。
   */
  const 読み取れないサイト = (名) =>
    `${名}の読者の反応は、まだ読み取れません（統合小説執筆環境の「読者の反応を手入力する」で記録できます）。`;

  /**
   * 読み取りボタンの道案内を選ぶ。**サイトごと読み取れないなら、道案内をしない。**
   * 判定そのものは見立て（pageState.js の statsSupported）が持っている。
   */
  function 読み取りの道案内(見立て, 使える画面の文) {
    if (見立て.statsSupported === false) {
      return 読み取れないサイト(見立て.siteLabel || "このサイト");
    }
    const 案内 = 見立て.siteId ? サイトごとの読む画面[見立て.siteId] : undefined;
    return 案内 || 使える画面の文;
  }

  /**
   * 読む画面の名がカクヨムと違うサイトの道案内（0.17.0。アルファポリス）。「作品管理・アクセス数の画面」は
   * カクヨムの画面の名なので、アルファポリスで出すと、無い画面を探させることになる。
   */
  const サイトごとの読む画面 = {
    alphapolis: "マイページの作品管理の一覧・作品の管理画面・作品の設定の画面で使えます。",
  };

  /**
   * 読むだけのサイト（0.6.0。Narou.fun）の道案内。
   *
   * Narou.fun には投稿の画面が無いので、貼り込みのボタンに「話の作成画面で使えます」と
   * 書くと、**このサイトのどこかに話の作成画面がある**ように読める。読み取りのほうも、
   * カクヨムの「作品管理・アクセス数の画面」ではなく作品ページを案内する。
   * 表の id（statsSites.js）で引く——表示名で引くと、label を直した日に黙って外れる。
   */
  const 読むだけのサイト = {
    narouFun: {
      貼り込み: "なろうファンDB は読むだけのページです（貼り込みはしません）。",
      読み取り: "ご自分の作品のなろうファンDB のページ（db.narou.fun/novels/Nコード）で使えます。",
    },
  };

  function 読むだけの案内(見立て, どちら, ふだんの文) {
    const 行 = 見立て && 見立て.siteId ? 読むだけのサイト[見立て.siteId] : undefined;
    return 行 ? 行[どちら] : ふだんの文;
  }

  /** URLを読めない画面（chrome:// や about:）。こちらも2つのボタンで同じ。 */
  const 読み取れない画面 = "この画面では使えません。";

  /**
   * 読み取れる画面で、**何がどれだけ読まれるか**を押す前に言う（0.2.2 は押したあとだった）。
   *
   * 2つの画面で読める量が違う——作品管理は全話ぶんが1回で入り、アクセス数は
   * そのページの50話ぶんだけ（2026-09-22 実機。219話の作品で5ページ）。
   * **どちらが得かを、押す前に読み比べられる**のが狙いである（0.4.0）。
   *
   * 出し分けは pageKind（表の側の名前）で行う——表示名で分岐すると、
   * 表の label を直した日にこの但し書きが黙って消える。
   */
  function 読み取る量(見立て) {
    const 頭 = `${見立て.siteLabel || ""}の${見立て.pageLabel || "管理画面"}です。`;
    if (見立て.pageKind === "work") {
      // 各話の更新日と日ごとのPVは、母艦の離脱率・日のグラフの材料（0.5.0）
      return `${頭}作品全体と、全話ぶんを読みます（各話の更新日と、直近の日ごとのPVも）。`;
    }
    if (見立て.pageKind === "accesses") {
      return `${頭}このページの50話ぶんを読みます。`;
    }
    // アルファポリス（0.17.0）。どれもご自分しか開けない画面
    if (見立て.pageKind === "list") {
      return `${頭}並んでいる作品ごとに、累計ポイント・24時間のポイント・お気に入り数・ハートを読みます。`;
    }
    if (見立て.pageKind === "detail") {
      return `${頭}話ごとのいいね・しおり・エール・誤字報告を読みます。`;
    }
    if (見立て.pageKind === "settings") {
      return `${頭}タグと連載の状態だけを読みます（欄は書き換えず、保存も押しません）。`;
    }
    if (見立て.pageKind === "narouFun") {
      /*
        **誰の作品のページかは、この拡張には分からない**（Narou.fun は誰の作品でも開ける）。
        押す前にそう言い、覚えた作品だけを溜めることまで言う（0.9.0。取り込むときには、
        母艦も作品ID（Nコード）で照合する）。
      */
      return (
        `${頭}作品全体の数（総合P・ブクマ・感想・レビュー・評価P・評価者数・週間読者）を読みます。` +
        "どなたの作品のページでも開けるため、ご自分の作品として登録した作品だけを記録します（初めての作品では、押すとお尋ねします）。"
      );
    }
    return 頭;
  }

  /**
   * ボタンの下に出す1行（0.3.0）。**押す前に、使えるか／なぜ使えないかを言う。**
   *
   * 0.2.3 までは、ボタンの上に静的な説明文が2つ並んでいた。開いている画面が何であっても
   * 同じ文なので、**押して断られるまで使えるかどうかが分からない**。
   * ここは見立て（common/pageState.js）の結果をそのまま文にするだけで、判定はしない
   * ——文と判定が別々に条件を持つと、食い違った日に画面が嘘をつく。
   *
   * 押せなくするのは見た目の親切であって守りではないので、**この文が間違っていても
   * 貼り込み先の照合（checkTarget）と読み取り先の照合（matchReadPage）は効いている。**
   *
   * @param {object} state common/pageState.js の describePage の戻り値
   * @returns {{fill:string, stats:string}} 2つのボタンそれぞれに添える1行（**空文字にしない**）
   */
  function messageForPageState(state) {
    const 見立て = state || {};
    const 名 = 見立て.siteLabel || "";
    switch (見立て.kind) {
      case "fill":
        return {
          fill: `${名}の${見立て.pageLabel || "話の作成画面"}です。統合小説執筆環境でコピーしてから押してください。`,
          stats: 読み取りの道案内(見立て, `${名}の作品管理・アクセス数の画面で使えます。`),
        };
      case "stats":
        return {
          fill: 読むだけの案内(見立て, "貼り込み", 使える画面.貼り込み),
          stats: 読み取る量(見立て),
        };
      case "knownSiteOtherPage":
        return {
          fill: 読むだけの案内(見立て, "貼り込み", 使える画面.貼り込み),
          stats: 読み取りの道案内(見立て, 読むだけの案内(見立て, "読み取り", 使える画面.読み取り)),
        };
      case "contests": {
        // 0.12.0。公募の一覧のページでは、貼り込みも読者の反応も使わない（押すと公募を読む）
        const 公募 = `${名}の公募の一覧です。押すと、並んでいる公募を読みます。`;
        return { fill: 公募, stats: 公募 };
      }
      case "unknownSite":
        return { fill: 使えないサイト, stats: 使えないサイト };
      case "noUrl":
      default:
        // 拡張の設定画面など、URLを読めない場所。理由を分けても作者にできることは無い
        return { fill: 読み取れない画面, stats: 読み取れない画面 };
    }
  }

  /**
   * 入れた欄が「ページのどれ」だったのかを添える。
   * セレクタは推測で書いてあるので、思わぬ欄に入ったときに作者が気づけるようにする。
   */
  function describeField(label, signature) {
    return signature ? `${label}（${signature}）` : label;
  }

  /**
   * 章の選択の結果を一言にする（0.15.0。アルファポリス）。
   * 選べなかったときも必ず言う——章の欄は見た目が小さく、選ばれていないまま投稿しやすいため。
   *
   * @param {{ok:true, label:string}|{ok:false, reason:string, chapter?:string, count?:number}|undefined} chapter
   */
  function chapterNote(chapter) {
    if (!chapter) {
      return "";
    }
    if (chapter.ok) {
      return `章：${chapter.label}。`;
    }
    const 題 = chapter.chapter ? `「${chapter.chapter}」` : "";
    let 理由;
    switch (chapter.reason) {
      case "none":
        理由 = `${題}という章が見つかりません`;
        break;
      case "many":
        理由 = `${題}という章が${Number(chapter.count) || 2}つあります`;
        break;
      case "disabled":
        理由 = "章の欄が選べない状態です";
        break;
      case "reverted":
        理由 = "ページが選び直しを受け付けませんでした";
        break;
      default:
        理由 = "章の欄が見つかりません";
    }
    return `章は選べませんでした（${理由}）。章はご自分で選んでください。`;
  }

  /**
   * 字数の上限を超えた原稿の知らせ（作者の答え 2026-11-18「超えたら入れずに止めて知らせる」）。
   * @param {string} siteName サイトの名前（表の label）
   * @param {{field:string, length:number, max:number}[]} over guard.js の overLimits の結果
   */
  function messageForOverLimit(siteName, over, 名前) {
    const 欄の名 = { title: "題", body: "本文", ...名前 };
    const 数 = (n) => Number(n).toLocaleString("en-US");
    const 内訳 = (over || [])
      .map((o) => `${欄の名[o.field] || o.field}は${数(o.max)}字までですが、コピーした${欄の名[o.field] || o.field}は${数(o.length)}字です`)
      .join("。");
    return `${siteName}の${内訳}。入れると保存のときに止まるため、何もしませんでした。短くするか分けてから、もう一度コピーして押してください。`;
  }

  /** 入れた欄・入れなかった欄の部分だけ（締めの一文は付けない） */
  function filledFieldsPart(filled, skipped) {
    const done = filled.length > 0 ? `${filled.join("と")}を入れました。` : "入れた欄はありません。";
    const skip = skipped.length > 0 ? `（${skipped.join("と")}は入れていません）` : "";
    return `${done}${skip}`;
  }

  /**
   * 入れた字が、欄に残っていなかったとき（2026-12-26）。ページが途中で切った・元に戻した・改行をつぶしたとき。
   * 中身は言わず、字数だけを言う。
   * @param {{label:string, kept:number, wanted:number}[]} 違う欄
   */
  function messageForNotKept(違う欄) {
    const 数 = (n) => `${Number(n).toLocaleString("ja-JP")}字`;
    const 行 = 違う欄.map((x) => `${x.label}：コピーした ${数(x.wanted)}に対して、欄にあるのは ${数(x.kept)}`).join("／");
    return (
      `入れましたが、欄に残った中身がコピーしたものと違います（${行}）。途中で切れたか、ページによって書き換えられた可能性があります。` +
      "このまま投稿や保存をせず、ページを再読み込みしてから、もう一度アイコンを押してください。問題が続く場合は、ご自分で貼り付けてください。"
    );
  }

  /** 欄に書いてある字数の上限を超えているとき（2026-12-26）。入ってはいるが、投稿のときに切られる・断られるおそれがある */
  function overMaxLengthNote(超えた欄) {
    const 数 = (n) => Number(n).toLocaleString("ja-JP");
    return 超えた欄
      .map((x) => `${x.label}の上限は ${数(x.max)}字ですが、${数(x.length)}字あります。投稿すると途中で切れる可能性があります。`)
      .join("");
  }

  /** 公開日時を入れなかった理由（1.5.0。common/publishAt.js の checkPublishAt の結果）。（）の中に入れる短い文 */
  function publishAtReason(check, siteName, label, time) {
    switch (check.reason) {
      case "no-option":
        return `${siteName}の選べる時刻に ${time} がありません`;
      case "past":
        return `${label} は過ぎています`;
      case "soon":
        return `${label} まで、5分未満しかありません`;
      case "step":
        return `${siteName}は${check.stepMinutes}分刻みです。コピーした日時は ${time}`;
      default:
        return `${siteName}で選べるのは${check.lastLabel}までです。コピーした日時は ${label}`;
    }
  }

  const すぐ公開 = "このまま投稿すると、すぐ公開されます。";
  const 画面の日時を確認して = "画面に出ている日時をご自分で確認してください。";

  /**
   * 公開日時の画面で押したとき（2回目。1.5.0）の文言。入れた物と入れなかった物を分けて言う。
   * 日時が空のまま投稿するとすぐ公開されるので、入れなかったときは必ずそれを言う。すでに日時が出ている欄では
   * 「すぐ公開される」が正しくないので、画面の日時を確かめてもらう
   */
  const SCHEDULE = {
    nothing: "コピーしたデータに公開日時がありません。何もしませんでした。公開日時を決めてコピーし直すか、日時をご自分で入れてください。",
    filled: (label) => `公開日時：${label} を欄に入れました。`,
    insertFilled: (n) =>
      `割り込み投稿の番号：${n} を欄に入れました（この番号の話として入り、あとの話は1つずつ後ろへずれます）。割り込み投稿が「する」になっているかを確認してください。`,
    /** 両方を入れたとき（公式ヘルプ51） */
    bothFilled: "掲載済みの話の間には、予約では入れられません。",
    closing: (日時も) => (日時も ? "日時を確認して、予約のボタンはご自分で押してください。" : "番号を確認して、投稿のボタンはご自分で押してください。"),
    badTime: (check, siteName, label, time, 日時が出ている) =>
      `公開日時は入れていません（${publishAtReason(check, siteName, label, time)}）。${日時が出ている ? 画面の日時を確認して : すぐ公開}`,
    notPlaced: (日時が出ている) =>
      `公開日時は入れられませんでした。${日時が出ている ? 画面の日時を確認して : "日時はご自分で入れてください。入れずに投稿すると、すぐ公開されます。"}`,
    notChosen: {
      kakuyomu: "公開日時は入れていません。「時間を指定」を選んでから、もう一度アイコンを押してください。選ばずに投稿すると、すぐ公開されます。",
      narou:
        "公開日時は入れていません。［投稿］を押して予約掲載設定を「する」にしてから、もう一度アイコンを押してください。選ばずに投稿すると、すぐ公開されます。",
    },
    /** 下書きの話が並ぶ画面で、コピーした題の話がちょうど1つに決まらなかった */
    noEpisode: (title, count) =>
      `公開日時は入れていません。${
        title === ""
          ? "コピーした題が空のため、どの話か決められません。"
          : count > 1
            ? `題「${title.slice(0, 80)}」の話が ${count}つあり、どれか決められません。`
            : `題「${title.slice(0, 80)}」の話が、この画面に見つかりません。`
      }日時はご自分で入れてください。入れずに投稿すると、すぐ公開されます。`,
    insertNotChosen:
      "割り込み投稿の番号は入れていません。［投稿］を押して割り込み投稿を「する」にしてから、もう一度アイコンを押してください。選ばずに投稿すると、最新話として入ります。",
    insertNotPlaced: "割り込み投稿の番号は入れられませんでした。番号はご自分で入れてください。入れずに投稿すると、最新話として入ります。",
    lateDate: "公開日時を入れましたが、そのあとページによって元に戻された可能性があります。画面に出ている日時をご自分で確認してください。",
    lateInsert: "割り込み投稿の番号を入れましたが、そのあとページによって元に戻された可能性があります。番号をご自分で確認してください。",
    /**
     * 入れる前の確認。当てはまるものだけを並べて1回で訊く
     * @param {{title?:string, dateNow?:string, dateNew?:string, insertNow?:string, insertNew?:number}} r
     */
    confirm: (r) => {
      const 行 = [];
      if (r.title !== undefined) {
        行.push(
          r.title === ""
            ? "コピーした題が空のため、この話でよいかを自動では確認できません。"
            : `コピーした題「${r.title.slice(0, 80)}」が、この画面に見つかりません。別の話の画面でないか確認してください。`
        );
      }
      if (r.dateNow !== undefined) {
        行.push(`すでに公開日時が入っています。いまの日時：${r.dateNow}／入れる日時：${r.dateNew}`);
      }
      if (r.insertNow !== undefined) {
        行.push(`すでに割り込み投稿の番号が入っています。いまの番号：${r.insertNow}／入れる番号：${r.insertNew}`);
      }
      return 名乗る(行.concat(["入れますか？", "", "［キャンセル］を選ぶと、何もしません。"]).join("\n"));
    },
  };

  /** 話の画面で入れたあと、公開日時の画面までに作者がすること（1.5.0。サイトごと） */
  const 日時までの手 = {
    kakuyomu: () => "［公開に進む］で「時間を指定」を選んでから、もう一度アイコンを押してください。",
    alphapolis: () =>
      "［下書きで保存する］のあと、「予約公開の設定」を開いて、もう一度アイコンを押してください。［保存して公開する］を押すと、すぐ公開されます。",
    narou: (日時も, 番号も) =>
      `［下書き保存］のあと、［投稿］を押して${[日時も ? "予約掲載設定を「する」" : "", 番号も ? "割り込み投稿を「する」" : ""]
        .filter((x) => x !== "")
        .join("、")}にしてから、もう一度アイコンを押してください。`,
  };

  /**
   * 1回目（話の画面）の知らせに添える、公開日時と割り込みの番号のこと（1.5.0）。この画面では入れていないので、必ず言う。
   *
   * @param {{siteId:string, siteName:string, hasSchedule:boolean, published:boolean, edit:boolean,
   *          publishAt?:{label:string, time:string, check:object}, insertAt?:number}} r
   */
  function laterFieldsNote(r) {
    const 日時 = r.publishAt;
    if (!日時 && r.insertAt === undefined) {
      return "";
    }
    if (!r.hasSchedule) {
      return `公開日時は入れていません（${r.siteName} の公開日時には対応していません）。${すぐ公開}`;
    }
    if (r.published) {
      return 日時
        ? `公開済みの話のため、公開日時は変更していません。${r.insertAt === undefined ? "" : "割り込み投稿の番号も入れていません。"}`
        : "公開済みの話のため、割り込み投稿の番号は入れていません。";
    }
    const 行 = [];
    const 日時も = Boolean(日時) && 日時.check.ok;
    if (日時も) {
      行.push(`公開日時（${日時.label}）はまだ入っていません。`);
    } else if (日時) {
      行.push(`公開日時は入れていません（${publishAtReason(日時.check, r.siteName, 日時.label, 日時.time)}）。${すぐ公開}`);
    }
    if (r.insertAt !== undefined) {
      行.push(`割り込み投稿の番号（${r.insertAt}）はまだ入っていません。`);
    }
    if (日時も || r.insertAt !== undefined) {
      行.push(日時までの手[r.siteId](日時も, r.insertAt !== undefined));
      // 直しの画面は、下書きか公開済みかをアドレスで見分けられないサイトがある
      if (r.edit && r.siteId !== "narou") {
        行.push("公開済みの話なら、公開日時は変わりません。");
      }
    }
    return 行.join("");
  }

  function messageForFilled(filled, skipped, chapter, 超えた欄, 日時の文) {
    // 6.79.2-2：送信は必ず作者の手であることを、成功時に毎回伝える。
    // note は締めを pasteFilledNote の1文にする（作者の答え 2026-12-07「note だけの文1つにする」）
    return `${filledFieldsPart(filled, skipped)}${overMaxLengthNote(超えた欄 || [])}${chapterNote(chapter)}${日時の文 || ""}内容を確認してから、投稿ボタンはご自分で押してください。`;
  }

  /**
   * 貼り込む前の確認。理由が2つ（中身がある／欄が確かでない）あるので、
   * 当てはまるものだけを並べて1回で聞く（guard.js の confirmationNeeded が仕分ける）。
   */
  function confirmFill(reasons) {
    const occupied = (reasons && reasons.occupied) || [];
    const uncertain = (reasons && reasons.uncertain) || [];
    const 行 = [];
    if (occupied.length > 0) {
      行.push(`${occupied.join("と")}に、すでに文章が入力されています。`);
    }
    if (uncertain.length > 0) {
      行.push(
        `${uncertain.join(
          "と"
        )}は、ページの形から推定した欄です。投稿の欄ではないかもしれません。`
      );
    }
    行.push("統合小説執筆環境でコピーした内容で埋めますか？");
    行.push("");
    行.push("［キャンセル］を選ぶと、何もしません。");
    return 名乗る(行.join("\n"));
  }

  /**
   * 話の編集画面で貼り込む前の確認（0.20.0。作者の答え 2026-11-04「毎回出す」）。
   * 保存済みの本文を置き換えるので、字数を並べ、サイトにはまだ保存されないことと、戻し方を言う。
   * 画面の題とコピーした題が違えば、両方を並べる（同じ作品の別の話へ貼っていないか、作者が気づけるように）。
   *
   * @param {{currentLength:number, newLength:number, screenTitle?:string, newTitle?:string, uncertain?:string[], alsoReplaced?:string[], pastedBefore?:boolean}} r
   *   pastedBefore は、前に貼ったことのある原稿（1.5.0。断ると話の番号を渡す）
   */
  function confirmReplace(r) {
    const 字数 = (n) => `${Number(n || 0).toLocaleString("ja-JP")}字`;
    const 行 = [];
    行.push(
      `この話の本文（いま ${字数(r.currentLength)}）を、統合小説執筆環境でコピーした本文（${字数(r.newLength)}）に置き換えます。`
    );
    const 画面 = String(r.screenTitle || "").trim();
    const 新 = String(r.newTitle || "").trim();
    if (画面 !== "" && 新 !== "" && 画面 !== 新) {
      行.push(`題が違います。画面の題「${画面.slice(0, 80)}」／コピーした題「${新.slice(0, 80)}」。別の話の編集画面でないか確認してください。`);
    }
    // 1.5.0：前書き・後書き（なろう）に入っている文も、同じ押しで置き換わる
    const ほかの欄 = r.alsoReplaced || [];
    if (ほかの欄.length > 0) {
      行.push(`${ほかの欄.join("と")}に入力されている文章も置き換えます。`);
    }
    const uncertain = r.uncertain || [];
    if (uncertain.length > 0) {
      行.push(`${uncertain.join("と")}は、ページの形から推定した欄です。投稿の欄ではないかもしれません。`);
    }
    行.push("サイトにはまだ保存されません。取り消す場合は［更新］［保存］を押さずにページを再読み込みすれば、元に戻ります。");
    行.push("置き換えますか？");
    行.push("");
    行.push(r.pastedBefore ? "［キャンセル］を選ぶと、貼らずに話の番号を渡します。" : "［キャンセル］を選ぶと、何もしません。");
    return 名乗る(行.join("\n"));
  }

  /**
   * 拡張の名前（0.8.0。作者の依頼、2026-09-23「名称はわかりやすく、統合小説執筆環境ヘルパーとかに」）。
   * 右クリックの項目・知らせの見出し・アイコンに重ねたときの説明が、同じ名前を言うようにここへ置く
   * （manifest.json の name と揃える。揃っていることは test/actions.test.js が見張る）。
   */
  const APP_NAME = "統合小説執筆環境ヘルパー";

  /**
   * ページの中に出す確認の画面の、最初の行に名前を置く（作者の決定 2027-01-02、D0395）。
   * 枠の見出しには Chrome がサイトの名前（「kakuyomu.jp の内容」）を出すので、文で名乗らないとサイトの問いに見える
   */
  function 名乗る(文) {
    return `【${APP_NAME}】\n${文}`;
  }

  /**
   * アイコンの右クリックに出す、集計を開く項目の名（0.10.0）。知らせの中の案内も同じ名を言う。
   * 0.13.3：右クリックの項目は「何を・どうする」の短い名にそろえた（作者の裁定 2026-10-11。MENU_LABELS）。
   */
  const REPORT_MENU_TITLE = "集計表示";

  /**
   * カクヨムの作品管理の画面の右クリックに出す、章立てを渡す項目の名（0.13.0）。
   * アイコンを押したときの「1つのこと」（読者の反応を取得）とは別に置く
   * ——同じ画面で2つ目の用事なので、アイコンの行いは変えない。
   * 0.13.3：同じ画面の「読者の反応を取得」と押し間違えないよう、何を取るかを頭に置いた短い名にした。
   */
  const CHAPTERS_MENU_TITLE = "章立て取得";

  /** 自分の作品の一覧（common/ownWorks.js） */
  const OWN_WORKS_MENU_TITLE = "作品一覧取得";
  const REGISTERED_MENU_TITLE = "登録した作品の一覧の受け渡し";
  const OWN_WORKS = {
    notHere: "作品の一覧を読み取れるのは、アルファポリスのマイページの作品管理の一覧です。その画面を開いてから、もう一度選んでください。",
    notReady: "この画面の中では、一覧を読み取る機能がまだ読み込まれていません。ページを再読み込みしてから、もう一度選んでください。",
    noWorks: "この画面から作品を1つも読み取れませんでした。ページの読み込みが完了してから、もう一度お試しください。ページの形が変わった可能性があります。",
    noneRegistered: (サイト) => `${サイト}の作品は、まだ登録されていません。ご自分の作品の管理画面などを開いて登録してから、もう一度選んでください。`,
    noTitles: "作品はありますが、題が分からないため渡していません。作品の画面を開いて読者の反応を取得すると、題も記録します。",
    tooMany: (n) => `作品が ${n}個あります。1回に渡せるのは200個までのため、何も渡していません。`,
    clipboardFailed: (detail) => `一覧を読みましたが、クリップボードにコピーできませんでした（${detail}）。ブラウザの許可を確認してから、もう一度お試しください。`,
  };

  /** 作品の一覧を置けたとき。called は VS Code を呼んだか */
  function messageForOwnWorksHanded({ count, untitled, hasMore }, siteName, called) {
    let 文 = `${siteName}の作品 ${count}個の一覧をクリップボードにコピーしました。`;
    文 += called
      ? "VS Code が表示されたら、統合小説執筆環境で取り込んでください。取り込みには、統合小説執筆環境 1.38.0 以上が必要です。"
      : "取り込みには、統合小説執筆環境 1.38.0 以上が必要です。";
    if (untitled > 0) {
      文 += `\n題の分からない ${untitled}個は入れていません。`;
    }
    if (hasMore) {
      文 += "\nこのページの分だけです。続きのページでも、同じように選んでください。";
    }
    return 文;
  }

  /**
   * 章立て（0.13.0）の文言。**読めなかったときは、読めなかったとはっきり言う**（0件を「渡した」にしない）。
   * 統合小説執筆環境の側の入口（作品の右クリック「バックアップから章立て」）も添える。
   */
  const CHAPTERS = {
    notHere:
      "章立てを読み取れるのは、カクヨムの作品管理の画面（作品の題や話の一覧が並ぶ画面）です。その画面を開いてから、もう一度選んでください。",
    notReady:
      "この画面の中では、章立てを読み取る機能がまだ読み込まれていません。ページを再読み込みしてから、もう一度選んでください。",
    noEpisodes:
      "この画面から話を1つも読み取れませんでした。ページの読み込みが完了してから、もう一度お試しください。ページの形が変わった可能性があります。",
    noChapters: (count) =>
      `話は ${count}話 読み取れましたが、大見出しが見つかりませんでした。大見出しの無い作品か、ページの形が変わった可能性があります。何も渡していません。`,
    clipboardFailed: (detail) =>
      `章立てを読みましたが、クリップボードにコピーできませんでした（${detail}）。ブラウザの許可を確認してから、もう一度お試しください。`,
  };

  /**
   * 投稿したあとの話の番号（0.20.0）の文言。読むのはアドレス欄の数字だけ。
   */
  /** 受け手から開いた投稿画面の案内（D0328。吹き出しは、そのアイコンのすぐ下に出る） */
  const PRESS_GUIDE = {
    title: "アイコンを押すと、原稿が入ります",
    message: "この吹き出しの上にあるヘルパーのアイコンを押すと、コピーした原稿が題名と本文の欄に入ります。投稿や保存は行いません。",
  };

  /** ［Xで告知］（設計書11.3）。編集画面は下書き・予約のあとも同じ形で、公開したかは分からないので「公開したあとなら」と言う */
  const X_POST = {
    button: "Xで告知",
    /** 原稿を入れた話の編集画面で、クリップボードが写真やほかの文字に替わっていたとき（T0129） */
    alreadyFilled:
      "クリップボードに原稿が無いため、話の番号はコピーしていません。クリップボードの中身はそのままです。原稿を入れ直すときは、もう一度コピーしてから押してください。",
    /** アイコンの下の小窓（作者の決定 2027-01-02「小窓にも出す」、D0397） */
    bubble: (kind, 渡す) =>
      (kind === "announce"
        ? {
            title: "この話には、もう原稿を入れてあります",
            text: "クリップボードに原稿が無いため、話の番号はコピーしていません（中身はそのままです）。",
          }
        : 渡す
          ? { title: "話の番号を渡しました", text: "統合小説執筆環境へ渡しました。" }
          : { title: "話の番号をコピーしました", text: "統合小説執筆環境で貼り付けて取り込めます。" }),
    bubbleHint: "\n話を公開したあとなら、下のボタンで、作品名と話の題の入った X の投稿画面を開けます（投稿はご自分で押してください）。",
    hint: "\n話を公開したあとなら、［Xで告知］で、作品名と話の題の入った X の投稿画面を開けます（投稿はご自分で押してください）。",
  };

  const POSTED = {
    /**
     * 話の編集画面で押したのに、クリップボードに原稿が無い（作者の答え 2026-11-28「上書きせず知らせる」）。
     * 作者が手でコピーした文を、話の番号の知らせで消さない
     */
    noManuscript:
      "クリップボードに原稿がありません。クリップボードの中身はそのままにしてあります。この話に原稿を入れるときは、VS Code の拡張機能「統合小説執筆環境」の投稿キットで、ヘルパーへ渡す形のコピーを実行してから、もう一度アイコンを押してください。",
    notHere:
      "この画面のアドレスから話の番号を読み取れませんでした。投稿したあとの話の編集画面を開いてから、もう一度アイコンを押してください。",
    clipboardFailed: (detail) =>
      `話の番号を読みましたが、クリップボードにコピーできませんでした（${detail}）。ブラウザの許可を確認してから、もう一度お試しください。`,
    handed: (e, 渡す) => {
      const 何 =
        e.site === "narou"
          ? `小説番号 ${e.novelNo}` + (e.episodeId ? `・部分の番号 ${e.episodeId}` : "")
          : `話の番号 ${e.episodeId}`;
      return 渡す
        ? `${何}を、統合小説執筆環境へ渡しました。`
        : `${何}をクリップボードにコピーしました。統合小説執筆環境で貼り付けて取り込めます。`;
    },
  };

  /** 章立てを読めなかったときの文（content/chapterRead.js の reason）。 */
  function messageForChaptersRead(result) {
    const r = result || {};
    if (r.reason === "not-work-page") {
      return CHAPTERS.notHere;
    }
    if (r.reason === "no-episodes") {
      return CHAPTERS.noEpisodes;
    }
    if (r.reason === "no-chapters") {
      return CHAPTERS.noChapters(Number(r.count) || 0);
    }
    return `章立てを読み取れませんでした${r.detail ? `（${r.detail}）` : ""}。`;
  }

  /**
   * 章立てを置けたときの文（0.13.0）。**読めた大見出しと話の数を両方言う。**
   *
   * @param {{count:number, chapters:number, subHeadings:number}} result 読み取り係の結果
   * @param {boolean} handToIde 「統合小説執筆環境へ渡す」が入っているか
   */
  function messageForChaptersHanded(result, handToIde) {
    const r = result || {};
    const 話 = Number(r.count) || 0;
    const 章 = Number(r.chapters) || 0;
    const 中 = Number(r.subHeadings) || 0;
    let 文 = handToIde
      ? `大見出し ${章}個と ${話}話 の並びを統合小説執筆環境へ渡しました。VS Code が前面に表示され、どの作品に取り込むかを確認します。${もう一度選ぶ}` +
        "それでも表示されない場合は、統合小説執筆環境で作品を右クリックして「バックアップから章立て」→「ヘルパーで読んだ章立てから」を選んでください（クリップボードに入っています）。"
      : `大見出し ${章}個と ${話}話 の並びをクリップボードにコピーしました。統合小説執筆環境で作品を右クリックして「バックアップから章立て」→「ヘルパーで読んだ章立てから」で取り込めます。`;
    if (Number(r.omitted) > 0) {
      文 += `\n話が多すぎるため、終わりの ${Number(r.omitted)}話は入れていません。`;
    }
    if (中 > 0) {
      文 += `\n中見出し ${中}個は章にしていません（統合小説執筆環境の章は1段だけです）。`;
    }
    return 文;
  }

  /**
   * いまの画面で「できる1つのこと」の呼び名（0.8.0）。
   * ポップアップの2つのボタンの名前を引き継ぐ——作者がもう覚えている言い方を変えない。
   */
  const ACTION_LABELS = {
    fill: "本文貼り込み",
    // 0.9.0：読者の反応は開いたときに溜まるので、押したときは「まとめて渡す」（押した画面は読み直してから）
    stats: "読者の反応の一括受け渡し",
    approve: "自分の作品として登録",
    hand: "受け渡し待ちの読者の反応の一括受け渡し",
    // 0.11.0：「統合小説執筆環境へ渡す」を切っているとき。
    // 0.13.3：アイコンに重ねたときの説明はこれまでの言い方のまま（右クリックの項目だけを短くした）
    report: "読者の反応の集計表示",
    // 0.12.0：公募の一覧のページ。切っているときは、コピーだけする（VS Code は呼ばない）
    contests: "公募一覧の受け渡し（統合小説執筆環境）",
    contestsCopy: "公募一覧コピー",
    // 0.19.0：ランキングの画面。覚えた作品の順位を読む（載っていればお祝い）
    rankings: "自分の作品の順位取得",
    // 1.4.0：note の4つの画面。アイコンの説明と右クリックの項目は同じ名前（作者の答え 2026-12-17 夕）。名前は作者の決定 D0355（2027-01-02）
    noteBackup: "note の記事のバックアップ",
  };

  /**
   * 公募の一覧（0.12.0）の文言。
   *
   * **読めなかったときは、読めなかったとはっきり言う**（0件を「渡した」にしない）。
   * ページの作りが変わると、この拡張は読めなくなる——そのときは、作者がページの文を
   * 全部選んでコピーし、統合小説執筆環境へ貼り付ける道がある。それを必ず添える。
   */
  const 貼り付けの道 =
    "読み取れないときは、ページの文章を全部選んでコピー（Ctrl+A → Ctrl+C）し、" +
    "統合小説執筆環境の「作品目標設定」→「公募の一覧を貼り付けて取り込む」から入れてください。";

  const CONTESTS = {
    貼り付けの道,
    notReady:
      "この画面の中では、公募の一覧を読み取る機能がまだ読み込まれていません。ページを再読み込みしてから、もう一度アイコンを押してください。" +
      貼り付けの道,
    noCards:
      "この画面から公募を1件も読み取れませんでした。ページの読み込みが完了してから、もう一度お試しください。" +
      "ページの形が変わった可能性があります。" +
      貼り付けの道,
    notHere: "公募の一覧のページではないようです。",
    clipboardFailed: (detail) =>
      `公募の一覧を読みましたが、クリップボードにコピーできませんでした（${detail}）。ブラウザの許可を確認してから、もう一度お試しください。`,
  };

  /**
   * note のバックアップ（1.4.0）の文言。作者の直の一言（2026-12-13）「私が開いた画面で押したときだけ既存の記事とマガジンの一覧を読む」。
   * 読めた数を言う。読めなければ理由を言い、クリップボードには何も置かない（前にコピーしたものを消さない）。
   * 受け手のアプリはまだ呼ばない（取り込む口が決まっていない）ので、「コピーしました」とだけ言う。
   */
  const NOTE_BACKUP = {
    /**
     * 取り込み口（import-note）が入る受け手のバージョン。**まだ決まっていないので null**（統合 1.27.0 には無い。2026-12-23）。
     * 受け手から知らせが来たら "1.28.0" の形で入れる（引継ぎ書5章）。null の間は、番号を言わずに「最新のバージョン」と言う。
     * それより前の受け手では、VS Code が前に出るだけで何も出ない（受け手の返事 2026-12-20）ので、知らせで言う
     */
    importVersion: "1.33.0",
    noAccount:
      "まだ登録していない note のアカウントの画面のため、読みませんでした。" +
      "自分の記事の一覧（note.com/notes）で一度押してください。そのあと、このアカウントのマガジンや記事の画面で押すと読み取れます。",
    otherAccount:
      "登録した note のアカウントの画面ではないため、読みませんでした。" +
      "ご自分の別のアカウントなら、そのアカウントで自分の記事の一覧（note.com/notes）を開いて、一度押してください。",
    notReady: "この画面を読み取れませんでした。ページを再読み込みしてから、もう一度アイコンを押してください。",
    notFound: "この画面から読み取れませんでした。ページの形が変わったようです。ページの読み込みが完了してから、もう一度お試しください。",
    tooLarge: "この記事の本文が長すぎるため（200万字まで）、コピーしませんでした。",
    tooManyImages: "この記事の画像が多すぎるため（20枚まで）、コピーしませんでした。",
    unknownTotal: "このマガジンの件数を読み取れなかったため、全部の記事が入っているかは分かりません。下までスクロールしてからアイコンを押したか、確認してください。",
    partial: "まだ画面に出ていない記事があります。下までスクロールしてから、もう一度アイコンを押してください。",
    registerFailed:
      "このアカウントを登録できませんでした。マガジンや記事の画面で読むには、この画面でもう一度アイコンを押してください。",
    registered: (name) => `このアカウント（${name}）を登録しました。これからは、このアカウントのマガジンの一覧・マガジン・記事の画面で押しても読み取れます。`,
    clipboardFailed: (detail) =>
      `note の画面を読みましたが、クリップボードにコピーできませんでした（${detail}）。ブラウザの許可を確認してから、もう一度お試しください。`,
  };

  /** 渡すものが無かったとき（画面の種類ごと） */
  function messageForNoteBackupEmpty(kind) {
    if (kind === "list") {
      return "この画面に公開中の記事が見つかりませんでした。下書きの記事は読み取れません（画面に記事の番号が出ていないため）。ページの読み込みが完了してから、もう一度お試しください。";
    }
    if (kind === "magazines") {
      return "この画面にマガジンが見つかりませんでした。ページの読み込みが完了してから、もう一度お試しください。";
    }
    if (kind === "magazine") {
      return "このマガジンに記事が見つかりませんでした。ページの読み込みが完了してから、もう一度お試しください。";
    }
    return "この記事の本文が見つかりませんでした。ページの読み込みが完了してから、もう一度お試しください。";
  }

  /**
   * 置けたときの文。何をいくつ置いたかを言う。
   * @param {object} envelope 置いた封筒（common/noteBackup.js の makeBackupEnvelope）
   * @param {{partial?:boolean, registered?:string, screenTotal?:number}} extra screenTotal は、記事の一覧の画面に出ている数
   */
  function messageForNoteBackupCopied(envelope, extra) {
    const e = envelope || {};
    const x = extra || {};
    const 数 = (list) => (Array.isArray(list) ? list.length : 0);
    // 1.5.0：画面の「52 記事」より少なければ、お知らせの後ろが切れても見えるよう、いちばん先に言う
    const 画面の数 = e.kind === "list" && Number.isInteger(x.screenTotal) ? x.screenTotal : null;
    const 足りない = 画面の数 !== null && 数(e.articles) < 画面の数;
    const 頭 = 足りない
      ? `公開中の記事 ${数(e.articles)}件（画面では全部で ${画面の数}記事）。残りが下書きでなければ、下までスクロールしてから、もう一度アイコンを押してください。\n`
      : "";
    let 何;
    if (足りない) {
      何 = "一覧";
    } else if (e.kind === "list") {
      何 = `公開中の記事 ${数(e.articles)}件の一覧`;
    } else if (e.kind === "magazines") {
      何 = `マガジン ${数(e.magazines)}件の一覧`;
    } else if (e.kind === "magazine") {
      何 = `マガジン「${e.title || ""}」の記事 ${数(e.articles)}件${e.total ? `（全部で ${e.total}件）` : ""}`;
    } else {
      const 画像 = 数(e.images);
      何 = `記事「${e.title || ""}」${画像 > 0 ? `（画像のアドレス ${画像}件）` : ""}`;
    }
    // 買っていない有料の記事では、画面に無料の部分しか出ない。ページからは見分けられない（本物の画面で印を確かめて
    // いない）ので、記事では必ず断る（2026-12-24）。お知らせは後ろが切れるので、頭の一文のすぐ後ろに置く
    // 一覧は、下へ送るとあとから足される。画面に無い分が黙って抜けないよう、いつも言う（2026-12-26）
    const 断り =
      e.kind === "article"
        ? "有料の記事は、いま画面に出ている分だけです。"
        : (e.kind === "list" && 画面の数 === null) || e.kind === "magazines"
          ? "いま画面に出ている分だけです。"
          : "";
    let 文 =
      頭 +
      (x.handed === true
        ? `${何}を統合小説執筆環境へ渡しました。${断り}${もう一度押す}` +
          `表示されても取り込みが始まらない場合は、統合小説執筆環境を${NOTE_BACKUP.importVersion ? ` ${NOTE_BACKUP.importVersion} 以上` : "最新のバージョン"}に更新してください（クリップボードに入っています）。`
        : `${何}をクリップボードにコピーしました。${断り}`);
    if (x.partial === true) {
      文 += `\n${NOTE_BACKUP.partial}`;
    }
    if (x.unknownTotal === true) {
      文 += `\n${NOTE_BACKUP.unknownTotal}`;
    }
    if (Number(x.dropped) > 0) {
      文 += `\nコピーできなかった画像や埋め込みが ${Number(x.dropped)}件あります。`;
    }
    if (Number(x.omitted) > 0) {
      文 += `\n数が多すぎるため、終わりの ${Number(x.omitted)}件は入れていません。`;
    }
    if (x.registerFailed === true) {
      文 += `\n${NOTE_BACKUP.registerFailed}`;
    }
    if (typeof x.registered === "string" && x.registered !== "") {
      文 += `\n${NOTE_BACKUP.registered(x.registered)}`;
    }
    return 文;
  }

  /** 公募の一覧を読めなかったときの文（content/contestRead.js の reason）。 */
  function messageForContestsRead(result) {
    const r = result || {};
    if (r.reason === "no-cards") {
      return CONTESTS.noCards;
    }
    if (r.reason === "not-contest-page") {
      return CONTESTS.notHere;
    }
    return `公募の一覧を読み取れませんでした${r.detail ? `（${r.detail}）` : ""}。${貼り付けの道}`;
  }

  /**
   * 公募の一覧を置けたときの文（0.12.0）。**読めた数と読めなかった数を両方言う。**
   *
   * @param {{count:number, skipped:number, paged:boolean}} result 読み取り係の結果
   * @param {boolean} handToIde 「統合小説執筆環境へ渡す」が入っているか
   */
  function messageForContestsHanded(result, handToIde) {
    const r = result || {};
    const 読み取れた = Number(r.count) || 0;
    const 読み取れない = Number(r.skipped) || 0;
    let 文 = handToIde
      ? `公募 ${読み取れた}件を統合小説執筆環境へ渡しました。VS Code が前面に表示され、取り込みます。${もう一度押す}` +
        "それでも表示されない場合は、統合小説執筆環境の「作品目標設定」→「公募の一覧を貼り付けて取り込む」を実行してください（クリップボードに入っています）。"
      : `公募 ${読み取れた}件をクリップボードにコピーしました。統合小説執筆環境の「作品目標設定」→「公募の一覧を貼り付けて取り込む」で取り込めます` +
        "（説明のページで「統合小説執筆環境へ渡す」をオンにすると、押したときに VS Code が前面に表示され、取り込みます）。";
    if (読み取れない > 0) {
      文 += `\n名前を読み取れなかった ${読み取れない}件は入れていません。${貼り付けの道}`;
    }
    if (r.paged === true) {
      文 += "\nこの一覧はページごとです。「次へ」で次のページを開いて、もう一度押すと、そのページの分も取り込めます（同じ公募は二重になりません）。";
    }
    return 文;
  }

  /**
   * ページの右クリックの項目の名（0.13.3。作者の裁定 2026-10-11「〇〇取得とか、短くまとめてそろえて」）。
   *
   * 作品管理の画面では、Chrome が拡張の項目を「統合小説執筆環境ヘルパー ›」の下にまとめ、
   * その中に「読者の反応」と「章立て」が並ぶ。0.13.2 までは片方だけが拡張名を頭に付けた長い名で、
   * 押し間違えやすかった。**何を取るか（どうするか）を頭に置いた短い名にそろえ、拡張名は付けない**
   * ——親の項目がもう拡張名を言っているので、付けると二重になる。
   * アイコンに重ねたときの説明（actionTitle）は、これまでの長い言い方のまま。
   */
  const MENU_LABELS = {
    fill: "本文貼り込み",
    stats: "読者の反応取得",
    approve: "自分の作品として登録",
    hand: "読者の反応の受け渡し（受け渡し待ちの分）",
    report: REPORT_MENU_TITLE,
    contests: "公募一覧取得",
    contestsCopy: "公募一覧コピー",
    rankings: "順位取得",
    // 1.4.0：作者の答え（2026-12-17 夕）の言葉のまま。名詞の形（1.1.4）の例外。
    // note.com はページの右クリックの範囲（manifest の matches）に無いので、いまは出ない
    noteBackup: "note の記事のバックアップ",
  };

  /**
   * アイコンに重ねたときの説明（0.8.0）。0.13.2 までは右クリックの項目もこの名だった。
   * できることが無い画面では名前だけを言う。
   */
  function actionTitle(kind) {
    return ACTION_LABELS[kind] ? `${APP_NAME}：${ACTION_LABELS[kind]}` : APP_NAME;
  }

  /**
   * ページの右クリックの項目の名（0.13.3）。拡張名は付けない（MENU_LABELS の説明）。
   * できることが無い画面では拡張名だけを返す（その画面では項目そのものを出さない）。
   */
  function menuTitle(kind) {
    return MENU_LABELS[kind] || APP_NAME;
  }

  /**
   * できることが無い画面で押されたときの文（0.8.0）。
   *
   * ポップアップの頃は、2つのボタンの下にそれぞれ理由が出ていた。いまは押した結果だけが
   * 知らせに出るので、**2つの理由をまとめて1つの知らせにする**——「この画面では使えません」
   * だけで終わらず、どの画面でなら何ができるかまで言う（0.3.0 の道案内をそのまま使う）。
   * 2つの理由が同じ（知らないサイト・URLを読めない画面）なら、1回だけ言う。
   */
  function messageForNothingHere(state) {
    const 理由 = messageForPageState(state);
    if (理由.fill === 理由.stats) {
      return 理由.fill;
    }
    return `貼り込み：${理由.fill}\n読者の反応：${理由.stats}`;
  }

  /**
   * 押した結果の知らせ（chrome.notifications）の見出しと本文（0.8.0）。
   *
   * ポップアップを無くしたので、押した結果はここから出る。本文は、ポップアップに出していた文を
   * **そのまま**使う——同じ場面で別の言い方をすると、README の表と画面が食い違う。
   * 見出しで「できた／できなかった」を先に言うのは、知らせは流し読みされるから
   * （作者の例：「読者の反応 219件をコピーしました」「入れられませんでした：理由」）。
   *
   * @param {"fill"|"stats"|"hand"|"contests"|"approved"|"busy"|"error"|null} kind いまの画面でした（しようとした）こと。
   *        stats と hand は「まとめて渡す」（0.9.0）、approved は自分の作品として覚えたとき。
   *        busy は前の分がまだ終わっていないとき、error はすることが決まる前に思わぬ失敗をしたとき
   * @param {boolean} ok できたか
   * @param {string} message 本文（ここまでに作った文）
   * @returns {{title:string, message:string}}
   */
  function notificationFor(kind, ok, message) {
    let title;
    if (kind === "fill") {
      title = ok ? "貼り込みました" : "入れられませんでした";
    } else if (kind === "stats" || kind === "hand") {
      title = ok ? "読者の反応をまとめて渡しました" : "渡せませんでした";
    } else if (kind === "record") {
      title = "記録できませんでした";
    } else if (kind === "facts") {
      // 0.17.0。数の無い画面で、タグと連載の状態だけを覚えた
      title = ok ? "タグと連載の状態を記録しました" : "読み取れませんでした";
    } else if (kind === "contests") {
      // 0.12.0。切っているときはコピーだけなので、「渡した」と言わない
      title = ok ? "公募の一覧を読みました" : "公募の一覧を読み取れませんでした";
    } else if (kind === "chapters") {
      // 0.13.0。切っているときはコピーだけなので、「渡した」と言わない
      title = ok ? "章立てを読みました" : "章立てを読み取れませんでした";
    } else if (kind === "ownWorks") {
      title = ok ? "作品の一覧を読みました" : "作品の一覧を渡せませんでした";
    } else if (kind === "posted") {
      // 0.20.0。切っているときはコピーだけなので、「渡した」と言わない
      title = ok ? "話の番号を読みました" : "話の番号を読み取れませんでした";
    } else if (kind === "announce") {
      title = "この話には、もう原稿を入れてあります";
    } else if (kind === "noteBackup") {
      // 1.4.0。受け手に取り込む口があるかはこの拡張には分からないので、題では「渡した」と言わない
      title = ok ? "note から読みました" : "note から読み取れませんでした";
    } else if (kind === "rankings") {
      // 0.19.0。ランキングの画面で押したとき（お祝いの吹き出しを出さなかったとき）
      title = ok ? "順位を取得しました" : "順位を取得できませんでした";
    } else if (kind === "approved") {
      title = "ご自分の作品として登録しました";
    } else if (kind === "autoRead") {
      // 0.14.0。「開いたときに自動で取得しますか？」に答えたとき
      title = "回答を保存しました";
    } else if (kind === "busy") {
      title = "まだ前の分を処理しています";
    } else if (kind === "error") {
      title = "予期しない問題が発生しました";
    } else {
      title = "この画面では使える機能がありません";
    }
    return { title, message: String(message || "") };
  }

  /** クリップボードを読めなかったとき（0.8.0。以前はポップアップの中に直書きしていた）。 */
  const clipboardReadFailed = (detail) =>
    `クリップボードを読み込めませんでした（${detail}）。ブラウザの許可を確認してください。`;

  /** 前の処理がまだ終わっていないときに、もう一度押された（0.8.0）。 */
  const busy = "前に押した分を、まだ処理しています。完了後に、もう一度お試しください。";

  /** 貼り込みの確認の窓が、そのタブでまだ開いているときに、もう一度押された（1.1.3） */
  const fillWaiting = "この画面で、貼り込みの確認の画面がまだ開いています。画面で回答してから、もう一度アイコンを押してください。";

  /** 思わぬ失敗（0.8.0。以前はポップアップの中に直書きしていた）。 */
  const unexpected = (detail) => `予期しない問題が発生しました：${detail}`;

  /**
   * 開いたときの自動取得（0.14.0。common/autoRead.js）の文言。
   *
   * 訊くのはページの種類ごとに一度だけ。答えは説明のページで後から変えられることを、訊くときに必ず添える
   * ——一度きりの問いで「戻せない」と思わせると、どちらとも決めにくい。
   * 「取得しました」は、溜まりの数（統合小説執筆環境へ渡す分）を言う。切っているときは溜まりに置かないので、
   * 数を言わずに「記録しました」と言う（渡さない分を数えて見せない。0.11.0 と同じ考え）。
   */
  const AUTO_READ = {
    BUTTONS: ["自動取得", "押したときだけ取得"],
    questionTitle: "開いたときに自動で取得しますか？",
    /**
     * @param {string} label ページの種類の名
     * @param {"stats"|"contests"} group 読者の反応の画面か、公募の一覧か。「覚えた作品の画面だけ」の但し書きは
     *        読者の反応の画面にだけ付ける（公募の一覧は作品の画面ではないので、付けると何のことか分からない）
     */
    question: (label, group) =>
      `${label}を開いたとき、自動で取得しますか？（` +
      (group === "stats" ? "ご自分の作品として登録した作品の画面だけです。" : "") +
      // 0.19.0：ランキングは他の方の作品が並ぶ画面なので、何を読むかを先に言う
      (group === "rankings" ? "読むのは、ご自分の作品として登録した作品の順位だけです。載っていればお祝いします。" : "") +
      "回答は、アイコンの右クリック「集計表示」で開くページで後から変更できます）",
    answeredAuto: (label) => `${label}を開いたときに、自動で取得します。`,
    /**
     * ランキングの画面で「自動で取得する」と答えた直後（0.19.0）。答えの吹き出しが開いている間はお祝いを重ねられず、
     * アイコンに「祝」が付くだけになるので、押せばお祝いが出ることをここで言っておく（気づかれないまま終わらないように）。
     */
    answeredAutoRanking: (label) =>
      `${label}を開いたときに、自動で取得します。この画面にご自分の作品が載っていれば、アイコンに「祝」が付きます。押すとお祝いします。`,
    answeredManual: (label) => `${label}は、これまでどおりアイコンを押したときに取得します。`,
    /** 読者の反応を開いたときに取得した（handToIde は「統合小説執筆環境へ渡す」が入っているか）。 */
    statsGot: (count, handToIde, 様子) =>
      handToIde
        ? {
            title: `取得しました（受け渡し待ち ${Number(count) || 0}画面）`,
            message:
              "読者の反応を取得しました。アイコンを押すと、まだ渡していない分をまとめて統合小説執筆環境へ渡します。" +
              // 上限で消えた分・集計に残せなかったことを黙っていない（2026-12-26）
              (様子 && Number(様子.dropped) > 0
                ? `保存できる上限を超えたため、まだ渡していない古い ${Number(様子.dropped)}画面の分を消しました。早めにアイコンを押して渡してください。`
                : "") +
              (様子 && 様子.recorded === false ? STATS.recordFailedToo : ""),
          }
        : {
            title: "取得しました",
            message: "読者の反応を集計に記録しました。集計は、アイコンの右クリック「集計表示」で確認できます。",
          },
    /** 公募の一覧を開いたときに取得した。 */
    contestsGot: (result, handToIde) => {
      const 件数 = Number(result && result.count) || 0;
      return {
        title: `取得しました（公募 ${件数}件）`,
        message: handToIde
          ? "公募の一覧を取得しました。この画面でアイコンを押すと、統合小説執筆環境へ渡します。"
          : "公募の一覧を取得しました。この画面でアイコンを押すと、クリップボードにコピーします。",
      };
    },
    /** 押したときに画面を読めず、開いたときに取得した分を渡すときの頭書き。 */
    contestsFromShelf: "この画面をいま読み取れなかったため、開いたときに取得した分を使います。\n",
    // 説明のページの選択肢の名は options.html に書いてある（部品をスクリプトで作らない約束のため）
  };

  /**
   * ランキングの画面（0.19.0。作者の指示 2026-11-02「ランキング画面に自作があったら吹き出しでお祝い、そして取得」）の文言。
   *
   * お祝いの文は作者の指示の形のまま：「〈作品名〉が〈区分の見出し〉で N 位に入っています。おめでとうございます！」。
   * 前に見たときより上がったときだけ、前の順位を添える（下がったときは添えない——お祝いの吹き出しで下がったことを言わない）。
   * 作品名が読めなかった作品は、サイトと作品IDで言う。
   */
  const RANKINGS = {
    celebrateTitle: "ランキングに入っています",
    /** お祝いの吹き出しの最後に添える（「統合小説執筆環境へ渡す」が入っていて、順位を溜めたとき）。 */
    handHint: "順位を保存しました。アイコンをもう一度押すと、統合小説執筆環境へまとめて渡します。",
    /** お祝いを出せなかったタブのアイコンに重ねたときの説明（「祝」の印のとき）。 */
    pendingTitle: `${APP_NAME}：ご自分の作品がランキングに載っています（アイコンを押すとお祝いを出します）`,
    /** 作品の呼び方（作品名が読めていれば「」で、無ければサイトと作品ID）。 */
    workName: (entry) =>
      entry && typeof entry.title === "string" && entry.title !== "" ? `「${entry.title}」` : workLabel(entry.site, entry.workId),
    /** 1件ぶんの文（おめでとうの前まで）。 */
    line: (entry, prevRank) =>
      `${RANKINGS.workName(entry)}が${entry.boardLabel}で ${entry.rank} 位に入っています。` +
      (Number.isSafeInteger(prevRank) && prevRank > entry.rank ? `（前に見たときは ${prevRank} 位）` : ""),
    /**
     * お祝いの吹き出しの文。1件なら指示の形のまま、2件以上なら1行ずつ並べて、最後に1回だけおめでとうを言う。
     * @param {{entry:object, prevRank?:number}[]} fresh まだ鳴らしていない順位（common/rankings.js の planCelebration）
     */
    celebrateText: (fresh) =>
      (fresh || []).map((f) => RANKINGS.line(f.entry, f.prevRank)).join("\n") + (fresh && fresh.length > 1 ? "\n" : "") + "おめでとうございます！",
    /** 押したが、お祝いはもう出した順位だけだったとき（お知らせ）。 */
    found: (entries, handToIde, handable) =>
      (entries || []).map((e) => `${RANKINGS.workName(e)}：${e.boardLabel} ${e.rank} 位`).join("\n") +
      (handToIde
        ? `\n保存しました（渡せるもの ${Number(handable) || 0}件）。読者の反応の画面かほかの画面でアイコンを押すと、まとめて統合小説執筆環境へ渡します。`
        : ""),
    /** このページに覚えた作品が載っていなかった（押したとき）。 */
    notFound: (rows) =>
      `このページには、ご自分の作品として登録した作品は載っていませんでした（${Number(rows) || 0}作品を確認しました）。` +
      "ページ送りの先（2ページ目以降）や、ほかの期間・ジャンルの一覧に載っていることもあります。",
    /** そのサイトで覚えた作品が1つも無い（押したとき）。 */
    noOwnWorks: (siteId) =>
      siteId === "alphapolis"
        ? "アルファポリスで、ご自分の作品として登録した作品がまだありません。マイページの作品管理の一覧（www.alphapolis.co.jp/mypage/content）を開いて、アイコンを押すと登録します。"
        : "カクヨムで、ご自分の作品として登録した作品がまだありません。作品管理の画面（kakuyomu.jp/my/works/作品ID）を開いて、アイコンを押すと登録します。",
    /** 説明のページの溜まりの一覧の1行。 */
    describe: (entry) => `${siteLabel(entry.site)}のランキング：${RANKINGS.workName(entry)} ${entry.boardLabel} ${entry.rank} 位（${entry.date}）`,
    notReady: "この画面の中では、順位を読み取る機能がまだ読み込まれていません。ランキングの画面を再読み込みしてから、もう一度アイコンを押してください。",
    /** 読み取り係が断った理由（content/read.js の readRankings の reason）。 */
    readFailed: (result) => {
      const r = result || {};
      if (r.reason === "login") {
        return PAGE.loginPage;
      }
      if (r.reason === "no-data") {
        return "ページの形が変わったようです。作品の並びが見つからないため、何も読みませんでした。統合小説執筆環境ヘルパーを更新すると解消することがあります。解消しない場合は、ヘルパーの開発者へご連絡ください。";
      }
      if (r.reason === "failed") {
        return `読み取りの途中で問題が発生しました：${r.detail}`;
      }
      return "この画面からは、順位を読み取れませんでした。カクヨムかアルファポリスのランキングの画面を開いてから押してください。";
    },
  };

  /**
   * 説明のページに出す、キーの割り当ての一文（1.4.0）。
   * ほかの拡張が先に同じキーを使っていると Chrome は割り当てないので、無いときは入れ方を言う。
   * @param {Array<{name?: string, shortcut?: string}>|null|undefined} 割り当て chrome.commands.getAll() の返事
   */
  function describePressKey(割り当て) {
    const 押す = (Array.isArray(割り当て) ? 割り当て : []).find((c) => c && c.name === "_execute_action");
    const キー = 押す && 押す.shortcut;
    const 場所 = "Chrome のアドレス欄に chrome://extensions/shortcuts と入れると開く画面";
    return キー
      ? `キーボードの ${キー} でも押せます（アイコンを押すのと同じです）。キーは、${場所}で変更できます。`
      : `いま、アイコンを押す代わりのキーは割り当たっていません。${場所}で、この拡張の欄にキーを入れると使えます。`;
  }

  const api = {
    describePressKey,
    RANKINGS,
    AUTO_READ,
    APP_NAME,
    REPORT_MENU_TITLE,
    ACTION_LABELS,
    MENU_LABELS,
    actionTitle,
    menuTitle,
    messageForNothingHere,
    notificationFor,
    clipboardReadFailed,
    busy,
    fillWaiting,
    unexpected,
    SITE_LABELS,
    siteLabel,
    displayWorkId,
    workLabel,
    messageForEnvelope,
    NEW_WORK,
    messageForMatch,
    messageForNotKept,
    overMaxLengthNote,
    messageForFilled,
    laterFieldsNote,
    SCHEDULE,
    filledFieldsPart,
    pasteFilledNote,
    coverRejectedNote,
    coverPlacedNote,
    messageForOverLimit,
    messageForHanded,
    approveQuestion,
    APPROVE_BUTTONS,
    messageForApproved,
    messageForStashFailed,
    describeStashItem,
    messageForStatsRead,
    messageForPageState,
    STATS,
    CONTESTS,
    NOTE_BACKUP,
    messageForNoteBackupEmpty,
    messageForNoteBackupCopied,
    messageForContestsRead,
    messageForContestsHanded,
    CHAPTERS_MENU_TITLE,
    OWN_WORKS_MENU_TITLE,
    REGISTERED_MENU_TITLE,
    OWN_WORKS,
    messageForOwnWorksHanded,
    CHAPTERS,
    messageForChaptersRead,
    messageForChaptersHanded,
    describeField,
    confirmFill,
    confirmReplace,
    POSTED,
    X_POST,
    PRESS_GUIDE,
    PAGE,
  };

  if (typeof module !== "undefined" && typeof module.exports !== "undefined") {
    module.exports = api;
  }
  global.NPHMessages = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
