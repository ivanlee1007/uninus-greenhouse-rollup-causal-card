# UNiNUS Greenhouse Rollup Causal Card

靜安溫室捲揚系統的 **Home Assistant Lovelace 自訂卡片**——「前因後果」因果卡（V4 合併版）。
一眼看懂每個捲揚目前為什麼是開或閉：風向／風速、降雨、分區溫溼度與各道閘門門檻，
全部以溫室俯視圖內的數據顏色與圖示表徵。

![預覽](assets/screenshot.png)

> **研判唯讀**：本卡不執行捲揚的開／停／關。唯一的寫入路徑是頁首「自動控制」膠囊（v0.27.0）——切換規則引擎群組的自動控制開關，關閉前需確認；研判、溯源與記錄仍為唯讀。

```yaml
type: custom:uninus-greenhouse-rollup-causal-card
level: up        # 上捲揚卡；下捲揚卡用 level: down（儀表板各放一張）
```

## 特色

- **溫室俯視圖**：8 面捲揚（上／下 × 北／東／南／西），本層實條、另一層淡軌；點條看該側閘門與溯源。
- **風向箭頭**：擺在迎風側（8 個方位）、指向溫室內；**粗細隨風速變粗**，箭桿旁標風速膠囊（m/s）；迎風側琥珀光暈＋「·迎風」標籤。
- **降雨表徵**：戶外站太陽／雲圖示；下雨時細雨動畫覆蓋俯視圖；「沒下雨／下雨中」用綠／紅膠囊，與下雨 boolean 不一致時顯示 ⚠。
- **分區溫溼度膠囊**：溫度紅／綠膠囊（低於／達到開啟閘門），濕度維持中性。
- **因果判定**：開啟受阻／可開啟／部分受限，附原因（雨・風・溫）。v0.30.0：「可開啟」時所有 pill 改綠色「通過」樣式（閘門家族由粗體前綴辨識；阻擋狀態維持類別色）；風向 pill 改條件式文案「北側迎風」（強風關閉標的移入 hover title）。手動模式（automation 未開啟）時橫幅尾部加「只判斷」註記（v0.30.2）。v0.31.0：偵測到引擎時橫幅改兩行——主行「引擎判斷：…」綜合目前命中規則的動作（群組名去層級後綴、含指令衝突偵測、僅記錄），副行「輔助研判：…」保留環境裁決＋條件 pill；無引擎時維持單行環境橫幅。
- **自動控制膠囊（v0.27.0）**：頁首顯示各規則引擎群組的自動控制開關（自動／手動／無法判定），可直接點擊切換；關閉前需確認，重新開啟不會立即驅動（下次評估才接手）。於編輯器「自動控制」頁設定各群組的 switch 實體。
- **命中紀錄頁（v0.29.0；v0.29.1 起 pill 即按鈕）**：頁首「引擎 M/N 命中」pill 本身就是切換按鈕（尾部 ▸、點入後變 ◀ 返回＋綠色，不再另建按鈕）——點擊將卡片主體整頁切換為命中紀錄頁——目前命中規則（live 完整列：條件數值、動作、實體群組成員）＋歷史 fired 記錄（fired 當下條件快照、數值標「當時」、僅記錄／冷卻跳過標記）。實體群組成員來自 WS `entity_groups_list` 唯讀取得（失敗自動降級為直指定比對）。
- **規則抽屜精簡索引（v0.29.0）**：規則抽屜改列引擎真實規則的精簡索引——群組狀態列（自動／手動、驅動、命中 M/N、故障）、命中列、其他規則各一行（附第一個未命中條件作為原因）、＋N 逐次展開；未偵測到引擎時退回內建模板。
- **亮／暗主題**：自動跟隨 HA 主題（偵測背景亮度）。

## 安裝

### HACS（建議）

1. HACS → 自訂儲存庫 → 加入 `https://github.com/ivanlee1007/uninus-greenhouse-rollup-causal-card`，類別選 **Lovelace**。
2. 下載「UNiNUS Greenhouse Rollup Causal Card」。
3. 儀表板 → 編輯 → 新增卡片即可；或手動加入資源（類型：JavaScript Module）：
   `/hacsfiles/uninus-greenhouse-rollup-causal-card/uninus-greenhouse-rollup-causal-card.js`

### 手動

將 `uninus-greenhouse-rollup-causal-card.js`（見 Releases）放到 `config/www/`，
儀表板加入資源 `/local/uninus-greenhouse-rollup-causal-card.js`（類型：JavaScript Module）。

## 設定

卡片編輯器提供圖形化設定；未填的欄位使用內建靜安溫室預設實體。

| 欄位 | 型別 | 預設 | 說明 |
|---|---|---|---|
| `level` | 選單 | `up` | 實例層級：`up` 上捲揚卡／`down` 下捲揚卡。 |
| `title` | 文字 | 空 | 卡片標題；留白用預設（上／下捲揚因果卡）。 |
| `theme` | 選單 | `auto` | `auto` 跟隨 HA／`light`／`dark`。 |
| `wind_speed` 等 | 實體 | 見下 | 環境／門檻／cover 實體；留空用預設。 |
| `auto_switches` | 清單 | 空 | 規則引擎群組自動控制 switch 實體（`{entity, label}`）；頁首顯示為可點擊膠囊，留空＝不顯示。 |
| `verdict_font` | 字級 | `m` | 裁決橫幅文字級距：`s`／`m`／`l`／`xl`（0.85×／1×／1.15×／1.35× 基準字級）。 |
| `hit_font` | 字級 | `m` | 命中紀錄頁文字級距：同上。 |

### 預設實體（靜安溫室）

| 用途 | 預設實體 |
|---|---|
| 風速 | `sensor.uss_6490_z9s1_ws_wind_s_s_1` |
| 風向 | `sensor.wind_dir` |
| 下雨狀態 | `sensor.rain_state` |
| 下雨 boolean | `input_boolean.xia_yu_zhuang_tai` |
| 戶外站溫／溼 | `sensor.uss_6490_z9s1_ws_t_s_1`／`_ws_h_s_1` |
| 1區（北、西）溫／溼 | `sensor.uss_5320_z1s1_air4_temp_s_1`／`_humd_s_1` |
| 3區（東）溫／溼 | `sensor.uss_5320_z3s1_air4_temp_s_1`／`_humd_s_1` |
| 4區（南）溫／溼 | `sensor.uss_5320_z4s1_air4_temp_s_1`／`_humd_s_1` |
| 上捲揚風／低溫門檻 | `input_number.up_lift_wind_th`／`up_lift_low_temp_th` |
| 下捲揚 s1/s2 風／低溫門檻 | `input_number.down_lift_s1_wind_th` 等 |
| 8 面 cover | `cover.{bei,dong,nan,xi}_{shang,xia}_juan_yang` |

## 裁決來源（v0.24.0 起）

裁決橫幅、原因標籤與溯源徽章一律由卡片內建邏輯自算（`src/model.js` 的 `computeVerdict`／`sideReasons`），以配置的環境、感測站與門檻值實體為輸入；卡片不再讀取任何後端整合感測器。

- **研判唯讀**：不執行捲揚開／停／關；唯一寫入＝自動控制膠囊的 `switch.turn_on／turn_off`（只切換規則引擎群組的自動控制開關，不直接驅動設備）。
- **溯源**：無 actor 歸屬來源時誠實顯示「無法推定」。v0.28.0 起卡片不再讀取任何 automation.* 實體（舊「最近動作」推定 feed 已移除）；驅動歷史見頁首「命中紀錄」頁。
- **驅動因果**：捲揚驅動規則由 `uninus_greenhouse_rule_engine` 管理（規則引擎卡片編輯）；卡片以屬性指紋唯讀其規則結果、群組摘要、引擎動態、故障與共用需求感測器，在提示與詳情顯示引擎命中原因與最後驅動、在頁首「命中紀錄」頁顯示命中歷史（v0.29.0 起含 live 目前命中與歷史 fired 記錄兩段）、表頭顯示引擎命中 pill（v0.29.0 起計入實體群組規則）。引擎記錄只證明規則曾命中，不證明 cover 變化由引擎造成，故不取代溯源的「無法推定」呈現。
- 門檻值欄位可選 `input_number` 或 `number` 網域的實體（例如引擎匯出的門檻值）；俯視為**示意圖**，非實際尺寸。

## 開發

```bash
npm install
npm test        # node --test（model 純邏輯）
npm run build   # esbuild → uninus-greenhouse-rollup-causal-card.js
```

## 授權

MIT
