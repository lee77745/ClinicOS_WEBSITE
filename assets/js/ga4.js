/* =====================================================================
   ClinicOS 官網 — Google Analytics 4 loader（CONTINUATION-21，OD-40／OD-44）

   沿用正式 main 既有的 GA4 資源（原本是 index.html 的 inline gtag，
   b18602f）。改成一支共用小檔，理由與 clarity.js 相同：
   - 只有正式網域會載入。localhost、127.0.0.1、Render 預設網域、
     相似或其他子網域一律不載入，本機預覽與測試不會進入正式統計。
   - 全站每頁只引用這一支；重複引用或頁面已有 gtag.js 時不重複初始化。

   個資保護：
   - 網站程式只能透過 ClinicOSAnalytics.event() 送事件；只有白名單內的
     事件名稱與參數會送出，參數值必須符合固定格式（不收自由文字、DOM 文字、
     表單內容、lead_id 或任何個別識別碼）。
   - page_location 只保留網址路徑與 utm_source／utm_medium／utm_campaign（C23 U-2），
     而且只送受控清冊內的值；清冊外一律記為 other，不送原始值。
     page_referrer 只保留來源網域（站內來源保留路徑）。
   - 不啟用 Google 信號與廣告個人化；Consent Mode 只授予 analytics_storage，廣告類一律 denied。

   Owner 2026-12-29：由 C23 事前同意改為「告知＋可關閉」——正式網域進站即載入 gtag.js；
   訪客在「Cookie 設定」關閉網站分析後不再載入，已載入時停止送出並以官方停用旗標關閉。
   C23 ADDENDUM-05（OD-A4-01）：另須 url-guard.js 已把瀏覽器網址清理完成（ClinicOSUrlGuard.safe()），
   清理失敗或沒有 url-guard.js 時不載入；受控清冊由 url-guard.js 提供。
   ===================================================================== */
(function () {
  'use strict';

  if (window.ClinicOSAnalytics) return;   // 重複引用：已初始化

  /* C24 ADDENDUM-02 OD-C24-FAST-02：GA4 首發備援的單一發布開關。只有 GA4_LAUNCH === true 才可能載入 gtag.js；
     缺少、拼錯或任何其他值一律停用（不載入、不送 page_view 與事件、不設 Cookie、不預先連線；GAME／3D 共用本檔，不能繞過）。
     C24 ADDENDUM-02 Owner D-7（2026-12-18）：V2 首發直接停用 GA4（與 Clarity 一同停用），保留程式與日後啟用能力；
     日後啟用須取得獨立 Owner 授權並完成 GA4_FUTURE_ENABLEMENT_CHECKLIST.md。 */
  /* Owner 2026-12-19：正式啟用 GA4（與 AD-LANDING-001 同批部署）；同意機制不變，首次進站詢問（consent.js AUTO_PROMPT）。 */
  var GA4_LAUNCH = true;

  var MEASUREMENT_ID = 'G-EVWRZJ0137';

  /* 正式網域白名單：與 clarity.js 相同的兩個正式網域，但不含 Render 預設網域。
     只做完整 hostname 比對，不用 includes／endsWith。 */
  var ALLOWED_HOSTS = ['clinicos.com.tw', 'www.clinicos.com.tw'];

  function isAllowedHost(hostname) {
    return ALLOWED_HOSTS.indexOf(String(hostname || '').toLowerCase()) !== -1;
  }

  /* ---------- 網址與來源（C23 U-2：只留三個歸因參數，值必須在受控清冊內） ---------- */
  var UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign'];
  /* C23 ADDENDUM-05：受控值清冊移至 url-guard.js（網址清理前就要完成分類，必須先於本檔載入）。
     沒有 url-guard.js 時一律不送任何來源值，GA4 也不啟動（見 start()）。 */
  function urlGuard() { return window.ClinicOSUrlGuard || null; }
  function controlledUtm(key, value) {
    var g = urlGuard();
    return g ? g.controlledUtm(key, value) : '';
  }
  function urlSafe() {
    try { var g = urlGuard(); return !!(g && g.safe()); } catch (e) { return false; }
  }
  /* 本頁網址的歸因標籤（已經過受控清冊）：site.js 送 Clarity 時也只用這組值 */
  function campaignTags(href) {
    var out = {};
    try {
      var u = new URL(href || window.location.href);
      UTM_KEYS.forEach(function (k) { var v = controlledUtm(k, u.searchParams.get(k)); if (v) out[k] = v; });
    } catch (e) { /* 無法解析：不送 */ }
    return out;
  }

  function cleanLocation(href) {
    try {
      var u = new URL(href);
      var parts = [];
      UTM_KEYS.forEach(function (k) {
        var v = controlledUtm(k, u.searchParams.get(k));
        if (v) parts.push(k + '=' + v);
      });
      return u.origin + u.pathname + (parts.length ? '?' + parts.join('&') : '');
    } catch (e) {
      return '';
    }
  }

  /* C23 ADDENDUM-05：網址已由 url-guard.js 清理（不再帶 utm_*）。page_location ＝ 清理後的網址路徑，
     加上 url-guard.js 到站時已分類的受控來源（未關閉網站分析的訪客才有）；不以原始網址作為替代來源。 */
  function pageLocationNow() {
    var base = cleanLocation(window.location.href);
    if (!base) return '';
    var g = urlGuard();
    var tags = g && typeof g.landingTags === 'function' ? g.landingTags() : null;
    var parts = [];
    if (tags) UTM_KEYS.forEach(function (k) { var v = controlledUtm(k, tags[k]); if (v) parts.push(k + '=' + v); });
    return base.split('?')[0] + (parts.length ? '?' + parts.join('&') : '');
  }

  function cleanReferrer(ref) {
    if (!ref) return '';
    try {
      var u = new URL(ref);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
      return u.origin + (isAllowedHost(u.hostname) ? u.pathname : '/');
    } catch (e) {
      return '';
    }
  }

  /* ---------- 事件白名單（WEBSITE_GA4_EVENT_ALLOWLIST.md） ---------- */
  var TOKEN = /^[a-z][a-z0-9_-]{0,31}$/;
  var EVENTS = {
    landing_page_view: {},
    scroll_50: {},
    click_line: {},
    start_game: {},
    view_system: { target: /^(?:system_page|clinic_3d|tab_[a-z]{1,16})$/ },
    view_expert: { placement: TOKEN },
    click_expert_site: { placement: TOKEN },
    click_demo: { cta: TOKEN },
    lead_submit: { form: /^(?:contact|intro)$/ },
    clinic_checkup_start: {},
    clinic_checkup_step_complete: { step: /^S[1-9]$/ },
    clinic_checkup_complete: {},
    clinic_checkup_lead_submit: {},
    clinic_checkup_demo_click: {},
    clinic_checkup_floating_click: {},
    contact_click: { method: /^(?:line|form)$/, placement: TOKEN },   // Owner 2026-12-29：諮詢／LINE 按鈕點擊（FB 廣告成效）
  };

  /* 回傳過濾後的參數；事件不在白名單回傳 null。 */
  function sanitize(name, params) {
    if (typeof name !== 'string' || !Object.prototype.hasOwnProperty.call(EVENTS, name)) return null;
    var spec = EVENTS[name];
    var out = {};
    Object.keys(spec).forEach(function (k) {
      var v = params && Object.prototype.hasOwnProperty.call(params, k) ? params[k] : undefined;
      if (typeof v === 'string' && spec[k].test(v)) out[k] = v;
    });
    return out;
  }

  var hostAllowed = isAllowedHost(window.location.hostname);
  var active = false;
  var started = false;

  /* Owner 2026-12-29（FB 廣告量測）：改為「告知＋可關閉」——進站即計數，不再以同意作為載入前提；
     訪客在「Cookie 設定」明確關閉網站分析（state() === 'denied'）時不載入。沒有 consent.js 時仍不載入（fail-closed）。 */
  function analyticsAllowed() {
    try { return !!(window.ClinicOSConsent && window.ClinicOSConsent.state() !== 'denied'); } catch (e) { return false; }
  }

  /* 初始化順序：未關閉網站分析 → url-guard.js 已完成網址清理且目前網址符合規格 → 正式網域 → 才載入。 */
  function start() {
    if (GA4_LAUNCH !== true || started || !hostAllowed || !analyticsAllowed() || !urlSafe()) return;
    started = true;
    var existing = document.querySelector('script[src^="https://www.googletagmanager.com/gtag/js"]');
    /* 頁面已有其他 gtag.js（例如誤把舊版 inline 片段帶回來）：不重複初始化，
       避免重複 page_view；release-gate 會擋下這種情況。 */
    if (existing) return;
    window['ga-disable-' + MEASUREMENT_ID] = false;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    // Consent Mode：只授予分析儲存；廣告相關一律拒絕
    window.gtag('consent', 'default', {
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    });
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + MEASUREMENT_ID;
    (document.head || document.documentElement).appendChild(s);

    var pageLocation = pageLocationNow();
    var pageReferrer = cleanReferrer(document.referrer);
    window.gtag('js', new Date());
    window.gtag('set', {
      page_location: pageLocation,
      page_referrer: pageReferrer,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    });
    window.gtag('config', MEASUREMENT_ID, {
      page_location: pageLocation,
      page_referrer: pageReferrer,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    });
    active = true;
  }

  function stop() {
    if (!active) return;
    active = false;
    try { window.gtag('consent', 'update', { analytics_storage: 'denied' }); } catch (e) { /* ignore */ }
    window['ga-disable-' + MEASUREMENT_ID] = true;   // Google 官方停用旗標
  }

  start();
  if (window.ClinicOSConsent) {
    window.ClinicOSConsent.onChange(function (value) { if (value === 'denied') stop(); else start(); });
  }

  function event(name, params) {
    var clean = sanitize(name, params);
    if (!clean) return null;
    try {
      if (active && typeof window.gtag === 'function') window.gtag('event', name, clean);
    } catch (e) { /* analytics 永遠不能影響網站 */ }
    return clean;
  }

  window.ClinicOSAnalytics = Object.freeze({
    get enabled() { return active; },
    launch: GA4_LAUNCH === true,
    event: event,
    sanitize: sanitize,
    cleanLocation: cleanLocation,
    cleanReferrer: cleanReferrer,
    campaignTags: campaignTags,
    controlledUtm: controlledUtm,
    isAllowedHost: isAllowedHost,
  });
})();
