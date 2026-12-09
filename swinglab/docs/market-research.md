# SwingLab（仮称） 市場調査 — 収益化の判断材料

- 作成：研究・分析部（市場調査担当）／日付：2026-12-09
- 目的：SwingLab（スマホ動画1本から端末内で骨格推定し、テニスの「怪我につながりやすい動きの傾向」と「運動連鎖の効率」を示し、コーチと会員が相談するアプリ。運営は48Kテニススクール）の**収益化の方針を決めるための事実**を集める。
- 前提（product-spec.md §2.2・§8.3）：MVP は課金なし、48K 会員向け。ストア公開時は会員以外にログインなしの端末内解析（ゲスト）を出す。課金は「価値検証が先」として後回しにしている。

## この文書の読み方（必ず読む）

- **調べ方の制約**：今回の環境では WebFetch（ページ本文の取得）が使えず（itftennis.com・jta-tennis.or.jp などが名前解決できない）、**すべて WebSearch の検索結果（抜粋と要約）から拾った**。原典のページ・PDFは開けていない。したがって本書の数値は「検索結果で確認」の水準であり、**意思決定に使う数値は原典で再確認すること**。
- 表記：
  - 【確認】…公式ページ・公式ストア・公的資料の抜粋で確認できたもの（それでも原典本文は未読）。
  - 【二次】…第三者サイト（価格集計サイト・解説記事・ニュース）の記載。食い違いがありうる。
  - 【推測】…研究部の推測。事実ではない。
  - 【未確認】…調べたが確認できなかったもの。
- 価格は確認時点（2026年12月）の検索結果の値。地域・時期・セールで変わる。ドル→円は換算していない（為替で大きく動くため）。

---

## 1. 競合・類似サービス

### 1.1 一覧（対象・価格・収益モデル）

| サービス | 対象・中身 | 価格 | 収益モデル | 状態 | 出典 |
|---|---|---|---|---|---|
| **SwingVision** | テニス・ピックルボール。iPhone で試合・練習を撮影し、ショット判定・球速・ライン判定・ハイライトを自動作成。**動作の怪我リスク判定は主目的ではない** | Pro 年 $179.99／月 $14.99（米国 App Store）【確認】。公式サイトで初年度 $143.99 のセール例（2026年10月）【二次】。日本の円建て価格は【未確認】 | 個人向けサブスク（フリーミアム） | 継続中。2023年10月 Series A $6M【二次】、累計調達 約$9.7〜10M【二次】。自社の資金調達ページで「ARR $4M超、有料会員2万人超」と主張【二次・自社主張】、CB Insights の推計は 2024年売上 $2.5M【二次・推計】。2022年時点「月間利用者1万人超」（Apple Newsroom）【確認】 | [App Store (US)](https://apps.apple.com/us/app/swingvision-tennis-pickleball/id989461317)（2026確認）、[Wefunder 2025](https://wefunder.com/swingvision-cf-2025)、[CB Insights](https://www.cbinsights.com/company/swingvision/financials)、[Dealroom](https://app.dealroom.co/companies/swingvision)、[Apple Newsroom 2022](https://apple.com/newsroom/2022/05/swupnil-sahai-and-his-co-founder-serve-an-ace-with-ai-powered-swingvision)、[比較記事 2026](https://aitoolsbakery.com/blog/best-ai-tennis-coach-apps/) |
| **OnForm** | 全競技のコーチ向け動画分析（スロー・描画・比較・共有）。Hudl Technique（旧 Ubersense）の利用者を2021年に引き継いだ | Coach 月 $29.99（コーチ1名・生徒無制限）、Academy 月 $69.99（コーチ3名）、年払いで約14〜15%引き【二次】。別集計では Coach $29・Academy $79・Personal $5【二次】。個人向け Standard 月 $9.99・Premium 月 $14.99（App Store）【二次】 | **コーチ課金のB2B（コーチ1人あたり月額）**＋個人サブスク | 継続中 | [TrustRadius](https://www.trustradius.com/products/onform/pricing)、[SoftwareSuggest](https://www.softwaresuggest.com/onform/pricing)、[App Store](https://apps.apple.com/app/id1490334045) |
| **Hudl Technique**（旧 Ubersense） | 個人・コーチ向けスロー再生・比較アプリ | 【未確認】 | — | **2021年に終了**。Hudl が OnForm にアプリと利用者を売却し、夏に提供終了、未移行の動画は 2021年9月1日以降削除。Hudl は 2014年に Ubersense を買収していた【確認：PR】。理由の公式説明は【未確認】（Hudl はチーム向け試合映像に集中したと見られる【推測】） | [PRWeb 2021](https://www.prweb.com/releases/onform-acquires-the-hudl-technique-application-from-hudl-879040023.html)、[Hudl サポート](https://twww.hudl.com/support/technique)、[PR Newswire 2014](https://prnewswire.com/news-releases/hudl-acquires-video-analysis-company-ubersense-275479371.html) |
| **Hudl（本体）** | チームの試合映像・分析 | クラブ向け 1チーム年 $400（Bronze）／$1,000（Silver）／$1,600（Gold）、年一括前払い【確認：公式料金ページ】 | **チーム単位の年額B2B** | 継続中 | [Hudl pricing](https://www.hudl.com/pricing/club)（2026確認） |
| **Dartfish** | 競技団体・研究・コーチ向け動画分析（PCソフト＋モバイル） | モバイル（myDartfish Express）「月 $7〜（年払い）」【確認：公式】。上位プラン（Live/Pro/Game）は【未確認】 | 個人・コーチのサブスク、団体は見積もり | 継続中 | [Dartfish Mobile](https://comdev.dartfish.com/Mobile)、[App Store](https://apps.apple.com/app/id1040982427) |
| **Kinovea** | PC用の無料・オープンソース動画分析（GPLv2）。スロー・比較・角度計測 | **無料**（「ライセンスなし・サブスクなし・制限なし」）【確認：公式】 | なし（非営利） | 継続中（2025.2版の配布を確認） | [kinovea.org](https://kinovea.org/)、[GitHub](https://github.com/Kinovea/Kinovea) |
| **PlaySight** | クラブのコートにカメラを常設する「SmartCourt」（録画・AIハイライト・統計） | 本体・設置費の公開価格は【未確認】（見積もり）。予約システム CourtReserve 経由の連携は Launch プランで月 $25、録画料金はクラブが会員種別ごとに設定、AIハイライトは選手が PlaySight に別途サブスク【二次】 | **施設単位のハード＋サブスク**、プレーヤー課金の上乗せ | 継続中。2021年に Slinger が株式交換 約$82M で買収【二次】 | [CourtReserve 連携ヘルプ](https://intercom.help/courtreserve/en/articles/11971668-playsight-set-up-integration)、[Globes 2021](https://en.globes.co.il/en/article-slinger-buys-israeli-ai-sports-tech-co-playsight-for-82m-1001387092) |
| **Sportsbox AI（Sportsbox 3D Golf）** | ゴルフ。**スマホ1台の動画から3D骨格を推定**（マーカー・センサーなし）。コーチ版あり | Player 月 $15.99／年 $109.99、Pro 月 $79.99／年 $799.99（米国、ペイウォール集計）【二次】。日本の App Store で ¥2,200〜¥14,800 の課金項目【二次】。コーチ版は有効なコーチアカウントが必要【確認：App Store】 | 個人サブスク＋**コーチ向け高額サブスク** | 継続中。レビューでは Android 版の出来への不満が多い【二次】 | [App Store (US)](https://apps.apple.com/us/app/-/id1578921026)、[Adapty paywall library](https://adapty.io/paywall-library/sportsbox-3d-golf/)、[marlvel.ai 分析](https://marlvel.ai/api/llm/apps/sports/sportsboxgolf-sportsbox-com) |
| **HackMotion** | ゴルフ。手首に付けるセンサー＋アプリ | Core $345／Plus $490／Pro $985（ハードは同じで、ソフトの機能差で価格が違う）。セール価格あり【確認：公式チェックアウト】 | **ハード買い切り＋ソフトのライセンス段階**、下取りプログラム | 継続中 | [HackMotion products](https://hackmotion.com/products)、[GolfLink review](https://www.golflink.com/equipment/hackmotion-review-3432639)（2026） |
| **V1 Golf / V1 Pro** | ゴルフ。個人用の動画分析（V1 Golf）とコーチ用（V1 Pro）。コーチが動画レッスンを販売できる | V1 Golf+ 年 $59.99【確認：公式ヘルプ】（他に年 $69.99〜$79.99 の掲載あり【二次】、2022年記事で月 $9.99【二次】）。V1 Pro 月 $59【二次・未確認に近い】 | 個人サブスク＋コーチサブスク（＋コーチの遠隔レッスン販売の場） | 継続中 | [V1 ヘルプ](https://help.v1sports.com/en/articles/2337894-what-is-v1-golf)、[Slashdot V1 Pro](https://slashdot.org/software/p/V1-Pro/) |
| **CoachNow** | 全競技のコーチ向けコミュニケーション＋動画分析 | 1ユーザー月 $24.99〜【二次】。別集計で Analyze 月 $9.99（年 $59）、PRO 月 $49.99（年 $499）、Academy 月 $89.99（年 $899）【二次】 | コーチ課金のサブスク | 継続中 | [Capterra](https://www.capterra.com/p/196441/CoachNow/)、[positioniseverything](https://www.positioniseverything.net/tools/coachnow/) |
| **Coach's Eye**（TechSmith） | 全競技のコーチ向け動画分析アプリの草分け | 【未確認】 | — | **2022年に終了**（3月31日説と9月15日説がある）。ストアから削除・クラウドアカウント閉鎖。**終了理由の公式説明は見つからず【未確認】** | [AlternativeTo](https://alternativeto.net/software/coach-s-eye/about)、[V1 の移行案内](https://swing-analysis.v1sports.com/swing-analysis/switch-from-coachs-eye) |
| **Zepp（Tennis/Golf センサー）** | ラケット・グリップに付けるセンサー | 【未確認】 | ハード買い切り＋無料アプリ | **事実上の終了**。Zepp Golf アプリは2023年に終了したとの利用者報告、Tennis アプリは「動かない・会社のサポートが消えた」とのレビュー。**公式の終了告知は見つからず【未確認】**。Blast Motion との特許訴訟で米国の野球・ソフトボール用センサーの販売を止めた経緯あり【二次】 | [Apple Discussions 2023](https://discussions.apple.com/thread/255060610)、[App Store Zepp Tennis](https://apps.apple.com/us/app/zepp-tennis/id1248208481)、[Wareable](https://www.wareable.com/zepp/zepp-baseball-softball-sensor-us-5592) |
| **Sony Smart Tennis Sensor（SSE-TN1）** | グリップエンドに付けるセンサー（2014年発売、対応ラケット限定） | 【未確認】 | ハード買い切り＋無料アプリ | **2021年9月30日でサービス・サポート終了**。サーバー同期は2020年9月30日終了、アプリ配布・対応ラケット情報の更新も停止。理由は「生産完了に伴い」【確認：ソニー公式告知】 | [ソニー公式 2021-02-15](https://smartsports.sony.net/tennis/JP/ja/support/news/20210215.html)、[同 2020-08-31](https://smartsports.sony.net/tennis/JP/ja/support/news/20200831.html) |
| **Babolat Play（センサー内蔵ラケット・POP）** | センサー内蔵ラケット（2014〜） | 【未確認】 | ハード（ラケット）＋無料アプリ | **2021年3月に販売終了、アプリは2021年12月31日まで**とする顧客向け連絡が掲示板に転載されている【二次】。公式告知は【未確認】 | [Tennis-Warehouse 掲示板](https://tt.tennis-warehouse.com/index.php?threads/babolat-pure-drive-play-racket-app-discontinued-and-rendered-useless.736762/) |
| **SPLYZA Motion**（日本） | iPhone/iPad で撮るだけの AI マーカーレス動作分析。学校の体育・探究学習の要望から開発 | **料金は公開情報で【未確認】**（学校・団体向け見積もりと見られる【推測】） | 学校・団体向け B2B と見られる【推測】 | 継続中。同社の映像振り返りツール「SPLYZA Teams」は、さいたま市の全公立中学校58校・高校3校・中等教育学校1校に導入【二次：プレスリリース】。体育・探究での教員アンケートで「使いたい」100%（n=8）【二次】 | [voix.jp（β提供開始）](https://voix.jp/biz/news/69236/)、[リセマム 2024-12](https://resemom.jp/release/prtimes/20241226/132161.html) |
| **AIスマートコーチ**（ソフトバンク、日本） | 骨格推定AIでお手本動画と比較（野球・バスケ・サッカー・ダンス等、筑波大学と開発） | 【未確認】（同社の別サービス「AI DANCE LAB」は月 1,480円【二次】） | 個人サブスクと見られる【推測】 | 2022年3月開始、2025年も継続 | [ソフトバンク 2022 プレス](https://www.softbank.jp/corp/news/press/sbkk/2022/20220331_01/)、[innovatopia](https://innovatopia.jp/tech-entertainment/tech-entertainment-news/96947/) |
| **Tennis AI ほか新興のテニスAIアプリ** | テニスのストローク解析 | Tennis AI：Premium 月 $9.99・年 $89.99、**単発解析 $1.99**（App Store）。別地域で「月 €9.99＝動画解析20本＋リアルタイム無制限」【二次】。生徒を3人招待でコーチ2か月無料 | 個人サブスク＋**都度課金**＋コーチ招待 | 継続中（2026年） | [App Store Tennis AI](https://apps.apple.com/us/app/id6738391148) |

### 1.2 評価されている点・不満（レビューから）

- **SwingVision**：自動のハイライト・空き時間カット・ライン判定は評価。不満は「録画失敗・不安定」「サーブの追跡ミス・ショットの分類ミス」「信頼性の割に高い」。App Store 評価は約4.7（約4,400件）【二次】。会社は「ライン10cm以内で97%正確」と主張（独立検証ではない）【二次】。出典：[marlvel.ai](https://marlvel.ai/apps/com-mangolytics-swing/reviews)、[appshunter](https://appshunter.io/ios/app/989461317/reviews)、[Tennis.com](https://www.tennis.com/news/articles/fair-play-swingvision-puts-its-electronic-line-calling-to-the-test-in-tournament-play)。
- **Sportsbox AI**：コーチ（PGA プロ等）から「生徒の上達が早くなる」と好評。不満は Android 版の使い勝手。自動集計では肯定 65.9%／否定 34.1%（約3,363件）【二次】。出典：[justuseapp](https://justuseapp.com/en/app/1578921026/sportsbox-3d-golf/reviews)。
- **OnForm・Dartfish・CoachNow・V1** の具体的なレビューの傾向は【未確認】（検索で拾えなかった）。
- **共通の傾向【推測】**：評価は「撮るだけで自動で出る手軽さ」「コーチが見せやすい比較・描画」に集まり、不満は「精度・安定性に対する価格」に集まる。SwingLab にとっては、2D推定の限界を正直に出す方針（信頼度が低いときは出さない）が「精度の割に高い」不満を避ける材料になりうる。

### 1.3 撤退・終了から読み取れること

- **センサー系は軒並み撤退**：Sony（2021年9月にサービス終了、理由は生産完了）【確認】、Babolat Play（2021年に販売終了・アプリ終了と伝えられる）【二次】、Zepp（アプリが動かない・サポート消滅の報告）【二次】。いずれも**ハード買い切り＋無料アプリ**で、継続収入がなくサーバー・アプリ保守の費用だけが残る形だった【推測】。ハード不要・端末内解析の SwingLab はこの費用構造を避けやすい【推測】。
- **コーチ向け汎用動画アプリも淘汰**：Coach's Eye（2022年終了、理由未確認）、Hudl Technique（2021年に OnForm へ売却・終了）。汎用のスロー再生・描画は無料の Kinovea やスマホ標準機能と差がつきにくい【推測】。生き残りは「コーチ課金のB2B」（OnForm・CoachNow）か「AIで自動の数値を出す個人サブスク」（SwingVision・Sportsbox）に分かれている。

---

## 2. 市場規模・利用者

### 2.1 日本のテニス人口

| 指標 | 値 | 出典（年） |
|---|---|---|
| 硬式テニスの年1回以上実施率（18歳以上） | **2.4%・推計251万人**（2024年6〜7月調査）。2018年は 2.7%・286万人で低下 | 笹川スポーツ財団「スポーツライフに関する調査」を引用した [テニス白書 2026年春号（テニスベア）](https://www.tennisbear.net/quarterly-report)【二次】。SSF の原典は [スポーツライフ・データ2024](https://www.ssf.or.jp/thinktank/sports_life/datalist/2024/index.html)（本文のテニス項目は未読） |
| 日本テニス協会の推計 | 成人 2.6%・**268万人**（2022年調査）＋10代 4.0%・**44万人**（2023年調査）＝**312万人** | [JTA 令和6年度 テニス環境等実態調査 報告書（2025年3月）](https://jta-tennis.or.jp/Portals/0/resources/JTA/pdf/information/population/population_R6_jpnv6.pdf)【確認：抜粋】 |
| 過去の推移（参考） | 2012年 373万人、2014年 399万人、2016年 439万人、2019年度 343万人（定義・方法の違いがありうる） | JTA 各年度報告書・文部科学省資料【二次】 |
| 月2回以上・週1回以上の実施人口（＝スクール通いに近い層） | 報告書に項目はあるが**数値は【未確認】** | JTA 令和6年度報告書 |
| 令和7年度版（2026年3月頃）の推計 | **【未確認】**（ファイルの存在のみ確認） | [JTA R7](https://www.jta-tennis.or.jp/Portals/0/resources/JTA/pdf/information/population/population_R7_jpnv7.pdf) |

### 2.2 テニススクール・コーチ・ジュニア（日本）

- **テニス事業者数**：JTA の調査で、日本テニス事業協会の協力のもと全国のテニス事業者 **816事業所**に調査票を送付（2020年度は455回答、提供サービスは「テニススクール」が 82.4%で最多）【二次：JTA報告書の抜粋】。**816は「調査対象」であり全国の総数ではない**。全国のスクール総数は【未確認】。
- 古い公的統計（参考）：経済産業省「特定サービス産業実態調査」（平成13年＝2001年）でテニス場の約6割がスクール併設、規模は小さい事業所が中心（就業者1〜4人が46.9%）。テニススクール専業は対象外【二次】。[METI h13](https://www.meti.go.jp/statistics/tyo/tokusabizi/result-2/h13/pdf/h13-t-12.pdf)。
- コロナ禍：2021年2〜3月の JTA 調査で事業経営に変化ありが 76.5%、うち約6割が会員・生徒数が減少【二次】。[Number](https://number.bunshun.jp/articles/-/848391)。
- **コーチ数（日本）**：JTA 報告書に「公認指導者 登録者数」の項目はあるが**数値は【未確認】**。日本スポーツ協会の公認テニスコーチ数も【未確認】。
- **ジュニア**：10代の硬式テニス実施者 推計44万人（2023年調査、上記JTA）。中体連のソフトテニス部員数・高体連の硬式テニス部員数の全国値は【未確認】。
- **スクールの価格（受講料）**：口コミサイトで「1回 2,000〜4,000円前後」【二次・掲載日不明】。週1回なら月8,000〜20,000円程度【推測：上の数字からの概算】。小学生のテニスは月謝 4,000〜8,000円程度とする記事【二次】。出典：[みん評](https://minhyo.jp/tennis-naraigoto)、[ファイナンシャルフィールド](https://financial-field.com/living/entry-329208)。料金改定（値上げ）の告知も出ている（例：2027年1月から、諸経費の高騰を理由）【二次】。

### 2.3 海外（ITF Global Tennis Report 2024）

- 世界のテニス人口 **約1億600万人**（2019年の8,440万人から 25.6%増）。女性比率 40.3%。**コーチ 17万5千人超**（13.6%増、女性 24.3%）。コート 698,034面（屋外 91.2%）。アジアが最大で **3,530万人（世界の33.4%）**。199か国のデータ、2024年11月28日公表、次回は2028年【二次：ITF ニュースと報道の抜粋】。
- クラブ数は 2021年版で 115,584【二次】。2024年版のクラブ数は【未確認】。**日本単独の数値（ITF版）は【未確認】**。
- 出典：[ITF ニュース 2024](https://www.itftennis.com/en/news-and-media/articles/itf-global-tennis-report-participation-hits-106-million-in-five-years/)、[Tennis Tour Talk](https://tennistourtalk.com/116526/itf-global-tennis-report-reveals-worldwide-tennis-participation-surges-to-106-million)、[SGI Europe](https://www.sgieurope.com/tennis-players-in-the-world-rise-above-100-million-for-the-first-time/112067.article)、[ITF 2021版](https://www.itftennis.com/en/news-and-media/articles/tennis-participation-increases-as-itf-publishes-new-data-in-the-itf-global-tennis-report-2021/)。

### 2.4 周辺市場（怪我・身体ケア）

- **接骨院・鍼灸院・マッサージ院市場**：2023年 **9,850億円**（前年比3.0%増）【二次：矢野経済研究所の発表】。[矢野経済研究所 2024年版](https://www.yano.co.jp/market_reports/C66101400)。
- **柔道整復の施術所**：厚労省の経営実態調査（令和7年11〜12月）の対象が約19,000施術所（主要団体所属分で、全数ではない）【二次】。全施術所数・柔道整復師数・理学療法士数は【未確認】。[厚労省資料](https://www.mhlw.go.jp/content/12404000/001681193.pdf)。
- **学校管理下のけが**：日本スポーツ振興センター（JSC）の災害共済給付で、2023年度の負傷率（負傷者数÷加入者数）は中学校 7.1%、高校等 5.7%、小学校 4.3%【二次：JSC資料を整理した第三者資料】。災害発生件数は約83万件（令和3年度）【二次】。**テニス（硬式・ソフト）の部活動の件数は【未確認】**。[JSC 令和6年版](https://jpnsport.go.jp/anzen/Portals/0/anzen/anzen_school/R6_gakko_kanrika_saigai/R6-01.pdf)。
- アスレティックトレーナー数、スポーツ障害予防サービスの市場規模は【未確認】。

---

## 3. 需要の手がかり

### 3.1 継続課金（サブスク）の継続率・解約の傾向

- RevenueCat の調査（2025年版、7.5万アプリ超）：年額プランの継続率の中央値は 47.1%→**44.1%**に低下【二次：第三者の要約】。**年額サブスクの約30%が最初の1か月で解約**（全カテゴリ）【二次】。高価格の月額プランは1年後の継続 **6.7%**（全カテゴリ）【二次】。ヘルス＆フィットネスは月額が多く（68%）、返金率が高い（4.71%）【二次】。
- 同 2026年版では「ヘルス＆フィットネスの年次継続 86.4%」との記載があるが、**定義が不明で上の数字と大きく食い違う【未確認】**。
- 出典：[RevenueCat State of Subscription Apps 2025](https://www.revenuecat.com/state-of-subscription-apps-2025)、[同 2026](https://www.revenuecat.com/state-of-subscription-apps)、[arpubrothers 要約](https://arpubrothers.com/blog/2025-saas-mobile-apps-trends/)。
- **SwingLab への含意【推測】**：「動画1本を解析するだけ」の使い方は利用頻度が低く（練習の節目・フォーム改造の前後）、月額の継続は弱くなりやすい。継続の理由は「解析」そのものより「コーチとのやりとり・前回との比較」側に置くほうが筋がよい。

### 3.2 センサー製品の撤退

1.3 のとおり、Sony・Babolat・Zepp のテニスセンサーは2021年前後にそろって終了・機能停止。**「数値が出るだけ」の個人向けハードは継続収入を作れなかった**ことを示す材料【推測】。一方、SwingVision はハード不要・サブスクで ARR $4M超・有料会員2万人超を主張【二次・自社主張】しており、**テニスの個人向け分析サブスクの世界的な上限の目安**として見る（数字は自社主張）。

### 3.3 動画添削（コーチに動画を送って見てもらう）の価格と需要

| 例 | 価格 | 出典 |
|---|---|---|
| テニス：個人コーチの動画添削「1コインアドバイス」 | **1回500円** | [peraichi LP](https://peraichi.com/landing_pages/view/dfg3l/)（掲載年不明）【二次】 |
| テニス：ココナラのフォーム改善（動画を送って助言） | **1,000円〜**の出品あり。別出品で有料オプション1,500円 | [ココナラ カテゴリ](https://coconala.com/categories/170/40)、[出品例](https://coconala.com/services/4336903)（2026確認）【二次】 |
| テニス：試合動画の分析レポート（スタッツ＋改善点） | 3,000円 | [ココナラ](https://coconala.com/services/4307673)【二次】 |
| テニス：試合動画の編集・分析「Tennis Analyzer」 | 個人月会費 2,200円、1動画編集 2,200円、年一括 24,200円（更新時期不明） | [tennis-analyzer2020.com](https://tennis-analyzer2020.com/cp/)【二次】 |
| ゴルフ：個人コーチの Zoom レッスン | 7,700円（ライブ。添削ではない） | [jicoo](https://www.jicoo.com/t/K_fs7EpkXJS_/e/zoom-50pre-session)【二次】 |
| ゴルフ：計測機器つき個室レッスン（GOLFTEC） | 124,850円／10回〜 | [aumo](https://aumo.jp/articles/4146142)【二次】 |

- 傾向【推測】：日本の個人間の動画添削は **1本 500〜3,000円**の価格帯に集まり、安い。つまり「コーチの目で見てもらう1回」の価値は数千円以下で値付けされている。SwingLab の単発解析を有料にするなら、この相場が上限の目安になる。
- ゴルフの動画レッスン・オンラインレッスンの**市場規模（金額）は【未確認】**（矢野経済研究所の公開情報はゴルフ用品市場 2025年 2,956億円のみ【二次】、[矢野経済研究所](https://www.yano.co.jp/press-release/show/press_id/4232)）。
- 海外では V1 が「コーチが動画レッスンを販売できる場」を持ち、コーチ課金と組み合わせている【二次】。

### 3.4 怪我予防を前面に出した商品の売れ方（ジュニア・部活・学校）

- **野球肘検診**（成長期の肘の障害を早期に見つける検診）は、神戸などで**無料・ボランティア・寄付・協賛で運営**されている例が中心。兵庫では以前1,000人規模だったが縮小したと報道【二次】。**有料の民間検診の価格・保護者の支払い意欲は【未確認】**。出典：[BASEBALL KING](https://baseballking.jp/yakyuiku/214214)。
  - 含意【推測】：「子どもの怪我予防」は大事だと思われているが、日本では**公的・ボランティアの無料の取り組みとして提供される文化**があり、保護者への直接課金の根拠は弱い。課金するなら「スクールの付加価値（月謝の中に含める）」の形が受け入れられやすい。
- **学校・部活動**：SPLYZA（SPLYZA Teams・Motion）は自治体単位の一括導入（さいたま市の中学58校など）で広がっている【二次】。NTT西日本が中高生のソフトテニス部向けにAI練習システムを開発中と報道【二次】（[ニュースイッチ](https://newswitch.jp/p/10910)）。学校向けは**自治体・学校単位の契約で、怪我予防より「探究学習・体育・部活の指導支援」として売られている**【推測】。
- 海外の医療側の例：UW Health の Tennis Clinic は「サーブの動作のビデオ分析」を60分の受診に含める（価格は【未確認】）【二次】。[UW Health](https://uwhealth.org/treatments/tennis-players-clinic)。
- **怪我予防そのものを主機能にした有料のテニス動作解析アプリは、今回の検索では見つからなかった**（見つかったのはパフォーマンス系のみ）【未確認＝空白の可能性】。空白か、需要がないかは区別できない【推測】。

---

## 4. 価格の相場感

| 区分 | 相場（確認できた範囲） | 主な根拠 |
|---|---|---|
| **個人向けスポーツ分析アプリ** | 月 $9.99〜$15.99、年 $59.99〜$179.99。単発解析 $1.99 の例 | SwingVision 年$179.99/月$14.99、Sportsbox Player 年$109.99/月$15.99、V1 Golf+ 年$59.99、Tennis AI 月$9.99/年$89.99/単発$1.99（いずれも上表） |
| 同・日本のAI骨格アプリ | 月 1,480円（AI DANCE LAB）の例。ゴルフの国内AIアプリは月額の金額【未確認】 | [innovatopia](https://innovatopia.jp/tech-entertainment/tech-entertainment-news/96947/)【二次】 |
| **コーチ向けツール（コーチ1人あたり月額）** | **月 $25〜$80 程度**（OnForm Coach $29.99、CoachNow $24.99〜$49.99、V1 Pro $59、Sportsbox 3D Pro $79.99） | 上表【二次】 |
| **スクール・クラブ向け（施設単位）** | OnForm Academy（コーチ3名）月 $69.99〜$79.99、CoachNow Academy 月 $89.99、Hudl 1チーム年 $400〜$1,600。常設カメラ（PlaySight）は見積もり | 上表 |
| **動画添削（1本あたり、日本）** | **500〜3,000円**（テニス）。ライブのオンラインレッスンは 7,700円の例 | 3.3 |
| 参考：スクールの受講料 | 1回 2,000〜4,000円（口コミ） | 2.2 |
| 参考：センサー（ハード） | HackMotion $345〜$985（ソフト段階込み） | 上表 |

- 【推測】SwingLab の48K内での価値は「月謝 1万円前後の会員に対する付加価値」として測るのが現実的。スクール単位で考えると、海外のコーチ向けツール（コーチ1人 月$25〜$80）の水準が「スクールが外部ツールに払う額」の参考になる。

---

## 5. 法規・プラットフォーム

### 5.1 ストア手数料（日本、2026年12月時点の検索結果）

**Apple（App Store、日本のストア、iOS 26.2 以降。2025年12月17日発表・18日施行）**【二次：複数報道。Apple Newsroom・開発者ページの存在は確認、料率の本文は原典未読】
- App Store 経由（Apple の課金）：**手数料 21%＋決済処理 5%＝26%**。**小規模事業者プログラム（Small Business Program）参加者は 10%＋5%＝15%**。自動更新サブスクの2年目以降も 10% 扱いとの記載あり。
- アプリ内の代替決済（他社決済）：21%（小規模事業者 10%）＋決済会社の手数料。
- アプリから自社サイトへのリンクで購入：**15%**（小規模事業者 10%）。
- App Store 以外の代替ストアでの配布：5%（Core Technology Commission）。
- 出典：[Apple Newsroom 2025-12](https://www.apple.com/newsroom/2025/12/apple-announces-changes-to-ios-in-japan/)、[Apple Developer: Japan payment options](https://developer.apple.com/support/payment-options-on-the-app-store-in-japan)、[MacRumors 2025-12-17](https://www.macrumors.com/2025/12/17/japan-app-store-feature-updates/)、[9to5Mac](https://9to5mac.com/2025/12/17/apple-announces-sweeping-app-store-and-iphone-changes-in-japan/)、[Devoria](https://devoria.fr/en/blog/japan-app-store-alternative-payment-commissions)。
- 世界共通の従来ルール（参考）：通常30%、小規模事業者プログラム・2年目以降のサブスクは15%【一般に知られた従来の規定。今回原典未確認】。

**Google（Google Play）**【二次：食い違いあり】
- 従来：年間売上 $1M までは 15%、自動更新サブスクは 15%（売上に関係なく）【確認：Play Console ヘルプの抜粋】。[Play Console ヘルプ](https://support.google.com/googleplay/android-developer/answer/112622)。
- 日本（スマホ新法対応）：2025年12月の施行時、代替決済（ユーザー選択型）は通常より4%低い（30%→26%）、外部リンク決済プログラムは 20%（リンクから24時間以内の購入が対象）との報道【二次】。**2026年9月30日から日本で新しい手数料体系（新規インストール20%・既存インストール25%・サブスク10%＋課金手数料5%）とする記載がある**【二次・要確認】。外部決済プログラムは2027年3月31日で終わり「ビリング選択プログラム」へ移行との記載【二次】。
- 出典：[ケータイ Watch](https://k-tai.watch.impress.co.jp/docs/column/value/2074126.html)、[日経クロステック](https://xtech.nikkei.com/atcl/nxt/column/18/00001/11363/)、[RevenueCat JP](https://www.revenuecat.com/jp/blog/engineering/new-smartphone-law)、[Coda](https://www.coda.co/blog/japan-msca-law-d2c-monetization/)。**Google の料率は原典（Play Console ヘルプの日本向けページ）で必ず確認する**。

**スマホ新法（スマートフォンにおいて利用される特定ソフトウェアに係る競争の促進に関する法律）**：2025年12月18日全面施行。Apple・Google とも日本で代替ストア・外部決済・外部リンクを受け入れたが、それぞれに手数料を設けたため「最大26%で競争は遠のく」との評価もある【二次】。

**SwingLab への含意【推測】**
- 48K 会員向けの課金は、**アプリ外（スクールの月謝・会員ページ・courtbase の決済）で受け取り、アプリはログインして使うだけ**にすれば、ストア手数料の対象外にできる可能性がある（Apple は従来から「他で購入したものを使うアプリ（リーダー型等）」や B2B の扱いに規定がある）。ただし**アプリ内で購入を促すリンクやボタンを置くと手数料・審査の対象**になる。どの形が許されるかはガイドラインの原文で確認が必要【未確認】。
- アプリ内で一般向けに課金するなら、小規模事業者プログラム（年売上 $1M 以下）に入れば Apple は 15%（日本・IAP）。

### 5.2 医療機器プログラムにあたらない範囲での「怪我予防」訴求

- 厚労省「**プログラムの医療機器該当性に関するガイドライン**」（2021年3月31日策定、**2023年3月31日一部改正**）。改正で ①フローチャートの精緻化、②**疾病リスクを表示するプログラムのフローチャート（別紙2）を新設**、③判断事例の大幅追加、④**医療機器に当たらないプログラムの標ぼう（宣伝）の留意事項を追記**【確認：通知・PMDA掲載版の抜粋】。[PMDA 掲載ガイドライン](https://www.pmda.go.jp/files/000240233.pdf)、[厚労省 改正通知](https://mhlw.go.jp/web/t_doc?amp=&amp=&dataId=00tc7534&dataType=1&pageNo=1)、[森・濱田松本 解説 2023](https://www.morihamada.com/sites/default/files/newsletters/newsletters/pdf/20230403-031659.pdf)。
  - 医療機器に当たらない典型例として「**スポーツのトレーニング管理等、医療・健康以外を目的とするプログラム**」「日常の運動を監視して傾向を追跡し、行動提案を行うプログラム」が挙げられている【二次：解説記事・経産省資料】。[MedDevice薬事ポータル](https://blog.rso.or.jp/%E3%83%97%E3%83%AD%E3%82%B0%E3%83%A9%E3%83%A0%E3%81%AE%E5%8C%BB%E7%99%82%E6%A9%9F%E5%99%A8%E8%A9%B2%E5%BD%93%E6%80%A7%E3%81%AB%E9%96%A2%E3%81%99%E3%82%8B%E3%82%AC%E3%82%A4%E3%83%89%E3%83%A9%E3%82%A4/)、[経産省 行動変容ガイドライン2023](https://www.meti.go.jp/policy/mono_info_service/healthcare/202303.55.pdf)。
  - 一方、「**疾病の治療・予防方針の決定の支援を目的とするもの**」は医療機器に当たるとされる【二次】。別紙2は「入力情報から現在・将来の**疾病**発症リスクや重症度を表示するプログラム」が対象【二次】。
  - 【推測】SwingLab の「怪我につながりやすい動きの傾向」は**疾病（障害名）の発症リスクを出さず、動作（フォーム）の特徴を示す**限り、スポーツのトレーニング目的として非該当の側に置ける可能性が高い。ただし「テニス肘のリスク判定」「腰椎分離症の予防」のように**病名＋リスク・予防**を結びつけると別紙2の検討対象に入りうる。最終判断は専門家確認（brief の CEO 決定どおり）。
- **薬機法の広告規制**：医療機器・医薬品の定義は「疾病の診断、治療又は**予防**に使用されることが目的」。雑品（医療機器でない物）に医療機器的な効能（疾病の予防など）をうたうと未承認医療機器の広告（薬機法68条）にあたりうる【二次：静岡県・東京都の案内】。[静岡県](https://www.pref.shizuoka.jp/kenkofukushi/eiseiyakuji/yakuji/1003159/1025361.html)、[東京都 雑貨の広告](https://www.hokeniryo.metro.tokyo.lg.jp/documents/d/hokeniryo/zakka)。都道府県の薬務課に事前相談の窓口がある（東京都は予約制）【二次】。
  - 【推測】ストア掲載文・広告で「怪我予防」「障害予防」をキャッチコピーにするのは避け、product-spec §8.4 のとおり「怪我につながりやすいと報告されている動きの傾向」「フォームの確認」にとどめるのが安全。**怪我予防を前面に出す売り方は、法規の面でも制約が大きい**。
- **App Store 審査ガイドライン 1.4.1**：不正確なデータを出しうる医療系アプリ、診断・治療に使われうるアプリは厳しく審査される。健康の測定の精度をうたうなら、データと方法を開示する必要があり、検証できなければ却下。健康・医療の推奨には適切な引用が求められた事例。**「ウェルネスのみ」と主張しても 1.4.1 で却下され規制当局の承認を求められた開発者の報告がある**【二次：開発者フォーラム】。[App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)、[Developer Forums thread 807508](https://developer.apple.com/forums/thread/807508)。
  - 【推測】論文の根拠を画面で示す SwingLab の方針（evidence.md・rules.json）は、1.4.1 の「方法の開示・引用」に沿う。逆に「精度◯%」などの数値をストアでうたうと検証を求められる。

---

## 6. 収益化の判断に効く事実トップ10

1. **センサー系のテニス分析はそろって撤退した**：Sony Smart Tennis Sensor は「生産完了に伴い」2021年9月30日でサービス終了【確認：ソニー公式】、Babolat Play は2021年に販売・アプリ終了と伝えられ【二次】、Zepp もサポートが消えたとの報告【二次】。ハード買い切り＋無料アプリでは続かなかった。
2. **テニスの個人向け分析サブスクで最大級の SwingVision でも、有料会員2万人超・ARR $4M超（自社主張）、2024年売上推計 $2.5M（CB Insights）**【二次】。価格は年 $179.99【確認】。世界1億600万人のテニス人口【二次：ITF 2024】に対して小さく、個人課金だけで大きな事業にするのは難しい。
3. **日本の硬式テニス人口は約251万人（18歳以上、2024年、実施率2.4%で低下傾向）**【二次：SSF引用】、JTA 推計で成人268万＋10代44万＝312万人【確認：抜粋】。月2回以上など継続層の数は【未確認】で、課金対象の母数はさらに小さい。
4. **汎用のコーチ向け動画アプリは淘汰された**：Coach's Eye（2022年終了）、Hudl Technique（2021年に OnForm へ売却・終了）。無料の Kinovea もある。「描画・スロー」だけでは課金の差別化にならない。
5. **生き残っている収益モデルは「コーチ1人あたり月額」（OnForm $29.99、CoachNow $24.99〜、V1 Pro $59、Sportsbox Pro $79.99）**【二次】と施設・チーム単位の年額（Hudl 1チーム年 $400〜$1,600）【確認】。SwingLab の「コーチと会員が同じ画面で相談」はこの型に近い。
6. **日本の動画添削は1本 500〜3,000円と安い**【二次】。単発解析を有料にするなら上限は数百円〜千円台と見るべき【推測】。海外にも単発 $1.99 の例（Tennis AI）【二次】。
7. **サブスクの継続は弱い**：年額プランの継続率中央値 44.1%、年額の約30%が初月に解約、高額月額の1年継続 6.7%（全カテゴリ）【二次：RevenueCat 2025】。年に数回しか撮らない「1本解析」の用途は特に不利【推測】。
8. **ストア手数料は日本で変わった**：Apple は IAP 26%（小規模事業者 15%）、外部リンク購入 15%（同 10%）【二次：2025年12月施行】。Google も日本で2026年9月から新体系（要確認）。**スクールの月謝・courtbase 側で受け取る形なら手数料を避けられる可能性**があるが、アプリ内で購入を誘導すると対象になる【推測・要原典確認】。
9. **「怪我予防」を前面に出すと法規の制約が大きい**：疾病の「予防」をうたうと薬機法の医療機器的効能の広告にあたりうる【二次】。厚労省ガイドライン（2023年改正）は「疾病リスクを表示するプログラム」の判断表を新設し、「予防方針の決定の支援」は医療機器にあたるとされる【二次】。App Store 1.4.1 でも厳しく見られる【二次】。売り文句は「フォームの確認」に寄せる必要がある。
10. **日本では子どもの怪我予防は「無料・ボランティア・学校単位」で提供される例が多い**：野球肘検診は無料・寄付・協賛で運営【二次】、学校向けは SPLYZA のように自治体単位の一括導入【二次】。保護者への直接課金の根拠は今回見つからなかった【未確認】。**スクールの付加価値（月謝に含める・ジュニア育成コースの差別化）として使う形が、事実と最も整合する**【推測】。

---

## 7. 確認できなかったこと（次に調べるなら）

- テニススクールの全国総数、スクール在籍者数、公認コーチ数（JTA 報告書の該当ページ、日本テニス事業協会）。
- JTA 令和7年度報告書の最新推計、月2回以上・週1回以上の実施人口。
- ITF Global Tennis Report 2024 の日本の数値（players・coaches・clubs）。
- 中体連ソフトテニス・高体連テニスの部員数、JSC の災害共済給付のテニス別件数。
- SPLYZA Motion・AIスマートコーチの料金。SwingVision・Sportsbox の日本の円建て価格。
- Coach's Eye・Zepp・Babolat Play の終了理由の公式説明。
- OnForm・CoachNow・Dartfish のレビュー傾向。
- ゴルフの動画レッスン・オンラインレッスンの市場規模。
- 保護者が「子どもの怪我予防」に払う額の調査。
- Google Play の日本の現行手数料（2026年9月改定後）と、Apple の「アプリ外で購入したものを使う」場合の扱い（ガイドライン原文）。
- 上記の多くは WebFetch が使えれば原典で確認できる見込み（今回、itftennis.com・jta-tennis.or.jp の取得はネットワーク設定で遮断された）。
