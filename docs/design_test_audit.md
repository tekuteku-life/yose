# 外部・内部設計と既存テストの網羅性監査

## 読込・集計の共有と表示の共通化（I-4.12）

[見送り候補の実施設計](design/deferred_refactoring.md)を正本とする。

挙動を保つ統合（設定読込の共有、描画内の集計の共有、表示部品）は、既存の4層試験を回帰に使う。起動時の表示設定の読取を止める実UI試験（`coordinator_origin67`）は、共有した1回の読取（`initDisplayState`）を止めるよう改めた。

追加した試験は次のとおりである。
- `historical_summary`（単体）: 費目別金額と収支総額の読み方、月次・年次・予算で同じ値になること、食い違う旧形式（`total: 0`・`confirmed`だけ）、推移が検査外の旧項目を読まないこと。
- `format`（単体）: 日本の桁区切りの固定、`null`・`undefined`の「未算出」、符号、ドーナツの吹き出し。
- `summary_reuse`（単体）: 収入の年次推移の選択年内訳が月次で作った場合と一致すること、受け取った集計を予定を含む場合に使い（別の集計を渡すとその結果になる）、予定を隠す場合は使わないこと、投資評価の参照関数、資産推移の値。
- `render_work_sharing`（実UI）: 入力欄・入力方法の切替・メモの自動分類・編集画面・種別変更・起動時の表示設定がそれぞれ設定を1回だけ読むこと、起動時の読取失敗時の読み直し、絞り込み1回で明細一覧を1回だけ描画し選択値と存在しない値を扱うこと、読取中に新しい描画に追い越されても選択値が反映され、読取中のロック・解除と依頼した描画の失敗では後の一覧に持ち越さないこと。起動時の共有読取の失敗後、読み直し中に認証が切れた場合にテーマ・開閉状態を変えないこと。

## モジュール分割と重複統合（I-4.11）

[モジュール分割設計](design/module_refactoring.md)を正本とする。

挙動を保つ分割であるため、既存の4層試験をそのまま回帰として用いる。対象は、分割したコントローラーの差し替え・監視・認証寿命の試験と、DB層の原子性・CAS・暗号化の試験である。

削除した未使用経路を入口にしていた試験は、本番経路へ移した。
- 遡及更新は、ローカル保存と再月締め承認付きの`push_diff`へ移した。
- 受信は`downloadTransactions`へ移した。
- 外部資産の形式検証は、完全インポート（`replace_import`）経路で検査する。
- 公開鍵の位数検査は、本番の`decodePrimeOrderPoint`で検査する。

`gas.test.js`は、削除した2actionが「未知のaction」として、認証台帳と業務データを変えずに拒否されることを検査する。分割後の集計・設定・マスタ画面は、既存の実UI試験（差し替え・監視・認証寿命）で同じ挙動を検査する。

分割後のファイル別カバレッジのため、次の試験を追加した。
- `income_trends`: 旧形式の締め月で確定収入が複数ある月と、収入0の月の内訳。
- `coverage67_db`: 削除した自動精算を作り直さないこと。
- `installment_group`（単体）: 前払グループ再計算の契約。
- `settings_render_edges`・`summary_render_edges`（実UI）: 描画途中の失効・新しい描画による早期終了と、初回描画前のタグ検索。

## 同期の往復・転送量・保存読取の削減（R/E/I-4.10）

[同期性能設計](design/sync_performance.md)を正本とする。`test/integration/sync_request_efficiency.test.js`は実GASの署名付き`doPost`で通信順序をassertする。対象は、変更なしの受信1回、他端末変更の受信、明細送信後の再受信、設定変更後の再受信、同期途中の設定追加の先行送信、単独送信（保存後・初回端末・設定変更後）での`fetch_master`の維持である。他端末が追加した費目を参照する`push_diff`競合・`close_month`の締め明細と集計（未同期0件の月締めを含む）も、端末で確定できることをassertする。設定競合の選択後と再月締めの承認後に設定を取得し直すこと、変わらない設定・基点の暗号文を書き換えないこともassertする。あわせて、64桁ダイジェストの完全性印と、旧形式基点の完全インポート拒否もassertする。`test/unit/gas_storage_cache.test.js`は、push_diffで各業務シートを1回だけ読むこと、要求間・要求外でキャッシュしないこと、読取失敗を値として保持しないこと、空白なし保存と旧整形JSONの読取、Utilities有無でのダイジェスト一致を検査する。journal読み戻し不一致の検出（`coverage67_gas_storage`）と、検証中の鍵世代変更の拒否（`coverage67_sync`の無送信・送信前の2経路）は既存試験で維持する。Worker経路は結合/UIの`background_sync`で新しい順序を検査する。実GASのサービス時間・回線・実機の処理時間は未検証である。

## バックグラウンド同期（R-4.1、R-4.3、E-4.1）

[同期設計](design/background_sync.md)を正本とする。`test/integration/background_sync.test.js`は署名付き多段通信、暗号化結果、編集/ロック時の全ストア保持、部分成功、送信後の無条件再試行拒否、確認前の件数保持をassertする。`test/unit/background_sync_client.test.js`は登録・活性化・MessageChannel・取消・応答不明の境界を検査する。`test/ui/background_sync.test.js`は実HTTP/実Service Workerで画面凍結中の送信と再受信、復帰後の同期済み/暗号化保存をassertする。インストール状態判定だけは模擬であり、Android実機と本番GASの通信は未検証である。

## 全対象の品質ゲート是正（review67）

[受入是正設計](design/coverage_acceptance.md)を正本とし、既存設計IDごとの許容入力・異常・操作・並行性と、元原本の未実行分岐を対応付ける。review66の54対象中36未達（Line97.56%/Branch85.32%）を改善する。開始時点の不足branch hitは1283である。missing locationを元branchMapへ復元し、到達不能と未検査を混同しない。最終受入は原本を固定した4層の単一統合計測で判定する。[review67](reviews/review67.md)に工程と独立レビューを記録する。

## R/E/I-3.65〜3.71 追加改善の先行監査

[明細操作改善設計](design/transaction_workflow_improvements.md)を正本とする。review66で工程を追跡する。既存sync/master_sync/storage_atomicity/transaction_workflows/data_insights/recurring_categories/generated_integrity等のassertを再評価し、次の不足を先行検査する。

| 契約 | 具体的assertと層 |
| --- | --- |
| 3.65 同期結果 | Unitの業務分類/安全整形、Integrationの設定のみ送受信/無変更/並行編集/取消/応答喪失、UIの変更項目/保留表示である |
| 3.66 一括削除 | Unit/Integrationの原本CAS/関連/墓標/締め承認/全raw不変、UIの選択・取消・連打・失敗/成功である |
| 3.67 行内確定 | Unit/Integrationの予定・明示0/未入力・他金融内容不変・関連/競合、UIの行編集との分離・busy・一覧反映である |
| 3.68 busy/draft | 実UIの最初の読取/commit保留、フォーム全無効/spinner、取消/失敗復帰、lock/reunlock後の旧catch/finally不干渉である |
| 3.69 性能 | 実AES/IDBの13,000件前後計測、UnitのLRU/clone/同時復号/改ざん/鍵世代、Integration/UIの差分put/delete・無変更書込0・古いACK/同期保留中のローカル反映である |
| 3.70 予定重複 | Unitの各一致キー/日付メモ相違/1対1・未入力0・特殊役割除外、Integrationの後発手入力/ルール版/締め進行/暗号失敗、UIの生成/除外件数である |
| 3.71 ポイント既定 | Unit/Integrationの任意ID/未設定旧schema/親子一体競合・署名GAS・取込/出力互換、UIの設定保存/相殺/専用口座・直前archive・原本保持である |

工程再入で、同じCryptoKeyを再設定した際のentry keyGeneration、旧AES読取後のnative event終端、master/backup表示の上位通知、archive補助metadataの原子性を追加対象とした。予定照合は他月を含む実金融groupを除外し、生成commit後の表示失敗でも生成済み件数/除外件数と原本を維持する。締め済み月は保留中の連続修正/削除、旧ACK後の新版再送、再締めsnapshotの残高反映、新しい未保存draft保持まで実UIで検査する。背景同期の部分commit後の保留/失敗も刷新対象であり、過去lastResultと今回の結果を同一視しない。

初回同期はfresh/旧項目不在/空server/明示変更と、既存明細・残高参照拒否を実暗号/署名で検査する。収集基盤はnative容量境界・未ACK再送・完全schema復元・0 counterを含む変造拒否を検査する。読み込み中の予算fixtureは実Settings描画Promise、年度、操作可能状態、入力後draftを待ち、意図的な保留試験を別途維持する。

review66最終計測は同一54原本のNode1364/1364・実UI631/631成功である。Line 97.56%/Branch 85.32%、各ファイル97%は36ファイルで未達であり、機能PASSと総合受入を区別する。新規helperの未達も含む[最終計測と全未達一覧](reviews/review66_coverage.md)を正本とする。

先行REDと独立レビューを受けるまで本番実装を行わない。旧計測の合格件数やカバレッジを新しい改修の受入へ流用しない。

## R/E/I-3.63 工程再入時の確認表

[資産表示・個別参照・年間月締め](design/asset_trends_annual_closing.md)に従う。既存の候補実装・試験をそのまま承認済みとは扱わず、Phase 2/3の独立レビューで観点を再評価する。

| 契約 | 具体的assertと層 | 再入時の不足/予定 |
| --- | --- | --- |
| 資産表示の階層 | 実Chart.jsの1180/390/320px描画、ページscrollWidthとinput/表の配置である | ライト/ダークと投資の保存/訂正/削除は既存data_insightsも回帰する |
| 個別系列の参照 | analytics_usability UIの点・線途中・1本指・円金額・DPR=2・欠測で非表示・非表示系列・重なり1件である | 曲線/階段の途中・負数/0・領域外・ピンチ・ズーム後・最寄り観測点を補完する |
| 年次の承認/停止 | 同UIの12月までの順序・予定ID・取消・未入力で全月未送信・3月で停止/再実行・年送り/重複・ロックと単月維持である | 事前読込失敗・最終表示失敗・ロック/再解除・承認後変更・全原本保持を補完する |
| 既存同期の再利用 | annual_closing_scenario systemで実署名→GASモック→暗号化snapshot/12archives・予定確定・再締め残高不変である | 予定の競合/サーバー未入力・途中応答喪失/ローカル保存失敗・最新締め月が後年の再締めを補完する |
| 共通回帰/最終受入 | chart_controls/daily_usability/data_insights等の既存UIとunit/integration/system、統合coverageのmanifestである | 最新mainへ移した後に全4層・統合計測・原本一致を再実行し、未達ファイルを記録する |

前作業ブランチ上のNode1100/UI507という記録は過去の候補検証であり、このmain起点の最終結果へ流用しない。独立レビュー記録はreview64である。

### Phase 5からの再入と追加要求

最終表示中に旧口座読取を保留した実ロック/再解除で、新しい口座名へ戻した画面が旧名で上書きされることを再現した。最終表示更新を含む各非同期描画に認証有効関数を伝播し、口座/分類/候補内部状態、Settings配下、badge、Maintenanceを保留する先行回帰を補完する。既存settings_workflowsの締めエラー試験も実Promise完了まで待つ。

R/E/I-3.64は通常共有group_idの単件/複数/過去月編集、金融役割と旧空補助情報の保護、種別混在と原因説明、DBでの後発関連/CAS/暗号化/締め承認取消、実UIの保存とXSSを先行試験へ対応付ける。本人から有効親/アーカイブ済み内訳・異なる金額・現金→クレカと分類変更という条件を受領し、この条件を直接検査する。本人データのgroup_idや金融役割は未取得であり、合成再現と同一原因とは断定しない。

追加のキャンセル/戻る指摘はbulk_modal_navigationの実Chromium先行試験で検査する。5経路の未変更/変更破棄拒否/承認、履歴ガード復元、アプリ離脱確認とnative beforeunloadの不発生、全raw原本/選択保持、再表示/focus、4寸法での操作常時表示、保存中の閉じる拒否と失敗後復帰を直接assertする。既存master_modal_navigation/data_insights等は共通処理の横展開回帰である。工程と測定はreview65に記録する。

| 再入した契約 | 直接assertする試験 |
| --- | --- |
| 最終更新中の実lock/unlockと新batchの保護 | annual_closing_edgesの新口座名/入力保持・旧refresh例外での新busy/通知不変である |
| 各非同期描画の反映前の親有効性 | render_session_edgesの23葉で口座/分類/候補状態/各設定/バッジ/保守のDOM・内部状態とcatch/finally不変を検査する |
| R/E/I-3.63と[R-3.19](requirements.md#r-3-19)・[E-3.19](external_design.md#e-3-19)・[E-3.40](external_design.md#e-3-40)のメモ履歴分類反映 | memo_session_edgesの9件で実TagMemoInputの文字列callback/入力Eventの通常適用、getMaster中の実lock/unlock後の新分類/メモ保持、計上/実態それぞれの中項目await後の旧反映抑止、同一セッションの別メモ保持、旧read失敗通知の抑止、現在セッションの失敗通知を直接assertする |
| 同一有効関数の伝播/後続停止 | annual_closing unitでread-only flag、有効関数、失効後の描画呼出なしを検査する |
| 過去通常共有groupと金融役割の区別/原因 | bulk_edit_eligibility unitで許可フィールド/入力元非変更/理由の原因ID/役割を比較する |
| 原子的保存と最新関係の再検証 | bulk_edit_eligibility integrationとdata_insights_storageで未選択原本、後発実役割、承認取消/暗号化失敗のraw不変を検査する |
| 本人条件の実操作と現在内訳の表示 | bulk_edit_eligibility UIで別/共有groupの現金→クレカ・有効子/親子変更、各金額/実態分類/未選択raw保持、archived現在値、理由aria/XSSを検査する |
| 一括編集の実境界と棚卸し後の回帰 | bulk_edit_eligibility unitの通常振替先・同じ親指定時の旧子/同額税情報保持・最小削除墓標・groupなし選択/複数逆参照を直接比較する。Chartの重複領域判定除去後もanalytics_usabilityの軸/凡例/ピンチによるactive解除を実入力で検査する |

## 結論

**既存テストが外部・内部設計を完全に網羅するとは確認できない。** 多数の入力・保存・同期・暗号・復旧に直接assertがある一方、未検証の境界/実環境と、要求に対する実装の未達が残る。全テスト合格、設計IDの対応表登録、コードの行/分岐カバレッジを別の指標として扱う。

監査基点はmain b547c13（業務コード1.12.1）である。文書分割に伴い開発プロセスのPatch規定で版を1.12.2へ揃えた。業務実装と既存テストのassertは変更せず、テストを弱めて監査結果を良くする処理は行わない。最終再実行と独立レビューは[review54](reviews/review54.md)へ記録する。

## 対象と追跡方法

| 文書/対応表 | 対象識別子 | 読み方 |
| --- | ---: | --- |
| [外部設計書](external_design.md) / [外部全項目のassert対応表](reviews/review54_external_audit.md#全外部識別見出しの対応表) | E-ID 64件 | 各行に設計リンク、既存it名/開始行、実assert、不足/乖離を記録する。 |
| [内部設計書](internal_design.md) / [内部全項目の対応表](reviews/review54_internal_audit.md#全設計節との対応) | I-ID 38件 | 各行に設計論点と証拠カタログA01〜A40、実assertの範囲、未検証を記録する。 |
| [要件定義書](requirements.md) / [旧番号対応](system_design.md#旧機能番号の対応) | 3.x 50節、4.x 8節 | 要求の削除を避け、R→E/I→assertの順で追跡する。内部構造の旧4.6/4.7はI節を正とする。 |

設計の一般説明/章の索引は試験単位ではない。E/Iの識別子全102件が対応表に存在することを点検するが、102件登録済みを「102件網羅済み」と呼ばない。対応表と証拠カタログを分割して管理し、同じassert一覧を複数文書へ重複転記しない。

判定は次の意味である。

- **対応あり**は記載した論点への直接assertがある状態である。全条件・全環境を保証しない。
- **部分検証**は主要経路の根拠がある一方、示した境界・異常・操作・環境が未確認の状態である。
- **未検証**は対象の振舞いを直接判定する既存assertが見当たらない状態である。
- **仕様乖離**は要求と現行実装の差である。現行を期待するテストが合格しても、旧要求の達成とは扱わない。

## 優先して補う設計・テスト

| 優先/区分 | 設計と根拠 | 確認できたこと | 不足・次の検証単位 |
| --- | --- | --- | --- |
| 高・境界 | [I-7.2](internal_design.md#i-7-2)、A03/A25 | JSON保存復元と破損時の中断である。 | 「large JSON」fixtureの実保存長は36,299文字で、40,000を超えない。39,999/40,000/40,001文字、複数セル長、Unicode境界、短い再保存時の余剰セルを直接assertする必要がある。 |
| 高・PWA | [I-7.7](internal_design.md#i-7-7)、A35、E-3.13 | version.jsの要求/キャッシュ削除/再読込、設定UIの通知である。 | SW本体のinstall/activate/message/fetch、cache失敗・古い資産混在・更新競合・完全オフライン起動の直接検証はない。SW登録を呼ぶこととライフサイクルassertを区別する。 |
| 高・テストの操作準備 | E-3.7/E-3.42、`test/ui/transaction_workflows.test.js:374` | 既存ケースにexpense→transfer→incomeの保存assertがある。 | 全体再実行で1件NGとなった。再表示のactive/対象IDを待たず旧DOMへselectできる経路を遅延probeで再現した。単独合格で全体NGを帳消しにせず、完了条件の補強を別途必要とする。 |
| 高・補助情報の検証 | [E-5.2](external_design.md#e-5-2)、A23/A24 | 補助情報のobject形、前払役割、カード周期/参照は検証される。 | tax_meta全内包値、前払総額/月数/回数/日付、ポイント相互参照、精算状態値域の一律検証はない。正規生成のassertと不正取込拒否を分けて補完する必要がある。 |
| 高・要求未達 | [R-3.2](requirements.md#r-3-2)、E-3.2/I-3.2、A06/A07 | ボタンからの予定生成、周期/休日/重複抑止である。 | 起動自動生成・固定額到来自動確定の経路とassertがない。現行はplanned固定であり、要求を維持した先行テストと実装設計が必要である。 |
| 中・操作未達 | R/E-3.4・3.6・3.23 | マスタ追加/編集/一部アーカイブ、クロス行列の計算である。 | 並び替えUIとクロス行/列からの明細操作は旧要求の未達である。口座/親費目復元の全UI経路も直接確認が不足する。 |
| 中・数値域 | [I-7.8](internal_design.md#i-7-8)、A05/A08/A23 | 通常金額の整数検査、税の丸めと分割合計一致である。 | safe-integer超・巨大累計の上限方針とassertがない。Numberで全浮動小数点誤差を排除したとはいえない。 |
| 中・描画 | E-3.24・3.27・3.28・3.47、A36 | Chartへ渡す系列/テーマ/破棄と代替表、tooltipラベル関数である。 | CDPではChart stubを使う。実Chart.jsの描画・凡例・hover/touch tooltip・配色の見やすさは未検証である。 |
| 中・画面/連携 | E-3.8・3.16・3.26・4.5 | 祝日パーサー、年月値変更、JSON内容、PIN/鍵管理の一部操作である。 | 全期間プリセットの期待値、実祝日API、native picker、OSファイル保存、公開鍵コピー/再生成/初回登録/パスキー解除の全UI経路等は対応表の不足を残す。 |
| 中・例/スキーマ | E-5.1〜5.3、I-5/I-6.4 | 入出力5形式と不正参照拒否の根拠がある。 | 旧JSON例は参照先を省略し自己完結しない。文書例そのものの妥当性テストはない。旧ERDと現行補助メタ項目の差を明記し、未使用旧項目を現行契約と誤認しない。 |
| 境界・セキュリティ | [I-7.4](internal_design.md#i-7-4)、A30〜A34 | 署名/鮮度/短期cache再送拒否、暗号改ざん拒否、仮想CTAP2とPINの併用である。 | CacheService不存在/例外/早期失効下の再送防御、WebCrypto非対応環境の署名継続、1Password実機の保存・再登録は保証しない。 |
| 実環境 | E-4.2・4.4、I-2.4/I-7.6 | manifest/通信オプション、GASモックの署名/排他/復旧、実Chrome IDBでの操作である。 | 公開GASのCORS/Google redirect/OAuth/Sheets同時実行、Android/iOS、実認証器、容量枯渇/プロセス中断を模擬テストで代替しない。 |

不足は今回の監査結果であり、新機能の無断実装や本番データ操作を伴わない。要求未達の実装、追加自動テスト、実環境の受入は、それぞれ影響設計と先行テストを定める変更単位とする。

## 旧断定の整理

旧8.2の「乖離なし」「コードと1対1」の一括結論を廃止し、各論点の証拠へ置き換えた。旧「全DB暗号化/DevTools不可」は金融本文のローカル保存時保護と検索メタデータ・解除中メモリ・サーバー平文JSONを分け、旧「未対応署名fallback」はクライアントWeb CryptoとGAS純JS検証を分けた。これは実装修正による要件達成ではなく、保証範囲の記述修正である。

## 実行結果と限界

既存テストは単体19ファイル・結合12ファイル・システム3ファイル・UI19ファイルである。UIのdescribe数はファイル数と一致しない。再実行はNode95スイート743件すべて合格、UI20スイート299件中298件合格・1件失敗であった。失敗したケースは単独では合格したが、全体成功とは判定しない。詳細は[review54](reviews/review54.md)に記録する。

NodeのLine/Branch測定はNodeが読み込んだソースの値であり、UIコントローラーやSW本体のカバレッジを示さない。UIコマンドはCDP実行であり、ブラウザソースのcoverage収集は行わない。全対象各97%以上の基準未達と、テストの合否を別に報告する。

Node測定はLine99.40%・Branch91.14%であり、全対象ファイル各97%以上の数値ゲートは未達である。UIの失敗をskip/期待値変更で隠さず、今回は既存テストを変更しない監査結果として保持する。

## 1.13.0改善のassert対応と実行結果

| 設計ID | 直接assertと試験単位 | 限界 |
| --- | --- | --- |
| R/E-3.49、I-3.49、E-4.4 | `passkey_prf.test.js`（単体/UI）でPRFラップ往復・異PRF/改竄・署名破損・旧/非対応PIN・取消・遅延認証再ロック/登録解除・異DMK/異署名鍵拒否・再登録失敗後の旧実パスキー解除・PIN変更/鍵生成直後ロックをassertする。`passkey_standard.test.js`は通常認証の署名/各検証失敗を保持する。 | Chromium仮想CTAP2/PRFであり、1Password/実認証器・iOS/Androidでの提供者動作は未検証である。 |
| E-3.49 | `test/ui/advance_links.test.js`で最近/期間明細の種別欄が収入/支出/振替であることと保存値がincome/expense/transferのままであることをassertする。 | ユーザーメモ内の英語は種別表示の判定対象外である。 |
| E-3.49、E-5.2.1、I-3.49 | `advance_links.test.js`（単体/UI）で双方リンク/解除・収入変換確認と本人内容保持・原本競合/二重リンク/未取得/候補条件・旧精算移行と回収削除・暗号化保存失敗/ロック/再締め取消・XSS・表示世代をassertする。`advance_link_sync.test.js`で署名付き過去月一括同期・同額旧settled競合の全件拒否・取込原子性をassertし、`advance_repayment_scenario.test.js`で残高/収入集計と訂正をassertする。 | 1対1・同額全額精算であり、部分回収・複数明細のまとめ回収は実装対象外である。実公開GASの再配備/提供者環境の受入は別である。 |

計測基盤拡充前の実行ではNode782件、実Chromium UI331件すべて合格であった。当時のNode測定はLine99.22%/Branch91.31%、新規純粋ロジック `advance_links.js` はLine/Branchとも100%であった。最新の全4層結果、静的検査、独立レビュー、数値ゲート判定は[review55](reviews/review55.md)を正とする。IDB/認証UIをNode数値で計測したとは扱わず、全対象各97%基準の未達を隠さない。

### 数値ゲート不合格からのPhase 3再入

I-3.49の再計測契約を追加した。収集器は片側分岐のみの不合格、NodeとChromeの反対分岐の統合、reload前後の詳細範囲保持、未実行原本の0%、不正raw/原本不一致/報告集合欠損の拒否を直接assertする。SW原本のinstall/activate/message/fetchはVMのプラットフォーム境界fixtureでキャッシュ副作用と応答をassertし、実配備と混同しない。認証の追加観点はRSA実署名、DER異常、非対応環境、旧credential、PRF結果欠損/長さ、canonical JSON配列要素/穴である。閾値や対象を減らして合格にしない。

初回統合はNode839件合格、UI335件中330件合格であった。4件は計測器のdocument破棄/BFCache復帰による詳細欠落であり、受入成功としない。1件は前払子明細の再編集で非同期open完了前に旧hidden入力へ書くテスト同期不足であった。Phase 3へ戻り、active/対象ID/再描画済み金額/submit可視を待機して本来の再配分・単独編集assertを保持する。テーマ抽出は保存優先/OS追従/非対応media/保存読取拒否の原本VM試験と既存実ブラウザの保存後reload試験で検証する。

E-4.4/I-3.49の認証背景は、初期設定、手動ロック、再起動、BFCache復帰で実Tab/Shift+Tabを送り、背景inertと認証内循環、Escape保持、解除後の通常操作復帰をassertする。旧PINモーダルを背景キーボードの抜け道から操作する試験は追加せず、全画面へ一本化して不要経路を除去する。

収集器の追加26ケースは、sessionStorage退避後のbinding送信失敗・保存後ACK喪失・同一チャンク再送の一度だけの加算・内容不一致の拒否をassertする。context破棄による読取再試行はCDPプロトコルエラー型に限定し、同じ文字列を含むJavaScript例外が一度で失敗することを確認する。raw全記録の検証と全原本の0初期化を維持し、未実行分岐を計測器の都合で除外しない。

公開ロジックの追加境界は、日付の引数省略/祝日スカラー、マスタ省略一覧/不正移行先/祝日双方削除/古い競合情報の拒否、所有キーによる予算prototype汚染の防止、実明細優先と0円予算の計算結果を対応付ける。単体の公開API入力境界であり、実UIの操作網羅を代替しない。

長いUIスイートの時間切れは、通常操作ごとに全原本counterを複製/保存する計測負荷と切り分ける。実Node/Chromiumのprobeを反復して通常操作中に不要な記録を増やさず、closeで全呼出数を一度だけ回収することを先行assertする。reload・pagehide・BFCache・未ACK再送の既存assertを維持し、時間上限の緩和だけで成功にしない。

前払の再表示失敗は、押下と解放の間の実一覧置換によって行クリックが発火しない実装不具合として再現した。E-3.49/I-3.49へ戻り、最近/期間一覧の押下中のDOM保持・解放後の最新編集/削除・cancel/blur/認証変更の待機解除・描画世代を先行検証する。既存の1001円/3分割から400円への一括変更と単独子編集の金融assertを維持する。

候補読込中に実Escape/取消で編集を閉じ、実読取を解放しても遅延ひも付け画面が復活せず、再編集では通常どおり関連付けできることをassertする。鍵再生成の実confirm後にPINを取消/誤入力し、旧security_keys原本保持・中止/失敗通知・成功通知なしをassertする。成功通知の重複除去はAuthの保存後通知を維持する。

## review56 追加要件の監査（実装前）

| 設計ID | 既存検証 | 追加するassert・実操作 |
|---|---|---|
| R/E/I-3.55 | 既存メタ情報なし | 空/削除/UTF-8/空白月年/取得済みの件数・bytes・平均、設定更新/ロック遅延 |
| R/E/I-3.56 | 単明細CAS・前払一括・締め承認 | 混在/関連明細の能力制限、適用指定、両分類、ページ/絞込選択、競合・ロック・締め進行・原子的拒否、暗号化/同期 |
| R/E/I-3.57 | 年度予算のみ | 年境界はdate、タグ/分類と非対象、確定/予定/削除、前年度入金参考、税率/0/未入力/対応年、超過、保存/同期/取込/再保存 |
| R/E/I-3.58 | asset_history.test.js 月末/欠損期間 | 同日二重加算防止、投資間/出金/予定/削除/観測前後、初期/履歴不明、KPI整合、記録CRUD/競合/同期/取込、fallback/XSS |

4層テストを追加し、設計・テスト・実装の独立レビューを記録する。既存全体の品質改善を別件とする先行ユーザー判断はreview55に記録済みであり、本件でも変更機能と関連整合性に範囲を限定する。既存全対象97%ゲートの未達を隠さず最終結果に区別して示す。

review56独立設計指摘を反映し、更新日時の単調増加・未同期A→B→C月移動・承認の累積/締め進行・保存後描画失敗・削除のみ空状態・税率0と所得割0・金額未入力・観測後未取得締め月・日付/計上月交差・同日CAS/別日保持を先行検証へ追加する。

チェックで単明細編集が開かないこと、閉じる/Escape/背景の変更破棄確認、保存中の二重提出・再オープン抑止、旧世代の保存完了抑止、最新全明細からの後発関連検出もUI/DB層で検証する。

Phase5の独立実UIprobeで、選択解除後の保留open復活と、保存待機中の追加入力消失を再現した。旧open完了後の非表示・対象集合、およびbulk/税/投資の保存待機中の全入力制御、失敗/承認取消後の復元を直接assertする先行UIテストを追加する。

投資Phase5指摘で設計へ再入した。観測当日の独立性、過去計上/観測後日付の未取得、全archive受信印の原子性/通常snapshot更新/transactions完全置換による失効/取込印不採用、過去観測と全体資産nullの独立性、マージで隠れる不正観測/税設定の全入力拒否とraw原本保持を追加検証する。

### review56 実装済みの対応先

| 設計ID | 単体/結合/システムの直接assert | 実ブラウザの直接assert |
|---|---|---|
| 3.55 | data_insightsのUTF-8/墓標/暦期間、data_insights_storageの射影・再読・鍵変更 | data_insightsの設定表示・旧新描画・ロック棄却 |
| 3.56 | bulk_editの共通能力/両分類/pending0、storageのCAS・全raw不変・関連追加・締め・日時、insights_syncの実署名送受信、insights_workflowの既存寄附タグ化 | 行クリック分離・ページ跨ぎ保存ID・絞込・競合保持・Escape取消・締め取消・二重提出・保存後描画失敗・旧open/旧save・フォーム凍結 |
| 3.57 | data_insightsの判別/取引年/0・未入力/定数式/年範囲、storageのschema/取込全入力、insights_syncのGAS拒否と往復 | 寄附一覧・予定未入力・税0・概算保存・通常予算との相互保持・保存凍結復元 |
| 3.58 | investment/asset_historyの観測当日/未来/交差月/null伝播/部分履歴、storageの同日別日CAS・口座変更・暗号失敗/ロック・完全性証拠と失効、insights_syncの訂正削除/完全取込/他端末取得 | 記録作成訂正削除・KPI/純資産/口座予測・全体/個別系列・fallback/XSS・競合/保存凍結 |

ファイルはtest/unit/、test/integration/、test/system/、test/ui/の同名.test.jsを指す。実GAS権限/配布先、CDN実Chart.js、税額申告結果の保証、定量性能はこのローカルassertの対象外である。


### review57 是正の先行テスト対応

| 設計ID | 先行検証するassert |
|---|---|
| R/E/I-3.58 | 入出金・配当で取得原価が変わらない、買付後/一部売却後の残存原価訂正、0円と未記録、未来観測・旧拠出額を流用しない、明細欠損と原価の独立性、負数拒否、暗号同期/取込/CAS/グラフ表/KPI |
| R/E/I-3.57 | 給与/賞与と控除分類の明示選択、親子ORの一度集計と項目間重複拒否、前年/当年と計上月交差、予定/削除/金額未入力/振替/実態分類除外、分類未設定/0件の区別、通知書値を上書きしない、分類種別/参照/取込/同期、保存中凍結/dirty保持/別年遷移/ロック |

税引前給与と税・社会保険料を別明細で記録するユーザー回答を反映する。家計簿取得額は通知書確認の参考資料として自動集計し、住民税支払額から調整控除後所得割を推定しない。取得原価と預り金込みの口座評価の対象範囲を画面で区別する。

review57 Phase5の独立probeで、単独予算の不採用mappingに存在しない分類・収支種別違いがある場合の取込成功を再現した。候補分類集合による全入力再検証を設計へ戻し、正常な単独取込と既存年不正参照/種別・併記入力・並行カテゴリ変更の境界を検証する。UI2件の失敗は保存完了前のボタン操作とCDP評価の同名const再宣言であり、待機・ブロックスコープを是正する。

独立UIレビューの純関数probeで、観測の翌日以降を指定した未取得締め済み期間の点が消えることを再現した。9/15原価100記録後、9/16〜20の5点に原価100を保持し、純資産/口座評価はnullとする先行assertを追加する。

最終計測でinvestmentのBranch96.77%は、投資口座からの口座管理料（通常支出）を直接assertしていない1分岐と判明した。口座管理料1,000円で取得原価100,000円を保持し、口座評価150,000円だけ149,000円へ減る先行単体テストを補完する。本番原本は変更しない。


### review58 ふるさと納税計算の先行観点

R/E/I-3.57とfurusato_calculation.mdに対し、任意名称・親子重複・部分履歴/0件/0円・手入力排他・給与4,000円刻み/年別基礎控除・保険の新旧/5区分/閾値/端数/併用/扶養増額・住宅の残高/対価/限度/率/100円端数/税額控除と所得控除の区別・ワンストップ/初年度/確定申告競合・所得上限・金額溢れ・保存原子性/全取込入力/同期・寄附未登録設定・未保存/別年/ロック/保存待機・XSSを4層で直接assertする。既存全体品質の別件判断と数値ゲート未達は引き続き分離する。

review58 Phase5で日付を持たない正規の最小削除墓標によるSHA読取例外を再現した。削除済み明細は年額集合から先に除外し、正規墓標を保存した状態で通知書計算と税/予算画面を継続できることを先行assertする。削除による対象行消失は確認トークンを失効させる。

review58 Phase5の未入力寄附と対象年外基礎控除を追加する。手入力寄附のキーなしは合計/残額/自己負担を未算出にし、必要所得が揃う場合の上限自体とは区別する。明示0のみ0円とする。自動計算範囲外の住民税基礎控除も未算出とし、実額上書きを必要とする。

review58 Phase5のSHA確認取消競合は、保留中のチェック解除で操作世代を更新し、旧結果と保存tokenを失効させる。給与表は262.4万円の70%浮動小数誤差を再現し、給与所得175.68万円と住民税課税所得130万円の境界を先行assertする。

review58全UIで既存の締め済み削除競合試験が1件失敗した。無変更の局所再実行は合格したが、独立点検で行クリック後の複数非同期読取を30msだけで待ち、編集対象IDと可視性を確認していないことを発見した。削除前にmodal.active、edit-tx-id、originalTransaction.id、削除ボタン可視を待つ先行試験へ修正する。原本/同期処理/金額assertは変更せず、最終全UIの再実行を必要とする。

上記削除試験の失敗stackはbtn-edit-delete-tx非表示を確定した。PRF再起動の別失敗はauth-screen非表示後、finishAppInitの非同期読取とナビゲーション生成より先に設定タブを押し、鍵詳細ボタンが非表示になったものである。解除待機へ_domInitializedを含め、初期化前のクリックを避ける。入力単独では安全でも合計が安全整数を超える給与/他所得の未算出も直接assertする。

review58最終計測対象46ファイルのハッシュが一致し、全Node975件・実UI438件が合格した。Line 96.70%/Branch 84.43%であり、各97%基準は29ファイルで未達である。新税UIを含む未達表と実行証拠は[review58](reviews/review58.md#最終検証結果)を正本とする。

### review59 先行監査

R/E/I-3.59の全操作を[グラフ・年間目標設計](design/chart_budget_improvements.md#テストと受入)に定義する。既存Chart.js stubは実scale/pointRadius評価/実凡例を再現しないため、新実Chart.js UIで補完する。丸の間引きでデータ本体を削除しないこと、縦軸だけが変わること、収入の未取得内訳を捏造しないこと、目標の基準と現在額が全表示へ揃うことを直接assertする。

review59の対応はmarkerRadii/zoomMoneyRangeの境界、real Chart.jsの3canvas実wheel・pinch・実凡例・hidden/代替表/lock、incomeの日付・計上・完全取得証拠・同名未知系列・未分類絞込、目標の全基準/overflow/CAS/実署名同期/組外競合保持を直接assertする。指摘とPhase再入は[review59](reviews/review59.md)を正本とする。

review59最終計測は同一原本49ファイルで全Node999件・実UI456件が合格した。Line97.13%/Branch85.00%であり、各97%基準は33ファイルで未達である。新規グラフ操作・予算設定の分岐未達も含め[review59](reviews/review59.md#最終検証結果)へ記録した。機能差分PASSと総合定量ゲートを区別する。

### review60 明細の左寄せ

R/E/I-3.29の表示配置が対象である。375/768/1280pxの実Chromium計測で、チェック右端と情報左端の間隔が30.17/226.67/300.17pxへ拡大する不具合を再現した。修正案は全幅で12px、金額の右余白13pxを維持する。低影響のCSS修正であるため実装を写す固定テストを追加せず、既存の明細/一括編集/最近の入力/ドリルダウンUI試験と実ブラウザの表示計測で検証する。結果は[review60](reviews/review60.md)へ記録する。

review60は実CSSで左寄せ位置を再確認し、静的検査・全Node999件・全UI456件が合格した。49原本とCSSハッシュ一致、Line97.16%/Branch85.03%、既存33ファイルの各97%未達を[review60](reviews/review60.md#最終検証)へ記録した。CSSの位置と操作の確認をJSカバレッジの合格へ読み替えない。

## R/E/I-3.61 表示とページ操作の検証

既存analytics_workflowsの0/30/31/60/61件・フィルターAND・ページ初期化、data_insightsのメタ情報/遅延ロック、furusato_calculationの未算出・算出値・確認失効・保存を回帰対象とする。追加UI試験は上下操作と番号選択の同期・端・空/件数減少、ページ移動時の実スクロール、背景更新で非スクロール、遅延処理の競合とタブ往復・後続再描画の未開始（操作世代の失効）、320pxでの種別ラベルと収入/支出/振替の実表示を検証する。箇条書き・説明の余白/文字階層・ライト/ダークの視認性は実Chromiumの画面と寸法で確認する。低影響の装飾実装を写す単体テストは追加しない。全4層の既存試験を再実行し、ファイル毎97%未達は既存全体改善を別件とする本人判断に従って明記する。

R/E/I-3.61の全体試験で、既存の認証後準備待ちに不足を確認した。PRF解除時のauth-screen非表示と既存_domInitializedだけではfinishAppInit完了を意味せず、遅延メタ情報の追加で取得済みクリック座標が陳腐化する。passkey_prfの対象試験は実finishAppInitのPromise完了を待ち、別の回帰試験でメタ情報を保留して旧条件が未完了を通すこと、完了待ち後に実クリックで確認/PINダイアログへ到達することを検証する。待ち秒数の延長や鍵生成実装の変更では対処しない。

## R/E/I-4.9 GAS認証是正

既存gas/crypto/gas_public_accessは正常署名・改ざん・登録済み鍵の上書き・通常キャッシュでの重複を検証していた。新規gas_authenticationで未設定公開鍵の先取り、非数値時刻、永続再送（障害・窓・満杯・破損・失敗・別実行）、弱い点・非正規符号・部分群を実署名と既知ベクトルで捕捉する。UIはコピーと管理登録手順、結合/システムは正当な同期・月締めと不正要求による業務不変を検証する。既存の公開登録成功試験とSyncManager登録専用試験は廃止後の契約に合わせて更新/除去する。一覧/個別読取の一時不一致でも認証書込・業務読取の前に拒否し、復旧待ち原本を保つ回帰を含む。上表のcache障害下の未検証点をローカル試験で補完するが、実GASデプロイの確認とは区別する。

## review67 全対象受入是正のassert対応

全54本番原本を対象とし、Line/Branch各97%・4層全成功・原本固定の条件は変更しない。36未達の位置分類、静的root/producer証明、先行と再入の正本は[coverage_acceptance](design/coverage_acceptance.md)、工程・失敗の区分は[review67](reviews/review67.md)である。以下は追加試験の対応であり、最終受入の合格記録ではない。

|契約/対象|追加試験の直接assert|環境と境界|
|---|---|---|
|起動・版・公開facade|startup_entry_contracts/version_runtime_boundaries/coordinator_public_contractsはDOMContentLoaded重複の単一init、no-browser停止、既定fetch/失敗後reload、同期return/throwと非同期保留/拒否の同一性、receiver/引数/設定順を検査する。|原本VM/Nodeの公開契約である。ブラウザー初期化・操作は別UIで検査する。|
|R/E/I-3.58/59 資産・予算・タグ|analytics_acceptance67/normalization67は外部資産旧別名100/200/300/0円、純資産960円、タグ収支、費目ごとの900円等の予算/実績/残額/率/判定、旧数値/objectの年額1000円、月130円1件/年180円2件のタグ・cross各cell・口座一致を検査する。|実Chromium/Chart.js/暗号DBである。任意引数APIの直接描画も実DOMと数値で照合する。|
|任意collection省略の旧master|analytics_acceptance67/normalization67は正規saveMasterConfigでschema_version:2を保存し、空資産0円/登録なし、費目空表示、2026年度draft生成とenabled/readOnly、accounts/categoriesを保存に補わないこと、全raw不変を検査する。|保存済み旧形状の互換である。validatorを狭める回避ではない。updated_atの正当な付加とcollection補完を区別する。|
|R/E/I-3.57/58 認証と表示|insight_lifecycle67/tax_lifecycle67/analytics_session_contracts67はcurrent/staleの読取・digest失敗、実lock/PINunlock後の新投資900/950円・税300000円draft、旧400/550円・通知税200000円のcommit有無、表示失敗時の保存済み区分、読取0/DOM/raw/通知不変を検査する。|実DB/AESを使う。故障/gateは依存境界へ明示注入しfinallyで実Promiseの完了と復元を保証する。|
|R/E/I-3.14 年間目標|budget_contracts67は基準収入1000円に対する1500円目標の-500円不足/赤字、101%拒否とraw保持、内訳の一致/残100円/超過100円、前年0件の自動計算0円・未保存を検査する。|実DOMの選択/入力/保存APIである。数値・対象年・readyと実render Promiseを照合する。|
|R/E/I-3.47 保守移行|maintenance_contracts67は互換active口座だけの候補、未入力0円予定/空メモ/取得月、移行後の口座・額・状態、旧承認/新busy/保存後描画の認証競合と全raw/選択/通知保持を検査する。|実Chromium/暗号DBの正常移行と再認証である。DB親predicate伝播はcoverage67_migration_sessionの開始時read0/実AES中失効/原子保持で別に検査する。|
|入力部品・競合・グラフ|component_contracts67/chart_contracts67/chart_viewport_boundaries/chart_tooltip_contracts67は実focus移動、任意text/callback/hidden重複復元、scalar/削除表示、旧reject非干渉、0/空/null系列と円/割合、範囲外gesture/破棄後listener解除を検査する。|部品の任意ID構成と常設アプリrootを区別する。Viewport geometryのcomponent fixtureを実Chartのnative wheel/touch証明とは呼ばない。|
|常設UIとoptional API|coordinator_contracts67は旧pane設定、media/abort/session API省略、Storage読取故障到達counter/既定theme/raw保持、実offline時fetch0を検査する。|実Chromiumの機能差異modelとCDP networkである。OS/本番配信の保証ではない。|
|GAS補助月・共通validator・保存層|coverage67_sync_metadata/validator parity/logic/db/storage/native群は不正path/codeと正常対照、previous/approvedの除去前拒否、旧形状保持、IDB request/abortの原子性、同key親だけ失効時のread0/全raw保持を検査する。|署名service integrationと生成validator単体VMを分離する。mock IDBの故障model、実native IndexedDB、配布GASの境界を混同しない。|

マスタ/JSON/GAS URL/PIN・立替・完全取込の開始元認証と新旧ownerの追加是正は独立レビューで継続点検する。先行RED、fixture/待機誤り、編集中の原本不一致、最終固定原本結果は別々に記録する。13,000件の性能は[review67性能](reviews/review67_performance.md)へ分離し、時間測定をカバレッジや本番応答保証へ読み替えない。

|追加の再入契約|直接assertと試験|環境と境界|
|---|---|---|
|明細の公開操作・読取境界|transaction_public_contracts67/await_boundaries67/data_contracts67/editor_compatibility67/input_dropdown_boundaries67/list_acceptance67は新income/planned/987円draftと旧expense/confirmed/100円を区別し、全captureValues・原本・busy、読取0、旧raw保持を検査する。実hidden tabのvisibilityとscroll0も検査する。|実Chromium/暗号DBである。旧type欠落masterはreader互換であり、正規writerが受理するという主張には使用しない。|
|一覧精算の開始元と親伝播|direct_settlement_session67/input_recovery_contracts67とadvance_parent_session67/native67はnative承認/読取/実commit/refreshを跨ぐ再認証、受取walletの開始時選択、2400円/1200円実返済、全rawと新owner保持を検査する。|公開API既定値/遅延locked callbackとnative利用者操作を区別する。unsupported旧advance_paymentは拒否を検査し、保存成功の対照には正規transferを使用する。|
|入力modeの無効な親|input_mode_parent67はnative income切替の実master読取を保留し、false親の公開要求が正当なincome_mainへの完了を取り消さないことを検査する。|busy/session/generationを試験から代入しない。|
|予算の保存ownerと描画owner|budget_refresh_owner67は1300円実commit・自身のrenderによるbaseline交換後もMaintenance.refreshへ有効親を伝播すること、表示故障の保存済み通知、新3000円dirty/1400円save busy保持、実native write abort時のraw不変/refresh0/保存済み通知0を検査する。|Furuの非active描画を待つ誤ったfixtureを訂正し、常時実行されるMaintenance境界へ変更した。予算自体の保存失敗とcommit後表示故障を分離する。|
|認証epoch・初期化・同期|auth_origin67/setup_origin67/epoch_cancellation67/auth_restore_epoch67/coordinator_origin67/sync_provider_session67は実鍵再生成のauth世代先行更新、DMK所有権、own epoch遷移、旧catch/成功通知/finish非干渉、初期設定失敗後の既存PIN回復を検査する。|PIN非null条件は認証snapshotの保証ではない。実鍵の同一性とDBepochを別々に検査する。|
|security/delete/snapshot/取込親|security_delete_session67/native67/snapshot_parent_session67/import_parent_session67とbackup_entry_session67は同鍵のまま親だけ失効するAES/IDB境界、実transaction abort、最初のawaitより前の捕捉、全key/value保持を検査する。|mockとnativeの証拠を分離する。commit済み原本の巻き戻しは要求しない。|
|集計の末尾・category全体選択|analytics_tail_contracts67はdaily支出123円と収入0円、categories省略旧masterの税候補0、subcategories省略時のcategory全体選択/null保持を検査する。|受理された旧データを改変しない。|
|設定の追加入口とoptional API|settings_entry_contracts67/settings_point_boundaries67/settings_capabilities67の20葉はcomponent eventのtrusted=false/実listener1、実認証世代integer/DB0、全storeのキーと値保持、新ポイントdirty/commit、archive後拒否、任意API不提供からの実reloadを検査する。[設定受入設計](design/settings_ui_acceptance.md)を正本とする。|先行20成功と独立Phase2・3・静的3箇所の限定Phase5完了を最終4層受入と区別する。既存予算fixtureはreadyBudget/実save/render/Summary Promiseを待ち、24000/12000円draft・DB24000円を維持して関連65成功である。|
|設定の後続awaitと例外伝播|settings_await_boundaries67の16葉は実鍵export/期待鍵・GAS commit・432円importの確定有無、新file実text待ちのowner、新PIN/URL/point dirtyの具体値と全storeキー/値を検査する。実native登録解除の応答後と、helperの例外からcaller catchへ移るmicrotask間の実lockも含む。|実lock通知1と古い設定fault通知0を区別する。初回3fixture NG、補強後16成功、独立Phase3 PASSである。内部guardへ副作用を注入せず、実Promise継続順と実lock APIだけを制御する。|

### review67 最終受入

編集と別runtimeを停止した固定入力420ファイルで、公式 `npm run test:coverage` が終了値0となった。単体・結合・システム1811/1811、実Chromium UI1206/1206が成功し、失敗・取消・skipは0である。全体Line99.79%・Branch97.94%、本番54ファイル全てが各Line/Branch97%以上である。途中原本の部分診断を合算せず、最終1回の公式実行で判定した。

原本一致・各ファイル値・SHAは[最終カバレッジ](reviews/review67_coverage.md)、工程再入/失敗分類と独立総合Phase5 PASSは[review67](reviews/review67.md)、13,000件の最終性能と適用範囲は[性能記録](reviews/review67_performance.md)を正本とする。test_auditorは420入力/54本番/11性能原本、1305 raw chunk、標準計算と閾値を独立確認した。ローカルの4層受入完了と、実GAS/OS認証器/実機PWA配信の未検証境界を区別する。
