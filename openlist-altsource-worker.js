/**
 * OpenList / AList → AltStore / SideStore / Feather 軟體源（單檔 Cloudflare Worker）
 * --------------------------------------------------------------------------------
 * 用法：整份貼進 Cloudflare Dashboard → Workers & Pages → 你的 Worker → Edit code → Deploy。
 * 唔需要 wrangler，唔需要本機安裝任何東西。
 *
 * 【設定全部集中在檔案中段的 SETTINGS 物件】直接改那裡面就好：
 *   有填值 → 用 SETTINGS 的值；留空 '' → 退回 Dashboard 環境變數；都冇 → 內建預設
 *   開關一律 1 = 開、0 = 關（LATEST_ONLY／SPLIT_BUNDLE／EXT_URLS／DL_REDIRECT／DEEP…）
 *
 * 幾個重點：
 *   OPENLIST_BASE   網盤根網址，可寫 'https://主站,https://備站'，主站讀唔到會自動切
 *   LATEST_ONLY     1 = 同一個 bundleIdentifier 只留版本最高嗰版（比 Info.plist 版本，唔比檔名）
 *   SPLIT_BUNDLE    1 = Patched／Unpatched 各自一張卡（com.xxx.Patched／.Unpatched）
 *   EXT_URLS        1 = 網址以 .ipa／.png 收尾、冇 ?sign=（BariStore／LiveContainer 靠副檔名認檔）
 *   DL_REDIRECT     1 = /d/xxx.ipa 只回 302，唔經 Worker 中轉（慳流量）
 *   DEEP            1 = 多讀 mobileprovision 抽權限（每份 IPA 多 1 個請求，預設 0）
 *
 * 介紹檔（可選）：喺 App 資料夾放 info.md／info.txt／簡介.md／介紹.txt／description.md，
 *   內容可以係純文字，亦可以在最頂寫 key: value（其餘部分當正文介紹）：
 *     name: Spotify (可串流 可下載+離線收聽)
 *     subtitle: 可串流 可下載 + 離線收聽
 *     developer: iOSGods Modded
 *     category: Music
 *     bundle: .Unpatched        ← 指定 bundleIdentifier 後綴
 *     tint: #04e154
 *     ---
 *     這裡開始是長介紹…
 *   README.md 只會被當「介紹」用，唔會改 App 名／bundle。
 *   想只改某一份 IPA，就用同名 sidecar：EeveeSpotify_9.1.12.md
 * 圖示：喺 App 資料夾（或上層）放 icon.png／icon.jpg／logo.png，該資料夾所有 IPA 都用它。
 *
 * 繫結（可選，但強烈建議，見 README）：
 *   KV 名稱空間 → 變數名 META   （快取已解析的 IPA 後設資料，避免每次重掃都燒 subrequest）
 *
 * 路由：
 *   /                → AltStore 源 JSON（/source.json、/altsource.json、/apps.json 一樣得）
 *   /icon?p=<path>   → App 圖示（亦可寫 /icon.png、/appicon.png、/i/<token>.png）
 *                      優先用資料夾內 icon.png，冇就由 IPA 抽 AppIcon
 *   /dl?p=<path>     → 下載代理（亦可寫 /dl/App.ipa?p=…、/d/<token>.ipa）
 *   /health          → 掃到幾多個 IPA；加 ?detail=1 逐個試讀 Info.plist 做診斷
 *
 * 作者備註：免費方案每個請求上限 50 個 subrequest，所以每個 IPA 只花 2 個 Range 請求
 * （讀 ZIP 目錄 + 讀 Info.plist），圖示另外按需抽。想收幾百個 App 就綁 KV。
 */

const VERSION = '1.5.0-public';

/* ==========================================================================
 * ★★★ 全部設定集中在這裡，只改這一塊，其餘程式碼唔需要動 ★★★
 *
 * 規則：有填值 → 用這裡的值（蓋過 Dashboard 的環境變數）
 *       留空 ''  → 退回 Dashboard 變數；兩邊都冇 → 用內建預設
 * 開關一律：1 = 開、0 = 關
 * ========================================================================== */
const SETTINGS = {
  /* ---------------- 一、網盤連線 ---------------- */
  OPENLIST_BASE: 'https://pan.example.com',
  // 填 OpenList 站臺根網址。要後備站就寫 'https://主站,https://備站'，主站掛會自動切下一個

  OPENLIST_BASE_2: '',
  // 填第二個後備網址（上面已用逗號寫就留空）

  ROOT_PATH: '/Apps/iOS/IPA',
  // 填 IPA 放在哪個資料夾（由網盤根開始）

  OPENLIST_TOKEN: '',
  // 填 OpenList 後臺 → 設定 → 其他 → 令牌；匿名讀得到就留空

  /* ---------------- 二、軟體源資料 ---------------- */
  SOURCE_NAME: 'OpenList IPA',
  // 填軟體源名稱（AltStore 標題）

  SOURCE_ID: 'com.example.ipa',
  // 填反域名標識（最好同你的網域有關，唔好同其他源撞）

  SOURCE_DESC: '由 OpenList 目錄自動生成的 AltStore 軟體源',
  // 填源簡介

  SOURCE_ICON: '',
  // 填源圖示 URL（留空就用網盤根目錄的 icon.png）

  SOURCE_HEADER: '',
  // 填源頂部橫幅圖 URL（AltStore 會顯示在頂部，可留空）

  SOURCE_WEBSITE: '',
  // 填官網／首頁 URL（留空就自動用第一個網盤網址）

  TINT_COLOR: '#F54F32',
  // 填主題色，例如 '#04e154'

  PATREON_URL: '',
  // 填 Patreon 連結（留空就唔會出現支持按鈕）

  FEATURED_APPS: '',
  // 填精選 App，逗號分隔（bundleIdentifier 或 App 名），例如 'com.spotify.client.Patched'
  // 留空 = 自動取前 6 個

  /* ---------------- 三、功能開關（1 = 開、0 = 關） ---------------- */
  LATEST_ONLY: 1,
  // 1 = 同一個 bundleIdentifier 只留版本最高嗰一份（版本睇 IPA 內 Info.plist，唔睇檔名）
  // 0 = 全部版本照出（每個 App 最多 12 個）

  SPLIT_BUNDLE: 1,
  // 1 = Patched／Unpatched 各自一張卡（bundle 加 .Patched／.Unpatched）
  // 0 = 合併一張卡，只靠版本標籤區分

  EXT_URLS: 1,
  // 1 = 網址帶副檔名：iconURL → /i/xxx.png、downloadURL → /d/xxx.ipa
  //     冇 ?sign=，BariStore／LiveContainer 認得係 IPA
  // 0 = 直接用網盤簽章連結

  DL_REDIRECT: 1,
  // 1 = /d/xxx.ipa 只回 302 跳去簽章連結（網址靚、唔燒 Worker 流量）
  // 0 = 由 Worker 中轉整個檔案（想隱藏來源站才用）

  VARIANT: 'all',
  // 填 all（兩份都收）｜ patched（只留已注入）｜ unpatched（只留未注入）

  ITUNES: 1,
  // 1 = 查 App Store 拿開發者名／分類／官方圖示
  // 0 = 唔查，只用 IPA 內部資料（慳 subrequest）

  ICON_PROXY: 0,
  // 1 = 所有圖示都經 Worker 代理（會驗證真係圖片，避免讀到亂碼）
  // 0 = 直接用網盤連結

  FORCE_PROXY: 0,
  // 1 = 所有下載都經 Worker 中轉（網盤唔准直連時用）
  // 0 = 直連

  NO_PLIST: 0,
  // 1 = 完全不解析 IPA，只用檔名猜（極省 subrequest，但 bundle id 會變 com.openlist.xxx）
  // 0 = 正常解析

  INCLUDE_BUILD: 0,
  // 1 = 額外輸出 buildVersion 欄位（SideStore 偶爾會誤判，預設 0）

  SKIP_GUESS: 0,
  // 1 = 解析失敗的 IPA 直接唔收（唔好出殘缺卡）
  // 0 = 解析失敗都用資料夾名補一張卡

  DEEP: 0,
  // 1 = 多讀 embedded.mobileprovision 抽 entitlements（每個 IPA 多 1 個請求）
  // 0 = 零額外成本（建議保持 0）

  /* ---------------- 四、過濾與成本 ---------------- */
  SKIP_DIRS: '',
  // 填要跳過的資料夾名，逗號分隔，例如 '舊版,Backup'

  MAX_APPS: 300,
  // 填最多收錄幾個 App

  CACHE_TTL: 600,
  // 填邊緣快取秒數（600 = 10 分鐘）

  MAX_SUBREQ: 44,
  // 填每次請求的 subrequest 預算（免費方案上限 50）
};

const CAT_MAP = {
  spotify: 'Music', youtube: 'Entertainment', yt: 'Entertainment', netflix: 'Entertainment',
  music: 'Music', game: 'Games', games: 'Games', emu: 'Games', emulator: 'Games',
  tool: 'Utilities', tools: 'Utilities', utility: 'Utilities', tweak: 'Utilities',
  app: 'Utilities', apps: 'Utilities', ipa: 'Utilities',
  social: 'Social', chat: 'Social', photo: 'Photo & Video', video: 'Photo & Video',
  dev: 'Developer', developer: 'Developer', work: 'Productivity', office: 'Productivity',
  book: 'Books', read: 'Books', news: 'News', nav: 'Navigation', map: 'Navigation',
  shop: 'Shopping', sport: 'Sports', travel: 'Travel', finance: 'Finance', edu: 'Education',
  instagram: 'Social', threads: 'Social', tiktok: 'Social', douyin: 'Social',
  discord: 'Social', telegram: 'Social', whatsapp: 'Social', signal: 'Social',
  youtubemusic: 'Music', ytmusic: 'Music', laya: 'Music', soundcloud: 'Music',
  feather: 'Utilities', sideload: 'Utilities', sign: 'Utilities', esign: 'Utilities',
  mornye: 'Utilities', unbound: 'Music', wrapped: 'Music', twitch: 'Entertainment',
};

const mem = new Map();
let SUBQ = 0; // 今次請求已用幾多個 subrequest（免費方案上限 50）

/* ------------------------------------------------------------------ 入口 */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    SUBQ = 0;
    try {
      // 路由都支援「帶副檔名」的寫法：
      //   /icon.png  /appicon.png  /i/<token>.png   → 圖示
      //   /dl  /dl/xxx.ipa  /d/<token>.ipa  /ipa/xxx.ipa → 下載代理
      //   /   /source.json  /altsource.json  /apps.json  → 源 JSON（任何其他路徑都當源）
      const path = url.pathname.replace(/\/+$/, '') || '/';
      if (/^\/(icon|appicon|i|logo)(\.(png|jpe?g|webp))?(\/.*)?$/i.test(path)) {
        return await handleIcon(url, env, path);
      }
      if (/^\/(dl|download|d|ipa)(\/.*)?$/i.test(path)) {
        return await handleDownload(request, url, env, path);
      }
      if (path === '/health') return await handleHealth(url, env);
      return await handleSource(request, url, env);
    } catch (err) {
      return json({ error: String((err && err.message) || err) }, 500);
    }
  },
};

/* ------------------------------------------------------------------ 配置 */

// 取設定：SETTINGS 有填就用；留空就退返 Dashboard 變數；都冇就用內建預設
function setting(env, key, dflt) {
  const s = SETTINGS[key];
  if (s !== undefined && s !== null && s !== '') return s;
  const e = env ? env[key] : undefined;
  if (e !== undefined && e !== null && e !== '') return e;
  return dflt;
}

// 開關：1 = 開、0 = 關（'true'/'false' 都接受）
function flag(env, key, dflt) {
  const v = String(setting(env, key, dflt ? '1' : '0')).trim().toLowerCase();
  return !(v === '0' || v === 'false' || v === 'no' || v === 'off' || v === '');
}

// 數字設定
function numSetting(env, key, dflt, min) {
  const n = parseInt(String(setting(env, key, dflt)), 10);
  const v = Number.isFinite(n) ? n : dflt;
  return min === undefined ? v : Math.max(min, v);
}

function config(env, url) {
  // 容錯：只填網域（例如 pan.example.com）都照用，自動補 https://
  // 多站：'https://主站,https://備站'，或分開寫 OPENLIST_BASE_2
  const norm = (v) => {
    let u = trimSlash(String(v || '').trim());
    if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u.replace(/^\/+/, '');
    return u;
  };
  const list = ['OPENLIST_BASE', 'OPENLIST_BASE_2', 'OPENLIST_BASE_3']
    .map((k) => setting(env, k, ''))
    .filter(Boolean)
    .join(',')
    .split(/[,，\s]+/)
    .map(norm)
    .filter(Boolean);
  const bases = [...new Set(list)];
  if (!bases.length) bases.push('https://pan.example.com', 'https://backup-pan.example.com');
  const base = bases[0];
  const root = String(setting(env, 'ROOT_PATH', '/Apps/iOS/IPA'));
  const websiteRaw = String(setting(env, 'SOURCE_WEBSITE', '') || '');
  return {
    base,
    bases,
    root: root.startsWith('/') ? root : '/' + root,
    token: setting(env, 'OPENLIST_TOKEN', ''),
    name: setting(env, 'SOURCE_NAME', 'OpenList IPA'),
    id: setting(env, 'SOURCE_ID', 'com.example.ipa'),
    desc: setting(env, 'SOURCE_DESC', '由 OpenList 目錄自動生成的 AltStore 軟體源'),
    icon: setting(env, 'SOURCE_ICON', ''),
    header: setting(env, 'SOURCE_HEADER', ''),
    website: websiteRaw || base,
    websiteAuto: !websiteRaw,
    patreon: setting(env, 'PATREON_URL', ''),
    tint: setting(env, 'TINT_COLOR', '#F54F32'),
    skip: String(setting(env, 'SKIP_DIRS', '')).split(',').map((x) => x.trim()).filter(Boolean),
    noPlist: flag(env, 'NO_PLIST', false),
    itunes: flag(env, 'ITUNES', true),
    includeBuild: flag(env, 'INCLUDE_BUILD', false),
    forceProxy: flag(env, 'FORCE_PROXY', false),
    extUrls: flag(env, 'EXT_URLS', false),
    dlRedirect: flag(env, 'DL_REDIRECT', false),
    deep: flag(env, 'DEEP', false),
    maxSub: numSetting(env, 'MAX_SUBREQ', 44, 1),
    splitBundle: flag(env, 'SPLIT_BUNDLE', true),
    iconProxy: flag(env, 'ICON_PROXY', false),
    ttl: numSetting(env, 'CACHE_TTL', 600, 30),
    maxApps: numSetting(env, 'MAX_APPS', 300, 1),
    skipGuess: flag(env, 'SKIP_GUESS', false),
    variant: String(setting(env, 'VARIANT', 'all')).toLowerCase(),
    // 只留最新版：1 = 開、0 = 關（版本用 Info.plist 的 CFBundleShortVersionString 比較）
    latestOnly: flag(env, 'LATEST_ONLY', true),
    origin: url.origin,
  };
}

/* ------------------------------------------------------------------ 源 JSON */

async function handleSource(request, url, env) {
  const cfg0 = config(env, url);
  const ttl = cfg0.ttl;
  const bucket = Math.floor(Date.now() / (ttl * 1000));
  const cacheKey = new Request(
    `${url.origin}/__cache/${encodeURIComponent(cfg0.root)}?b=${bucket}&n=${encodeURIComponent(cfg0.name)}`,
    { method: 'GET' },
  );
  const cache = typeof caches !== 'undefined' ? caches.default : null;

  if (cache && !url.searchParams.has('nocache')) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  // 多站次序：主站掛掉／斷網／回傳密文（全部解析失敗）就自動用下一個
  const tried = [];
  let best = null;
  let usable = false;
  let usedBase = cfg0.base;
  for (const b of cfg0.bases) {
    const cfg = { ...cfg0, base: b, website: cfg0.websiteAuto ? b : cfg0.website };
    let out = null;
    try {
      out = await buildSource(cfg, env, url);
    } catch {
      tried.push(`${hostOf(b)}:unreachable`);
      continue;
    }
    const apps = out.source.apps.length;
    const ok = apps > 0 && (out.filesTotal === 0 || out.guessed < out.filesTotal);
    tried.push(`${hostOf(b)}:ipa=${out.filesTotal},app=${apps},guess=${out.guessed}`);
    if (ok) {
      best = out;
      usedBase = b;
      usable = true;
      break;
    }
    if (!best || apps > best.source.apps.length) {
      best = out;
      usedBase = b;
    }
  }
  if (!best) return json({ error: '所有 OpenList 網址都連不上', tried }, 502);

  const headers = new Headers(best.headers);
  headers.set('x-base', hostOf(usedBase));
  headers.set('x-bases-tried', String(tried.length));
  headers.set('x-tried', tried.join(' | '));
  const res = new Response(best.body, { headers });
  // 只快取「真係解析成功」的結果，免得壞站的空結果被鎖 10 分鐘
  if (cache && usable) {
    try {
      await cache.put(cacheKey, res.clone());
    } catch {}
  }
  return res;
}

function hostOf(u) {
  return String(u).replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

async function buildSource(cfg, env, url) {
  const ttl = cfg.ttl;
  const files = [];
  const wctx = { icons: {}, inherit: null };
  await walk(cfg, env, cfg.root, 0, files, cfg.maxApps, wctx);
  const rootIcon = wctx.icons[cfg.root] || null;

  const records = [];
  const stats = { guessed: 0 };
  const queue = files.slice();
  const workers = Array.from({ length: Math.min(3, queue.length) }, () => worker(queue));
  await Promise.all(workers);

  // 第一階段（並行）：逐個 IPA 解析後設資料，計好版本、標籤、說明檔
  async function worker(q) {
    for (;;) {
      const file = q.shift();
      if (!file) return;
      let meta;
      try {
        meta = await getMeta(cfg, env, file);
      } catch {
        meta = guessMeta(file);
      }
      if (meta._guessed) {
        stats.guessed++;
        if (cfg.skipGuess) continue;
      }
      const bundle = meta.bundle || guessMeta(file).bundle;
      const variant = variantOf(file.base);
      // 同一版本有 Patched / Unpatched 兩份時，只留設定的那一份
      if (cfg.variant !== 'all' && variant !== 'plain' && variant !== cfg.variant) continue;

      const baseName = meta.name || file.base;
      // 標籤一律保留 Patched／Unpatched 原文，唔剝走
      const label = variantLabel(file.base, baseName, true);
      const { head, tag } = splitVariantTag(label, variant);
      // 資料夾內的 info.md／簡介.txt 可覆寫名稱、副標、介紹、bundle 後綴
      const info = parseAppInfo(file.infoPath ? await readInfoText(cfg, file) : '');
      if (file.infoReadme) {
        // README 份量通常係筆記／更新記錄，只借它的正文做介紹
        for (const k of ['name', 'subtitle', 'bundle', 'tint', 'developer', 'category']) delete info[k];
      }
      const ver0 = meta.version || '1.0';
      // 版本號（9.2.10）來自 Info.plist；檔名另一個版本（7.6.0）通常係插件版本
      const tweakVer = tweakVersion(file.base, ver0);
      // 後綴：有 Patched／Unpatched 就只用變體字（com.spotify.client.Patched），
      // 冇就用 mod 名（com.google.ios.youtube.YouMod）；兩者都保留原本大小寫
      const autoSuffix = (tag || head || '')
        .split(/\s+/)
        .filter(Boolean)
        .map((t) => t.replace(/[^A-Za-z0-9.]+/g, ''))
        .join('');
      const modLabel = [head, tweakVer, tag].filter(Boolean).join(' ');
      const displayVersion = [ver0, tag].filter(Boolean).join(' ');
      const plugin = [head, tweakVer].filter(Boolean).join(' ');
      const verDesc =
        [displayVersion || `${baseName} ${ver0}`, plugin ? `插件 ${plugin}` : ''].filter(Boolean).join(' · ') ||
        displayVersion;

      let store = null;
      if (cfg.itunes && !bundle.startsWith('com.openlist.')) {
        store = await itunesLookup(cfg, env, bundle).catch(() => null);
      }
      const dev =
        (store && store.dev) || meta.dev || meta.team || devFromBundle(bundle, meta.name || file.base);

      const ver = {
        version: displayVersion,
        date: toIso(file.modified),
        localizedDescription: verDesc,
        downloadURL: downloadUrl(cfg, file, env),
        size: file.size || 0,
        minOSVersion: meta.minOS || '14.0',
        versionDescription: variantNote(variant, [head, tweakVer].filter(Boolean).join(' ')),
        _prio: variant === 'unpatched' ? 3 : variant === cfg.variant ? 2 : variant === 'plain' ? 1 : 0,
        _label: `${modLabel} ${variant}`.toLowerCase(),
        // 比較「最新版」時用這個：IPA 內 Info.plist 的 CFBundleShortVersionString
        _plistVersion: String(ver0),
        _plistOk: meta._guessed ? 0 : 1,
      };
      if (cfg.includeBuild && meta.build) ver.buildVersion = String(meta.build);

      records.push({ file, meta, bundle, variant, baseName, head, tag, info, autoSuffix, dev, store, ver });
    }
  }

  /* 第二階段：同一個 bundle 有多個 mod／變體先分卡（com.xxx.YouMod），
     單一份就唔加後綴，同「官方 bundle id」保持一致 */
  const byBundle = new Map();
  const groups = new Map();
  for (const r of records) {
    const k = r.bundle.toLowerCase();
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }

  for (const list of groups.values()) {
    const modSuffixes = new Set(list.map((r) => r.autoSuffix).filter(Boolean));
    const forced = list.some((r) => r.info.bundle);
    const needSplit = forced || (cfg.splitBundle && modSuffixes.size > 1);

    for (const r of list) {
      const { file, meta, info, baseName, head, tag } = r;
      const suffix = info.bundle
        ? String(info.bundle).replace(/^\./, '')
        : needSplit
          ? r.autoSuffix
          : '';
      const shownBundle = suffix ? `${r.bundle}.${suffix}` : r.bundle;
      const key = shownBundle.toLowerCase();
      const appName = info.name || (suffix ? `${baseName} (${tag || head || suffix})` : baseName);

      let app = byBundle.get(key);
      if (!app) {
        app = {
          name: appName,
          bundleIdentifier: shownBundle,
          developerName: info.developer || r.dev,
          subtitle:
            info.subtitle ||
            [
              suffix ? tag || head || suffix : '',
              !suffix && r.dev && r.dev !== baseName ? r.dev : '',
              !suffix && file.top && file.top !== baseName && file.top !== r.dev ? file.top : '',
            ]
              .filter(Boolean)
              .join(' · ') ||
            r.dev,
          localizedDescription:
            info.description ||
            [appName, meta.version ? '版本 ' + meta.version : ''].filter(Boolean).join(' · '),
          iconURL:
            (file.iconPath ? iconLink(cfg, { path: file.iconPath, sign: file.iconSign, size: file.iconSize }) : '') ||
            (r.store && r.store.icon) ||
            `${cfg.origin}/icon.png?p=${encodeURIComponent(file.full)}&v=${file.size}`,
          tintColor: info.tint || cfg.tint,
          category: info.category || categoryOf(file.top) || (r.store && r.store.cat) || 'Utilities',
          screenshots: [],
          appPermissions: {
            entitlements: Array.isArray(meta.entitlements) ? meta.entitlements : [],
            privacy: meta.privacy || {},
          },
          versions: [],
          _name: file.base,
          _top: file.top,
        };
        byBundle.set(key, app);
      }
      // 同一個 version + 同一個變體標籤 只留一份（YouMod / YouTubePlus 呢類會保留）
      const dup = app.versions.find((v) => v.version === r.ver.version && v._label === r.ver._label);
      if (dup) {
        if (r.ver._prio > dup._prio) Object.assign(dup, r.ver);
      } else {
        app.versions.push(r.ver);
      }
    }
  }

  const apps = [...byBundle.values()].map((a) => {
    a.versions.sort(
      (x, y) =>
        // 1) 讀得到 Info.plist 的排前面（靠檔名猜的版本唔可信）
        (y._plistOk || 0) - (x._plistOk || 0) ||
        // 2) CFBundleShortVersionString 高者優先
        cmpVersion(y._plistVersion, x._plistVersion) ||
        (y._prio || 0) - (x._prio || 0) ||
        String(y.date).localeCompare(String(x.date)),
    );
    // LATEST_ONLY=1：同一個 bundleIdentifier 只留版本最高嗰一份
    a.versions = a.versions.slice(0, cfg.latestOnly ? 1 : 12);
    const latest = a.versions[0];
    if (latest) {
      a.version = latest.version;
      a.versionDate = latest.date;
      a.downloadURL = latest.downloadURL;
      a.size = latest.size;
    }
    for (const v of a.versions) {
      delete v._prio;
      delete v._label;
      delete v._plistVersion;
      delete v._plistOk;
    }
    delete a._name;
    delete a._top;
    return a;
  });
  apps.sort((a, b) => a.name.localeCompare(b.name));

  // featuredApps：可用 FEATURED_APPS="bundle.id,App 名" 指定，否則自動取前 6 個
  const wish = String(setting(env, 'FEATURED_APPS', ''))
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  const featured = wish.length
    ? wish
        .map((k) => apps.find((a) => a.bundleIdentifier.toLowerCase() === k.toLowerCase() || a.name === k))
        .filter(Boolean)
        .map((a) => a.bundleIdentifier)
    : apps.slice(0, 6).map((a) => a.bundleIdentifier);

  const source = {
    name: cfg.name,
    identifier: cfg.id,
    subtitle: `${apps.length} 個 App · OpenList 自動同步`,
    description: cfg.desc,
    iconURL:
      cfg.icon ||
      (rootIcon ? iconLink(cfg, rootIcon) : '') ||
      (apps[0] && apps[0].iconURL) ||
      `${url.origin}/icon`,
    website: cfg.website,
    tintColor: cfg.tint,
    featuredApps: featured,
    apps,
  };
  if (cfg.patreon) source.patreonURL = cfg.patreon;
  if (cfg.header) source.headerURL = cfg.header;

  const body = JSON.stringify(source, null, url.searchParams.has('pretty') ? 2 : 0);
  return {
    body,
    source,
    filesTotal: files.length,
    guessed: stats.guessed,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': `public, max-age=${ttl}`,
      'access-control-allow-origin': '*',
      'x-app-count': String(apps.length),
      'x-guessed': String(stats.guessed),
      'x-subreq': String(SUBQ),
      'x-deep': cfg.deep ? '1' : '0',
      'x-latest-only': cfg.latestOnly ? '1' : '0',
      'x-worker-version': VERSION,
    },
  };
}

/* ------------------------------------------------------------------ 目錄遍歷 */

async function walk(cfg, env, dir, depth, out, maxApps, ctx) {
  if (out.length >= maxApps || depth > 6) return;
  ctx = ctx || { icons: {}, inherit: null };
  let entries;
  try {
    entries = await listDir(cfg, env, dir);
  } catch {
    return;
  }

  // 呢個資料夾有冇自己的圖示檔（icon.png / logo.png …）
  const iconHit = pickIconEntry(entries);
  const icon = iconHit
    ? { path: joinPath(dir, iconHit.name), sign: iconHit.sign || '', size: iconHit.size || 0 }
    : ctx.inherit;
  if (iconHit) ctx.icons[dir] = icon;

  // 說明檔（info.md / 簡介.txt / README.md …）只對同一個資料夾的 IPA 生效，不繼承
  const infoHit = pickInfoEntry(entries);
  const infoFile = infoHit
    ? {
        path: joinPath(dir, infoHit.name),
        sign: infoHit.sign || '',
        size: infoHit.size || 0,
        // README 只當「介紹」用，唔可以改 App 名稱／bundle（免得被標題騎劫）
        readme: /^readme/i.test(infoHit.name),
      }
    : null;

  for (const e of entries) {
    if (out.length >= maxApps) return;
    const full = joinPath(dir, e.name);
    if (e.is_dir) {
      if (cfg.skip.includes(e.name)) continue;
      await walk(cfg, env, full, depth + 1, out, maxApps, { icons: ctx.icons, inherit: icon });
    } else if (/\.(ipa|adp)$/i.test(e.name)) {
      const rel = full.slice(cfg.root.length).replace(/^\//, '');
      const baseNameOnly = e.name.replace(/\.(ipa|adp)$/i, '');
      // 單一 IPA 專用的說明檔：<檔名>.md 或 <檔名>.txt（優先於資料夾的 info.md）
      const side = entries.find(
        (x) => !x.is_dir && new RegExp(`^${escapeRe(baseNameOnly)}\\.(md|txt|markdown)$`, 'i').test(x.name),
      );
      const useInfo = side
        ? { path: joinPath(dir, side.name), sign: side.sign || '', size: side.size || 0, readme: false }
        : infoFile;
      out.push({
        full,
        name: e.name,
        base: baseNameOnly,
        size: e.size || 0,
        modified: e.modified || new Date().toISOString(),
        sign: e.sign || '',
        dir,
        top: rel.includes('/') ? rel.split('/')[0] : '',
        iconPath: icon ? icon.path : '',
        iconSign: icon ? icon.sign : '',
        iconSize: icon ? icon.size : 0,
        infoPath: useInfo ? useInfo.path : '',
        infoSign: useInfo ? useInfo.sign : '',
        infoSize: useInfo ? useInfo.size : 0,
        infoReadme: useInfo ? !!useInfo.readme : false,
      });
    }
  }
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function pickIconEntry(entries) {
  const order = ['icon.png', 'icon.jpg', 'icon.jpeg', 'icon.webp', 'logo.png', 'cover.png'];
  const files = entries.filter((e) => !e.is_dir);
  for (const want of order) {
    const hit = files.find((e) => e.name.toLowerCase() === want);
    if (hit) return hit;
  }
  return files.find((e) => /^(icon|logo|cover)\.(png|jpe?g|webp)$/i.test(e.name)) || null;
}

function pickInfoEntry(entries) {
  const files = entries.filter((e) => !e.is_dir);
  const order = [
    'info.md', 'info.txt', 'meta.md', 'meta.txt', 'source.md', 'source.txt',
    '介紹.md', '介紹.txt', '簡介.md', '簡介.txt',
    'description.md', 'description.txt', 'readme.md', 'README.md', 'readme.txt', 'README.txt',
  ];
  for (const want of order) {
    const hit = files.find((e) => e.name.toLowerCase() === want.toLowerCase());
    if (hit) return hit;
  }
  return files.find((e) => /^(info|meta|source|description|readme|簡介|介紹)\.(md|txt|markdown)$/i.test(e.name)) || null;
}

async function listDir(cfg, env, path) {
  SUBQ++;
  const res = await fetch(`${cfg.base}/api/fs/list`, {
    method: 'POST',
    headers: apiHeaders(cfg),
    body: JSON.stringify({ path, password: '', page: 1, per_page: 1000, refresh: false }),
  });
  const data = await res.json().catch(() => null);
  if (!data || data.code !== 200 || !data.data) {
    throw new Error(`列目錄失敗 ${path}: ${data && data.message}`);
  }
  return data.data.content || [];
}

function apiHeaders(cfg) {
  const h = new Headers({ 'content-type': 'application/json' });
  if (cfg.token) h.set('authorization', cfg.token);
  return h;
}

/* ------------------------------------------------------------------ 後設資料 */

/* 讀資料夾內的說明檔（info.md / 簡介.txt / README.md …），上限 8KB */
async function readInfoText(cfg, file) {
  if (!file || !file.infoPath) return '';
  const key = 'i:' + file.infoPath;
  const hit = mem.get(key);
  if (hit && hit.s === file.infoSize) return hit.t;
  let link = file.infoSign
    ? `${cfg.base}/p${encodePath(file.infoPath)}?sign=${signQs(file.infoSign)}`
    : '';
  if (!link) {
    const got = await fsGet(cfg, file.infoPath).catch(() => null);
    link = got && got.raw_url;
  }
  if (!link) return '';
  let text = '';
  try {
    const res = await fetch(link, { headers: { range: 'bytes=0-8191' } });
    if (res.ok) {
      text = new TextDecoder('utf-8').decode(await res.arrayBuffer());
      text = text.replace(/^\uFEFF/, '');
    }
  } catch {}
  mem.set(key, { s: file.infoSize, t: text });
  return text;
}

/* 解析說明檔：頂部 `key: value` 逐行（可選），其餘當正文介紹 */
const INFO_KEYS = {
  name: 'name', title: 'name', 名稱: 'name', 名称: 'name', 名: 'name',
  subtitle: 'subtitle', 副標題: 'subtitle', 副標: 'subtitle', 一句話: 'subtitle',
  description: 'description', desc: 'description', 介紹: 'description', 簡介: 'description',
  介紹文: 'description', 說明: 'description',
  developer: 'developer', dev: 'developer', 開發者: 'developer', 作者: 'developer',
  category: 'category', 分類: 'category', 类别: 'category',
  bundle: 'bundle', bundleid: 'bundle', bundleidentifier: 'bundle',
  tint: 'tint', tintcolor: 'tint', 顏色: 'tint',
};

function parseAppInfo(text) {
  const out = {};
  if (!text) return out;
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  let i = 0;
  for (; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line === '---') { if (!line) continue; i++; break; }
    const m = line.match(/^([A-Za-z\u4e00-\u9fff ]{2,20})\s*[:：]\s*(.+)$/);
    if (!m) break;
    const key = INFO_KEYS[m[1].toLowerCase().replace(/\s+/g, '')] || INFO_KEYS[m[1]];
    if (!key) break;
    out[key] = m[2].trim();
  }
  let rest = lines.slice(i);
  // 冇 name: 就用第一行 `# 標題` 做名稱
  if (!out.name) {
    const idx = rest.findIndex((l) => l.trim());
    const h = idx >= 0 ? rest[idx].trim().match(/^#{1,3}\s+(.+)$/) : null;
    if (h) {
      out.name = h[1].trim();
      rest = rest.slice(idx + 1);
    }
  }
  const body = rest.join('\n').trim();
  if (body) out.description = out.description || body;
  if (out.description) out.description = tidyText(out.description);
  for (const k of ['name', 'subtitle', 'developer', 'category', 'bundle', 'tint']) {
    if (out[k]) out[k] = tidyText(out[k]);
  }
  if (out.tint && !out.tint.startsWith('#')) out.tint = '#' + out.tint;
  return out;
}

/* 去掉 Markdown 裝飾，AltStore 只顯示純文字 */
function tidyText(t) {
  return String(t)
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<\/(p|div|li|summary|details|pre|h[1-6])>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/[*_`]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 1200);
}

async function getMeta(cfg, env, file) {
  const key = 'm:' + file.full;
  const hit = mem.get(key);
  if (hit && hit.s === file.size && hit.t === file.modified) return hit.m;

  if (env && env.META) {
    const raw = await env.META.get(key, 'json').catch(() => null);
    if (raw && raw.s === file.size && raw.t === file.modified) {
      mem.set(key, raw);
      return raw.m;
    }
  }

  let meta = null;
  if (!cfg.noPlist) {
    try {
      meta = /\.adp$/i.test(file.name) ? await readAdpMeta(cfg, file, env) : await readIpaMeta(cfg, file, env);
    } catch {
      meta = null;
    }
  }
  if (!meta) meta = guessMeta(file);

  const rec = { s: file.size, t: file.modified, m: meta };
  mem.set(key, rec);
  if (env && env.META) {
    try {
      await env.META.put(key, JSON.stringify(rec), { expirationTtl: 60 * 60 * 24 * 30 });
    } catch {}
  }
  return meta;
}

function guessMeta(file) {
  const name = (file.top || file.base).replace(/[_-]+/g, ' ').trim();
  const m = /(\d+(?:\.\d+){1,3})/.exec(file.base);
  const slug = name.toLowerCase().replace(/[^a-z0-9]/g, '') || 'app';
  return {
    name,
    version: m ? m[1] : '1.0',
    bundle: `com.openlist.${slug}`,
    dev: 'OpenList',
    minOS: '14.0',
    _guessed: true,
  };
}

async function readIpaMeta(cfg, file, env) {
  const url = await resolveDownload(cfg, file, env);
  const zip = await openZip(url);
  const infoEntry = zip.entries.find((e) => /^Payload\/[^/]+\.app\/Info\.plist$/i.test(e.name));
  if (!infoEntry) throw new Error('找不到 Info.plist: ' + file.name);
  // 跟 AltStudio 做法：同一個 IPA 內讀 Info.plist + embedded.mobileprovision
  const provEntry =
    cfg.deep && SUBQ < cfg.maxSub
      ? zip.entries.find((e) => /^Payload\/[^/]+\.app\/embedded\.mobileprovision$/i.test(e.name))
      : null;
  const [buf, provBuf] = await readEntries(url, [infoEntry, provEntry]);
  const plist = parsePlist(buf);
  const bundle = str(plist.CFBundleIdentifier);
  if (!bundle) throw new Error('Info.plist 缺 CFBundleIdentifier');
  const meta = {
    bundle,
    name: str(plist.CFBundleDisplayName) || str(plist.CFBundleName) || file.base,
    version: str(plist.CFBundleShortVersionString) || '1.0',
    build: str(plist.CFBundleVersion) || '',
    minOS: str(plist.MinimumOSVersion) || '14.0',
  };

  // 私隱權限說明（NS*UsageDescription）本來就喺 Info.plist，零額外請求
  const privacy = pickPrivacy(plist);
  if (Object.keys(privacy).length) meta.privacy = privacy;

  // 授權（Entitlements）同樣來自 mobileprovision（多數情況同 Info.plist 合併成一個請求）
  if (provBuf) {
    try {
      const prov = parseProvision(provBuf);
      if (prov) {
        if (prov.Entitlements && typeof prov.Entitlements === 'object') {
          meta.entitlements = Object.keys(prov.Entitlements).sort();
        }
        if (prov.TeamName) meta.team = String(prov.TeamName);
      }
    } catch {}
  }
  return meta;
}

/* 只抽 Info.plist 內的 NS*UsageDescription */
function pickPrivacy(plist) {
  const out = {};
  for (const [k, v] of Object.entries(plist || {})) {
    if (/^NS[A-Za-z0-9]+UsageDescription$/.test(k) && typeof v === 'string' && v.trim()) {
      out[k] = v.trim();
    }
  }
  return out;
}

/* embedded.mobileprovision 係 CMS 包住的 XML plist，抽出中間那段再解析 */
function parseProvision(buf) {
  const text = new TextDecoder('utf-8').decode(buf);
  const i = text.indexOf('<?xml');
  const j = text.indexOf('</plist>');
  if (i < 0 || j < 0) return null;
  try {
    return parseXmlPlist(text.slice(i, j + 8));
  } catch {
    return null;
  }
}

/* ADP（.adp）＝ ZIP 內有 manifest.json，欄位同 AltStudio 讀法一致 */
async function readAdpMeta(cfg, file, env) {
  const url = await resolveDownload(cfg, file, env);
  const zip = await openZip(url);
  const entry = zip.entries.find((e) => /(^|\/)manifest\.json$/i.test(e.name));
  if (!entry) throw new Error('ADP 找不到 manifest.json: ' + file.name);
  const j = JSON.parse(new TextDecoder('utf-8').decode(await readEntry(url, entry)));
  const bundle = str(j.bundleIdentifier);
  if (!bundle) throw new Error('manifest.json 缺 bundleIdentifier: ' + file.name);
  return {
    bundle,
    name: str(j.name) || str(j.itemName) || file.base,
    version: str(j.shortVersionString) || str(j.bundleShortVersionString) || '1.0',
    build: str(j.bundleVersion) || '',
    minOS: str(j.minimumSystemVersions && j.minimumSystemVersions.ios) || '14.0',
    adp: true,
  };
}

function str(v) {
  if (v === null || v === undefined) return '';
  return typeof v === 'string' ? v : String(v);
}

/* ------------------------------------------------------------------ 下載地址 */

async function resolveDownload(cfg, file, env) {
  if (cfg.forceProxy) return null; // 代理模式在 /dl 處理
  if (file.sign) return `${cfg.base}/p${encodePath(file.full)}?sign=${signQs(file.sign)}`;
  const info = await fsGet(cfg, file.full);
  if (info && info.raw_url) return info.raw_url;
  throw new Error('無法取得下載地址: ' + file.full);
}

function iconLink(cfg, icon) {
  if (!icon || !icon.path) return '';
  // 想要網址以 .png 收尾（EXT_URLS=1）：/i/<token>.png
  if (cfg.extUrls) {
    const t = pathToken({ p: icon.path, s: icon.sign || '', i: true, v: icon.size || 0 });
    return `${cfg.origin}/i/${t}.png`;
  }
  if (icon.sign && !cfg.forceProxy && !cfg.iconProxy) {
    return `${cfg.base}/p${encodePath(icon.path)}?sign=${signQs(icon.sign)}`;
  }
  return `${cfg.origin}/icon.png?img=1&p=${encodeURIComponent(icon.path)}&v=${icon.size || 0}`;
}

function downloadUrl(cfg, file, env) {
  if (cfg.extUrls) {
    const t = pathToken({ p: file.full, s: file.sign || '' });
    return `${cfg.origin}/d/${t}.ipa`;
  }
  if (cfg.forceProxy || !file.sign) return `${cfg.origin}/dl?p=${encodeURIComponent(file.full)}`;
  return `${cfg.base}/p${encodePath(file.full)}?sign=${signQs(file.sign)}`;
}

async function fsGet(cfg, path) {
  SUBQ++;
  const res = await fetch(`${cfg.base}/api/fs/get`, {
    method: 'POST',
    headers: apiHeaders(cfg),
    body: JSON.stringify({ path, password: '' }),
  });
  const data = await res.json().catch(() => null);
  return data && data.code === 200 ? data.data : null;
}

/* ------------------------------------------------------------------ 下載代理 */

async function handleDownload(request, url, env, path = url.pathname) {
  const cfg = config(env, url);
  // /d/<token>.ipa 這種「有副檔名」的寫法；亦支援 /dl/Foo.ipa?p=/full/path.ipa
  const tm = String(path).match(/^\/(?:d|dl|download|ipa)\/([^/]+?)\.(?:ipa|pkg)$/i);
  const tok = tm ? readToken(tm[1]) : null;
  let p = (tok && tok.p) || url.searchParams.get('p');
  if (!p && tm) p = decodeURIComponent(tm[1]); // 直接寫檔名嘅情況，用 ?p= 補
  if (!p) return new Response('missing p', { status: 400 });
  const info = await fsGet(cfg, p);
  if (!info || !info.raw_url) return new Response('not found', { status: 404 });
  // DL_REDIRECT=1：只回 302 去簽章連結，網址仍然以 .ipa 收尾，但唔經 Worker 中轉流量
  if (cfg.dlRedirect && !cfg.forceProxy) {
    return new Response(null, {
      status: 302,
      headers: { location: info.raw_url, 'cache-control': 'no-store' },
    });
  }
  const headers = new Headers();
  const range = request.headers.get('Range');
  if (range) headers.set('range', range);
  const res = await fetch(info.raw_url, { headers });
  const out = new Response(res.body, {
    status: res.status,
    headers: {
      'content-type': 'application/octet-stream',
      'accept-ranges': 'bytes',
      'content-length': res.headers.get('content-length') || '',
      'content-range': res.headers.get('content-range') || '',
      'content-disposition': `attachment; filename*=utf-8''${encodeURIComponent(p.split('/').pop())}`,
      'access-control-allow-origin': '*',
    },
  });
  if (!out.headers.get('content-range')) out.headers.delete('content-range');
  return out;
}

/* ------------------------------------------------------------------ 圖示 */

async function handleIcon(url, env, path = url.pathname) {
  const cfg = config(env, url);
  // /i/<token>.png 這種「有副檔名」的寫法：token 內含 p / s / i
  const tm = String(path).match(/^\/(?:i|icon|appicon|logo)\/([^/]+?)\.(?:png|jpe?g|webp)$/i);
  const tok = tm ? readToken(tm[1]) : null;
  const p = (tok && tok.p) || url.searchParams.get('p');
  const sign = (tok && tok.s) || url.searchParams.get('s');
  const img = (tok && tok.i) || url.searchParams.get('img') === '1';
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = cache
    ? new Request(
        `${url.origin}/__icon/${encodeURIComponent(p || '')}?v=${url.searchParams.get('v') || ''}&i=${img ? 1 : 0}&k=${String(sign || '').slice(-10)}`,
      )
    : null;
  if (cache && cacheKey) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }
  let png = null;
  let iconType = 'image/png';
  if (p) {
    try {
      let link = null;
      if (sign) link = `${cfg.base}/p${encodePath(p)}?sign=${signQs(sign)}`;
      else {
        const info = await fsGet(cfg, p);
        link = info && info.raw_url;
      }
      // img=1：p 直接係一張圖（例如資料夾內的 icon.png），唔需要拆 ZIP
      if (link && img) {
        const r = await fetch(link);
        if (r.ok) {
          const b = new Uint8Array(await r.arrayBuffer());
          const isPng = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
          const isJpg = b[0] === 0xff && b[1] === 0xd8;
          if (isPng || isJpg) {
            png = b;
            iconType = isPng ? 'image/png' : 'image/jpeg';
          }
        }
      }
      if (link && !png) {
        const zip = await openZip(link);
        const icons = zip.entries
          .filter((e) => /^Payload\/[^/]+\.app\/[^/]*\.png$/i.test(e.name) && /appicon|itunesartwork/i.test(e.name))
          .sort((a, b) => (b.uncompSize || 0) - (a.uncompSize || 0));
        const pick = icons.find((e) => /appicon/i.test(e.name)) || icons[0];
        if (pick) png = await readEntry(link, pick);
      }
    } catch {}
  }
  if (!png) {
    return new Response(fallbackIcon(), {
      headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' },
    });
  }
  const res = new Response(png, {
    headers: {
      'content-type': iconType,
      'cache-control': 'public, max-age=604800, immutable',
      'access-control-allow-origin': '*',
    },
  });
  if (cache && cacheKey) {
    try {
      await cache.put(cacheKey, res.clone());
    } catch {}
  }
  return res;
}

const FALLBACK_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAgAAAAIACAIAAAB7GkOtAAAHFUlEQVR42u3ZwZGDMBBFQctFCByndFUA5B8CAZADQTgAX3ywwfC7E3AxJeaJ3VbVHwDkeRoBgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAO8mI7i6bZkNgbOMdTeE62pV3RTsfVACAcDqBxlI4X8Atj84nwKAtwucUgHAewXOqgDgjQInVgDwLoFzKwB4i8DpFQC8P+AMCwAAAoCrEzjJAgCAAAAgAPhqxnlGAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQAQACMAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAEAAABAAAAQBAAAAQAAAEgJ8Z624IOM8IAAACAIAA+GoGJxkBAEAAXJ3AGUYAvD/g9CIA3iJwbhEA7xI4sQiANwqcVQHAewVOqQDg7QLnM0Or6qZwRdsyGwJWPwKgBGDvIwAAfMb/AAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAEAAABAEAAABAAAO5mMgJuY1vmY35orLtpcwOtqpsCVr8MEMifgLD9L/a7IABw/hbWAAQAcvevBiAAkLt5NQABAEAAIOzS7SMAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAID/06q6KfAV2zIbwjHGuhsCvgCwlcwZBAC7yYRBALChzBYEAAABwEXVVEEAsK3MEwQAO8skEQCwucwQAQD7y/QQAAAEAFxjzQ0BALvMxBAAsNHMCgEAe82UEACw3cwHAQBAAMAl12QQAGw6zAQBwL4zDdNAALD1zAEEALvPBEAAABAAXIE9OwgA9qCnBgHANvS8IADYiZ4UBACb0TOCAAAgALggezoQAGxJz4UAgF3piRAAsDE9CwIA9qanQAAAEABwfXb9RwDADrX9EQCwSW1/BADi96ntjwBA4la1/REAAAQAYi7Xrv8IACRuWNsfAYDEPWv7IwCQuG1tfwQAEneu7Y8AACAAEHP1dv1HACBx/9r+CAAkNsD2RwAgsQG2PwIAiQ2w/REAAAQAYj4CXP8RAEhsgO2PAEBiA2x/BAASG2D7IwCQ2ADbHwEAQAAg5iPA9R8BgMQG2P4IACQ2wPZHACCxAbY/AgCJDbD9EQAABABiPgJc/xEASGyA7Y8AQGIDbH8EABIbYPsjAJDYANsfAQBAACDmI8D1HwGAxAbY/sRqVd0UAHwBACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACACAARgAgAAAEeQH3tkFRKMwdcwAAAABJRU5ErkJggg==';

function fallbackIcon() {
  const bin = atob(FALLBACK_PNG_B64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/* ------------------------------------------------------------------ ZIP / Range 讀取 */

async function openZip(url) {
  const tail = await httpRange(url, null, 512 * 1024);
  const total = tail.total || tail.bytes.length;
  const buf = tail.bytes;
  const base = total - buf.length;
  const eocd = findEocd(buf);
  if (eocd < 0) throw new Error('不是合法的 ZIP/IPA');
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let cdSize = dv.getUint32(eocd + 12, true);
  let cdOffset = dv.getUint32(eocd + 16, true);
  if (cdOffset === 0xffffffff || cdSize === 0xffffffff) {
    const z = findZip64Eocd(buf);
    if (z >= 0) {
      cdSize = Number(dv.getBigUint64(z + 40));
      cdOffset = Number(dv.getBigUint64(z + 48));
    }
  }

  let cd;
  if (cdOffset >= base) {
    cd = buf.subarray(cdOffset - base, cdOffset - base + cdSize);
  } else {
    cd = (await httpRange(url, cdOffset, cdOffset + cdSize - 1)).bytes;
  }
  const cdv = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
  const entries = [];
  let p = 0;
  const dec = new TextDecoder();
  while (p + 46 <= cd.length && cdv.getUint32(p, true) === 0x02014b50) {
    const method = cdv.getUint16(p + 10, true);
    const compSize = cdv.getUint32(p + 20, true);
    const uncompSize = cdv.getUint32(p + 24, true);
    const nameLen = cdv.getUint16(p + 28, true);
    const extraLen = cdv.getUint16(p + 30, true);
    const commentLen = cdv.getUint16(p + 32, true);
    let localOffset = cdv.getUint32(p + 42, true);
    let cSize = compSize;
    let uSize = uncompSize;
    if (compSize === 0xffffffff || uncompSize === 0xffffffff || localOffset === 0xffffffff) {
      const extra = cd.subarray(p + 46 + nameLen, p + 46 + nameLen + extraLen);
      let q = 0;
      while (q + 4 <= extra.length) {
        const id = extra[q] | (extra[q + 1] << 8);
        const sz = extra[q + 2] | (extra[q + 3] << 8);
        if (id === 0x0001) {
          let r = q + 4;
          const rd = () => {
            // ZIP64 欄位係小端序
            let v = 0;
            for (let i = 0; i < 8 && r + i < extra.length; i++) v += extra[r + i] * Math.pow(256, i);
            r += 8;
            return v;
          };
          if (uncompSize === 0xffffffff) uSize = rd();
          if (compSize === 0xffffffff) cSize = rd();
          if (localOffset === 0xffffffff) localOffset = rd();
          break;
        }
        q += 4 + sz;
      }
    }
    const name = dec.decode(cd.subarray(p + 46, p + 46 + nameLen));
    entries.push({ name, method, compSize: cSize, uncompSize: uSize, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return { entries, total };
}

function findZip64Eocd(buf) {
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x06 && buf[i + 3] === 0x06) return i;
  }
  return -1;
}

function findEocd(buf) {
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) return i;
  }
  return -1;
}

function entrySpan(entry) {
  return { from: entry.localOffset, to: entry.localOffset + 30 + 2048 + entry.compSize };
}

async function untile(b, entry) {
  if (b.length < 30) throw new Error('ZIP 本地頭讀取失敗');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const nameLen = dv.getUint16(26, true);
  const extraLen = dv.getUint16(28, true);
  const start = 30 + nameLen + extraLen;
  let data = b.subarray(start, start + entry.compSize);
  if (data.length < entry.compSize) throw new Error('ZIP 條目讀取被截斷');
  if (entry.method === 8) {
    data = new Uint8Array(await inflateRaw(data));
  } else if (entry.method !== 0) {
    throw new Error('不支援的壓縮方式 ' + entry.method);
  }
  return data;
}

async function readEntry(url, entry) {
  const sp = entrySpan(entry);
  const head = await httpRange(url, sp.from, sp.to);
  return untile(head.bytes, entry);
}

/* 兩個條目如果喺檔案裡相距不遠（例如 Info.plist 同 embedded.mobileprovision），
   就用「一個 Range 請求」一齊讀，唔使每個檔案各花一個 subrequest */
async function readEntries(url, entries) {
  const list = entries.filter(Boolean);
  if (list.length <= 1) return [list[0] ? await readEntry(url, list[0]) : null];
  const spans = list.map(entrySpan);
  const from = Math.min(...spans.map((x) => x.from));
  const to = Math.max(...spans.map((x) => x.to));
  if (to - from > 1024 * 1024) {
    return Promise.all(list.map((e) => readEntry(url, e)));
  }
  const res = await httpRange(url, from, to);
  const out = [];
  for (const e of list) {
    const off = e.localOffset - from;
    if (off < 0 || off >= res.bytes.length) {
      out.push(await readEntry(url, e));
      continue;
    }
    out.push(await untile(res.bytes.subarray(off), e));
  }
  return out;
}

async function inflateRaw(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function httpRange(url, start, end) {
  const headers = new Headers();
  if (start === null || start === undefined) {
    headers.set('range', `bytes=-${end}`);
  } else if (end === null || end === undefined) {
    headers.set('range', `bytes=${start}-`);
  } else {
    headers.set('range', `bytes=${start}-${end}`);
  }
  let res;
  const retryable = (st) => st === 429 || st === 509 || st === 408 || st >= 500;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      SUBQ++;
      res = await fetch(url, { headers, redirect: 'follow' });
      if (res.ok || res.status === 206) break;
      if (!retryable(res.status)) break;
    } catch (e) {
      res = null;
      if (attempt === 3) throw e;
    }
    await new Promise((r) => setTimeout(r, 600 * (attempt + 1) * (attempt + 1)));
  }
  if (!res || (!res.ok && res.status !== 206)) {
    throw new Error('下載失敗 HTTP ' + (res ? res.status : 'network'));
  }
  const cr = res.headers.get('content-range');
  let total = 0;
  if (cr) {
    const m = /\/(\d+)\s*$/.exec(cr);
    if (m) total = parseInt(m[1], 10);
  }
  let raw = new Uint8Array(await res.arrayBuffer());
  const serverIgnoredRange = res.status === 200 && start !== null && start !== undefined;
  if (serverIgnoredRange) raw = raw.subarray(Math.min(start, raw.length));
  if (!total) total = res.status === 206 ? 0 : raw.length + (start || 0);
  return { bytes: raw, total, status: res.status };
}

/* ------------------------------------------------------------------ plist */

function parsePlist(buf) {
  if (buf.length > 8 && buf[0] === 0x62 && buf[1] === 0x70) return parseBplist(buf);
  const text = new TextDecoder('utf-8').decode(buf);
  return parseXmlPlist(text);
}

function parseBplist(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const t = buf.length - 32;
  const offIntSize = buf[t + 6];
  const refSize = buf[t + 7];
  const numObjects = Number(dv.getBigUint64(t + 8));
  const topObject = Number(dv.getBigUint64(t + 16));
  const offTable = Number(dv.getBigUint64(t + 24));
  const offsets = [];
  for (let i = 0; i < numObjects; i++) {
    let o = 0;
    const p = offTable + i * offIntSize;
    for (let j = 0; j < offIntSize; j++) o = o * 256 + buf[p + j];
    offsets.push(o);
  }
  const readUInt = (p, n) => {
    let v = 0;
    for (let i = 0; i < n; i++) v = v * 256 + buf[p + i];
    return v;
  };
  const cache = new Map();
  const dec8 = new TextDecoder('utf-8');
  const dec16 = new TextDecoder('utf-16be');

  function obj(idx, depth) {
    if (depth > 40 || idx >= offsets.length) return null;
    if (cache.has(idx)) return cache.get(idx);
    const off = offsets[idx];
    const marker = buf[off];
    const type = marker >> 4;
    let count = marker & 0x0f;
    let p = off + 1;
    if (count === 0x0f && type !== 0x0) {
      const m2 = buf[p];
      const size = 1 << (m2 & 0x0f);
      count = readUInt(p + 1, size);
      p += 1 + size;
    }
    let val = null;
    switch (type) {
      case 0x0:
        val = (marker & 0x0f) === 0x09 ? true : (marker & 0x0f) === 0x08 ? false : null;
        break;
      case 0x1:
        val = readUInt(p, 1 << count);
        break;
      case 0x2: {
        const sz = 1 << count;
        val = sz === 4 ? dv.getFloat32(p) : dv.getFloat64(p);
        break;
      }
      case 0x3:
        val = new Date(978307200000 + dv.getFloat64(p) * 1000);
        break;
      case 0x4:
        val = dec8.decode(buf.subarray(p, p + count));
        break;
      case 0x5:
        val = dec8.decode(buf.subarray(p, p + count));
        break;
      case 0x6:
        val = dec16.decode(buf.subarray(p, p + count * 2));
        break;
      case 0x8:
        val = readUInt(p, count + 1);
        break;
      case 0xa: {
        val = [];
        for (let i = 0; i < count; i++) {
          const ref = readUInt(p + i * refSize, refSize);
          val.push(obj(ref, depth + 1));
        }
        break;
      }
      case 0xd: {
        val = {};
        for (let i = 0; i < count; i++) {
          const kRef = readUInt(p + i * refSize, refSize);
          const vRef = readUInt(p + count * refSize + i * refSize, refSize);
          const k = obj(kRef, depth + 1);
          val[typeof k === 'string' ? k : String(k)] = obj(vRef, depth + 1);
        }
        break;
      }
      default:
        val = null;
    }
    cache.set(idx, val);
    return val;
  }
  return obj(topObject, 0) || {};
}

function parseXmlPlist(text) {
  const toks = text.match(/<[^>]*>|[^<]+/g) || [];
  let i = 0;

  const skipWs = () => {
    while (i < toks.length && /^\s*$/.test(toks[i])) i++;
  };
  const unesc = (s) =>
    s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
      .replace(/&amp;/g, '&');

  // 讀標籤內文字，遇到對應收尾標籤就停
  function readText() {
    let s = '';
    while (i < toks.length) {
      if (/^<\//.test(toks[i])) { i++; break; }
      if (toks[i].charAt(0) === '<') { i++; continue; }
      s += toks[i] + ' ';
      i++;
    }
    return unesc(s.trim());
  }

  function value() {
    skipWs();
    const t = toks[i];
    if (!t) return null;

    if (/^<dict\s*\/>$/.test(t)) { i++; return {}; }
    if (/^<array\s*\/>$/.test(t)) { i++; return []; }

    if (/^<dict/.test(t)) {
      i++;
      const o = {};
      for (;;) {
        skipWs();
        const tt = toks[i];
        if (!tt) break;
        if (/^<\//.test(tt)) { i++; break; }
        if (/^<key/.test(tt)) {
          const selfClose = /\/>$/.test(tt);
          i++;
          let k = '';
          if (!selfClose) {
            while (i < toks.length && toks[i].charAt(0) !== '<') { k += toks[i]; i++; }
            if (i < toks.length && /^<\/key/.test(toks[i])) i++;
          }
          o[unesc(k.trim())] = value();
          continue;
        }
        if (/^<dict|^<array/.test(tt)) { value(); continue; }
        i++;
      }
      return o;
    }

    if (/^<array/.test(t)) {
      i++;
      const arr = [];
      for (;;) {
        skipWs();
        const tt = toks[i];
        if (!tt) break;
        if (/^<\//.test(tt)) { i++; break; }
        arr.push(value());
      }
      return arr;
    }

    if (/^<true/.test(t)) { i++; return true; }
    if (/^<false/.test(t)) { i++; return false; }
    if (/^<!--/.test(t) || /^<!DOCTYPE/.test(t) || /^<\?/.test(t) || /^<plist/.test(t)) { i++; return value(); }

    if (/^<(string|integer|real|date|data)\b/.test(t)) {
      i++;
      if (/\/>$/.test(t)) return '';
      const s = readText();
      if (/^<(integer|real)\b/.test(t)) return s === '' ? 0 : Number(s);
      return s;
    }

    i++;
    return null;
  }

  const firstPlist = toks.findIndex((t) => /^<plist/.test(t));
  if (firstPlist >= 0) i = firstPlist + 1;
  const v = value();
  return v && typeof v === 'object' ? v : {};
}


/* ------------------------------------------------------------------ 其他 */

async function handleHealth(url, env) {
  const cfg = config(env, url);
  const files = [];
  const wctx = { icons: {}, inherit: null };
  await walk(cfg, env, cfg.root, 0, files, cfg.maxApps, wctx);

  // 逐個網址試一次，睇邊個真係有檔案
  const probes = [];
  let active = cfg.base;
  for (const b of cfg.bases) {
    const c = { ...cfg, base: b };
    const got = [];
    try {
      await walk(c, env, c.root, 0, got, c.maxApps, { icons: {}, inherit: null });
    } catch {}
    probes.push({ base: hostOf(b), ipa: got.length });
    if (got.length && active === cfg.base && !files.length) {
      active = b;
      files.push(...got);
    }
  }
  const out = {
    ok: true,
    version: VERSION,
    latest_only: cfg.latestOnly ? '1（開：只留最新版）' : '0（關：保留全部版本）',
    base: hostOf(active),
    bases: probes,
    root: cfg.root,
    ipa: files.length,
  };
  if (!url.searchParams.has('detail')) return json(out);

  const results = [];
  for (const f of files.slice(0, 30)) {
    try {
      const m = await readIpaMeta(cfg, f, env);
      results.push({ file: f.name, ok: true, bundle: m.bundle, version: m.version });
    } catch (e) {
      results.push({ file: f.name, ok: false, error: String((e && e.message) || e) });
    }
  }
  out.parsed = results.filter((r) => r.ok).length;
  out.failed = results.filter((r) => !r.ok).length;
  out.files = results;
  if (results.length && out.failed === results.length) {
    out.hint = '全部檔案都讀唔到：通常係網盤回傳加密內容（唔係真 ZIP）或者站台限流（HTTP 509）';
  }
  return json(out);
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj, null, 2), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' },
  });
}

function joinPath(dir, name) {
  return (dir.endsWith('/') ? dir : dir + '/') + name;
}

// OpenList 的 sign 寫法是 `hash=:0`／`hash:0`，`=`、`:`、`/` 在查詢字串內本來就合法。
// 一律 percent-encode 會變成 %3D%3A0，部分站台驗簽會失敗／下載讀唔到，所以只 escape 真正會壞 URL 的字元。
function signQs(v) {
  return String(v || '').replace(/[ #&?%]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

function trimSlash(s) {
  return s.replace(/\/+$/, '');
}

function encodePath(p) {
  return p.split('/').map((s) => encodeURIComponent(s)).join('/');
}

/* 把「檔案路徑 + 簽章」壓成一段 URL 安全的 token，令網址可以用 .png／.ipa 收尾 */
function pathToken(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function readToken(token) {
  try {
    let t = String(token || '').replace(/-/g, '+').replace(/_/g, '/');
    while (t.length % 4) t += '=';
    const bin = atob(t);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

function toIso(d) {
  if (!d) return new Date().toISOString();
  const t = new Date(d);
  return isNaN(t.getTime()) ? new Date().toISOString() : t.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

const ITUNES_CAT = {
  'Photo & Video': 'Photo & Video', Entertainment: 'Entertainment', Utilities: 'Utilities',
  Games: 'Games', Music: 'Music', Productivity: 'Productivity', Social: 'Social',
  Education: 'Education', 'Health & Fitness': 'Health & Fitness', News: 'News',
  Books: 'Books', Business: 'Business', Finance: 'Finance', 'Food & Drink': 'Food & Drink',
  Lifestyle: 'Lifestyle', Medical: 'Medical', 'Magazines & Newspapers': 'Magazines & Newspapers',
  Navigation: 'Navigation', Reference: 'Reference', Shopping: 'Shopping', Sports: 'Sports',
  Travel: 'Travel', Weather: 'Weather', 'Graphics & Design': 'Graphics & Design',
  Developer: 'Developer',
};

async function itunesLookup(cfg, env, bundle) {
  const key = 'i:' + bundle.toLowerCase();
  const memHit = mem.get(key);
  if (memHit) return memHit;
  if (env && env.META) {
    const raw = await env.META.get(key, 'json').catch(() => null);
    if (raw) {
      mem.set(key, raw);
      return raw;
    }
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  let info = null;
  try {
    SUBQ++;
    const res = await fetch(
      `https://itunes.apple.com/lookup?bundleId=${encodeURIComponent(bundle)}&country=us`,
      { signal: ctrl.signal },
    );
    const data = await res.json();
    const hit = data && data.results && data.results[0];
    if (hit) {
      info = {
        dev: hit.sellerName || '',
        icon: hit.artworkUrl512 || '',
        cat: ITUNES_CAT[hit.primaryGenreName] || category(''),
      };
    }
  } catch {
    info = null;
  } finally {
    clearTimeout(timer);
  }
  if (info) {
    mem.set(key, info);
    if (env && env.META) {
      try {
        await env.META.put(key, JSON.stringify(info), { expirationTtl: 60 * 60 * 24 * 30 });
      } catch {}
    }
  }
  return info;
}

const GENERIC_SEG = new Set([
  'com', 'net', 'org', 'io', 'co', 'app', 'apps', 'ios', 'iphone', 'ipad', 'mobile', 'client',
  'ss', 'ugc', 'inc', 'llc', 'the', 'pro', 'lite', 'hd', 'beta', 'global', 'official', 'studio',
]);

function devFromBundle(bundle, appName) {
  const name = String(appName || '').trim();
  const norm = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const parts = String(bundle || '').split('.').filter(Boolean).slice(1);
  for (const p of parts) {
    const lp = p.toLowerCase();
    if (GENERIC_SEG.has(lp) || lp.length < 3) continue;
    const lpn = lp.replace(/[^a-z0-9]/g, '');
    if (norm && (norm.startsWith(lpn) || lpn.startsWith(norm))) return name;
  }
  return name || 'App Store';
}

function variantOf(base) {
  const n = String(base || '').toLowerCase();
  if (/unpatched|未縫合|未缝合|未注入|no[\s_-]?patch/.test(n)) return 'unpatched';
  if (/patched|已縫合|已缝合|已注入/.test(n)) return 'patched';
  return 'plain';
}

function variantNote(variant, label) {
  const name = label ? label + ' · ' : '';
  if (variant === 'patched') {
    return `${name}Patched（已注入）版：只適合 TrollStore／越獄／付費開發者證書；用 AltStore、SideStore 配免費 Apple ID 會安裝失敗。`;
  }
  if (variant === 'unpatched') {
    return `${name}Unpatched（原版／未注入）版：給 AltStore、SideStore、免費 Apple ID 自行注入用；配 TrollStore 亦可。`;
  }
  return undefined;
}

function variantLabel(base, appName, keepVariant = false) {
  const norm = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const appNorm = norm(appName);
  const appTokens = new Set(
    String(appName || '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
      .map((t) => t.replace(/\d+/g, ''))
      .filter(Boolean),
  );
  const skip = new Set([
    'ipa', 'ios', 'ipados', 'iphone', 'ipad', 'ipod', 'universal', 'device', 'arm64', 'arm64e',
    'unsigned', 'signed', 'patched', 'unpatched',
    'password', 'pass', 'beta', 'release', 'latest', 'final', 'crack', 'cracked',
    'premium', 'unlocked', 'mod', 'modded', 'v', 'ver', 'version', 'app', 'b',
  ]);
  let s = String(base || '').replace(/\.ipa$/i, '');
  s = s.replace(/\d+/g, ' '); // 去數字（版本號、build 等）
  const parts = s.split(/[\s._\-\[\]()（）]+/).filter(Boolean);
  const keep = parts.filter((part) => {
    const t = part.replace(/\d+/g, '').trim();
    if (!t || t.length < 2) return false;
    const np = norm(t);
    if (!np) return false;
    if (skip.has(np)) {
      // keepVariant＝顯示全部變體時，保留 Patched／Unpatched 做版本標籤
      if (!(keepVariant && (np === 'patched' || np === 'unpatched'))) return false;
    }
    if (appNorm && (np === appNorm || appTokens.has(np))) return false;
    return true;
  });
  return keep.join(' ').trim();
}

function capitalize(s) {
  return String(s).charAt(0).toUpperCase() + String(s).slice(1);
}

// 檔名裡面同 Info.plist 版本唔同嘅另一個版本號，例如
// EeveeSpotify-7.6.0-9.2.10_Patched.ipa → 9.2.10 係 App 版本，7.6.0 就係插件版本
function tweakVersion(base, appVersion) {
  const found = String(base || '').match(/\d+(?:\.\d+){1,3}/g) || [];
  const av = String(appVersion || '');
  const out = [];
  for (const v of found) {
    if (out.includes(v)) continue;
    if (av && (v === av || av.startsWith(v + '.') || v.startsWith(av + '.'))) continue;
    out.push(v);
  }
  return out.length === 1 ? out[0] : '';
}

// 由標籤抽出 `Patched／Unpatched` 做尾綴，其餘（mod 名）保留原樣；
// 標籤本身唔會被剝走，只係分開放，方便組成 `EeveeSpotify 7.6.0 Patched`
function splitVariantTag(label, variant) {
  const words = String(label || '').split(/\s+/).filter(Boolean);
  const isTag = (w) => /^(patched|unpatched)$/i.test(w);
  const head = words.filter((w) => !isTag(w)).join(' ');
  const found = [...new Set(words.filter(isTag).map(capitalize))];
  const tag = found.length ? found.join(' ') : variant === 'plain' ? '' : capitalize(variant);
  return { head, tag };
}

function categoryOf(top) {
  if (!top) return null;
  const k = String(top).toLowerCase().replace(/[^a-z]/g, '');
  return CAT_MAP[k] || CAT_MAP[k.slice(0, 6)] || null;
}

function category(top) {
  if (!top) return 'Utilities';
  const k = top.toLowerCase().replace(/[^a-z]/g, '');
  return CAT_MAP[k] || CAT_MAP[k.slice(0, 6)] || 'Utilities';
}

function cmpVersion(a, b) {
  const num = (s) => (String(s).match(/\d+(?:[.\-+]\d+)*/) || ['0'])[0];
  const pa = num(a).split(/[.\-+]/).map((x) => parseInt(x, 10) || 0);
  const pb = num(b).split(/[.\-+]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

export { openZip, readEntry, parsePlist, parseBplist, parseXmlPlist };

