# OpenList / AList → AltStore 軟體源（單檔 Cloudflare Worker）

把 OpenList（相容 AList v3 API）裡的 `.ipa` 資料夾，自動轉成 AltStore / SideStore / BariStore / Feather / LiveContainer 讀得懂的 **Source JSON**。

整份就是一個 `.js` 檔，貼進 Cloudflare Dashboard → Deploy 就能跑，不需要 wrangler、不需要本機環境、不需要資料庫。

> **第一次安裝請看 [`INSTALL.md`](INSTALL.md)**：從確認網盤可匿名讀取、建立 Worker、貼上程式、驗證，到加進 AltStore／SideStore／BariStore／Feather／LiveContainer，一步一步都有。
>
> 本文則是完整的功能、設定與常見問題說明。
>
> 如果你沒有 Openlist ，這邊有 免費[部署 Openlist 指南](https://wiki.tmanlab.com/zh-tw/guide/Cloudflare/Worker/Openlist)

```
你的網盤（OpenList / AList）
        │  /api/fs/list  +  HTTP Range 讀 ZIP
        ▼
Cloudflare Worker（本專案）
        │  /、/source.json  →  Source JSON
        ▼
AltStore / SideStore / BariStore / Feather
```

---

## 功能

- **自動掃描**：遞迴列出 IPA 目錄，新增 App 資料夾就會自動收錄，不用改設定。
- **零下載解析**：不把整個 IPA 拉下來，只用 HTTP `Range` 讀 ZIP 尾端的 central directory，再讀 `Payload/*.app/Info.plist`，取得 `CFBundleIdentifier`、`CFBundleShortVersionString`、最低 iOS 版本。一個 IPA 大約只花 2 個請求。
- **圖示三層回退**：資料夾內的 `icon.png` → IPA 內的 `AppIcon` → 內建預設圖。
- **多站容錯**：可以設定多個 OpenList 網址，主站連不上、或回傳的檔案讀不到（例如儲存被加密），會自動切下一個。
- **變體分卡**：同一個 App 的 `Patched` / `Unpatched` 各自一張卡，`bundleIdentifier` 加後綴（`com.xxx.Patched`），兩個版本可以並存安裝。
- **只留最新版**：可開啟「同一個 bundleIdentifier 只保留版本最高的一份」，版本以 `Info.plist` 的 `CFBundleShortVersionString` 比較，不看檔名。
- **乾淨網址**：可輸出 `/d/xxxx.ipa`、`/i/xxxx.png` 這種以副檔名結尾、沒有 `?sign=` 的連結（BariStore、LiveContainer 靠副檔名判斷是不是安裝包）。
- **省流量**：`DL_REDIRECT=1` 時下載只回 `302`，檔案不經 Worker 中轉，不燒流量也不燒 CPU。
- **介紹文字**：在 App 資料夾放 `info.md` / `info.txt`，可覆寫名稱、副標、介紹、bundle 後綴；也可以只針對某一份 IPA 寫 sidecar（`AppName_1.0.0.md`）。
- **隱私權限清單**：直接從 `Info.plist` 的 `NS*UsageDescription` 抽出，輸出到 `appPermissions.privacy`，沒有額外請求。
- **診斷端點**：`/health`、`/health?detail=1` 一眼看出掃到幾個 IPA、哪一個讀不到、目前用的是哪個站。

---

## 需求

1. 一個可匿名讀取的 OpenList / AList 站台（`/api/fs/list` 不需登入就能列目錄）。
2. 該站台的檔案能用 `GET /p/<path>?sign=...` 下載（支援 `Range` 更好）。
3. 一個 Cloudflare 帳號（免費方案即可）。
4. iOS 端的 AltStore / SideStore / BariStore / Feather 任一。

> 判斷你的站台能不能用：瀏覽器開 `https://pan.example.com/api/fs/list` 應該回 `405` 或要求 POST。真正驗證請直接部署後看 `/health`。

---

## 快速開始

> 需要更詳細的步驟（含網盤 API 驗證、KV 綁定、iOS 端操作）請直接看 [`INSTALL.md`](INSTALL.md)。

### 1. 建立 Worker

Cloudflare Dashboard → **Workers & Pages** → **Create** → **Start with Hello World** → 命名（例如 `openlist-altsource`）→ Deploy。

### 2. 貼上程式

進入該 Worker → **Edit code** → 全選刪掉 → 貼上 `openlist-altsource-worker.js` → **Deploy**。

### 3. 改設定

程式第 56 行（`const VERSION` 下面）有一個 `SETTINGS` 物件，**所有設定都在這一個區塊**，每一項後面都有註解說明要填什麼。最少要改三個：

```js
const SETTINGS = {
  OPENLIST_BASE: 'https://pan.example.com',       // 你的網盤根網址
  ROOT_PATH: '/Apps/iOS/IPA',                      // IPA 放在哪個資料夾
  OPENLIST_TOKEN: '',                              // 匿名讀得到就留空

  SOURCE_NAME: 'Example IPA 軟體源',                // 顯示在 AltStore 的標題
  SOURCE_ID: 'com.example.ipa',                     // 反域名標識，不要跟別的源重複
  ...
};
```

改完再按一次 **Deploy**。

### 4. 驗證

```
https://your-worker.example.workers.dev/health
```

正常會看到：

```json
{
  "ok": true,
  "version": "1.5.0-public",
  "latest_only": "1（開：只留最新版）",
  "base": "pan.example.com",
  "bases": [{ "base": "pan.example.com", "ipa": 26 }],
  "root": "/Apps/iOS/IPA",
  "ipa": 26
}
```

- `ipa` 是掃到的 IPA 數量，`0` 代表路徑或網址有問題。
- 逐檔檢查：`/health?detail=1`，會列出每個檔案能不能解析。
- 源 JSON：`/source.json?nocache=1`，回應標頭有 `x-app-count`、`x-guessed`、`x-subreq`、`x-base`。

### 5. 加到 iOS

AltStore / SideStore：**Sources → +** → 貼上

```
https://your-worker.example.workers.dev/
```

BariStore / Feather：新增來源時貼同一條網址即可（`/source.json` 也通）。

---

## SETTINGS 全部欄位

規則：**`SETTINGS` 有填值就用它的值；留空 `''` 才退回 Dashboard 環境變數；兩邊都沒有就用內建預設。開關一律 `1` = 開、`0` = 關。**

### 一、網盤連線

| 欄位 | 填什麼 | 預設 |
| --- | --- | --- |
| `OPENLIST_BASE` | OpenList 根網址，例如 `https://pan.example.com`。要後備站就寫 `'https://主站,https://備站'` | `https://pan.example.com` |
| `OPENLIST_BASE_2` | 第二個後備網址（上面已用逗號寫就留空） | 空 |
| `ROOT_PATH` | IPA 所在資料夾，由網盤根開始，例如 `/Apps/iOS/IPA` | `/Apps/iOS/IPA` |
| `OPENLIST_TOKEN` | OpenList 後台 → 設定 → 其他 → 令牌；匿名讀得到就留空 | 空 |

### 二、軟體源資料

| 欄位 | 填什麼 | 預設 |
| --- | --- | --- |
| `SOURCE_NAME` | 源名稱（AltStore 標題） | `OpenList IPA` |
| `SOURCE_ID` | 反域名標識，建議跟自己的網域有關 | `com.example.ipa` |
| `SOURCE_DESC` | 源簡介 | 自動生成的說明 |
| `SOURCE_ICON` | 源圖示 URL；留空就用網盤根目錄的 `icon.png` | 空 |
| `SOURCE_HEADER` | 源頂部橫幅圖 URL（可留空） | 空 |
| `SOURCE_WEBSITE` | 官網／首頁 URL；留空自動用第一個網盤網址 | 空 |
| `TINT_COLOR` | 主題色，例如 `#04e154` | `#F54F32` |
| `PATREON_URL` | Patreon 連結，留空就不顯示支持按鈕 | 空 |
| `FEATURED_APPS` | 精選 App，逗號分隔（bundle id 或 App 名）；留空取前 6 個 | 空 |

### 三、功能開關（1 = 開、0 = 關）

| 欄位 | 說明 | 預設 |
| --- | --- | --- |
| `LATEST_ONLY` | `1` = 同一個 `bundleIdentifier` 只留版本最高的一份（比較 `Info.plist` 版本，不看檔名）；`0` = 全部版本照出（每個 App 最多 12 個） | `1` |
| `SPLIT_BUNDLE` | `1` = Patched／Unpatched 各自一張卡（`com.xxx.Patched`／`.Unpatched`）；`0` = 合併一張卡，只用版本標籤區分 | `1` |
| `EXT_URLS` | `1` = 網址帶副檔名：`iconURL` → `/i/xxx.png`、`downloadURL` → `/d/xxx.ipa`，且沒有 `?sign=` | `1` |
| `DL_REDIRECT` | `1` = `/d/xxx.ipa` 只回 `302` 跳去簽章連結（不經 Worker 中轉）；`0` = 由 Worker 代理整個檔案 | `1` |
| `VARIANT` | `all`（都收）／`patched`（只留已注入）／`unpatched`（只留未注入） | `all` |
| `ITUNES` | `1` = 查 App Store 取開發者、分類、官方圖示；`0` = 只用 IPA 內部資料（省請求） | `1` |
| `ICON_PROXY` | `1` = 圖示一律經 Worker 代理（會驗證真的是圖片，避免讀到亂碼） | `0` |
| `FORCE_PROXY` | `1` = 所有下載都經 Worker 中轉（網盤不允許直連時用） | `0` |
| `NO_PLIST` | `1` = 完全不解析 IPA，只用檔名猜（極省請求，但 bundle id 會變成 `com.openlist.xxx`） | `0` |
| `INCLUDE_BUILD` | `1` = 額外輸出 `buildVersion`（SideStore 偶爾會誤判，預設關） | `0` |
| `SKIP_GUESS` | `1` = 解析失敗的 IPA 直接不收；`0` = 用資料夾名補一張卡 | `0` |
| `DEEP` | `1` = 多讀 `embedded.mobileprovision` 抽 entitlements（每個 IPA 多 1 個請求） | `0` |

### 四、過濾與成本

| 欄位 | 填什麼 | 預設 |
| --- | --- | --- |
| `SKIP_DIRS` | 要跳過的資料夾名，逗號分隔，例如 `'舊版,Backup'` | 空 |
| `MAX_APPS` | 最多收錄幾個 App | `300` |
| `CACHE_TTL` | 邊緣快取秒數 | `600` |
| `MAX_SUBREQ` | 每次請求的 subrequest 預算（免費方案上限 50） | `44` |

### 環境變數（可選）

不想改程式碼的人，也可以在 **Settings → Variables and Secrets** 設同名變數（`OPENLIST_BASE`、`LATEST_ONLY`…）。**只要 `SETTINGS` 裡填了值，就以程式碼為準**，環境變數不會蓋掉它。

---

## 路由

| 路徑 | 用途 |
| --- | --- |
| `/`、`/source.json`、`/altsource.json`、`/apps.json` | 源 JSON（其他未定義路徑也回源） |
| `/health` | 掃到幾個 IPA、目前用哪個站；加 `?detail=1` 逐檔診斷 |
| `/icon?p=<path>`、`/icon.png`、`/appicon.png` | App 圖示 |
| `/i/<token>.png` | 乾淨圖示網址（`EXT_URLS=1`） |
| `/dl?p=<path>`、`/dl/App.ipa?p=…` | 下載代理 |
| `/d/<token>.ipa`、`/ipa/App.ipa` | 乾淨下載網址（`EXT_URLS=1`） |

加上 `?nocache=1` 可以強制重新掃描（除錯很有用）。

---

## 網盤資料夾怎麼放

```
/Apps/iOS/IPA
├── Spotify
│   ├── icon.png                                  ← 這個資料夾所有 IPA 共用這張圖示
│   ├── info.md                                   ← 介紹、副標、bundle 後綴
│   ├── Spotify_9.2.10_Patched.ipa
│   ├── Spotify_9.2.10_Unpatched.ipa
│   └── Spotify_9.1.12.md                         ← 只針對這一份 IPA 的覆寫
├── YouTube
│   ├── icon.png
│   └── YouTube_21.49.5_YouMod.ipa
└── backup                                        ← 放進 SKIP_DIRS 就會被跳過
```

- 只讀 `.ipa`（`NO_PLIST=1` 時才會連 `.adp` 一起收），`README.md` 不會被當成 App。
- 檔名裡的 `Patched` / `Unpatched` / mod 名稱會用來判斷變體與卡片名稱，**不會被剝掉**。

### 介紹檔 `info.md`

放在 App 資料夾（或上層資料夾）內，檔名支援 `info.md`、`info.txt`、`簡介.md`、`介紹.txt`、`description.md`。內容最上面可以寫 `key: value`，其餘部分當正文：

```markdown
name: Spotify（可串流 可下載 離線收聽）
subtitle: 可串流 可下載 + 離線收聽
developer: Example Mods
category: Music
bundle: .Unpatched
tint: #04e154
---
這裡開始是長介紹，可以寫多段。Markdown 會被清成純文字。
```

`README.md` 只會被當「介紹」用，**不會**改 App 名稱或 bundle（避免把更新筆記的標題誤當 App 名）。

### 只想改某一份 IPA

用同名 sidecar：`Spotify_9.1.12.md` 只影響 `Spotify_9.1.12.ipa`，同資料夾其他 IPA 不受影響。適合「舊版登入修復版」這種要單獨命名 bundle 的情況：

```markdown
bundle: .login.fix
subtitle: 解決登入問題（先安裝這一版登入）
```

---

## 常見問題

### Q1. 顯示 0 個 App

依序檢查：

1. `OPENLIST_BASE` 是否**帶了 `https://`**（只寫網域也行，程式會補，但別寫成 `pan.example.com/Apps`）。
2. 有寫多站時，每個網址之間用英文逗號 `,` 分隔；`SETTINGS` 是字串陣列就一個一個欄位填。
3. `ROOT_PATH` 是否真的存在，而且大小寫一致。
4. `/health` 看 `ipa` 數量：`0` 就是連線或路徑問題；`25` 但 `/source.json` 沒 App，請看 `/health?detail=1`。

### Q2. App 名字都正常，但 `bundleIdentifier` 全是 `com.openlist.xxx`

代表 IPA 解析失敗，版本與 bundle 是「猜」出來的。最常見原因是**網盤回傳的不是真的 ZIP**（例如儲存層被加密、或站台回傳錯誤頁）。用 `/health?detail=1` 看，會顯示「不是合法的 ZIP/IPA」。

檢查方式：直接抓那個檔案的前 4 bytes，正確的 IPA 開頭是 `50 4b 03 04`（`PK..`）。若是其他魔術數字，就是站台問題，跟本程式無關。

### Q3. 圖示全都是預設的下載箭頭

- 資料夾內沒放 `icon.png`，且 IPA 內也抽不到 `AppIcon`。
- `ITUNES=1` 時會退回 App Store 的官方圖，但前提是 bundle id 解析成功（`com.openlist.*` 是假 id，查不到圖）。
- 圖示是密文時，開 `ICON_PROXY=1` 會驗證 magic，遇到亂碼就退回預設圖。

### Q4. BariStore / LiveContainer 說「不是 IPA 檔」

它們是靠網址副檔名判斷的。把 `EXT_URLS` 設成 `1`：

```
設定前：https://pan.example.com/p/Apps%2FiOS%2FIPA%2FApp.ipa?sign=<hash>:0
設定後：https://your-worker.example.workers.dev/d/<token>.ipa
```

搭配 `DL_REDIRECT=1` 時，後者只回 `302` 到真正的簽章連結，網址乾淨、Worker 也不用搬檔案。

### Q5. 下載完成但檔案讀不到

若是自架站台，請確認**輸出的連結不要把 `?sign=` 整段 percent-encode**。OpenList 的簽章長這樣：

```
?sign=<hash>:0        或        ?sign=0.<hash>
```

把 `=`、`:` 編成 `%3D`、`%3A` 之後，部分客戶端會下載失敗。本專案的 `signQs()` 只會 escape 空白、`#`、`&`、`?`、`%`，其餘原樣輸出。

### Q6. 版本號怎麼跟檔名不一樣？

版本一律以 **IPA 內的 `Info.plist` → `CFBundleShortVersionString`** 為準，不是檔名。例如：

```
EeveeSpotify-7.6.0-9.2.10_Patched.ipa
  → App 版本 9.2.10（Spotify）
  → 7.6.0 是 EeveeSpotify 插件版本（顯示在說明裡，不會當成 App 版本）
```

### Q7. 想把 Patched / Unpatched 合成一張卡

`SPLIT_BUNDLE: 0`，就只會有一張卡，版本顯示成 `9.2.10 Patched`、`9.2.10 Unpatched`。

注意：`bundleIdentifier` 只有一個，AltStore 只會認得其中一份，另一份要手動安裝。

### Q8. 只想留最新版 / 想看到舊版

`LATEST_ONLY: 1` 只留最高版本；`LATEST_ONLY: 0` 保留最多 12 個歷史版本。版本比較用 `Info.plist` 的值，靠檔名猜的版本會被排到最後。

### Q9. 免費方案的請求數夠不夠

一個 IPA 約 2 個 `Range` 請求；21 個 App、26 份 IPA 實測約 **98 個 subrequest**（含 iTunes 查詢與目錄走訪）。免費方案單次請求上限 50 個子請求，超過就綁 KV：

**Settings → KV Namespace Bindings → 變數名稱 `META`**，已解析的後設資料會快取 30 天，重掃時大幅減少請求。`ITUNES: 0` 也可以再省一截。

### Q10. 主站掛了會怎樣

`OPENLIST_BASE` 可以寫多個網址（`'https://主站,https://備站'`）。程式會依序試，判定「可用」的條件是：

1. 連得上；
2. 列到檔案（`ipa > 0`）；
3. **不是全部都要靠猜**（`x-guessed < ipa`，這條可以擋掉「站台回傳密文」的情況）。

三條都過才會採用，否則自動換下一個。回應標頭 `x-base` 會告訴你實際用了哪個站，`x-tried` 是逐站診斷結果。

---

## 授權與免責

- 本專案只是一個「把目錄轉成 JSON」的工具，不包含、不託管任何 IPA。
- 請只放你有權使用的檔案；商業 App 的破解／注入版本涉及法律風險，請自行負責。
- 商標與 App 名稱屬於各自權利人。

MIT License，見 `LICENSE`。
