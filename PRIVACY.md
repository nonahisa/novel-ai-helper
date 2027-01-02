# プライバシーポリシー（統合小説執筆環境ヘルパー）

この文書は、Chrome 拡張機能「統合小説執筆環境ヘルパー」（以下「この拡張」）が扱う情報について説明します。

- 対象の版：0.14.0 以降
- 最終更新：2026-12-28（1.5.0：前に入れた原稿でもう一度押したとき、入れ直すかを決めるために画面の本文と比べる。小説家になろうの話の画面への貼り込みと、カクヨム・アルファポリス・小説家になろうの公開日時の画面への日時の貼り込み。貼り込みの控えに、小説家になろうの小説番号を足した）。その前：2026-12-26（貼り込みの控えに、話の編集画面へ入れたときの話の番号を足した。渡した分の控えの残し方を書き足した）。その前：2026-12-23（「まとめ」と英語の要約に、前から保存している貼り込みの控え・診断の記録・公募の一覧などを書き足した。「動くページ」にアルファポリスのマイページと話の編集画面を書き足し、「保存しないもの」の話の題の書き方を、貼り込みの控えに合わせて直した。拡張の動きは変えていない）。その前：2026-12-21（Discord のサーバー名の変更に合わせた。中身は変えていない）。その前：2026-12-17（note の記事のバックアップ：note で押したときだけ、ご自分の記事・マガジンの並びと記事の本文を読んでクリップボードへ置く。登録した note のアカウント名を残す）。その前：2026-11-30（1.1.4：「覚えた作品」の呼び方を「登録した作品」にそろえた。中身は変えていない。1.1.1：押したときの診断の記録の、アドレスの中のユーザー名やタグの名前を「〈語〉」に伏せて残す。1.1.0：押したときの診断の記録に、押した結果と止めた理由を足した。障害報告用の記録の書き出し。2026-11-26：お問い合わせに Discord を足した。0.21.0：押したときの診断の記録。0.20.1：登録した作品から外すと、渡す分からも消す）

## まとめ

- この拡張は**通信を一切しません**。扱う情報を、開発者を含めどこへも送りません。ただ1つ、ご自分でお知らせか小窓の［Xで告知］を押したときは、作品名・話の題・作品のページの URL の入った X の投稿画面をブラウザで開くので、その文が X へ渡ります（1.5.0 の次のバージョンから。押さなければ開きません）
- 保存するのは、次のものだけです（くわしくは「1. 扱う情報」）。ご自分の作品の読者の反応の**数**（ランキングの順位を含む）と、その集計に要る最小限の情報／貼り込みの控え（話の題と字数など。**本文は入りません**。7日まで）／押したときの診断の記録（10件まで）／「自動取得」と答えたときの公募の一覧（誰でも見られる募集の情報）／note の記事のバックアップのために登録した note のアカウント名（5つまで）／この拡張の設定と、お尋ねへの答え。保存場所は、お使いのパソコンの Chrome の中の、この拡張専用の保存場所（`chrome.storage.local`）だけです
- 第三者に渡すこと・売ること・広告に使うことはありません
- アイコンを押す代わりのキー（はじめは Alt+P。1.4.0）を押したときも、アイコンを押したときと同じことが起きます。この文書の「アイコンを押したとき」は、キーで押したときも含みます
- ページを読むのは、アイコンや右クリックの項目を押したときと、**承認したページの種類だけ、開いたときに読みます（承認は設定で取り消せます）**（0.14.0）。取得できる画面を初めて開いたときに「開いたときに自動で取得しますか？」とお尋ねし、「自動取得」と答えた種類の画面だけを、開いたときに1回読みます。答えは説明のページの「開いたときの自動取得」で変えられます

## 1. 扱う情報

### 保存するもの（`chrome.storage.local` だけ）

保存は次の鍵に分かれています。

**`readerHistory`（集計のための記録）**

- 登録した作品ごとの、サイトの種類（カクヨム・アルファポリス・なろうファンDB）と作品ID（カクヨムの作品IDの数字、アルファポリスの作品IDの数字〔0.17.0〕、なろうの Nコード）
- 登録した作品の**作品名**（0.13.1）：数を読んだ画面に出ていた作品の題を、作品ごとにいちばん新しい1つだけ。集計の見出しを作品IDではなく作品名で出すために使います。読めなかった作品には残りません
- 登録した作品の**タグと連載の状態**（連載中か完結か。0.16.0）：数を読んだ画面（カクヨムの作品管理、なろうファンDB の作品ページ）に出ていたものを、作品ごとにいちばん新しい1つだけ。集計の見出しの下に出すために使います。0.17.0 からは、アルファポリスの作品の設定の画面のタグの欄と連載の状態の欄の値も読みます（読むだけで、欄は書き換えません）
- 0.17.0 から、**アルファポリスのマイページ**（作品管理の一覧・作品の管理画面・作品の設定の画面。どれもご自分しか開けない画面）で、作品ごとのポイント・お気に入り数・ハート・累計と24時間の順位と、話ごとのいいね・しおり・エール・誤字報告を読みます
- その作品の読者の反応の数：PV、ブックマーク（フォロワー）、星・評価ポイント、レビュー数、応援の数、応援コメントの数、評価者数、週間読者数
  - 作品全体の数を、読んだ日ごと（最大180日）に
  - サイトが出している日ごと・月ごとの数（日ごとは最大180日、月ごとは最大24か月）
  - 話ごとの数（話数と、いちばん新しい数だけ）と、各話の最終更新日時
- 数を読んだ日時
- 上限：20作品・180日・合計150万字。越えたら古いものから消えます

**`helperState`（登録した作品と、統合小説執筆環境へ渡す分）**

- 登録した作品：サイトの種類・作品ID・登録した日時・登録した理由（作品管理の画面を開けた／ご自分で「登録する」を選んだ）
- 「ご自分の作品ですか？」とお尋ねしている途中の作品：サイトの種類・作品ID・尋ねた日時
- 統合小説執筆環境へ渡す分（「統合小説執筆環境へ渡す」を入れているときだけ）：上と同じ種類の読者の反応の数と作品名（読めたときだけ。0.13.3）・タグと連載の状態（読めたときだけ。0.16.0）に、画面の種類・ページ番号・溜めた日時を添えたもの。上限は50画面・200万字
- 統合小説執筆環境へ渡す**ランキングの順位**（0.19.0。「統合小説執筆環境へ渡す」を入れているときだけ）：登録した作品がランキングの画面に載っていたときの、サイトの種類・作品ID・作品名（読めたときだけ）・一覧の区分（例「週間異世界ファンタジーの長編ランキング」と、その区分を表す短い名前）・期間・ジャンル・順位・日付・読んだ日時。上限は300件
- 渡した分の控え：次に渡すまで（10分以内に続けて渡したときは、前の分も一緒に渡し直して残します。1.3.2）。7日を過ぎたものは使わず、次に保存を書き換えるときに消します
- アルファポリスの作品の設定の画面で読んだ**タグと連載の状態**：作品ごとに最新の1つ、50作品まで（「統合小説執筆環境へ渡す」の入・切にかかわらず）

**`helperSettings`（設定）**

- 「統合小説執筆環境へ渡す」の入・切と、それをどう決めたか（入れたとき・更新したとき・ご自分で切り替えたとき など）

**`autoReadConsent`（開いたときの自動取得の答え。0.14.0）**

- 画面の種類（「カクヨムの作品管理」「ノベルポータルの公募の一覧」「カクヨムのランキング」〔0.19.0〕など）ごとに、自動で取得するか・押して取得するか・お尋ねしてまだ答えていないか、と、それを決めた日時。作品やページのURLは入りません

**`rankingMemory`（ランキングのお祝いの記憶。0.19.0）**

- 登録した作品をお祝いした印（サイトの種類・作品ID・一覧の区分・日付・順位をつないだもの）と、一覧の区分ごとに前に見た順位と日時。同じ順位で二度お祝いしないためと、お祝いの演出の大きさ（前より上がったか）を決めるためだけに使います。上限はそれぞれ300件で、古いものから消えます

**`lastPastes`・`pendingPaste`（貼り込みの控え。0.20.0）**

- 話の作成画面・話の編集画面へ原稿を入れたときの、サイトの種類・作品ID（小説家になろうは、アドレスにある小説番号。1.5.0）・話の題（200字まで）・話の編集画面へ入れたときは話の番号（1.3.2）・本文の**字数**・統合小説執筆環境が付けた札（英数字の乱数）・入れた日時。**作品ごとに最後の1件だけ**で、**本文は保存しません**。投稿したあとに話の番号を渡すとき、どの原稿の話かを統合小説執筆環境が見分けるために札を添えるのと、同じ原稿を2度入れないために使います。**7日を過ぎたものは使わず、次に原稿を入れたときに消します**
- 入れる前の確認を待つあいだだけ、どのタブで入れようとしているかを見分けるために、Chrome のタブの番号を添えて置きます（タブの番号は、Chrome がその場で振る数で、ページのアドレスや中身ではありません。結果が届けば消します。タブを閉じたなどで結果が届かなかったときは、次に原稿を入れるまで残ることがあります）

**`pressLog`（押したときの診断の記録。0.21.0）**

- ツールバーのアイコンか、ページの右クリックの項目（「章立て取得」は除く）を**押したときだけ**、押した画面のアドレスの**形**と、押して何をしたか（原稿を入れる・話の番号を渡す・読者の反応を読む など）と、押した日時。1.1.0 から、押した結果（完了・中止・結果待ち）と、止めたときの理由（「別の作品の原稿」「欄が見つからない」など、この拡張が決めた理由の種類だけ）も残します。**お知らせの文・クリップボードの中身・作品の番号は残しません**。原稿を入れるときだけ、ページ側の結果を同じ1件へ戻すために、作品や画面と関わらない8字の乱数を、結果が届くまで添えます。**新しいものから10件だけ**で、古いものから消えます。**ページを開いただけでは残しません**。ページの中のクリック・キー入力・スクロールは記録しません。Chrome ウェブストアの申告では、この記録を「ユーザーのアクティビティ」として届け出ます
- アドレスの形は、数字を「#」に、なろうの Nコードを「N#」に、ユーザー名やタグの名前のような、この拡張が決めた画面の語でない部分を「〈語〉」に置き換え（1.1.1。前の版で残った分も読み直すときに置き換えます）、「?」と「#」から後ろを捨てたものです（例 `kakuyomu.jp/my/works/#/episodes/#`）。サイトの名前を残すのは、この拡張が入るサイトと、話の番号を読む小説家になろうのときだけで、ほかのサイトでは「ほかのサイト」とだけ残します。**題・本文・欄の字は残しません**
- 画面の形が変わってうまく動かなくなったときに、どの画面で何が起きたかを確かめるためだけに使い、説明のページの「診断」に出します。統合小説執筆環境へ渡す分にも、集計の記録にも入れず、どこへも送りません。説明のページの［診断の記録削除］で消せます

**`noteAccounts`（note の登録したアカウント）**

- note の記事のバックアップで、ご自分の記事の一覧（`https://note.com/notes`。ご本人しか開けない画面）でアイコンを押して読めたときの、**note のアカウント名**（アドレスの中の英数字の名前。例 `example_user`）と、登録した日時。**5つまで**で、超えると古い方から外れます
- マガジンの一覧・マガジン・記事の画面で押したとき、その画面がご自分のアカウントのものかを照らすためだけに使います。統合小説執筆環境へ渡す分にも、障害報告用の記録にも入れず、どこへも送りません
- 説明のページには消すボタンがありません。消すときは、この拡張を削除してください（下の「5. 消し方」）

**障害報告用の記録（1.1.0。保存はしません）**

- 説明のページの［障害報告用の記録書き出し］を**押したときだけ**、不具合の報告に添える記録を作って画面に出します。［ファイル保存］を押したときだけ、ブラウザの「ダウンロード」のフォルダーに `.md` のファイルとして保存されます（拡張の中には残しません）
- 入れるのは、この拡張の版・入れ方（ストアか手で読み込んだか）・ブラウザと OS の種類・「統合小説執筆環境へ渡す」の入り切り・登録した作品の**数**（サイトごと）・溜まりの件数・開いたときの自動取得の答え・上の `pressLog` の記録です。アドレスの形の中の、決まった語でない部分（ユーザー名・タグの名前など）は「〈語〉」に伏せます
- 入れないのは、欄に入れた本文・題・章、クリップボードの中身、作品の番号、作品名、読者の反応の数、アドレスそのもの、会員の情報、拡張の ID です
- この拡張はファイルをどこへも送りません。Discord へ添えるかどうかは、中身を見てからご自身で決められます

**`contestShelf`（開いたときに取得した公募の一覧。0.14.0）**

- 公募の一覧のページを「自動取得」と答えたときだけ。そのページに並んでいた公募（名前・締切・賞典・字数・主催・募集作品・応募資格などの、誰でも見られる募集の情報と公式サイトへのリンク）と、読んだページのアドレス・日時。**ページごとに最新の1つだけ**（最大10ページ）。押したときに画面を読めなかったときに、統合小説執筆環境へ渡すために使います

### 保存しないもの

- **本文・あらすじ・コメントの文章は保存しません**。保存する題は、上の「作品名」と、貼り込みの控え（`lastPastes`・`pendingPaste`）の話の題だけです。管理画面・Narou.fun で読者の反応として読むのは、画面に出ている「ラベルと数の組」と、タグ・連載の状態の短い字（0.16.0）だけです（章立てや読者の反応を渡すときに読むカクヨムの話の題・話の番号・大見出しは、下の「その場で使って、保存しないもの」のとおり、クリップボードへ置くだけです）
- **公募の一覧は、「自動取得」と答えたときの上の `contestShelf` のほかは保存しません。** 押したときに読んだ公募の文は、クリップボードへ置くだけで、この拡張の中には残しません
- **章立ては保存しません。** カクヨムの作品管理の画面で読んだ話の題と大見出しは、クリップボードへ置くだけで、この拡張の中には残しません（0.13.0）
- **note の記事のバックアップで読んだものは保存しません。** 記事・マガジンの並び、記事の題・本文・画像のアドレスは、クリップボードへ置くだけです（残すのは上の `noteAccounts` のアカウント名と日時だけ）
- **ページのURLは保存しません。** 画面の種類とページ番号だけを取り出して使います（例外は、上の `contestShelf` に置く公募の一覧のページ（誰でも見られる3ページ）のアドレスと、上の `pressLog` に置く、数字を伏せたアドレスの形だけです）
- **ほかの方の作品の数は保存しません。** どなたの作品でも開ける画面（Narou.fun・カクヨムのアクセス数）では、「登録する」を選んだ作品だけを記録します
- **ランキングの画面（0.19.0）では、ほかの方の作品の順位も作品名も読みません。** 並んでいる作品へのリンクの行き先（作品ID）だけを見て登録した作品と照合し、一致した作品の順位と作品名だけを読みます。照合に使った作品IDは保存しません
- お名前・メールアドレス・パスワード・Cookie・ログインの情報には触れません（note のアカウント名は、上の `noteAccounts` のとおり、記事のアドレスに出ている名前だけを残します）。ログイン画面（パスワード欄のあるページ）では、原稿の貼り込みと、読者の反応・順位の読み取りは動きません（公募・章立て・note の読み取りは、決まった画面でだけ動きます）
- 閲覧履歴は集めません。この拡張が入るのは、下の「動くページ」に挙げた画面だけです

### その場で使って、保存しないもの

- **クリップボード**
  - 話の作成画面・話の編集画面・note の記事の編集画面でアイコンを押したとき、統合小説執筆環境がコピーした原稿（題と本文。小説家になろうでは前書き・後書きも〔1.5.0〕）を読み、その画面の欄へ入れます。読んだ原稿は保存しません。前に入れた原稿でもう一度押したときは、入れ直すかを決めるために画面の本文と比べます（比べるだけで、外へは出さず、保存もしません。1.5.0）
  - 公開日時の画面（カクヨム・アルファポリス・小説家になろう。1.5.0）でアイコンを押したとき、コピーした原稿に付いている公開日時（小説家になろうでは割り込みの番号も）を読み、その画面の欄へ入れます。話を取り違えず、入っている日時を黙って消さないために、画面の題・日時の欄の値・「作品詳細」のリンクの小説番号を見て比べますが、保存も受け渡しもしません
  - 「統合小説執筆環境へ渡す」を入れているときに読者の反応をまとめて渡すと、保存していた数と作品名（読めたときだけ。0.13.3）・タグと連載の状態（読めたときだけ。0.16.0）・その作品を登録した理由（本人しか開けない画面で登録したか、作者が認めたか。0.16.0）をクリップボードへ置きます
  - 公募の一覧のページでアイコンを押したとき（0.12.0）、並んでいる公募（名前・締切・賞典・字数・主催・募集作品・応募資格などの、誰でも見られる募集の情報と、公式サイトへのリンク）を読んで、クリップボードへ置きます。開いただけでは読みません（0.14.0 からは、「自動取得」と答えたときだけ、開いたときにも読みます。上の `contestShelf`）
  - カクヨムの作品管理の画面で右クリックの項目「章立て取得」を選んだとき（0.13.0）と、「統合小説執筆環境へ渡す」を入れていてアイコンを押し、読者の反応を渡すとき（1.5.0 の次のバージョンから）、その画面に並んでいる**話の題と大見出しの字**と、話の番号（編集画面へのリンクの数字）、作品ID（画面のURLの数字）、その画面のアドレスを読んで、クリップボードへ置きます。ご自分の作品の管理画面（ログインした本人しか開けない画面）だけです。開いただけでは読みません
  - 投稿したあと、カクヨム・アルファポリスの話の編集画面、なろうの作品・話の管理画面でアイコンを押したとき（0.20.0）、**アドレス欄の URL にある作品ID・話の番号と、その画面の題の欄の字（200字まで）**（なろうは小説番号と部分の番号だけ）を読み、上の札（あれば）と一緒にクリップボードへ置きます。本文は渡しません（前に入れた原稿がコピーしてあるときだけ、入れ直すかを決めるために画面の本文と比べます。1.5.0）。読んだ題は保存しません。番号を渡すとき、なろうの画面にはこの拡張は入らず、押したときに Chrome が渡すアドレスを見るだけです（前に入れた原稿がコピーしてあるときは、比べるために入ります。1.5.0）
  - カクヨムで、原稿を入れた話の編集画面でアイコンを押したが、クリップボードに原稿が無かったとき（1.5.0 の次のバージョンから）、その画面の題の欄の字を読み、入れた話の画面かを見分けて、［Xで告知］の文に使います。クリップボードへは置かず、保存もしません
  - **note の記事のバックアップ**：note のご自分の記事の一覧・マガジンの一覧・マガジン・記事の公開画面で、ツールバーのアイコンを押したときだけ、開いているその1画面を1回読み、クリップボードへ置きます。読むのは、一覧では公開中の記事の題・番号・日時、マガジンの一覧ではマガジンの名前・番号・件数、マガジンでは入っている記事の題・番号・アカウント名、記事の公開画面では**題・本文**・公開日時と、本文の画像と見出し画像の**アドレス**（画像そのものは取りに行きません）です。読むのは、ご自分の記事の一覧で押して登録したアカウントの画面だけです。マガジンにほかの方の記事が入っていれば、その記事の題・番号・アカウント名だけを並びとして読みます（本文は読みません）。開いただけでは読まず、この拡張がページを開いて回ることも、ページを送ることもしません
- **いま開いているタブのURL**：アイコンや右クリックの項目を押したとき、その画面でできることを決めるために見ます。この拡張が動くページ（下の「2. 動くページ」）では、アイコンの印や右クリックの項目を合わせるため、開いたときとタブを切り替えたときにも見ます。それ以外のサイトのタブのURLは、押したときのほかは読みません。保存しません（残すのは、上の `pressLog` の伏せた形と `contestShelf` だけです。公募の一覧と章立てをクリップボードへ置くときは、どのページから読んだかを添えます。話の番号を置くときは、URL の数字だけを添えます）

## 2. 動くページ

この拡張がページの中で動くのは、次の画面だけです。

- カクヨム：`https://kakuyomu.jp/my/works/*`（作品管理・話の作成画面・話の編集画面〔0.20.0〕。0.13.0 から、作品管理の画面の章立ての読み取りも）、`https://kakuyomu.jp/works/*/accesses`（アクセス数）
- アルファポリス：`https://www.alphapolis.co.jp/mypage/novel/save_episode/*`（新しい話の投稿画面と話の編集画面〔0.20.0〕での貼り込みと、話の番号の受け渡しのため。読者の反応は読みません）
- アルファポリスのマイページ（0.17.0。ご本人しか開けない画面）：`https://www.alphapolis.co.jp/mypage/content`（作品管理の一覧）、`https://www.alphapolis.co.jp/mypage/content/detail/*`（作品の管理画面）、`https://www.alphapolis.co.jp/mypage/novel/save/*`（作品の設定の画面）。読者の反応の数・タグ・連載の状態を読むためで、欄は書き換えません
- Narou.fun（なろうファンDB）：`https://db.narou.fun/novels/*`（作品のページ）
- アルファポリスの「予約公開の設定」（1.5.0）：`https://www.alphapolis.co.jp/mypage/content/schedule/…`。**開いただけでは動かず、ツールバーのアイコンを押したときだけ、押したタブにだけ入ります**（公開日時を入れるため）
- 小説家になろうの投稿の画面（1.5.0）：`https://syosetu.com/draftepisode/…`（新しい話・下書き・公開日時を入れる画面）と `https://syosetu.com/usernoveldatamanage/updateinput/…`（公開済みの話の編集画面）。**開いただけでは動かず、ツールバーのアイコンを押したときだけ、押したタブにだけ入ります**（原稿と公開日時を入れるため。読者の反応は読みません）。読者のページ（ncode.syosetu.com）などほかの画面には入りません
- note（1.2.0）：`https://editor.note.com/` の記事の編集画面。**開いただけでは動かず、ツールバーのアイコンを押したときだけ、押したタブにだけ入ります**（貼り込みのため。読者の反応は読みません）
- note の記事のバックアップ：`https://note.com/notes`（ご自分の記事の一覧）、`https://note.com/アカウント名/magazines`（マガジンの一覧）、`https://note.com/アカウント名/m/…`（マガジン）、`https://note.com/アカウント名/n/…`（記事の公開画面）。**開いただけでは動かず、ツールバーのアイコンを押したときだけ、押したタブにだけ入ります**。マガジンの一覧・マガジン・記事は、登録したアカウントの画面のときだけ入ります
- ランキングの画面（0.19.0。ご自分の作品が載っているかを見てお祝いするため。誰でも見られるページです）：
  カクヨムの `https://kakuyomu.jp/rankings/*`、アルファポリスの `https://www.alphapolis.co.jp/novel/ranking/*`。
  小説家になろう（syosetu.com）と Narou.fun のランキングでは動きません
- 公募の一覧（0.12.0。応募先を選ぶため。誰でも見られるページです）：
  ノベルポータルの `https://creative-story.net/bungakusyou/`（文学賞・公募一覧）と `https://creative-story.net/202111contest/`（投稿サイトのコンテスト一覧）、
  ツクリテミライの `https://tsukuritemirai.com/kobo/novel/`（小説の公募一覧。ページ送りの `?page=2` なども）

## 3. 外へ送らないこと

- この拡張には、インターネットへ何かを送るプログラムがありません（`fetch`・`XMLHttpRequest`・`WebSocket` などを使っていません。公開しているソースのテスト `test/redLine.test.js` が毎回確かめています）
- 外のプログラムや字体を読み込みません
- note へ貼り込むとき（1.2.0）、原稿の画像は、**note のページが自分で note のサーバーへ送ります**（作者が貼り込みを押したときだけ。この拡張は送る処理を持たず、note の画面へ画像を貼るだけです）。note は、書いた中身を保存のボタンを押さなくても自動で下書きに保存します
- 見出し画像（扉絵。1.3.0）は、この拡張が note の見出し画像の所へ画像を落として切り抜きの画面まで出し、**作者が［保存］を押したときに、note のページが note のサーバーへ送ります**。この拡張は note のボタンを押しません
- note の記事のバックアップで読んだもの（記事・マガジンの並び、記事の本文、画像のアドレス）は、クリップボードへ置くだけで、どこへも送りません。画像のアドレスを読んでも、画像を取りに行くことはしません
- Google アカウントを通じた同期の保存（`chrome.storage.sync`）は使いません
- 統合小説執筆環境（VS Code）を呼ぶときは、お手元の VS Code を `vscode://` のリンクで前に出すだけです。リンクにデータは載せません
- カクヨムの話の編集画面で押したあとのお知らせか小窓の［Xで告知］を押したときだけ（1.5.0 の次のバージョンから）、X（旧 Twitter）の公式の投稿画面（`https://x.com/intent/tweet`）を新しいタブで開きます。アドレスに載せるのは、作品名（集計の記録にあるとき）・話の題・作品のページの URL を並べた文だけです。この文は、押す前でもお知らせの中に Chrome が持ちますが、この拡張の保存には残しません。X の画面の中には入らず、投稿ボタンも押しません。開いたあとの扱いは X の決まりによります
- 説明のページには、外へのリンクが4本あります（統合小説執筆環境の Visual Studio Marketplace と Open VSX のページ、Discord のサーバー「小説と創作ツールの部屋」の招待、1.1.0 から同じサーバーの #不具合報告 のチャンネル）。どれも押したときだけ新しいタブで開くふつうのリンクで、データは載せません。#不具合報告 のリンクを押したときは、その前に、書き出した記録のファイルの名前だけをクリップボードへ写します

## 4. 第三者への提供

扱う情報を第三者へ渡すこと・売ること・広告や信用の評価に使うことはありません。開発者にも届きません。

## 5. 消し方

- **集計の記録**：説明のページの「集計の記録削除」で全部消えます
- **作品ごと**：説明のページの「ご自分の作品として登録した作品」から行を消して保存すると、その作品は以後記録せず、その作品の記録も、統合小説執筆環境へ渡す分（溜まり・渡した分の控え・溜まった順位）のその作品の分も消えます（0.20.1）。**アルファポリスの作品は、いまは1つずつ外せません**（説明のページに欄があるのは、カクヨムとなろうの作品だけです）
- **統合小説執筆環境へ渡す分**：説明のページの「受け渡し待ちの削除」で消えます（溜まったランキングの順位も一緒に消えます。渡した分の控えと、お祝いの記憶は残ります）
- **開いたときの自動取得**：説明のページの「開いたときの自動取得」で、種類ごとに「押したときだけ取得」に戻せます（以後、開いただけでは読みません。前に取得した公募の一覧は残ります）
- **note の登録したアカウント**（`noteAccounts`）：説明のページには消すボタンがありません。登録は5つまでで、6つ目を登録すると古い方から外れます。すぐに消すときは、下の「すべて」のとおり拡張を削除してください
- **押したときの診断の記録**：説明のページの［診断の記録削除］で消えます
- **そのほか**：渡した分の控え・公募の一覧・貼り込みの控え・お祝いの記憶・アルファポリスのタグと連載の状態には、消すボタンがありません。すぐに消すときは、下の「すべて」のとおり拡張を削除してください
- **すべて**：`chrome://extensions` でこの拡張を削除すると、Chrome が保存していたものをすべて消します

説明のページは、ツールバーのアイコンを右クリックして「集計表示」を選ぶと開きます。

## 6. クリップボードについての注意

Windows の「クリップボードの履歴」「デバイス間の同期」を有効にしていると、コピーしたもの（原稿や読者の反応の数、note の記事のバックアップで写した本文）が
Microsoft のクラウドを経由することがあります。これはこの拡張ではなく Windows の機能です。

## 7. 変更

この文書を変えるときは、このページを更新し、上の「最終更新」の日付を改めます。

## 8. お問い合わせ

使い方の質問・不具合・要望は、Discord のサーバー「小説と創作ツールの部屋」（https://discord.gg/6pcuUaCMax）で受け付けています。GitHub をお使いなら、不具合は Issues へも送れます。
https://github.com/nonahisa/novel-ai-helper/issues

---

## Summary in English

- This extension makes **no network requests** and sends no data to the developer or anyone else.
- It stores only **numeric reader statistics** (page views, bookmarks, ratings, etc.) of works the user has marked as their own, the titles, tags and serialization status of those works, their ranking positions, and the minimum information needed to show a simple summary; a small record of the last manuscript pasted per work (episode title, character count, time, etc. — **never the text**; not used after 7 days, and removed the next time a manuscript is pasted); a diagnostic log of the last 10 clicks; public contest lists, only when the user approved automatic reading for those pages; up to 5 note account names registered for the note article backup; and the extension's settings and the user's answers to its prompts (see below). Everything is kept in `chrome.storage.local` on the user's device.
- It reads a page when the user clicks the extension, and — only for the page types the user approved when first asked ("read automatically when opened"; the approval can be revoked on the options page) — once when such a page is opened.
- It does not store manuscript text, page URLs (except the address of the public contest-listing page kept with an approved contest list), names (other than the note account names described below), email addresses, passwords, cookies, or browsing history. Pasting and reading of statistics and rankings do not run on login pages (pages with a password field); the other readers run only on the fixed pages listed in section 2.
- The clipboard is used only when the user clicks the extension: to read a manuscript copied by the companion VS Code extension and put it into the posting form, (optionally) to hand the stored statistics to that VS Code extension, to hand the list of writing contests shown on three public contest-listing pages to that VS Code extension, to hand the ranking positions of the user's own works, to hand the chapter outline (episode titles, episode IDs and chapter headings) shown on the user's own Kakuyomu work-management page, and, after posting, to hand the work/episode IDs in the address and the episode title shown on the episode edit page (on Shosetsuka ni Naro, only the IDs in the address) to that VS Code extension. Clipboard contents and chapter outlines are not stored. Contest lists are stored (latest one per page, public information only) only when the user approved automatic reading for contest-listing pages.
- On the public ranking pages of Kakuyomu and AlphaPolis (0.19.0), it only matches the work IDs in the links against the works the user marked as their own, and reads the rank and title of those works only. Other authors' ranks and titles are not read or stored. It does not run on Shosetsuka ni Naro (syosetu.com) or Narou.fun ranking pages.
- When the user clicks the toolbar icon (or its keyboard shortcut, Alt+P by default since 1.4.0, or a page context-menu item other than the chapter outline), it keeps the last 10 clicks in a diagnostic log: the shape of the page address (digits replaced with "#", user names and tag names masked), what it did, and since 1.1.0 the result and a fixed reason code when it stopped. No page text, notification text, or clipboard content is kept, and clicks, keystrokes or scrolling inside pages are not recorded. This log is declared as "User activity" in the Chrome Web Store listing.
- Since 1.1.0, the options page can build an issue-report file for the community Discord only when the user presses the button, and saves it to the browser's Downloads folder only when the user presses "save". It contains the extension version, browser/OS type, settings, counts of remembered works (no work IDs or titles), and the diagnostic log with user names and tag names in addresses masked. The extension never sends the file anywhere.
- Since 1.2.0, it can put a manuscript into the note (editor.note.com) article editor. It runs on note only when the user clicks the toolbar icon, and only in that tab (activeTab + scripting; no host permissions). Images in the manuscript are pasted into the note editor, and **note's own page uploads them to note's servers**; the extension itself sends nothing. note saves the editor contents as a draft automatically.
- Since 1.3.0, if a header image (cover) is provided, the extension drops it onto note's header-image area and stops at note's crop dialog. The user positions it and clicks Save; **note's own page then uploads it to note's servers**. The extension never clicks note's buttons.
- Since 1.5.0, it can also put a manuscript (title, text, foreword, afterword) into the episode forms of Shosetsuka ni Naro (syosetu.com), and put a publication date copied with the manuscript into the scheduling fields of Kakuyomu, AlphaPolis and Shosetsuka ni Naro (and an insertion number on the latter). On Shosetsuka ni Naro and AlphaPolis's scheduling page it runs only when the user clicks the toolbar icon, and only in that tab. It compares the title, the current date fields and the work number on the page to avoid touching the wrong episode; these are neither stored nor sent. It never selects options, saves, schedules or publishes — the user does.
- note article backup: on note.com, only when the user clicks the toolbar icon on a page they opened themselves (their own article list `note.com/notes`, a magazine list, a magazine, or a public article page), the extension reads that one page once and puts the result on the clipboard: the list of published articles (title, ID, date), magazines (title, ID, count), the articles in a magazine (title, ID, account name — for other authors' articles in the magazine, only these, never their text), or the article's title, **body text**, publication date, and the **addresses** of its images and header image. Images themselves are never fetched. The extension does not open pages, scroll, or crawl. What is read is not stored (only the account names below are kept) and is never sent anywhere.
- For this backup it stores, in `chrome.storage.local`, up to **5 note account names** (the name shown in the article addresses, e.g. `example_user`) with the time each was registered. An account is registered only when the user clicks the icon on their own article list (`note.com/notes`, visible only to the signed-in owner); magazine and article pages are read only for registered accounts. The names are not included in data handed to the VS Code extension or in issue reports, and are never sent. The options page has no button to delete them; removing the extension deletes them.
- Data is never sold or transferred to third parties.
- Users can delete the statistics, the queued data and the diagnostic log from the extension's options page. Some of the data has no delete button there (see section 5); removing the extension deletes everything.
- Contact: https://github.com/nonahisa/novel-ai-helper/issues , or the community Discord server: https://discord.gg/6pcuUaCMax
