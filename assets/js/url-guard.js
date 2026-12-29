/* =====================================================================
   ClinicOS 官網 — 網址資料保護（C23 ADDENDUM-05，OD-A4-01 方案 A，PRIVACY-WEBSITE-URL-SANITIZATION-001）

   單一責任：在 GA4／Clarity 初始化之前，把瀏覽器網址整理成「只剩必要功能參數與合法頁內定位」。
   全站 13 個原生頁面在 <head> 依序同步載入：consent.js → url-guard.js → ga4.js → clarity.js（site.js 為 defer）。

   1. 廣告來源分類：只有訪客「到站時已同意網站分析」才分類，而且只留受控值
      （utm_source／utm_medium／utm_campaign，清冊外一律 other；活動代碼清冊為空 → other）。
      尚未選擇或已拒絕：不分類、不保存，原始參數直接從網址移除（這次的廣告歸因可能因此遺失，屬已核准的取捨）。
   2. 網址清理：以 history.replaceState 移除其餘所有查詢參數（utm_*、gclid、fbclid、msclkid 與任何未登記參數），
      以及不在合法定位清冊的 #hash。不重新載入、不新增歷史紀錄、不改路徑、保留 history.state。
   3. 驗證：清理後再比對目前網址；safe() 只在「目前網址」已符合規格時為 true。
      ga4.js、clarity.js 啟動前都會檢查 safe()；清理失敗（History API 不可用或拋出例外）→ 分析服務不載入，網站照常使用。
   4. 後續網址變化：hashchange／popstate 時再檢查一次；不覆寫瀏覽器 History API。

   必要功能參數與合法定位以實際程式為準（CONTINUATION_23_ADDENDUM_05_URL_SANITIZATION_AUDIT.md）；
   新增站內錨點或功能參數時，必須先登記在下方清冊（tests/continuation23-a5.test.js 會檢查）。
   ===================================================================== */
(function () {
  'use strict';

  if (window.ClinicOSUrlGuard) return;   // 重複引用：已初始化

  /* ---------- 廣告來源受控清冊（由 ga4.js 移入；伺服器端 lib/attribution-policy.js 為同一份） ---------- */
  var UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign'];
  /* 受控值清冊（WEBSITE_ANALYTICS_MINIMIZATION_REPORT.md）。新增行銷來源或活動代碼時，先登記在這裡；
     未登記的值一律 other（不送原始值、不阻擋網站使用）。活動代碼不得含人名、電話、Email 或客戶識別碼。 */
  var CONTROLLED = {
    utm_source: ['google', 'facebook', 'instagram', 'line', 'youtube', 'threads', 'linkedin', 'newsletter', 'email', 'stephen', 'clinicos', 'qr'],
    utm_medium: ['cpc', 'ppc', 'paid_social', 'social', 'email', 'referral', 'organic', 'display', 'video', 'qr', 'offline', 'sms'],
    utm_campaign: ['clinicos'],   // Owner 2026-12-29：FB 廣告活動代碼 clinicos；其他一律記為 other
  };
  function controlledUtm(key, value) {
    if (!Object.prototype.hasOwnProperty.call(CONTROLLED, key)) return '';
    if (typeof value !== 'string' || value === '') return '';
    var v = value.trim().toLowerCase();
    return CONTROLLED[key].indexOf(v) !== -1 ? v : 'other';
  }

  /* ---------- 必要功能參數（白名單：名稱、頁面、合法值都要符合；不接受自由文字） ---------- */
  var GAME_PATH = /^\/game\/(?:index\.html)?$/;
  var CLINIC_PATH = /^\/clinic\/(?:index\.html)?$/;
  var APP_PATH = /^\/(?:game|clinic)\/(?:index\.html)?$/;
  var KEEP_PARAMS = {
    // 首頁遊戲邀請（site.js gameInvite）：從 /game/、/clinic/ 返回時不再邀請。只在首頁、只接受兩個固定值。
    from: { path: /^\/(?:index\.html)?$/, value: /^(?:game|clinic)$/ },
    /* C24 GI-A5-03：GAME／3D 應用程式實際讀取的網址參數（各自 src/main.ts）。只限各自路徑、只接受固定值；
       兩個應用程式都不使用 #hash 路由，也不會在使用中改寫網址。其他參數（GAME 的 debug、devChapters、loadTimeout 等
       只在開發建置有效）不登記 → 一律移除。 */
    mode: { path: GAME_PATH, value: /^three$/ },                                            // GAME：直接開啟三端任務（system.html 連結）
    quality: { path: APP_PATH, value: /^low$/ },                                             // GAME／3D：低畫質
    forceFallback: { path: APP_PATH, value: /^1?$/ },                                        // GAME／3D：文字版（不載入 3D），無值或 1
    zone: { path: CLINIC_PATH, value: /^(?:lobby|consult|doctor|treatment|nurse|office)$/ },  // 3D：開啟指定空間（clinicLayout.ts ZONES）
    reception: { path: CLINIC_PATH, value: /^(?:2d|3d)$/ },                                   // 3D：接待呈現方式
    debug: { path: CLINIC_PATH, value: /^1$/ },                                              // 3D：唯讀診斷（BUILD_INFO debugHooks；不含任何資料）
  };

  /* ---------- 合法頁內定位（站內實際使用的錨點；其他 #hash 一律移除） ---------- */
  var KEEP_HASH = ['main', 'start-form', 'lead-form', 'ck-lead', 'pp-cookie-title', 'interfaces', 'paperless',
    'desktop', 'mobile', 'tablet'];

  /** 回傳整理後的完整網址（同源、同路徑；只留合法參數與定位）。無法解析時丟出例外。 */
  function cleanHref(href) {
    var u = new URL(href);
    var kept = [];
    var seen = {};
    u.searchParams.forEach(function (value, key) {
      if (seen[key] || !Object.prototype.hasOwnProperty.call(KEEP_PARAMS, key)) return;
      var rule = KEEP_PARAMS[key];
      if (!rule.path.test(u.pathname) || !rule.value.test(value)) return;
      seen[key] = true;
      kept.push(key + '=' + value);                 // 值已通過固定格式，不需編碼
    });
    var hash = u.hash.replace(/^#/, '');
    var keepHash = KEEP_HASH.indexOf(hash) !== -1 ? '#' + hash : '';
    return u.origin + u.pathname + (kept.length ? '?' + kept.join('&') : '') + keepHash;
  }

  function currentHref() { return String(window.location.href || ''); }

  /** 目前網址是否已符合規格（每次即時判斷，不使用快取旗標）。 */
  function safe() {
    try { var h = currentHref(); return !!h && cleanHref(h) === h; } catch (e) { return false; }
  }

  var failure = '';
  /** 清理目前網址；成功（或本來就安全）回傳 true。失敗不拋出例外，只記錄原因。 */
  function sanitize() {
    var href = currentHref();
    var clean;
    try { clean = cleanHref(href); } catch (e) { failure = 'parse'; return false; }
    if (clean === href) return true;
    try {
      var state = null;
      try { state = window.history.state; } catch (e) { state = null; }
      var c = new URL(clean);
      window.history.replaceState(state, '', c.pathname + c.search + c.hash);
    } catch (e) { failure = 'history'; return false; }
    if (currentHref() !== clean) { failure = 'verify'; return false; }
    failure = '';
    return true;
  }

  /* Owner 2026-12-29（FB 廣告量測）：改為「告知＋可關閉」——未關閉網站分析（state() !== 'denied'）即分類受控來源，
     讓 GA4 能歸因廣告來源；明確關閉者不分類。沒有 consent.js 時不分類（fail-closed）。 */
  function granted() {
    try { return !!(window.ClinicOSConsent && window.ClinicOSConsent.state() !== 'denied'); } catch (e) { return false; }
  }

  /* ---------- 到站處理：先分類（未關閉網站分析者），再清理 ---------- */
  var tags = null;
  if (granted()) {
    try {
      var params = new URL(currentHref()).searchParams;
      var out = {};
      UTM_KEYS.forEach(function (k) { var v = controlledUtm(k, params.get(k)); if (v) out[k] = v; });
      if (Object.keys(out).length) tags = out;
    } catch (e) { tags = null; }
  }
  sanitize();
  /* 關閉網站分析時立即丟棄本次分類；之後重新開啟也不復原 */
  try {
    if (window.ClinicOSConsent) window.ClinicOSConsent.onChange(function (value) { if (value === 'denied') tags = null; });
  } catch (e) { /* ignore */ }
  try {
    window.addEventListener('hashchange', sanitize);
    window.addEventListener('popstate', sanitize);
  } catch (e) { /* 沒有事件 API：safe() 仍會即時判斷 */ }

  window.ClinicOSUrlGuard = Object.freeze({
    safe: safe,
    sanitize: sanitize,
    cleanHref: cleanHref,
    controlledUtm: controlledUtm,
    UTM_KEYS: UTM_KEYS.slice(),
    KEEP_HASH: KEEP_HASH.slice(),
    /** 到站時（已同意）分類出的受控來源；撤回後永久不再提供（本頁）。 */
    landingTags: function () {
      if (!tags || !granted()) return null;
      var copy = {};
      Object.keys(tags).forEach(function (k) { copy[k] = tags[k]; });
      return copy;
    },
    failure: function () { return failure; },
  });
})();
