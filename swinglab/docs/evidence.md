# SwingLab 判定の根拠（evidence.md）

研究・分析部 作成 / 2026-12-06 / 対応する判定ルール: `app/src/analysis/rules.json`（version 1.0.0）

## 0. この文書の読み方と約束

- **【論文】** と書いた行は論文が示した事実で、数値は論文（または抄録）のまま書く。
- **【アプリ目安】** と書いた行は、SwingLab が 2D スマホ動画の姿勢推定用に置いた値で、論文の数値ではない。両者を混ぜて使わないこと。
- アプリが伝えるのは「怪我につながりやすいと報告されている動きの傾向」までで、診断ではない。痛みがある場合は医療機関への相談をすすめる。
- 目安値はすべて **暫定値（v1.0.0）**。コーチがラベルを付けた実動画で検証して見直す前提で置いている（→ 9章）。

### 0.1 引用の確認方法について（重要）

今回の調査環境では、PubMed・doi.org・出版社サイトへの**直接アクセスがネットワーク設定で遮断**されていた（WebFetch が名前解決できず失敗）。そのため確認はすべて **Web 検索エンジンの結果（PubMed / PMC / 出版社 / 大学リポジトリ / 文献データベースのページの索引・抄録の抜粋）** によって行った。

- 「書誌確認」= 著者・年・題名・誌名・巻号・ページ・DOI が、検索結果に出た PubMed / PMC / 出版社 / 大学リポジトリ等の記載と一致したもの。
- 「内容確認」= 抄録（または PMC 全文の表）の抜粋で主張・数値を確認したもの。**全文を読めたものはない**。数値の一部は「後続論文による引用（二次資料）」でしか確認できておらず、その場合は明記した。
- 品質・検証部には、ネットワークが許可された環境で DOI を解決し、下表の数値を原典で照合することを依頼したい（9章）。

---

## 1. 確認した文献の一覧

`rules.json` の `references` に入れたのは、下表で「DOI確認」が ○ のものだけ（`verified: true`）。

| id | 文献 | DOI | 確認した方法 | rules.json |
|---|---|---|---|---|
| elliott2006 | Elliott B. Biomechanics and tennis. *Br J Sports Med* 2006;40(5):392-396 | 10.1136/bjsm.2005.023150 | 書誌: BJSM 記事ページ・Ovid・British Library の索引。内容: 抄録（総説。技術と怪我の力学的原因を論じる） | ○ |
| elliott2003 | Elliott B, Fleisig G, Nicholls R, Escamilla R. Technique effects on upper limb loading in the tennis serve. *J Sci Med Sport* 2003;6(1):76-87 | 10.1016/S1440-2440(03)80011-7 | 書誌: ScienceDirect・UWA リポジトリの索引。内容: 抄録の抜粋（Stanford 掲載 PDF ほか） | ○ |
| fleisig2003 | Fleisig G, Nicholls R, Elliott B, Escamilla R. Kinematics used by world class tennis players to produce high-velocity serves. *Sports Biomech* 2003;2(1):51-64 | 10.1080/14763140308522807 | 書誌: UWA リポジトリ・ResearchGate の索引（DOI は ResearchGate の抜粋）。内容: 抄録の目的と結論のみ。**角度・角速度の数値は確認できず** | ○（数値は使わない） |
| elliott1995 | Elliott B, Marshall RN, Noffal GJ. Contributions of upper limb segment rotations during the power serve in tennis. *J Appl Biomech* 1995;11(4):433-442 | 10.1123/jab.11.4.433 | 書誌: BISp-SURF の索引。内容: 「上腕内旋がラケット前方速度の約54%」は**後続論文による引用（二次資料）**で確認 | ○ |
| marshall2000 | Marshall RN, Elliott BC. Long-axis rotation: the missing link in proximal-to-distal segmental sequencing. *J Sports Sci* 2000;18(4):247-254 | 10.1080/026404100364983 | 書誌: PRIME PubMed（PMID 10824641）・ResearchGate の索引。内容: 抄録 | ○ |
| reid2008 | Reid M, Elliott B, Alderson J. Lower-limb coordination and shoulder joint mechanics in the tennis serve. *Med Sci Sports Exerc* 2008;40(2):308-315 | 未確認 | 書誌: 文献データベース（lida.sport-iat.de）と他論文の文献リスト。内容: 抄録。**DOI を検索結果で確認できなかった** | ×（本文のみ） |
| martin2013 | Martin C, et al. Professional tennis players' serve: correlation between segmental angular momentums and ball velocity. *Sports Biomech* 2013;12(1) | 10.1080/14763141.2012.734321 | 書誌: 出版社（Taylor & Francis）ページの索引・PubMed 23724603 の検索結果。**著者全員とページは確認できず**。内容: 抄録の要約 | ○ |
| martin2014sjmss | Martin C, Bideau B, Ropars M, Delamarche P, Kulpa R. Upper limb joint kinetic analysis during tennis serve: assessment of competitive level on efficiency and injury risks. *Scand J Med Sci Sports* 2014;24 | 10.1111/sms.12043 | 書誌: HAL 由来の図書館目録・zendy の索引。**候補にあった「2013 Sports Biomech」ではなく、この誌の 2014 年（オンライン 2013 年）だった**。ページは確認できず。内容: 抄録 | ○ |
| martin2014ajsm | Martin C, Bideau B, Bideau N, Nicolas G, Delamarche P, Kulpa R. Energy flow analysis during the tennis serve: comparison between injured and noninjured tennis players. *Am J Sports Med* 2014;42(11):2751-2760 | 10.1177/0363546514547173 | 書誌: HAL・British Library・QxMD（PMID 25167995）の索引。内容: 抄録 | ○ |
| touzard2019 | Touzard P, Kulpa R, Bideau B, Montalvan B, Martin C. Biomechanical analysis of the "waiter's serve" on upper limb loads in young elite tennis players. *Eur J Sport Sci* 2019;19(6):765-773 | 10.1080/17461391.2018.1539527 | 書誌: HAL・BISp-SURF・British Library の索引。内容: 抄録 | ○ |
| campbell2013 | Campbell A, Straker L, O'Sullivan P, Elliott B, Reid M. Lumbar loading in the elite adolescent tennis serve: link to low back pain. *Med Sci Sports Exerc* 2013;45(8):1562-1568 | 10.1249/MSS.0b013e31828bea5e | 書誌: Curtin 大学リポジトリの索引。内容: 抄録の抜粋 | ○ |
| chow2009 | Chow JW, Park SA, Tillman MD. Lower trunk kinematics and muscle activity during different types of tennis serves. *Sports Med Arthrosc Rehabil Ther Technol* 2009;1:24 | 10.1186/1758-2555-1-24 | 書誌: PMC2770553・BMC の索引。内容: 抄録と表2の抜粋 | ○ |
| connolly2021 | Connolly M, et al. Effects of lumbar spine abnormality and serve types on lumbar kinematics in elite adolescent tennis players. *Sports Med Open* 2021 | 10.1186/s40798-020-00295-2 | 書誌: Springer・PMC7801574 の索引（巻・論文番号は確認できず）。内容: 抄録 | ○ |
| kibler1995 | Kibler WB. Biomechanical analysis of the shoulder during tennis activities. *Clin Sports Med* 1995;14(1):79-85 | 未確認 | 書誌: 他論文の文献リスト（PMID 7712559）のみ。内容: 「脚・股関節・体幹で運動エネルギーの51%、力の54%」は**二次資料（総説）による引用**でしか確認できず | ×（本文のみ） |
| kibler2004 | Kibler WB, Sciascia A. Kinetic chain contributions to elbow function and dysfunction in sports. *Clin Sports Med* 2004;23(4):545-552 | 10.1016/j.csm.2004.04.010 | 書誌: EM-Consulte（出版社系）・QxMD の索引。内容: 抄録 | ○ |
| kibler2006 | Kibler WB, Press J, Sciascia A. The role of core stability in athletic function. *Sports Med* 2006;36(3):189-198 | 10.2165/00007256-200636030-00001 | 書誌: PubMed 16526831・Springer の索引。内容: 抄録 | ○ |
| putnam1993 | Putnam CA. Sequential motions of body segments in striking and throwing skills: descriptions and explanations. *J Biomech* 1993;26 Suppl 1:125-135 | 未確認 | 書誌: PubMed 8505347・Thieme の文献リスト。内容: 抄録。**DOI は検索結果で確認できなかった** | ×（本文のみ） |
| landlinger2010 | Landlinger J, Lindinger S, Stöggl T, Wagner H, Müller E. Key factors and timing patterns in the tennis forehand of different skill levels. *J Sports Sci Med* 2010;9(4):643-651 | なし（PMC3761808 / PMID 24149792） | 書誌: PMC・JSSM の索引。内容: 抄録と PMC の表2の抜粋 | ×（DOIがない誌のため本文のみ） |
| bahamonde2003 | Bahamonde RE, Knudson D. Kinetics of the upper extremity in the open and square stance tennis forehand. *J Sci Med Sport* 2003;6(1):88-101 | 10.1016/s1440-2440(03)80012-9 | 書誌: PubMed 12801214 の索引。内容: 抄録 | ○ |
| knudson2000 | Knudson D, Blackwell J. Trunk muscle activation in open stance and square stance tennis forehands. *Int J Sports Med* 2000;21(5):321-324 | 10.1055/s-2000-3776 | 書誌: Thieme・Texas State 大学リポジトリの索引。内容: 抄録 | ○ |
| blackwell1994 | Blackwell JR, Cole KJ. Wrist kinematics differ in expert and novice tennis players performing the backhand stroke: implications for tennis elbow. *J Biomech* 1994;27(5):509-516 | 10.1016/0021-9290(94)90062-0 | 書誌: QxMD（PMID 8027087）・文献データベースの索引。内容: 抄録 | ○ |
| riek1999 | Riek S, Chapman AE, Milner T. A simulation of muscle force and internal kinematics of extensor carpi radialis brevis during backhand tennis stroke: implications for injury. *Clin Biomech* 1999;14(7):477-483 | 10.1016/S0268-0033(98)90097-3 | 書誌: Sunshine Coast 大学リポジトリ・SPONET の索引（PMID 10521631）。内容: 抄録 | ○ |
| kovacs2011 | Kovacs M, Ellenbecker T. An 8-stage model for evaluating the tennis serve: implications for performance enhancement and injury prevention. *Sports Health* 2011;3(6):504-513 | 10.1177/1941738111414175 | 書誌: PMC3445225 の索引。内容: 抄録 | ○ |
| abrams2012 | Abrams GD, Renstrom PA, Safran MR. Epidemiology of musculoskeletal injury in the tennis player. *Br J Sports Med* 2012;46(7):492-498 | 10.1136/bjsports-2012-091164 | 書誌: BJSM 記事ページの索引（PMID 22554841）。内容: 抄録 | ○ |
| pluim2006 | Pluim BM, Staal JB, Windler GE, Jayanthi N. Tennis injuries: occurrence, aetiology, and prevention. *Br J Sports Med* 2006;40(5):415-423 | 10.1136/bjsm.2005.023184 | 書誌: PMC2577485 の索引（PMID 16632572）。内容: 抄録。発生率の数値は**二次資料による引用** | ○ |
| bazarevsky2020 | Bazarevsky V, et al. BlazePose: On-device real-time body pose tracking. arXiv:2006.10204 (CVPR Workshop 2020) | なし（arXiv） | arXiv の抄録ページ・Google Research ブログ | ×（査読誌でないため本文のみ） |
| wade2022 | Wade L, Needham L, McGuigan P, Bilzon J. Applications and limitations of current markerless motion capture methods for clinical gait biomechanics. *PeerJ* 2022;10:e12995 | 10.7717/peerj.12995 | 書誌: PeerJ・PMC8884063・Bath 大学リポジトリの索引。内容: 抄録 | ○ |
| kusunose2023 | Kusunose M, Inui A, Nishimoto H, et al. Measurement of shoulder abduction angle with posture estimation artificial intelligence model. *Sensors* 2023;23(14):6445 | 10.3390/s23146445 | 書誌: MDPI・PMC10416158・PubMed 37514738 の索引。内容: 抄録 | ○ |

### 1.1 候補にあったが外した・扱いを変えた文献

| 候補 | 結果 |
|---|---|
| Martin et al. 2013 Sports Biomech | 2つの論文が混ざっていた可能性。① Sports Biomech 2013;12(1)「segmental angular momentums」は実在を確認して採用（martin2013）。② 「効率と怪我リスク」の論文は Scand J Med Sci Sports 2014（martin2014sjmss）だった。 |
| Martin et al. 2014 AJSM | 実在。題名は「Energy flow analysis during the tennis serve: comparison between injured and noninjured tennis players」。 |
| Reid, Elliott, Alderson 2008 | 実在・抄録確認済み。DOI を確認できなかったため `rules.json` には入れず、本文の説明にだけ使う。 |
| Kibler 1995 | 書誌（誌・巻・ページ・PMID）は文献リストで確認できたが、題名と DOI・本文を直接確認できなかった。よく引かれる「51% / 54%」は二次資料経由でしか確認できないため、**参考情報**としてのみ記載し、判定ルールの根拠にはしない。 |
| Putnam 1993 | 実在・抄録確認済み。DOI 未確認のため本文のみ。 |
| Landlinger et al. 2010 | 実在・表の数値まで確認。掲載誌に DOI がないため `rules.json` に入れられない（契約は DOI 付きのみ）。→ 9章で CEO に扱いを相談。 |
| Washabaugh et al. 2022 Gait Posture（2D 姿勢推定の精度） | 書誌（10.1016/j.gaitpost.2022.08.008）は確認したが、MediaPipe を含むか・結果の数値を確認できなかったため**使わない**。 |
| 「BlazePose の 2D 角度は IMU と 10% 以内」（Pau et al. 2021 とされるもの） | 二次資料の記述のみで原典を確認できず、**使わない**。 |

---

## 2. 運動連鎖（キネティックチェーン）

### 論文で分かっていること
- 【論文】打つ・投げる動作では、体の部位の動きは一般に近位（体幹側）から遠位（手先側）へ順に起こる。その説明には各関節のトルクだけでなく、部位どうしの相互作用を考える必要がある（putnam1993, 抄録）。
- 【論文】サーブとスカッシュのフォアでは、上腕の内旋と前腕の回内（長軸まわりの回転）のピークは遅く、肩の屈曲・外転や肘の伸展より後に来ることが多い。従来の「近位→遠位」の単純な順序だけではサーブを正確に説明できない（marshall2000, 抄録）。
- 【論文・二次資料】サーブでは上腕の内旋がインパクト時のラケット前方速度の約54%を生む（elliott1995。数値は後続論文による引用で確認）。
- 【論文】プロのサーブでは、体幹の前後軸まわりの角運動量が複数の局面で球速と有意に関連し、横軸まわりでは体幹→上腕への近位→遠位の受け渡しが見られた（martin2013, 抄録）。
- 【論文】プロは上級者より、高い球速を**より小さい関節負荷**で出しており（関節負荷 / 球速 で評価）、上級者は肩・肘の負荷が高かった（martin2014sjmss, 抄録）。
- 【論文】2シーズン追跡して怪我をした選手は、しなかった選手に比べ、サーブ時の上肢の連鎖でのエネルギーの流れの質が低く、球速が低く、肩と肘で吸収されるエネルギーの割合が高かった（martin2014ajsm, 抄録）。
- 【論文】怪我は、怪我をした場所から離れた連鎖の部位の力の発揮・調整の変化と関連することが多い。評価には離れた部位のスクリーニングを含めるべき（kibler2004, 抄録）。体幹（コア）の安定は四肢の働きの土台である（kibler2006, 抄録）。
- 【参考・二次資料】脚・股関節・体幹でサーブの運動エネルギーの51%、力の54%を作るとする Kibler（1995）の値がよく引用されるが、原典を確認できていない。
- 【論文】フォアハンドでは、エリートは上級者より骨盤と体幹の角速度のピークがインパクトに近い（骨盤: −0.075 ± 0.008 s 対 −0.093 ± 0.012 s、体幹: −0.057 ± 0.004 s 対 −0.075 ± 0.011 s、p < 0.01）。ピーク値そのものは両群で似ていた（landlinger2010, PMC の表2）。

### 2D スマホ動画で測れるか・限界
- 骨盤（両腰を結ぶ線）・体幹（両肩を結ぶ線）の**水平面での回転**は、2D 画像では奥行きが失われるため直接は測れない。MediaPipe の推定 3D（world 座標）を使うが、奥行き方向の精度は低い（7章）。
- 上腕の内旋・前腕の回内は、ランドマークが肘・手首・指先の数点しかないため**ほぼ測れない**。marshall2000 が示すとおりサーブの加速の主役はこの長軸回転なので、アプリの「順序」は**骨盤→体幹→上腕→前腕→手の“見える回転・移動”の順序**であって、サーブの力の生み方の全体ではないことを画面と文書で明示する。
- 時間分解能：30fps では1コマ33ms。landlinger2010 の群差（約18ms）はコマ間隔より小さく、**30fps では区別できない**。60fps でも1コマ約17ms で境界的。順序の判定は「どれが先か」に留め、ms 単位の比較はしない。

### アプリでの判定
- `sequence_order_score`（0〜1）で順序の正しさを、`speed_gain_ratio` で近位→遠位の速度の受け渡しを、`arm_dominance_index` で腕打ちの度合いを見る。
- 【アプリ目安】順序スコア caution < 0.8 / alert < 0.6、速度ゲイン caution < 1.1 / alert < 0.9、腕打ち caution > 0.6 / alert > 0.75。いずれも論文に数値の基準はなく、「正しい順序なら5部位の並びが崩れない（1.0）、1か所入れ替わる程度は許容、2か所以上は要確認」という考え方で置いた。**順序が崩れた＝怪我をする、ではなく「効率が落ち、肩・肘が負担を受け持ちやすい傾向」**として伝える（martin2014ajsm は相関の研究で、因果は示していない）。

---

## 3. サーブ

### 3.1 下肢（膝）と肩・肘の負荷
- 【論文】前膝を十分に曲げた群（10°を超える）は、曲げが小さい群より、肩の内旋トルクのピークが小さかった（体重×身長正規化 4.3%・55.6 Nm 対 5.6%・63.9 Nm）。曲げが小さい群は、最大外旋位での肘の内反トルクが大きかった（5.3%・60.2 Nm 対 3.9%・47.4 Nm）。著者は、バックスイング中に膝を曲げることをすべての選手にすすめている（elliott2003。数値は抄録の抜粋で確認。群の平均膝角度は抜粋で一貫しなかったため使わない）。
- 【論文】足をそろえる／引く／脚の駆動を小さくする、の3種類のサーブを比べると、技術を分けたのは後ろ脚・前脚の膝の伸展範囲と後ろ膝の伸展角速度だった。肩の関節トルクは技術間で同程度で、**異なる脚の使い方から同程度の肩の力学が生まれていた**（reid2008, 抄録）。→「脚を使わない＝必ず肩の負荷が増える」とまでは言えない。elliott2003 の結果と合わせ、**膝の曲げが極端に小さい場合を注意として扱う**のが妥当。
- 【論文】サーブは連鎖全体の部位の回転の連続であり、8段階（準備・加速・フォロースルーの3相）で評価するモデルが提案されている（kovacs2011, 抄録）。

2D での測定：真横（side）からの膝角度は、膝の曲げの面がカメラにほぼ平行なので 2D でも比較的よく測れる（7章の歩行研究で下肢の誤差は概ね 5〜9° 程度の報告）。ただし体が回るトロフィー付近では膝がカメラに対して斜めになり、角度が小さめ／大きめに写る。

【アプリ目安】`front_knee_flexion_max` caution < 15° / alert < 10°。論文の区切り（10°）を alert に使い、2D の誤差（約5°）を見込んで caution を 15° に置いた。膝の伸ばし量 `knee_extension_range` は caution < 15° / alert < 8°（論文に数値基準なし。曲げた量のほとんどを打球までに伸ばしていない場合を拾う考え方）。

### 3.2 肩：腕の位置・「ウェイターズサーブ」
- 【論文】ジュニア（12〜15歳、フランス国内上位10位）18名で、コーチが「ウェイターズサーブ」（トロフィー〜コッキングで肘が下がり、手のひらが上を向く形）と判定した群は、コッキング局面で**肩の外転が有意に小さく、手首の伸展が大きく**、上肢の関節負荷が高かった。12か月の追跡で怪我の発生に群間差はなかった（touzard2019, 抄録）。
- 【論文】世界トップ選手のサーブの関節の角度・角速度の範囲が報告されている（fleisig2003）。**今回は具体値（打球時の肩外転角など）を確認できなかった**ため、数値は使わない。

2D での測定：肩の外転（上腕と体幹の角度）は、正面／背面から見ると比較的測れるが、真横では腕が前に出た量（水平内転）と区別できない。肘が肩の線より下がっているかは、背面・正面からなら高さの比較で見やすい。肩の外旋・内旋（腕のひねり）は測れない。
参考：スマホ動画＋MediaPipe で肩外転角を測った研究では、MediaPipe 単体の角度は正確ではなく、機械学習で補正して初めてゴニオメーターと高い一致（R² = 0.988）になった（kusunose2023, 抄録）。→ 生の 2D 角度をそのまま医療的な可動域の値として見せない。

【アプリ目安】`elbow_below_shoulder_at_trophy` caution > 0.10 / alert > 0.20（体幹長比）。`shoulder_abduction_at_impact` caution < 85° / alert < 75°。打球時の外転角の論文値は確認できていないため、**後者は「腕が体から離れず低い位置で振っている」大きな崩れだけを拾う**よう低めに置き、信頼度の条件を厳しく（0.7）した。

### 3.3 腰（体幹の反り・横曲げ）— 思春期の選手
- 【論文】エリートの思春期男子選手で、キックサーブ・フラットサーブとも腰部は大きな負荷を受け、横曲げ方向の力はランニングの約8倍。フラットサーブはキックサーブより屈曲モーメントが大きかった（平均差 2.7 N·kg⁻¹）。ラケット速度や打点の位置は腰痛群と非腰痛群で差がなかった（campbell2013, 抄録）。腰痛の既往がある選手で**左側（非利き手側）への横曲げ方向の力**が大きかったと後続論文が引用している（二次資料）。
- 【論文】成人男子（上級 11 名・中上級 8 名）の腰部（中位〜下位体幹間）の角度では、上級群のほうが伸展（反り）が小さく（フラット：約 19.3° 対 27.5°）、左への横曲げが大きかった（chow2009, 抄録と表2）。反りの繰り返しは脊椎分離症の素因と一般に考えられている、と同論文は述べる。
- 【論文】エリート思春期選手で、腰椎の異常がある選手とない選手の骨盤・体幹の動きの大きさに差はなく、違いはタイミングにあった（connolly2021, 抄録）。→ **角度の大きさだけで腰の怪我を予測することはできない**。

2D での測定：体幹の反り（side view）と横への傾き（back/front view）は、両肩中点−両腰中点の線で測れる。ただしこれは**体幹全体の鉛直からの傾き**で、論文の「腰部の関節角度」（下位体幹どうしの相対角）とは別物。サーブではボールを前に打つために体全体が前・横に傾くので、傾きのすべてが腰の曲げではない。

【アプリ目安】`trunk_extension_max` caution > 25° / alert > 35°、`trunk_lateral_tilt_max` caution > 35° / alert > 45°。chow2009 の値は測り方が違うので直接は使えない。体幹全体の傾きには体ごとの傾きが含まれる分、論文の腰部角度より大きく出ると考えて置いた**暫定値**で、ジュニア（成長期）の場合は「痛みがあれば医療機関へ」の案内を必ず添える。

---

## 4. フォアハンド

- 【論文】ATP プロ 6 名と上級者 7 名の比較で、両群を分けたのは骨盤・体幹の角速度ピークの**タイミング**（2章）で、ピーク値や主な角度は似ていた。著者は骨盤と体幹の回転に注目することをすすめている（landlinger2010）。
- 【論文】オープンスタンスとスクエアスタンスで上肢（手首・肘・肩）の関節トルクを比べると、インパクトのラケット速度はスクエアがやや高く（プロ 22.3 対 21.2 m/s）、上肢のトルクは野球の投球で報告された値と同程度で、筋力の不均衡や使いすぎの怪我に関係しうる（bahamonde2003, 抄録）。「オープンスタンスは上肢の負担が大きい」という通説は支持されなかった。
- 【論文】オープン／スクエアで体幹の筋活動に差はなく、脊柱起立筋の活動が腹直筋・外腹斜筋より高かった。著者はこれを腰の怪我の増加と関連づけて論じている（knudson2000, 抄録）。
- **手首の使いすぎ（フォア）について**：今回確認できた論文の中に、フォアの手首の動きの大きさと怪我を直接結びつけた数値はなかった。そのためフォアの手首は単独の判定にせず、「腕打ち（`arm_dominance_index`）」の一部として扱う。

2D での測定：踏み込みの膝の曲げ（side view）は測れる。肩と骨盤の回転差（`hip_shoulder_separation_max`）は水平面の回転なので 2D 単独では不可、推定 3D 依存で誤差が大きい。

【アプリ目安】`hip_shoulder_separation_max` caution < 20° / alert < 10°（論文の数値基準なし、推定3Dの誤差を見込んで「ほとんど捻れていない」場合だけ拾う）、腕打ち・順序は2章と同じ。オープン／スクエアのスタンス自体は**判定しない**（bahamonde2003・knudson2000 から、スタンスで負担が増えるとは言えないため）。

---

## 5. バックハンド（片手・両手）とテニス肘

- 【論文】初心者 8 名と熟練者 8 名の片手バックハンドで、熟練者は手首を伸展位（中間位から約 23°、0.41 rad）で、さらに伸展へ動きながら打球した。初心者は手首を屈曲位（約 13°、0.22 rad）で、さらに屈曲へ動きながら打球し、手首伸筋が打球中ずっと**伸ばされながら力を出す（エキセントリック）収縮**をしていた。これが初心者のテニス肘（外側上顆炎）に関係しうる（blackwell1994, 抄録）。
- 【論文】筋モデルのシミュレーションで、初心者の打ち方では短橈側手根伸筋（ECRB）に大きなエキセントリック収縮が生じ、繰り返しの微小損傷とテニス肘につながりうる。上級者の打ち方ではそれが減る（riek1999, 抄録）。
- 【論文】疫学：テニス肘のような慢性の使いすぎ障害はレクリエーション選手の上肢に多く、肩の痛みは高いレベルの選手に多い（abrams2012, 抄録）。
- 注意：後続の小規模研究（3名）では初心者でも打球時に手首が伸展していた例があり、「技能レベルだけでテニス肘のなりやすさは決まらない」とされる（検索で確認した Loughborough 大学の研究。被験者が少なく本調査では根拠に使わない）。
- 両手バックハンド：今回、両手バックハンドの怪我との関連を数値で示した論文は確認できなかった。体幹主導の連鎖という一般原則（kibler2004, kibler2006）を当てはめ、**効率の判定のみ**とする。

2D での測定：
- 「肘から出る」（手首が肘より遅れて前に出る）量 `wrist_lead_at_impact` は、背面または側面から肘と手首の前後関係として見える。
- 手首の屈曲／伸展は、MediaPipe の手首・人差し指付け根・小指付け根の3点で前腕と手の甲の角度を出すしかなく、打球時はラケットと手が高速で動いてブレ・欠損が多い。さらに片手バックの打球時の手首の曲げの面は水平に近く、真横・真後ろのどちらからも斜めに写る。**最も信頼性の低い指標**で、信頼度の条件を最も厳しくする。

【アプリ目安】`wrist_lead_at_impact` caution > 0.15 / alert > 0.30（前腕長比。論文値なし。肘が手首より前腕長の15%以上先行していれば「肘から出ている」とみなす）。手首屈曲（提案指標 `wrist_flexion_at_impact`）caution > 0° / alert > 10°（論文：熟練者 約23°伸展、初心者 約13°屈曲。2D 誤差が10°前後ありうるため、中間位より屈曲側を注意、10°超の屈曲を要確認とした）。

---

## 6. 部位別のまとめ

| 部位 | 論文で分かっていること（要点） | 2Dで測れるか | アプリの判定（rules.json の id） |
|---|---|---|---|
| 肩 | 膝の曲げが小さいと肩内旋トルクが大きい（elliott2003）。エネルギーの流れが悪い選手は肩・肘で吸収するエネルギーが多く、怪我が多い（martin2014ajsm）。ウェイターズサーブで負荷増（touzard2019） | 外転・肘の高さは背面/正面で可。内外旋は不可 | serve_low_knee_flexion, serve_elbow_drop_at_trophy, serve_low_shoulder_abduction, serve_arm_dominant, forehand_arm_dominant |
| 肘 | 膝の曲げが小さいと肘内反トルクが大きい（elliott2003）。初心者の片手バックは手首屈曲・伸筋のエキセントリック収縮（blackwell1994, riek1999） | 肘の先行は可。肘の内反トルクは不可 | serve_low_knee_flexion_elbow, bh1_elbow_leading, bh1_arm_dominant |
| 手首 | 片手バックで熟練者は伸展位、初心者は屈曲位で打球（blackwell1994）。ウェイターズサーブで手首伸展大（touzard2019） | 困難（最も低信頼） | bh1_wrist_flexed_at_impact |
| 腰 | 思春期のサーブで大きな腰部負荷、腰痛群で非利き手側への横曲げの力が大（campbell2013）。反りの繰り返しは分離症の素因と考えられている（chow2009） | 体幹全体の傾きは可、腰部の関節角は不可 | serve_trunk_extension, serve_trunk_lateral_tilt |
| 膝 | サーブで膝を曲げると上肢の負荷が下がる（elliott2003）。脚の使い方で技術が分かれる（reid2008） | 側面で可 | serve_low_knee_flexion, serve_small_knee_extension, groundstroke_low_knee_flexion |

---

## 7. 怪我の疫学

- 【論文】テニスの怪我の発生率は研究によって大きく異なる。部位は下肢が最も多く、次に上肢、体幹の順。危険因子と怪我の関係を見た前向き研究は非常に少なく、予防策のランダム化比較試験は（当時）なかった（pluim2006, 抄録）。発生率は 1000 時間あたり 0.04〜3.0 件とされる（二次資料による引用）。
- 【論文】下肢は足関節捻挫などの急性外傷が多く、上肢はレクリエーション選手の外側上顆炎など慢性の使いすぎが多い。肩の痛みは高いレベルの選手に多い（abrams2012, 抄録）。
- アプリへの意味：最も多い**下肢の急性外傷（捻挫など）はフォームの動画判定では扱えない**。アプリが扱えるのは、使いすぎ型の上肢（肩・肘・手首）と腰の負担に関わる動きの傾向に限られる。これを画面の注意書きに入れる（ライティング部へ）。

---

## 8. 2D 姿勢推定（MediaPipe / BlazePose）の精度と限界

- 【論文】BlazePose はスマホでリアルタイム推定するための軽量モデルで、33点を出す。デスクトップの OpenPose よりわずかに精度が低いが、スマホで動く（bazarevsky2020, arXiv 抄録。査読誌ではない）。
- 【論文】マーカーレスの手法は歩幅などの時空間指標ではマーカー式に近いが、**関節中心と関節角度は臨床で使える精度にまだ達していない**。公開モデルは生体力学用に作られておらず、学習データのラベルが一貫しない（wade2022, 抄録）。
- 【論文】スマホ動画＋MediaPipe 単体の肩外転角は正確でなく、機械学習で補正して R² = 0.988 になった（kusunose2023, 抄録）。
- 【参考・確認範囲が限定的】歩行で BlazePose とマーカー式を比べたプレプリントでは膝の平均絶対誤差 5° 未満・最大 RMSE 14.2°、別の研究の要約では全体の平均角度誤差 8.57 ± 3.06° などの報告がある（いずれも査読前または二次資料のため、根拠には使わない）。

テニス特有の問題：
1. **速さ**：打球前後の手首・ラケットは非常に速く、スマホ動画ではブレて手首・指のランドマークが飛ぶ。60fps 以上・明るい場所を案内し、欠損コマは補間せず信頼度を下げる。
2. **奥行き**：骨盤・体幹の回転、肩の水平面の動きは 2D で失われる。推定 3D（world）は奥行きの誤差が大きい。
3. **撮影方向**：同じ角度でも撮影方向で写り方が変わる。各ルールの `views` 以外の方向では判定しない（`unknown`）。
4. **時間分解能**：30fps では 33ms 刻み。順序の判定はできても、論文の群差（数十 ms）は区別できない。
5. **ラケット**：MediaPipe はラケットを推定しないため、ラケット速度・打点は直接測れない。打球の瞬間は手首速度の最大付近で推定し、ユーザーが手で直せる（contracts.md 4章）。

アプリでの扱い：
- 全ルールに `minConfidence` を付け、`pose_confidence` が下回れば `unknown`（測れない）。下肢・体幹 0.6、上肢の位置 0.65〜0.7、回転（推定3D）0.7、手首 0.8。
- 結果は「論文の数値」と比べず、「同じ人の前回」「アプリの目安」と比べる相対的な表示にする。

---

## 9. 他部署への申し送り・今後の検証

1. **開発部**：提案指標を2つ追加した（rules.json の `metrics` に `status: "proposed"` と計算方法を記載）。
   - `wrist_flexion_at_impact`（片手バックの打球時の手首屈曲、deg、正＝屈曲）
   - `trunk_peak_to_impact_ms`（体幹の角速度ピークから打球までの時間）は今回は**ルールに使っていない**参考指標として載せた。Landlinger 2010 の扱いが決まれば効率ルールに使う。
2. **CEO**：Landlinger 2010（J Sports Sci Med）は DOI を持たない誌のため、契約「DOI付きのみ」に合わない。PMCID/PMID での参照を認めるか判断してほしい。
3. **品質・検証部**：今回はネットワーク制限で DOI リンク先・全文を開けていない。特に次の数値は原典での照合をお願いしたい：elliott2003 のトルク値、elliott1995 の 54%（二次資料経由）、chow2009 の表の値、campbell2013 の腰痛群の横曲げの力（二次資料経由）、martin2013 / martin2014sjmss / connolly2021 の巻・ページ・著者。
4. **ライティング部**：「目安値は論文の数値ではない」「動画からの推定で、撮影方向に影響される」「下肢の捻挫など急性の怪我は対象外」「痛みがあれば医療機関へ」を結果画面に入れること。腰（ジュニア）のルールは特に慎重な言い方に。
5. **目安値の見直し**：すべて暫定。コーチがラベル付けした動画（各ストローク 30 本以上を目安）で、アプリの判定とコーチの判定の一致率を見て調整する。
