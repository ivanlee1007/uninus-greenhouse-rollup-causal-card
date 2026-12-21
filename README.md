# UNiNUS Greenhouse Rollup Causal Card

靜安溫室捲揚系統的 **Home Assistant Lovelace 自訂卡片**——「前因後果」因果卡（V4 合併版）。
一眼看懂每個捲揚目前為什麼是開或閉：風向／風速、降雨、分區溫溼度與各道閘門門檻，
全部以溫室俯視圖內的數據顏色與圖示表徵。

![預覽](assets/screenshot.png)

> **唯讀 v1**：本卡不執行開／停／關。自動化開關與門檻調整在參數頁（view 6）進行。

```yaml
type: custom:uninus-greenhouse-rollup-causal-card
level: up        # 上捲揚卡；下捲揚卡用 level: down（儀表板各放一張）
```

## 特色

- **溫室俯視圖**：8 面捲揚（上／下 × 北／東／南／西），本層實條、另一層淡軌；點條看該側閘門與溯源。
- **風向箭頭**：擺在迎風側（8 個方位）、指向溫室內；**粗細隨風速變粗**，箭桿旁標風速膠囊（m/s）；迎風側琥珀光暈＋「·迎風」標籤。
- **降雨表徵**：戶外站太陽／雲圖示；下雨時細雨動畫覆蓋俯視圖；「沒下雨／下雨中」用綠／紅膠囊，與下雨 boolean 不一致時顯示 ⚠。
- **分區溫溼度膠囊**：溫度紅／綠膠囊（低於／達到開啟閘門），濕度維持中性。
- **因果判定**：開啟受阻／可開啟／部分受限，附原因（雨・風・溫）。
- **最近動作抽屜**：可折疊；best-effort 顯示各捲揚自動化最近觸發時間。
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

## 整合模式（v0.18.0+）與 v1 註記

裝了後端整合 `uninus-greenhouse-rollup-causal`（v0.3.2+）並完成設定後，卡片會**自動**讀取它的裁決／溯源／因果動態感測器作為因果資訊的真相來源（無需設定）：裁決橫幅、原因標籤、溯源徽章、最近動作 feed 全部改用整合來源；未匹配的捲揚保留以下 v1 行為；卡片同時自我計算並雙跑比對，不一致時在主控臺輸出漂移警告。

- **唯讀**：不執行任何開／停／關或寫入操作。
- **溯源**（事實／推定／無法推定）：無整合時誠實顯示「無法推定」；有整合時由溯源感測器提供（v0.18.0+ 自動接通）。
- **最近動作 feed**：無整合時為 best-effort——僅讀取各自動化 `last_triggered`（最近觸發時間），因果關聯為推定；有整合時顯示真實因果記錄（事實）。
- 俯視為**示意圖**，非實際尺寸。

## 開發

```bash
npm install
npm test        # node --test（model 純邏輯）
npm run build   # esbuild → uninus-greenhouse-rollup-causal-card.js
```

## 授權

MIT

## 規則編輯器卡片（v0.19.0，M8.2）

第二種卡片型別 `uninus-greenhouse-rollup-causal-rules-card`（管理卡，非顯示卡）：

- 選 integration entry（單 entry 自動帶入；多 entry 卡上切換）
- **門檻值區**：自訂門檻值增刪（名稱／單位／值／min／max／step）；內建裁決六鍵列為唯讀參考（`builtin:<key>`，寫入走其 number entity／OptionsFlow）
- **規則鏈區**：拖曳排序（HTML5 DnD）、逐條展開編輯——名稱／啟用／all|any／cooldown／條件（感測器 entity picker＋運算子＋門檻值引用或直接值）／驅動動作（僅 D5 開關開時可加）
- **D5 驅動開關**：卡上直接切換（走 OptionsFlow，預設關＝純判斷）
- **Dry-run**：以當前 stages 規則跑 `rules_test`，顯示命中與「將執行」動作
- **儲存**：`thresholds_save`＋`rules_save` 整份原子寫；用戶端先行驗證（validateStaged）
- 規則模型純邏輯在 `src/rules-model.js`（13 項單元測試；總計 46）
