/* =====================================================================
   ClinicOS 官網 — Cookie 事前同意（CONTINUATION-23 FEATURE-WEBSITE-CONSENT-MANAGEMENT-001，OD-C22-01 方案 B）

   原則：
   - 訪客做出選擇前，不載入 Google Analytics 與 Microsoft Clarity，不送任何分析事件或無 Cookie ping。
   - 只有兩類：必要功能（一律啟用；不含任何分析服務）與網站分析（預設拒絕）。
   - 不預先勾選；瀏覽或捲動不算同意；拒絕不影響網站任何功能。
   - 同意紀錄只存在訪客瀏覽器（localStorage `clinicos_consent_v1`）：選擇、政策版本、時間。
     不存姓名、電話、Email、lead_id 或任何識別碼；伺服器不保存。保存 180 天，政策版本變更時重新詢問。
   - 撤回：通知已載入的 GA4／Clarity 改為拒絕、清除本站可清除的分析 Cookie 與本站廣告來源紀錄，再重新載入頁面，
     讓分析程式不再執行。已送出的歷史資料無法由本站刪除；第三方網域的 Cookie 無法由本站清除。

   其他程式使用 window.ClinicOSConsent：state()／grant()／deny()／open()／onChange(fn)。
   ga4.js 與 clarity.js 只在 state() === 'granted' 且為正式網域時才載入。
   ===================================================================== */
(function () {
  'use strict';

  if (window.ClinicOSConsent) return;

  var KEY = 'clinicos_consent_v1';
  var POLICY = '2026-12-c23';                 // 政策或分析目的有重大變更時更新 → 重新詢問
  var AUTO_PROMPT = false;                    // C24 FINAL RELEASE Owner D-10：首發不主動跳出（見 onReady）；只有字面 true 才主動顯示
  var MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000; // 180 天（本機預覽初步設計值，待 Owner 定案）
  var STATES = { granted: 1, denied: 1 };
  var memory = null;                          // 瀏覽器儲存不可用時，只在本頁記住選擇
  var listeners = [];

  function valid(d) {
    return !!(d && d.v === 1 && d.policy === POLICY && typeof d.ts === 'number' &&
      Date.now() - d.ts >= 0 && Date.now() - d.ts <= MAX_AGE_MS && STATES[d.analytics]);
  }
  function read() {
    try {
      var raw = window.localStorage.getItem(KEY);
      if (raw) {
        var d = JSON.parse(raw);
        if (valid(d)) return d;
        window.localStorage.removeItem(KEY); // 過期、舊版本或格式錯誤：視為尚未選擇
      }
    } catch (e) { /* 儲存不可用或資料毀損：安全預設 = 尚未同意 */ }
    return valid(memory) ? memory : null;
  }
  function state() {
    var d = read();
    return d ? d.analytics : 'unknown';
  }
  function save(value) {
    var d = { v: 1, policy: POLICY, analytics: value, ts: Date.now() };
    memory = d;
    try { window.localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { /* 只記在本頁 */ }
    listeners.slice().forEach(function (fn) { try { fn(value); } catch (e) { /* 不影響網站 */ } });
  }

  /* 只清除本站網域上、已確認屬於分析用途的第一方 Cookie（GA4：_ga、_ga_*、_gid、_gat*；Clarity：_clck、_clsk）。
     Clarity 第三方網域的 Cookie 無法由本站清除，隱私權政策已說明。 */
  var ANALYTICS_COOKIE = /^(_ga(_.+)?|_gid|_gat.*|_clck|_clsk)$/;
  function clearAnalyticsCookies() {
    var host = String(window.location.hostname || '');
    var parts = host.split('.');
    var domains = ['', host, '.' + host];
    if (parts.length > 2) domains.push('.' + parts.slice(-3).join('.'), '.' + parts.slice(-2).join('.'));
    String(document.cookie || '').split(';').forEach(function (c) {
      var name = c.split('=')[0].trim();
      if (!ANALYTICS_COOKIE.test(name)) return;
      domains.forEach(function (dm) {
        document.cookie = name + '=; Max-Age=0; path=/' + (dm ? '; domain=' + dm : '');
      });
    });
  }

  /* C23 ADDENDUM-04（OD-A3-07）：拒絕或撤回網站分析時，一併清除本站的廣告來源紀錄
     （localStorage clinicos_attr_first_v1、sessionStorage clinicos_attr_last_v1）。重新同意不會復原。 */
  var ATTRIBUTION_KEYS = [['localStorage', 'clinicos_attr_first_v1'], ['sessionStorage', 'clinicos_attr_last_v1']];
  function clearAttribution() {
    ATTRIBUTION_KEYS.forEach(function (k) { try { window[k[0]].removeItem(k[1]); } catch (e) { /* 儲存不可用 */ } });
  }

  function grant() {
    save('granted');
    close();
  }
  function deny() {
    var was = state();
    clearAttribution();
    save('denied');
    close();
    if (was === 'granted') {
      clearAnalyticsCookies();
      /* C24 ADDENDUM-01：GAME／3D 在 <html data-consent-reload="off"> 宣告不重新載入，避免撤回時遊戲與診所的進度被清空。
         分析停止由 ga4.js 的 onChange 處理（Consent Mode 改為 denied＋官方停用旗標 ga-disable-*）；Clarity 首發停用。
         官網原生頁維持撤回後重新載入。 */
      var keep = false;
      try { keep = document.documentElement.getAttribute('data-consent-reload') === 'off'; } catch (e) { keep = false; }
      if (!keep) { try { window.location.reload(); } catch (e) { /* 已停止後續事件 */ } }
    }
  }

  /* ---------------- 介面 ---------------- */
  var root = null;
  var lastFocus = null;
  var TEXT = '我們使用必要的網站儲存技術維持網站功能。網站分析服務（Google Analytics、Microsoft Clarity）目前均未啟用；日後若啟用，會先更新說明，並在您同意後才使用。您可以隨時檢視或變更設定。';
  var STATUS = { granted: '目前選擇：已接受網站分析服務。', denied: '目前選擇：已拒絕非必要的分析服務。', unknown: '您尚未選擇。' };

  function privacyHref() { return '/privacy.html#pp-cookie-title'; }

  function build() {
    root = document.createElement('section');
    root.className = 'consent';
    root.setAttribute('data-consent', '');
    root.setAttribute('role', 'region');
    root.setAttribute('aria-labelledby', 'consent-title');
    root.setAttribute('data-clarity-mask', 'true');
    root.innerHTML =
      '<h2 class="consent__title" id="consent-title" tabindex="-1">Cookie 與網站分析</h2>' +
      '<p class="consent__text">' + TEXT + '</p>' +
      '<p class="consent__status" data-consent-status hidden></p>' +
      '<div class="consent__prefs" id="consent-prefs" data-consent-prefs-panel hidden>' +
        '<div class="consent__row"><div><p class="consent__name">必要功能</p>' +
          '<p class="consent__desc">維持網站基本運作，例如記住您的 Cookie 選擇、避免表單重複計算、保存健檢作答進度。不包含任何分析服務。</p></div>' +
          '<span class="consent__always">一律啟用</span></div>' +
        '<div class="consent__row"><div><p class="consent__name"><label for="consent-analytics">網站分析</label></p>' +
          '<p class="consent__desc">Google Analytics 與 Microsoft Clarity 目前均未啟用，接受此選項也不會載入任何分析服務；日後若啟用，會先更新隱私權政策並再次說明。預設關閉。</p></div>' +
          '<input class="consent__check" type="checkbox" id="consent-analytics" data-consent-analytics></div>' +
        '<button class="consent__btn" type="button" data-consent-save>儲存設定</button>' +
      '</div>' +
      '<div class="consent__actions">' +
        '<button class="consent__btn" type="button" data-consent-accept>接受分析服務</button>' +
        '<button class="consent__btn" type="button" data-consent-reject>拒絕非必要服務</button>' +
        '<button class="consent__link" type="button" data-consent-prefs aria-expanded="false" aria-controls="consent-prefs">Cookie 設定</button>' +
        '<a class="consent__link" href="' + privacyHref() + '">隱私權政策</a>' +
      '</div>';
    root.querySelector('[data-consent-accept]').addEventListener('click', grant);
    root.querySelector('[data-consent-reject]').addEventListener('click', deny);
    root.querySelector('[data-consent-prefs]').addEventListener('click', function () { togglePrefs(); });
    root.querySelector('[data-consent-save]').addEventListener('click', function () {
      if (root.querySelector('[data-consent-analytics]').checked) grant(); else deny();
    });
    root.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && state() !== 'unknown') { e.preventDefault(); close(); }
    });
    document.body.appendChild(root);
  }
  function togglePrefs(force) {
    var panel = root.querySelector('[data-consent-prefs-panel]');
    var btn = root.querySelector('[data-consent-prefs]');
    var show = typeof force === 'boolean' ? force : panel.hidden;
    panel.hidden = !show;
    btn.setAttribute('aria-expanded', String(show));
    root.querySelector('[data-consent-analytics]').checked = state() === 'granted';
  }
  function open(withPrefs) {
    if (!document.body) return;
    if (!root) build();
    var s = state();
    var status = root.querySelector('[data-consent-status]');
    status.textContent = STATUS[s];
    status.hidden = s === 'unknown';
    togglePrefs(!!withPrefs);
    root.hidden = false;
    document.body.classList.add('has-consent');
  }
  function close() {
    if (!root) return;
    root.hidden = true;
    document.body.classList.remove('has-consent');
    if (lastFocus && typeof lastFocus.focus === 'function') { try { lastFocus.focus(); } catch (e) { /* ignore */ } }
    lastFocus = null;
  }

  function onReady() {
    // 頁尾「Cookie 設定」：沒有 JavaScript 時連到隱私權政策的 Cookie 段落；有 JavaScript 時開啟設定
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('[data-consent-open]') : null;
      if (!a) return;
      e.preventDefault();
      lastFocus = a;
      open(true);
      root.querySelector('#consent-title').focus();
    });
    /* C24 FINAL RELEASE Owner D-10：GA4、Clarity、廣告來源紀錄首發均停用，沒有需要事前同意的非必要功能 →
       首次進站不主動顯示面板，只保留頁尾「Cookie 設定」入口；未顯示面板不代表同意（state 仍為 unknown）。
       日後啟用任何需事前同意的功能時：AUTO_PROMPT 改回 true，並更新 POLICY 版本使既有選擇失效、重新取得同意。 */
    if (AUTO_PROMPT === true && state() === 'unknown') open(false);
  }

  window.ClinicOSConsent = Object.freeze({
    state: state,
    grant: grant,
    deny: deny,
    open: function () { open(true); },
    onChange: function (fn) { if (typeof fn === 'function') listeners.push(fn); },
    autoPrompt: AUTO_PROMPT === true,
    KEY: KEY,
    POLICY: POLICY,
    MAX_AGE_MS: MAX_AGE_MS,
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', onReady);
  else onReady();
})();
