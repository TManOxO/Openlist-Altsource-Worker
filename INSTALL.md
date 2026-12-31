# 安裝教學（從零到可以在 iPhone 上安裝 App）

這份文件從「什麼都沒有」開始，一步一步帶你完成。全部只需要瀏覽器，不需要安裝任何本機工具。

- 預計時間：**10 分鐘**
- 費用：**Cloudflare 免費方案即可**
- 前置需求：一個可匿名讀取的 OpenList / AList 網盤、一個 Cloudflare 帳號、一台裝了 AltStore / SideStore / BariStore / Feather 其中之一的 iPhone

> 文中所有網址與路徑都是範例：
> 網盤 `https://pan.example.com`、備站 `https://backup-pan.example.com`、
> IPA 目錄 `/Apps/iOS/IPA`、Worker `https://your-worker.example.workers.dev`。
> 換成你自己的就好。

---

## 第 0 步：先確認你的網盤「可以匿名列目錄」

這是最容易被跳過、但也是最常導致「0 個 App」的一步。

打開終端機（或任何能發 HTTP 的工具），發一個 `POST` 到 `/api/fs/list`：

```bash
curl -i -X POST 'https://pan.example.com/api/fs/list' \
  -H 'content-type: application/json' \
  --data '{"path":"/Apps/iOS/IPA","password":"","page":1,"per_page":100,"refresh":false}'
```

判斷標準：

| 回應 | 意思 | 下一步 |
| --- | --- | --- |
| `"code":200` 且 `data.content` 有檔案 | 匿名可讀，完美 | 繼續第 1 步 |
| `"code":401` / `403` | 需要登入 | 到 OpenList 後台把該目錄設為「訪客可讀」，或在 `SETTINGS.OPENLIST_TOKEN` 填 API Token |
| `"code":404` / `data` 為 `null` | 路徑不存在或大小寫不符 | 修正 `ROOT_PATH`，注意空白與大小寫 |
| 回傳 HTML 或 Cloudflare 錯誤頁 | 網域被擋 / 站台掛了 | 換網域或改用備站 |

順手再驗一個檔案真的能下載（把 `<檔案>` 換成上面列出的其中一個 `.ipa`）：

```bash
curl -i -r 0-7 'https://pan.example.com/p/Apps%2FiOS%2FIPA%2FApp.ipa?sign=<sign>' -o head.bin
xxd head.bin | head -1
```

- 正確的 IPA 開頭是 `50 4b 03 04`（`PK..`，因為 IPA 其實是 ZIP）。
- 如果看到 `ff 1f ...`、亂碼之類，代表**站台回傳的是密文**（儲存層被加密但沒解密設定）。這種站台不管程式怎麼寫都裝不了，請先修站台。

> 這一步的結論很重要：**能列目錄 ≠ 檔案能讀**。兩件事都通過，後面才會順利。

---

## 第 1 步：建立 Cloudflare Worker

1. 登入 <https://dash.cloudflare.com>
2. 左側選 **Workers & Pages**
3. 按 **Create** → 選 **Start with Hello World**（不要選 Pages、不要選範例庫）
4. 名稱填 `openlist-altsource`（可自訂，之後網址會是 `openlist-altsource.<你的子域>.workers.dev`）
5. 按 **Deploy**

部署完會進到一個有線上編輯器的畫面，先不用管內容。

---

## 第 2 步：貼上程式

1. 在該 Worker 頁面點 **Edit code**（或 **Quick edit**）
2. 編輯器裡全選（`Ctrl/Cmd + A`）→ 刪除
3. 打開本專案的 `openlist-altsource-worker.js`，整份複製 → 貼上
4. 按右上角 **Deploy**

貼上後如果看到紅線，通常是貼不完整（檔案約 1,600 行，請確認尾端有 `export { ... }` 那行）。

---

## 第 3 步：改 `SETTINGS`

程式裡只有一個地方需要改：`const SETTINGS = { ... }`（約第 56 行，就在 `const VERSION` 下面，註解寫得很清楚）。

最小需要改這三項：

```js
const SETTINGS = {
  OPENLIST_BASE: 'https://pan.example.com',   // 你的網盤根網址
  ROOT_PATH: '/Apps/iOS/IPA',                  // IPA 放哪個資料夾
  OPENLIST_TOKEN: '',                          // 匿名讀得到就留空
  ...
};
```

建議順手改這三項（會顯示在 AltStore 裡）：

```js
  SOURCE_NAME: 'Example IPA 軟體源',
  SOURCE_ID: 'com.example.ipa',       // 反域名，不要跟別的源重複
  SOURCE_ICON: '',                    // 留空就用網盤根目錄的 icon.png
```

要後備站就寫成一行（主站讀不到時自動切換）：

```js
  OPENLIST_BASE: 'https://pan.example.com,https://backup-pan.example.com',
```

改完 **Deploy**。

> 規則再講一次：`SETTINGS` 有填值就以程式碼為準；留空 `''` 才會退回 Dashboard 環境變數。所以改了程式碼沒生效，通常是**忘了按 Deploy**。

---

## 第 4 步：驗證

### 4-1 健康檢查

```
https://your-worker.example.workers.dev/health
```

正常長這樣：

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

- `ipa: 0` → 網址、路徑、權限其中之一有問題，回第 0 步。
- `bases` 陣列會列出每個網址掃到幾個 IPA，一眼看出哪個站是好的。

### 4-2 逐檔診斷（有問題才用）

```
https://your-worker.example.workers.dev/health?detail=1
```

會列出每個檔案能不能解析。看到「不是合法的 ZIP/IPA」就是站台回傳密文。

### 4-3 看源 JSON

```
https://your-worker.example.workers.dev/source.json?nocache=1
```

看回應標頭：

| 標頭 | 正常值 | 意思 |
| --- | --- | --- |
| `x-app-count` | 大於 0 | 產生幾個 App |
| `x-guessed` | `0` | 有幾個是「猜」的；等於 App 數量代表全部解析失敗 |
| `x-latest-only` | `1` 或 `0` | 只留最新版是否開啟 |
| `x-base` | `pan.example.com` | 實際用了哪個站 |
| `x-subreq` | 約 90～100 | 這次用了多少子請求（免費上限 50／次，超過見第 5 步綁 KV） |

`?nocache=1` 會強制重新掃描，除錯時很有用；平時不用加，邊緣快取 10 分鐘。

---

## 第 5 步（建議）：綁 KV，省子請求

免費方案單次請求上限 50 個子請求，App 一多就會超。綁 KV 後已解析的資料快取 30 天，重掃時幾乎不花請求。

1. Dashboard → **Storage & Databases** → **KV** → **Create a namespace**，命名 `openlist-meta`
2. 回到你的 Worker → **Settings** → **Bindings**（或 Variables）→ **Add** → **KV Namespace**
3. 變數名稱填 **`META`**，選剛剛的 namespace
4. **Deploy** 一次

之後 `/source.json` 的 `x-subreq` 會明顯下降。

沒綁也能跑，只是 App 很多時第一次請求比較慢、或撞到上限。

---

## 第 6 步（可選）：綁自己的網域

Worker 預設網址是 `xxx.workers.dev`，在中國大陸部分網路可能不穩。有自己的網域就綁上去：

1. Worker → **Settings** → **Domains & Routes** → **Add** → **Custom domain**
2. 填 `ipa.example.com`（該網域要已在同一個 Cloudflare 帳號下）
3. 等憑證簽發（幾分鐘）

之後源網址就是 `https://ipa.example.com/`。

---

## 第 7 步：加到 iOS

### AltStore / SideStore

1. 打開 App → 下方 **Sources**（來源）分頁
2. 右上 **+**
3. 貼上 `https://your-worker.example.workers.dev/`
4. 完成後在來源裡看到你的 `SOURCE_NAME` 與 App 清單

> SideStore 建議先確認已用自己的 Apple ID 完成配對（pairing），否則安裝會失敗，這與本專案無關。

### BariStore

1. 進入 BariStore → 新增來源
2. 貼同一條網址（`/source.json` 也可以）

BariStore 靠**網址副檔名**判斷是不是安裝包，所以請確認 `EXT_URLS: 1`（預設已開），下載連結會是 `/d/xxxx.ipa`，不是 `...ipa?sign=...`。

### Feather

1. 新增來源 → 貼網址
2. 清單出現後點 App → Install

### LiveContainer

1. 在 LiveContainer 裡新增來源，貼同一條網址
2. 同樣需要 `EXT_URLS: 1`，否則它會說「不是 IPA 檔」

### TrollStore（僅限支援的系統版本）

TrollStore 不吃 AltStore 源，它要 `.ipa` 直連。把 App 的 `downloadURL`（`/d/xxxx.ipa`）貼進 TrollStore 的 Install from URL 即可。

---

## 第 8 步：之後怎麼更新

- **改設定**：改 `SETTINGS` → Deploy。不用重貼整份，Dashboard 編輯器裡改完 Deploy 就行。
- **換新版本程式**：Edit code → 全選刪除 → 貼上新版 → Deploy。KV 綁定會保留，快取資料不用重建。
- **臨時想繞過快取**：在網址後面加 `?nocache=1`。

---

## 排錯速查表

| 症狀 | 最可能原因 | 處理 |
| --- | --- | --- |
| `/health` 顯示 `ipa: 0` | 網址沒帶 `https://`、路徑錯、或站台要登入 | 回第 0 步驗 API；`OPENLIST_BASE` 可只寫網域，程式會補 `https://` |
| App 有出來，但 bundle 全是 `com.openlist.xxx` | IPA 解析失敗（拿到密文或錯誤頁） | `/health?detail=1` 確認；直接抓檔案前 4 bytes 看是不是 `50 4b 03 04` |
| 圖示全是預設下載箭頭 | 資料夾沒有 `icon.png`、IPA 抽不到圖、bundle 是假的 | 在 App 資料夾放 `icon.png`；修正 bundle 後 `ITUNES=1` 會補官方圖 |
| BariStore / LiveContainer 說「不是 IPA 檔」 | 網址帶 `?sign=`、沒有副檔名 | 確認 `EXT_URLS: 1`（預設開） |
| 下載完成但檔案讀不到 | 連結裡的 `?sign=` 被整段 percent-encode | 本專案只 escape 空白、`#`、`&`、`?`、`%`，不可能產生 `%3D%3A0`；若你改過 `signQs` 請改回 |
| 版本號跟檔名不一樣 | 版本取自 `Info.plist`，檔名裡的另一個數字通常是插件版本 | 正常行為，見 README Q6 |
| Patched / Unpatched 只有一張卡 | `SPLIT_BUNDLE: 0` | 改回 `1` |
| 只想看到最新版 | `LATEST_ONLY` 設定 | `1` = 只留最新、`0` = 全留 |
| 請求數爆掉、回應 5xx 或 429 | 免費方案 50 子請求上限 | 綁 `META` KV；或 `ITUNES: 0`、減少 `MAX_APPS` |
| 主站掛了但源還是空 | 備站也是密文／也被擋 | 看 `x-tried` 標頭逐站結果；換一個真的可讀的站 |
| 改了 `SETTINGS` 沒變化 | 忘了 Deploy，或命中 10 分鐘快取 | Deploy 一次，再開 `?nocache=1` |

---

## 成本估算

| 項目 | 數量 |
| --- | --- |
| 一個 IPA 的解析 | 約 2 個 `Range` 請求 |
| 21 個 App / 26 份 IPA 實測 | 約 98 個 subrequest（含目錄走訪與 iTunes 查詢） |
| `ITUNES: 0` | 可再省一輪 |
| 綁 `META` KV 後重掃 | 大幅下降（同一份 IPA 30 天內不重解析） |
| `DEEP: 1` | 每個 IPA 多 1 個請求（預設關，不建議開） |

---

## 授權

MIT，見 `LICENSE`。程式不包含、也不託管任何 IPA；請只放你有權使用的檔案。
