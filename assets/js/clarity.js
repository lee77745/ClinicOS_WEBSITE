/* =====================================================================
   ClinicOS 官網 — Microsoft Clarity loader

   為什麼是一支獨立的小檔而不是每頁貼一段 inline script：
   正式網域白名單只需要維護一份，未來換網域或停用只改這裡。

   只有正式網域會載入 Clarity。localhost / 127.0.0.1 / 內網 IP 一律不載入，
   本機 UAT 不會污染正式分析數據。

   個資保護：
   - Clarity 預設遮罩所有 input 值；Contact 與健檢 Lead 表單另外標了
     data-clarity-mask="true"，整個容器連文字都不回傳。
   - 全站沒有任何 data-clarity-unmask。
   - Custom event 只送事件名稱，不送任何個資（見 site.js / checkup-app.js）。

   C23 ADDENDUM-05：另須網址已清理（url-guard.js）且 referrer 安全，見 start() 前說明。

   C23 事前同意：只有「正式網域」且「訪客已同意網站分析」（consent.js）才載入。
   同意前不載入、不建立 window.clarity（所以網站其他程式的 Clarity 呼叫不會被排隊補送）。
   載入後以官方 Consent API v2 傳遞同意狀態：analytics_Storage granted、ad_Storage denied；
   撤回時改為兩者皆 denied（consent.js 隨後清除本站 Cookie 並重新載入頁面）。
   ===================================================================== */
(function () {
  'use strict';

  /* C24 ADDENDUM-01 OD-C24-02（Owner 核准方案 A）：V2 首發停用 Microsoft Clarity，程式保留。
     單一發布開關：只有 CLARITY_LAUNCH === true 才繼續（缺少、拼錯或任何其他值一律停用）。
     停用時：不載入遠端程式、不建立 window.clarity、不設定 Cookie、不送事件、不預先連線。
     不會因訪客同意、正式網域或 GA4 啟用而自動開啟。改為 true 前，必須完成 CLARITY_FUTURE_ENABLEMENT_CHECKLIST.md
     （Owner 授權、服務商實際資料驗證、政策更新），並更新 release-evidence 的 R8-PROVIDER-CLARITY。 */
  var CLARITY_LAUNCH = false;
  window.ClinicOSClarityLaunch = CLARITY_LAUNCH === true; // C24 A2 D-7：供 site.js 判斷是否仍有啟用中的分析服務（廣告來源紀錄）
  if (CLARITY_LAUNCH !== true) return;

  var PROJECT_ID = 'yohi4nm3vo';

  /* 正式網域白名單。採白名單而非黑名單：沒列到的一律不追蹤，
     localhost、127.0.0.1、192.168.*、10.*、172.16～31.* 自然都被排除。 */
  var ALLOWED_HOSTS = [
    'clinicos.com.tw',
    'www.clinicos.com.tw',
    'clinicos-website.onrender.com',
  ];

  var host = String(window.location.hostname || '').toLowerCase();
  if (ALLOWED_HOSTS.indexOf(host) === -1) return;

  var started = false;
  function consentGranted() {
    try { return !!(window.ClinicOSConsent && window.ClinicOSConsent.state() === 'granted'); } catch (e) { return false; }
  }
  /* C23 ADDENDUM-05（OD-A4-01）：Clarity 會自行記錄目前網址與 document.referrer，無法像 GA4 一樣指定替代值，所以：
     - 目前網址必須已由 url-guard.js 清理完成（safe()）；清理失敗或沒有 url-guard.js → 不載入。
     - document.referrer：空白、本站（已清理的網址）或外站「只有網域」（Referrer-Policy 預設行為）才載入；
       外站來源帶有路徑、查詢參數或 #hash 時，本頁不載入 Clarity（本站無法改寫既有 referrer），下一頁照常。 */
  function urlSafe() {
    try { return !!(window.ClinicOSUrlGuard && window.ClinicOSUrlGuard.safe()); } catch (e) { return false; }
  }
  function referrerSafe() {
    var ref = String(document.referrer || '');
    if (!ref) return true;
    var u;
    try { u = new URL(ref); } catch (e) { return false; }
    if (ALLOWED_HOSTS.indexOf(u.hostname.toLowerCase()) !== -1) {
      try { return window.ClinicOSUrlGuard.cleanHref(ref) === ref; } catch (e) { return false; }
    }
    return u.pathname === '/' && !u.search && !u.hash && !u.username && !u.password;
  }
  function start() {
    // 頁面重複引用本檔時（window.clarity 已存在）不再插入第二份追蹤碼
    if (started || typeof window.clarity === 'function' || !consentGranted() || !urlSafe() || !referrerSafe()) return;
    started = true;
    /* Microsoft Clarity 官方 tracking code */
    (function (c, l, a, r, i, t, y) {
      c[a] = c[a] || function () { (c[a].q = c[a].q || []).push(arguments); };
      t = l.createElement(r); t.async = 1; t.src = 'https://www.clarity.ms/tag/' + i;
      y = l.getElementsByTagName(r)[0]; y.parentNode.insertBefore(t, y);
    })(window, document, 'clarity', 'script', PROJECT_ID);
    window.clarity('consentv2', { ad_Storage: 'denied', analytics_Storage: 'granted' });
  }
  function stop() {
    if (!started || typeof window.clarity !== 'function') return;
    try { window.clarity('consentv2', { ad_Storage: 'denied', analytics_Storage: 'denied' }); } catch (e) { /* ignore */ }
  }

  start();
  if (window.ClinicOSConsent) {
    window.ClinicOSConsent.onChange(function (value) { if (value === 'granted') start(); else stop(); });
  }
})();
