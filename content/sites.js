"use strict";

/**
 * サイトごとの「見分け方」と「欄の指定」の表。**この表が唯一の場所**。
 * ページ側（content/fill.js）とポップアップ（popup.js）の両方がこのファイルを読む。
 * 写しを別の場所に作らないこと——直し忘れると、黙って違う欄に入れる事故になる。
 *
 * カクヨムは実機で確認済み（2026-09-22）。アルファポリスは 2026-11-01 に作者の Chrome で
 * 投稿画面を読んで直した（0.14.2。拡張を入れて貼り込むところはまだ確かめていない）。
 * サイトの形が変わって合わなくなれば「ページの形が変わったようです」と言って**何もしない**ので、
 * 原稿は壊れません。直すときは、開発者ツールで見てこの表の selectors を直す（直すのはここだけ）。
 *
 * 表の読み方：
 * - hosts            : このサイトと認めるドメイン（完全一致か、その下位ドメイン）
 * - postPagePatterns : 「話の作成画面」と認めるパス。ここに合わないページでは動かさない
 * - editPagePatterns : 「話の編集画面」と認めるパス（0.20.0。作者の依頼 2026-11-03「修正後再投稿に対応してください」）。
 *                      新規作成と別の画面として持つ。編集画面では、**中身があっても止めず、置き換えの確認を毎回出す**
 *                      （作者の答え 2026-11-04「毎回出す」。fill.js）。章の欄も新規作成と同じく選ぶ（作者の答え「章も埋める」）
 * - editPageLabel    : 編集画面の呼び名
 * - postPageLabel    : その画面の呼び名（ポップアップが「◯◯の話の作成画面です」と出すのに使う。
 *                      読み取りの表の readPages[].label と同じ役どころ。**表が唯一の場所**）
 * - workIdPatterns   : パスから作品IDを取り出す正規表現（1番目の丸括弧がID）。
 *                      **空なら、そのサイトでは作品IDの照合をしない**（match.js が飛ばす）
 * - formScopes       : 欄を探す起点。上から試し、最初に見つかった要素の**中だけ**を探す。
 *                      どれも無ければページ全体。ページの隅の検索欄などに当たらないための枠
 * - fields           : 埋める欄。selectors は strict → generic の順に試す
 *   - strict         : サイト固有と読める形。ここで当たれば、空欄には断りなしで入れる
 *   - generic        : `#body` のように**どのページにもあり得る形**。当たっても「たぶん」
 *                      でしかないので、**空でも1度は作者に確認する**（guard.js）
 * - chapter          : 章の選択の欄（任意。0.15.0）。封筒に chapter があるときだけ、題と本文を入れたあとに
 *                      選択肢の題と比べ、ちょうど1つ当たったら選ぶ（fill.js）。**持つのはアルファポリスだけ**
 *                      （カクヨムの投稿画面には章の欄が無い）。selectors は select だけに当たる形にし、
 *                      generic（どの select にも当たる形）は持たない——見当で別の選択に当たっても、
 *                      確認を出す道が無く、黙って違う項目を選ぶことになるため。起点（formScopes）が
 *                      見つからないときは探さない
 * - limits           : 字数の上限（任意）。{ title: 最大の字数, body: 最大の字数 }。超えた原稿は**入れずに止めて知らせる**
 *                      （作者の答え 2026-11-18。guard.js の overLimits）。持たないサイトは止めない（いまはカクヨム・
 *                      アルファポリスとも持たない。1.5.0 で なろうが持った）。ネオページを足すときに題60・本文99999（10万字未満）を書く見込み
 * - schedule         : 公開日時を入れる画面（任意。1.5.0）。話の画面とは別の画面で、2回目に押したときに日時だけを入れる
 *   - pagePatterns   : その画面のパス
 *   - injectOnPress  : その画面が manifest の入る範囲に無く、押したときだけ係を入れるなら true
 *   - chosen         : 作者が選ぶ丸（「時間を指定」「する」）。**選ばれているかを見るだけで、選ばない**
 *   - opensInPage    : 欄が、作者が画面のボタンを押してから出るなら true（欄が無くても、形が変わったとはみなさない）
 *   - parts          : 日時の欄。selector と、入れる形（format は common/publishAt.js の formatsOf の名、number は選択肢の数）。
 *                      maxFromField は欄の max も上限に使う印。readOnlyOk は、手では打てない（読み取り専用の）欄だが値を入れてよい印
 *   - rowPerEpisode  : 下書きの話ごとに欄が並ぶなら、欄の name の形。題がちょうど1つ合った行にだけ入れる
 *   - startsAtNextHour : 初めから、1時間より先で最初のちょうどの時刻が入っているなら true（その値のままなら、置き換えを訊かない）
 *   - insertAt       : 割り込みの番号の欄（なろう）
 *   - stepMinutes・maxDays : 時刻の刻み（分）と、何日先まで選べるか（分からなければ書かない）
 * - workIdOnPage     : アドレスに作品の番号が無い画面で、番号を照らすリンク（1.5.0。なろうの下書き）。
 *                      pagePatterns の画面で、字が linkText のリンクの行き先から linkPattern で取り出す
 * - ignoreWorkId     : 照合に使えない形の作品の番号（1.5.0。なろうの Nコード。アドレスにあるのは数字の小説番号）
 * - exactHost        : true なら、下位のドメインを同じサイトとみなさない（1.5.0。なろうの読者のページには何もしない）
 * - scopeRequired    : true なら、投稿フォームの起点が見つからないときは欄を探さない（1.5.0）
 * - publishedPagePatterns : 編集画面のうち、公開済みの話の画面と分かるもの（1.5.0。日時に触らない）
 * - workIdQuery      : 作品の番号が、パスでなく「?」の後ろにあるサイトの、その名（ネオページの bid）
 * - editQuery        : 新しい話と直しが同じパスのサイトで、話の番号が入る「?」の後ろの名（ネオページの cid）。
 *                      中身があれば編集画面とみなし、置き換えの確認を毎回出す
 * - bodyMode         : 本文の渡し方。無ければ値を置く。"paste" は貼り付けの出来事（note）、"paragraphs" は1行1段落で入れる（ネオページ）
 * - newWork          : 作品を登録する画面（ネオページ）。作品名・あらすじ・タグの欄を持つ。話の画面とは別の封筒（novelai-work）だけを受ける
 * - supported        : false なら、封筒が来ても貼り込まない（枠だけ置いてある）
 */
(function (global) {
  const SITES = [
    {
      id: "kakuyomu",
      label: "カクヨム",
      supported: true,
      // 2026-12-27 作者の Chrome で見た。［公開に進む］の先の画面。刻みは1分、1年先まで（欄の max でも見る）
      schedule: {
        pagePatterns: [/^\/my\/works\/\d+\/episodes\/\d+\/publish\/?$/],
        chosen: 'input[name="scheduleMethod"][value="pickDateTime"]',
        parts: [
          { selector: 'input[type="date"][name="scheduleDate"]', format: "isoDate", maxFromField: true },
          { selector: 'input[type="text"][name="scheduleTime"]', format: "time" },
        ],
        startsAtNextHour: true,
        stepMinutes: 1,
        maxDays: 365,
      },
      // 規約に自動化・収集の明示条文が無く、貼り込みは負荷も妨害も生まない（設計書6.79.1）。
      hosts: ["kakuyomu.jp"],
      postPagePatterns: [
        // 話の新規作成：/my/works/{作品ID}/episodes/new
        /^\/my\/works\/\d+\/episodes\/new\/?$/,
      ],
      postPageLabel: "話の作成画面",
      /*
        話の編集画面（0.20.0）：/my/works/{作品ID}/episodes/{話ID}（2026-11-04 母艦が作者の Chrome で URL を確かめた。
        画面の上に「〈題〉を編集」、右上に［下書きに戻す］［更新］）。
        **欄（formScopes・fields）が新規作成と同じかは、まだ見ていない——作者の Chrome で確かめたら、違えば
        editFormScopes／editFields をこの枠に足して差し替える**（いまは新規作成の表をそのまま使う）。
        違っていても、欄が見つからなければ「ページの形が変わったようです」と言って何もしない
      */
      editPagePatterns: [/^\/my\/works\/\d+\/episodes\/\d+\/?$/],
      editPageLabel: "話の編集画面",
      workIdPatterns: [/^\/my\/works\/(\d+)(?:\/|$)/],
      /*
        **2026-09-22 実機で確認**（作者の Chrome で、母艦が話の新規作成画面を読んだ）。
        フォームは `form#episode-editForm`（action は /my/works/{id}/episodes/new）。
        隠し欄に csrf_token と status があるが、触らない（guard.js が hidden を弾く）。
      */
      formScopes: ["#episode-editForm", 'form[action*="episode"]', "main form", "form"],
      fields: {
        title: {
          label: "タイトル欄",
          required: false,
          selectors: {
            // 2026-09-22 実機で確認：input#episodeTitle-input[name="title"]
            // name の形も残す（idだけが変わることのほうが多いため）
            strict: ["#episodeTitle-input", 'input[name="title"]'],
            generic: ["#title", 'input[placeholder*="タイトル"]'],
          },
        },
        body: {
          label: "本文欄",
          required: true,
          selectors: {
            // 2026-09-22 実機で確認：textarea#episodeBody-input[name="body"]
            // **textarea なので、改行はそのまま入る**（contenteditable の心配は無い）
            strict: ["#episodeBody-input", 'textarea[name="body"]'],
            generic: ["#body", 'textarea[placeholder*="本文"]', 'div[contenteditable="true"]'],
          },
        },
      },
    },
    {
      id: "alphapolis",
      label: "アルファポリス",
      supported: true,
      // 2026-12-27 作者の Chrome で見た。作品の「予約公開の設定」。何日先まで選べるかは見ていない
      schedule: {
        pagePatterns: [/^\/mypage\/content\/schedule\/\d+\/?$/],
        parts: [{ selector: "input.datepicker", format: "dateTime" }],
        rowPerEpisode: /^data\[\d+\]\[scheduled\]$/,
        injectOnPress: true,
        stepMinutes: 10,
      },
      // 禁止事項に自動化・収集の条文が無い（設計書6.79.1）。
      hosts: ["www.alphapolis.co.jp", "alphapolis.co.jp"],
      postPagePatterns: [
        /*
          **2026-11-01 作者の Chrome で読んだ**：新しい話の投稿画面は /mypage/novel/save_episode/{作品ID}
          （作品IDは数字9桁）。話の編集は /mypage/novel/save_episode/{作品ID}/{話ID} で、こちらは下の
          editPagePatterns（0.20.0。置き換えの確認を毎回出す）。ここには入れない——新規作成と同じ扱いにすると、
          保存済みの本文を作者が見ずに消しかねない。
          0.14.1 まで並べていた /manage/・/author/・/novel/ の3つの見当は、どれも実在しなかったので外した。
        */
        /^\/mypage\/novel\/save_episode\/\d+\/?$/,
      ],
      postPageLabel: "話の作成画面",
      /*
        話の編集画面（0.20.0）：/mypage/novel/save_episode/{作品ID}/{話ID}（2026-11-01 に URL の形だけ分かった）。
        **題・本文・章の欄が新規作成と同じ id かは、まだ見ていない——作者の Chrome で確かめたら差し替える**
        （いまは新規作成の表をそのまま使う。章の選択肢の字・いまの章が選ばれて開くかも、そのとき見る）
      */
      editPagePatterns: [/^\/mypage\/novel\/save_episode\/\d+\/\d+\/?$/],
      editPageLabel: "話の編集画面",
      /*
        作品IDは投稿画面の URL に1つだけ出る（2026-11-01。作品の公開ページは /novel/{作者ID}/{作品ID} と
        2つに分かれるが、投稿画面と管理画面は作品IDだけ）。0.14.1 までは形が分からず、間違って一致すると
        取り違え防止が「確かめた」顔で通ってしまうので空にしていた。投稿画面の形が分かったので、照合を戻す。
      */
      workIdPatterns: [/^\/mypage\/novel\/save_episode\/(\d+)(?:\/|$)/, /^\/mypage\/content\/schedule\/(\d+)\/?$/],
      /*
        起点は投稿のフォーム `form#ContentBlockEpisodeNovelMypageSaveEpisodeForm`（action は save_episode）。
        同じフォームの中に、本文をファイルから読む欄 `input[type=file][name="text"]`（id TextSelect）・
        画像の欄 `input[type=file][name="image_files"]`・章の選択 `select[name="chapter"]`・
        ［保存］［公開］の釦（submit の name="draft"／"publish"）がある。**題と本文（fields）の見当は
        これらに当たらない形にする**（test/alphapolisForm.test.js が見張る）。章の選択だけは、下の chapter の
        見当で当てる（0.15.0）。ページにパスワード欄は無い。
      */
      formScopes: [
        "#ContentBlockEpisodeNovelMypageSaveEpisodeForm",
        'form[action*="save_episode"]',
        "main form",
        "form",
      ],
      fields: {
        title: {
          label: "タイトル欄",
          required: false,
          selectors: {
            // 2026-11-01：input#ContentBlockEpisodeNovelTitle[name="episode_title"]（type=text）。
            // name の形も残す（id だけが変わることのほうが多いため）
            strict: ["#ContentBlockEpisodeNovelTitle", 'input[name="episode_title"]'],
            generic: ["#title", 'input[placeholder*="タイトル"]'],
          },
        },
        body: {
          label: "本文欄",
          required: true,
          selectors: {
            // 2026-11-01：textarea#NovelEpisodeBodyId[name="body"]。textarea なので改行は消えない。
            // 0.14.1 までの 'textarea[name="text"]' と '#text' は外した——同じフォームに name="text" の
            // ファイルの欄があり、名前の似た見当は、形が変わった日にそちらへ当たりかねない
            strict: ["#NovelEpisodeBodyId", 'textarea[name="body"]'],
            generic: ["#body", 'textarea[placeholder*="本文"]', 'div[contenteditable="true"]'],
          },
        },
      },
      /*
        章の選択（0.15.0）。2026-11-01 に作者の Chrome で読んだ形は
        select#ContentBlockEpisodeNovelChapter[name="chapter"]（投稿のフォームの中）。
        選択肢の字は実機でまだ見ていない（作品の章の題が並び、先頭に「選ばない」項目があると見込む。
        value が空の項目は選ぶ候補にしない——guard.js の pickChapterOption）。
      */
      chapter: {
        label: "章の欄",
        selectors: ['select#ContentBlockEpisodeNovelChapter[name="chapter"]', 'select[name="chapter"]'],
      },
    },
    {
      id: "note",
      label: "note",
      supported: true,
      /*
        1.2.0（作者の答え 2026-12-06「規約を確かめた上で作ってください」「文と画像の両方で作る」）。
        note ご利用規約（2026-11-25 改定）の禁止事項に、自動化・収集を名指す条は無い（設計書3章）。
        **2026-12-06 作者の Chrome で読んだ形**：
        - 記事の編集画面は /notes/{記事の番号}/edit/。［記事を書く］の /new は、開くと記事の枠ができて、
          読み直さずに画面の中で /notes/…/edit/ へ書き換わる（だから /new も話の作成画面として認める）
        - 新しい記事・下書き・公開済みの直しが同じ形の URL。**中身は自動で下書きに保存される**（保存のボタンを押さなくても）
        - 題は main の中の textarea（placeholder「記事タイトル」。id も name も無い）。ほかに AI に頼む欄と名無しの textarea がある
        - 本文は ProseMirror（div.ProseMirror[contenteditable="true"][role="textbox"]）。字をまるごと置き換えると1段落につぶれるので、
          **貼り付けの出来事で渡す**（bodyMode: "paste"。fill.js）
        - パスワード欄は無い。作品の考えが無いので作品IDの照合はしない（workIdPatterns は空）
      */
      hosts: ["editor.note.com"],
      postPagePatterns: [/^\/new\/?$/, /^\/notes\/n[0-9a-z]+\/edit\/?$/],
      postPageLabel: "記事の編集画面",
      editPagePatterns: [],
      workIdPatterns: [],
      formScopes: ["main"],
      /*
        本文は貼り付けで渡す（1.2.0）。**本文に字か画像があれば入れずに止める**——note は自動で下書きに保存するので、
        置き換えると元の原稿が消え、読み直しても戻らない（置き換えを許すかは作者の判断待ち）
      */
      bodyMode: "paste",
      /*
        manifest の入る範囲には書かず、作者が押したときだけ、押したタブへ係を入れる（activeTab＋scripting。background.js）。
        入る範囲にサイトを足すと、いま使っている人の拡張が承認し直すまで止まるため（作者の答え 2026-12-06「押したときだけ入る形」）
      */
      injectOnPress: true,
      fields: {
        title: {
          label: "タイトル欄",
          required: false,
          selectors: {
            strict: ['textarea[placeholder="記事タイトル"]'],
            generic: [],
          },
        },
        body: {
          label: "本文欄",
          required: true,
          selectors: {
            strict: ['div.ProseMirror[contenteditable="true"][role="textbox"]'],
            generic: [],
          },
        },
      },
    },
    {
      id: "narou",
      label: "小説家になろう",
      /*
        1.5.0（作者の決定 2026-12-27）。第14条23号が「APIを利用する以外の方法で、自動化された手段でのアクセス・データ収集」を
        禁じており、**送信の自動化は明確に一線を越える**。貼り込み（欄を埋めるだけ）は当たらないと読むが、グレー（設計書3章）。
        読み取りはしない（作者の裁定 2026-09-05）。読者のページ（ncode など下位のドメイン）では何もしない。
        **2026-12-27 作者の Chrome で読んだ形**。どのページにもありそうな形の見当は持たない
      */
      supported: true,
      hosts: ["syosetu.com"],
      exactHost: true,
      // note と同じ、押したときだけ入る形。manifest の入る範囲へは足さない
      injectOnPress: true,
      postPagePatterns: [/^\/draftepisode\/input\/ncode\/\d+\/?$/],
      postPageLabel: "話の作成画面",
      editPagePatterns: [
        /^\/draftepisode\/updateinput\/draftepisodeid\/\d+\/?$/,
        // 話の番号を渡す画面でもある（common/posted.js）。どちらをするかは background.js が見分ける
        /^\/usernoveldatamanage\/updateinput\/ncode\/\d+\/noveldataid\/\d+\/?$/,
      ],
      publishedPagePatterns: [/^\/usernoveldatamanage\/updateinput\/ncode\/\d+\/noveldataid\/\d+\/?$/],
      editPageLabel: "話の編集画面",
      // アドレスにあるのは Nコードでなく、数字の小説番号
      workIdPatterns: [
        /^\/draftepisode\/input\/ncode\/(\d+)\/?$/,
        /^\/usernoveldatamanage\/updateinput\/ncode\/(\d+)\/noveldataid\/\d+\/?$/,
      ],
      ignoreWorkId: /^n\d+[a-z]+$/i,
      workIdOnPage: {
        pagePatterns: [/^\/draftepisode\/(?:updateinput|view)\/draftepisodeid\/\d+\/?$/],
        linkText: "作品詳細",
        linkPattern: /\/ncode\/(\d+)(?:\/|$)/,
      },
      // 新しい話と、直し（下書き・公開済み）。綴りはサイトのまま
      formScopes: ["form#usernoveldatainputForm", "form#usernoveldatamangeForm"],
      scopeRequired: true,
      // 題は画面、本文は公式ヘルプ32（2026-12-27）
      limits: { title: 100, body: 70000 },
      fields: {
        title: { label: "タイトル欄", required: false, selectors: { strict: ['input[name="subtitle"]'], generic: [] } },
        preface: { label: "前書き欄", required: false, selectors: { strict: ['textarea[name="preface"]'], generic: [] } },
        body: { label: "本文欄", required: true, selectors: { strict: ['textarea#novel[name="novel"]'], generic: [] } },
        postscript: { label: "後書き欄", required: false, selectors: { strict: ['textarea[name="postscript"]'], generic: [] } },
      },
      // ［投稿］を押すと出る窓。130日先はカレンダーの上限
      schedule: {
        pagePatterns: [/^\/draftepisode\/view\/draftepisodeid\/\d+\/?$/],
        chosen: 'input[name="reserve"][value="on"]',
        opensInPage: true,
        parts: [
          { selector: 'input[name="reserve_date"]', format: "slashDate", readOnlyOk: true },
          { selector: 'select[name="reserve_hour"]', number: "hour" },
          { selector: 'select[name="reserve_minutes"]', number: "minute" },
        ],
        insertAt: 'input[type="number"][name="interrupt_no"]',
        injectOnPress: true,
        stepMinutes: 10,
        maxDays: 130,
      },
    },
    {
      id: "neopage",
      label: "ネオページ",
      /*
        作者の決定 2026-11-17・2026-12-30（作品の登録も）。規約の第9条31号が、自動化された手段でのアクセスと収集を禁じている。
        欄を埋めるだけの貼り込みは当たらないと読むが、グレー（設計書3章）。**読み取りはしない**（作者の答え 2026-12-06）。
        欄の形は、作者が 2026-12-30 に保存した画面から写した。**本物の画面へ入れる確かめは、まだしていない**。
        連載と短編で画面は同じ（作者が見た）
      */
      supported: true,
      hosts: ["www.neopage.com", "neopage.com"],
      exactHost: true,
      // note・なろうと同じ、押したときだけ入る形。manifest の入る範囲へは足さない
      injectOnPress: true,
      // /author/editor-book?bid={作品}&cid={話}。新しい話は cid が空
      postPagePatterns: [/^\/author\/editor-book\/?$/],
      postPageLabel: "話を書く画面",
      editPagePatterns: [],
      editPageLabel: "話の編集画面",
      workIdPatterns: [],
      workIdQuery: "bid",
      editQuery: "cid",
      // 同じ画面に、創作メモ・問い合わせ・置換・公開の窓の欄もある。題と本文を持つフォームは #editor-body の中の1つだけ
      formScopes: ["#editor-body form"],
      scopeRequired: true,
      limits: { title: 60, body: 99999 },
      bodyMode: "paragraphs",
      fields: {
        title: { label: "タイトル欄", required: false, selectors: { strict: ['input[name="chapter_title"]'], generic: [] } },
        body: { label: "本文欄", required: true, selectors: { strict: ['div#contentEditable[contenteditable="true"]'], generic: [] } },
      },
      newWork: {
        pagePatterns: [/^\/author\/author-new-book\/?$/],
        label: "作品の登録画面",
        formScope: "div.author-new-book form",
        limits: { title: 60, synopsis: 1000, tags: 8 },
        minSynopsis: 10,
        fields: {
          title: { label: "作品名の欄", selectors: { strict: ['input[name="book_name"]'], generic: [] } },
          synopsis: { label: "あらすじの欄", selectors: { strict: ['textarea[name="summary"]'], generic: [] } },
          tags: { label: "タグの欄", selectors: { strict: ["input#label-input"], generic: [] } },
        },
      },
    },
  ];

  /** サイトIDから表を引く。 */
  function siteById(id) {
    return SITES.find((s) => s.id === id) || null;
  }

  const api = { SITES, siteById };

  if (typeof module !== "undefined" && typeof module.exports !== "undefined") {
    module.exports = api;
  }
  global.NPHSites = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
