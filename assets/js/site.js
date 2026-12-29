/* =====================================================================
   ClinicOS — Site behaviour
   Small, dependency-free, progressive. Nothing here is required to read
   the page; JS only adds refinement.
   ===================================================================== */
(function () {
  'use strict';

  var root = document.documentElement;
  root.classList.remove('no-js');

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------------------------------------------------------------
     V2 conversion tracking (TASK-CLINICOS-WEBSITE-V2-MASTER-001 ADDENDUM-01)
     One spec, seven events:
       landing_page_view  /intro/ 載入（每次頁面載入一次）
       scroll_50          任一頁捲動到 50%（每次頁面載入一次）
       view_system        系統介紹頁載入；或點擊進入 /clinic/ 3D 互動診所
       start_game         點擊任何前往 /game/ 的連結
       click_line         點擊官方 LINE 連結
       click_demo         點擊任何前往預約展示（contact.html／#lead-form）的連結
       lead_submit        表單「確認送出成功」後才觸發；參數 lead_id 由伺服器發給，同一個 lead_id 只算一次（R3-08）
       view_expert        專業背書區塊（data-expert）有 30% 進入畫面（每頁一次）── R2-01
       click_expert_site  點擊 Stephen Lee 個人網站連結（參數 placement）── R2-01
       （ADDENDUM-02 規格名稱對應：view_professional_profile = view_expert；
         click_professional_website = click_expert_site。兩者都是次要指標，不是廣告轉換。）
     主要轉換只有 lead_submit；其餘都是次要事件（LINE 點擊不等於有效名單）。
     去重：同名、同參數的事件 1 秒內只記一次（避免連點重複計算）。
     送往：Microsoft Clarity（事件名稱）與 GA4（只經 assets/js/ga4.js 的
     事件／參數白名單；C21 起不再直接推送 dataLayer，也不送 lead_id）。
     絕不包含姓名、電話、Email、診所名稱、健康資料或表單內容。
     window.__clinicosEvents 只保留本頁的事件名稱，供本機 Smoke Test 驗證。
     --------------------------------------------------------------- */
  var V2_ATTR_FIRST = 'clinicos_attr_first_v1';   // localStorage：同意網站分析後第一次帶廣告來源進站（最長 90 天）
  var V2_ATTR_LAST = 'clinicos_attr_last_v1';     // sessionStorage：同意網站分析後，本次工作階段最後一次廣告來源
  /* C23 ADDENDUM-04（OD-A3-07）：只保留 utm_source／utm_medium／utm_campaign 三個參數，值一律經過受控清冊
     （ga4.js controlledUtm：清冊外 = other）；utm_term、utm_content、點擊識別碼與其他參數不保存、不傳送。 */
  var UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign'];
  var ATTR_VERSION = 2;
  var ATTR_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000; // 90 天，自建立時起算，回訪不延長
  var LANDING_PATTERN = /^\/[a-z0-9\-_.\/]{0,80}$/i;
  var firedOnce = {};
  window.__clinicosEvents = window.__clinicosEvents || [];

  function safeStore(kind) {
    try {
      var s = window[kind];
      s.setItem('__clinicos_probe__', '1');
      s.removeItem('__clinicos_probe__');
      return s;
    } catch (e) { return null; }
  }

  /* 廣告來源追溯（C23 ADDENDUM-04，OD-A3-07）：
     - 只有訪客「已同意網站分析」時才建立紀錄；尚未選擇或拒絕時不建立，並清除本站既有的來源紀錄。
     - 紀錄只含受控的 utm_source／utm_medium／utm_campaign、到達頁路徑與建立／到期時間；最長保存 90 天，回訪不延長。
     - 舊版紀錄（沒有到期時間、含原始 UTM 或未知欄位）、已到期或格式不符的紀錄一律清除，不讀取、不傳送。
     - 撤回同意時立即清除；重新同意不會復原已清除的紀錄。
     - C23 ADDENDUM-05（OD-A4-01）：只有「到站時已同意」才記錄（url-guard.js 先分類、再清理網址）；
       到站時尚未同意或已拒絕，原始參數直接從網址移除，不保存、不補記。
     - 只放進內部通知（LINE 與 Email），不送任何分析平台。 */
  var attribution = (function () {
    var local = safeStore('localStorage');
    var session = safeStore('sessionStorage');
    /* C24 ADDENDUM-02 Owner D-7：GA4 與 Clarity 首發都停用時，不再建立只依附於網站分析同意的廣告來源紀錄（§25 資料最小化）；
       任一分析服務日後經 Owner 授權啟用（GA4_LAUNCH／CLARITY_LAUNCH = true）才恢復。 */
    function analyticsLaunched() {
      /* Owner 2026-12-19（維持 D-11）：GA4 啟用後，廣告來源紀錄仍停用，不隨分析服務恢復；日後恢復需另行授權。 */
      return false;
    }
    function granted() {
      try { return !!(window.ClinicOSConsent && window.ClinicOSConsent.state() === 'granted') && analyticsLaunched(); } catch (e) { return false; }
    }
    /* 受控清冊在 ga4.js（伺服器端另有同一份清冊再驗證）；清冊不存在時不建立任何紀錄 */
    function ctl(key, value) {
      var f = window.ClinicOSAnalytics && window.ClinicOSAnalytics.controlledUtm;
      return typeof f === 'function' ? f(key, value) : '';
    }
    function clear() {
      try { if (local) local.removeItem(V2_ATTR_FIRST); } catch (e) { /* ignore */ }
      try { if (session) session.removeItem(V2_ATTR_LAST); } catch (e) { /* ignore */ }
    }
    function valid(o) {
      if (!o || typeof o !== 'object' || Array.isArray(o) || o.v !== ATTR_VERSION) return false;
      var now = Date.now();
      if (typeof o.created !== 'number' || typeof o.expires !== 'number') return false;
      if (o.created > now + 60000 || o.expires <= now || o.expires - o.created > ATTR_MAX_AGE_MS) return false;
      var keys = Object.keys(o);
      for (var i = 0; i < keys.length; i += 1) {
        var k = keys[i];
        if (k === 'v' || k === 'created' || k === 'expires') continue;
        if (UTM_KEYS.indexOf(k) !== -1) { if (typeof o[k] !== 'string' || ctl(k, o[k]) !== o[k]) return false; continue; }
        if (k === 'landing' && typeof o[k] === 'string' && LANDING_PATTERN.test(o[k])) continue;
        return false;                                     // 未知欄位：整筆不採用
      }
      return true;
    }
    function read(store, key) {
      if (!store) return null;
      var o = null;
      try { o = JSON.parse(store.getItem(key) || 'null'); } catch (e) { o = undefined; }
      if (o === null) return null;
      if (valid(o)) return o;
      try { store.removeItem(key); } catch (e) { /* ignore */ }
      return null;
    }
    /* C23 ADDENDUM-05：網址在 site.js 執行前已由 url-guard.js 清理；來源只取 url-guard.js 到站時
       （已同意）分類好的受控值，不再讀取網址。到站時尚未同意者沒有分類結果，之後按「接受」也不補記這一次來源。 */
    /* Owner 2026-12-29：url-guard.js 改為告知型（未關閉即分類，供 GA4 歸因）；廣告來源「紀錄」（內部通知用，D-11 停用中）
       仍維持原規則——只有到站時已同意者才記錄，到站後才按接受不補記。 */
    var arrivalGranted = false;
    try { arrivalGranted = !!(window.ClinicOSConsent && window.ClinicOSConsent.state() === 'granted'); } catch (e) { arrivalGranted = false; }
    function capture() {
      if (!granted() || !arrivalGranted) return;
      var guard = window.ClinicOSUrlGuard;
      var tags = guard && typeof guard.landingTags === 'function' ? guard.landingTags() : null;
      if (!tags) return;
      var current = { v: ATTR_VERSION };
      var has = false;
      UTM_KEYS.forEach(function (k) {
        var v = ctl(k, tags[k]);
        if (v) { current[k] = v; has = true; }
      });
      if (!has) return;
      if (LANDING_PATTERN.test(window.location.pathname)) current.landing = window.location.pathname;
      current.created = Date.now();
      current.expires = current.created + ATTR_MAX_AGE_MS;
      try {
        if (session) session.setItem(V2_ATTR_LAST, JSON.stringify(current));
        if (local && !read(local, V2_ATTR_FIRST)) local.setItem(V2_ATTR_FIRST, JSON.stringify(current));
      } catch (e) { /* storage full or blocked: attribution is best effort */ }
    }
    if (granted()) { read(local, V2_ATTR_FIRST); read(session, V2_ATTR_LAST); capture(); }
    else clear();
    if (window.ClinicOSConsent) {
      window.ClinicOSConsent.onChange(function (value) { if (value === 'granted') capture(); else clear(); });
    }
    function get(store, key) { return granted() ? read(store, key) : null; }
    function fmt(o) {
      if (!o) return '';
      var parts = UTM_KEYS.concat(['landing'])
        .filter(function (k) { return o[k]; })
        .map(function (k) { return k + '=' + o[k]; });
      parts.push('at=' + new Date(o.created).toISOString().slice(0, 10));
      return parts.join('; ');
    }
    return {
      last: function () { return get(session, V2_ATTR_LAST) || get(local, V2_ATTR_FIRST); },
      first: function () { return get(local, V2_ATTR_FIRST); },
      clear: clear,
      /* 內部通知用的一行來源摘要；未同意網站分析或沒有有效紀錄時為空字串（表單照常送出） */
      describe: function () {
        var last = this.last();
        if (!last) return '';
        var first = this.first();
        var parts = [fmt(last)];
        if (first && fmt(first) !== parts[0]) parts.push('first: ' + fmt(first));
        parts.push('page=' + (LANDING_PATTERN.test(window.location.pathname) ? window.location.pathname : '/'));
        return parts.join(' | ').slice(0, 400);
      }
    };
  })();

  var lastSig = '';
  var lastSigAt = 0;
  function track(name, params) {
    try {
      var sig = name + '|' + JSON.stringify(params || {});
      var now = Date.now();
      if (sig === lastSig && now - lastSigAt < 1000) return;
      lastSig = sig;
      lastSigAt = now;
      window.__clinicosEvents.push(name);
      var last = attribution.last() || {};
      /* window.clarity 只在訪客同意網站分析後才存在（clarity.js，C23）。
         C23 U-2：只送受控清冊內的來源／活動值（清冊外一律 other），不送原始 utm 內容。 */
      if (typeof window.clarity === 'function') {
        window.clarity('event', name);
        var ctl = window.ClinicOSAnalytics && window.ClinicOSAnalytics.controlledUtm;
        if (ctl && last.utm_source) window.clarity('set', 'utm_source', ctl('utm_source', last.utm_source));
        if (ctl && last.utm_campaign) window.clarity('set', 'utm_campaign', ctl('utm_campaign', last.utm_campaign));
      }
      /* C21（OD-44）：GA4 只經 ga4.js 的事件白名單送出，不再把任意物件推進 dataLayer。 */
      if (window.ClinicOSAnalytics) window.ClinicOSAnalytics.event(name, params || {});
    } catch (e) { /* tracking must never break the page */ }
  }
  function trackOnce(name, params) {
    if (firedOnce[name]) return;
    firedOnce[name] = true;
    track(name, params);
  }
  window.ClinicOSTrack = { track: track, attribution: attribution };

  var pathKey = window.location.pathname.toLowerCase().replace(/\/index\.html$/, '/').replace(/\.html$/, '');
  if (pathKey === '/intro' || pathKey === '/intro/') trackOnce('landing_page_view');
  if (pathKey === '/system' || pathKey === '/system/') trackOnce('view_system', { target: 'system_page' });

  (function scrollHalf() {
    var check = function () {
      var doc = document.documentElement;
      var max = doc.scrollHeight - window.innerHeight;
      if (max > 0 && window.scrollY / max >= 0.5) {
        trackOnce('scroll_50');
        window.removeEventListener('scroll', check);
      }
    };
    window.addEventListener('scroll', check, { passive: true });
  })();

  /* R2-01: professional endorsement seen (half of the block on screen, once per page) */
  (function expertView() {
    var blocks = document.querySelectorAll('[data-expert]');
    if (!blocks.length || !('IntersectionObserver' in window)) return;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        trackOnce('view_expert', { placement: en.target.getAttribute('data-expert') });
        io.disconnect();
      });
    }, { threshold: 0.3 });
    blocks.forEach(function (b) { io.observe(b); });
  })();

  /* One delegated listener classifies every link click; no markup hooks needed. */
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    var href = a.getAttribute('href') || '';
    if (/^https:\/\/stephen\.clinicos\.com\.tw(\/|$)/i.test(href)) {
      track('click_expert_site', { placement: a.getAttribute('data-expert-link') || 'other' });
      return;
    }
    /* Owner 2026-12-29（FB 廣告量測）：任何諮詢（預約展示／聯絡頁）或 LINE 連結點擊另送 contact_click（method：line／form；placement：固定代碼） */
    if (/^https:\/\/lin\.ee\//i.test(href)) {
      track('click_line');
      track('contact_click', { method: 'line', placement: a.getAttribute('data-cta') || 'other' });
      return;
    }
    if (/(^|\/)game\/?(\?|#|$)/.test(href)) { track('start_game'); return; }
    if (/(^|\/)clinic\/?(\?|#|$)/.test(href)) { track('view_system', { target: 'clinic_3d' }); return; }
    if (/(^|\/)contact(\.html)?(\?|#|$)|#lead-form$|#start-form$/.test(href)) {
      track('click_demo', { cta: a.getAttribute('data-cta') || 'other' });   // 只用固定代碼，不送按鈕文字
      track('contact_click', { method: 'form', placement: a.getAttribute('data-cta') || 'other' });
    }
  }, true);

  /* ---------------------------------------------------------------
     Header — becomes solid once the page leaves the top
     --------------------------------------------------------------- */
  var header = document.querySelector('[data-header]');
  if (header) {
    var stuck = false;
    var onScroll = function () {
      var next = window.scrollY > 24;
      if (next !== stuck) {
        stuck = next;
        header.classList.toggle('is-stuck', stuck);
      }
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  /* ---------------------------------------------------------------
     Mobile menu
     --------------------------------------------------------------- */
  var toggle = document.querySelector('[data-menu-toggle]');
  var menu = document.querySelector('[data-menu]');

  function setMenu(open) {
    if (!toggle || !menu) return;
    toggle.setAttribute('aria-expanded', String(open));
    menu.classList.toggle('is-open', open);
    menu.setAttribute('aria-hidden', String(!open));
    document.body.classList.toggle('is-locked', open);
  }

  if (toggle && menu) {
    setMenu(false);
    toggle.addEventListener('click', function () {
      setMenu(toggle.getAttribute('aria-expanded') !== 'true');
    });
    menu.addEventListener('click', function (e) {
      if (e.target.closest('a')) setMenu(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') setMenu(false);
    });
    window.addEventListener('resize', function () {
      if (window.innerWidth >= 900) setMenu(false);
    });
  }

  /* ---------------------------------------------------------------
     Contact form — POST /api/contact; the server notifies ClinicOS staff
     by LINE and by internal Email (never the visitor). Same origin,
     so no CORS and no absolute URL.
     --------------------------------------------------------------- */
  var contactForm = document.querySelector('[data-form]');
  if (contactForm) {
    var LINE_URL = 'https://lin.ee/sp5MbgH';
    var status = contactForm.querySelector('[data-form-status]');
    var submitBtn = contactForm.querySelector('[type="submit"]');
    var submitLabel = submitBtn ? submitBtn.textContent : '送出';
    var busy = false;

    /* Render status as plain text lines, plus an optional LINE link.
       Nothing here is user-supplied, but building it with DOM nodes
       keeps innerHTML out of the submit path entirely. */
    var showStatus = function (lines, isError, withLine) {
      if (!status) return;
      while (status.firstChild) status.removeChild(status.firstChild);
      lines.forEach(function (line, i) {
        if (i) status.appendChild(document.createElement('br'));
        status.appendChild(document.createTextNode(line));
      });
      if (withLine) {
        status.appendChild(document.createElement('br'));
        var link = document.createElement('a');
        link.href = LINE_URL;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = '加入官方 LINE';
        status.appendChild(link);
      }
      status.classList.toggle('is-error', !!isError);
      status.hidden = false;
    };

    var setBusy = function (on) {
      busy = on;
      if (!submitBtn) return;
      submitBtn.disabled = on;
      submitBtn.setAttribute('aria-busy', String(on));
      submitBtn.textContent = on ? '正在送出…' : submitLabel;
    };

    /* AD-LANDING-001：欄位就近中文錯誤提示（離開欄位、送出時）。電話規則與伺服器相同
       （server.js PHONE_PATTERN＋至少 7 個數字），前端不會擋下伺服器會接受的號碼。 */
    var PHONE_RULE = /^[+()\-.\s\d#]{7,30}$/;
    var fieldLabel = function (el) {
      var label = el.id ? contactForm.querySelector('label[for="' + el.id + '"]') : null;
      return label ? label.textContent.replace(/[*＊]|（選填）/g, '').trim() : '此欄位';
    };
    var fieldMessage = function (el) {
      if (el.name === 'website' || !el.willValidate) return '';   // honeypot never blocks a human
      el.setCustomValidity('');                                   // 先清掉上一次的結果，再以原生規則與本規則重新判斷
      if (el.type === 'checkbox') return el.required && !el.checked ? '請先閱讀並勾選個人資料蒐集告知。' : '';
      var v = String(el.value || '').trim();
      if (el.required && !v) return '請填寫' + fieldLabel(el) + '。';
      if (el.name === 'phone' && v && (!PHONE_RULE.test(v) || (v.match(/\d/g) || []).length < 7)) {
        return '請填寫可聯繫的電話號碼，例如 02\u20112268\u20118833 或 0912\u2011345\u2011678。';   // \u2011 不斷行連字號：範例號碼不被拆行
      }
      if (v && !el.checkValidity()) return el.type === 'email' ? 'Email 格式不正確，請確認或留空。' : '請確認' + fieldLabel(el) + '的內容。';
      return '';
    };
    var showFieldError = function (el, msg) {
      var id = (el.id || el.name) + '-error';
      var node = document.getElementById(id);
      if (!node && msg) {
        node = document.createElement('p');
        node.className = 'field__error';
        node.id = id;
        var anchor = el.type === 'checkbox' ? (el.closest('label') || el) : el;
        anchor.parentNode.insertBefore(node, anchor.nextSibling);
      }
      if (node) { node.textContent = msg; node.hidden = !msg; }
      var ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter(function (x) { return x && x !== id; });
      if (msg) { ids.push(id); el.setAttribute('aria-invalid', 'true'); } else { el.removeAttribute('aria-invalid'); }
      if (ids.length) el.setAttribute('aria-describedby', ids.join(' ')); else el.removeAttribute('aria-describedby');
      el.setCustomValidity(msg);
      return !msg;
    };
    var isControl = function (el) { return el && el.name && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && el.name !== 'website'; };
    contactForm.addEventListener('focusout', function (e) {
      if (isControl(e.target) && e.target.type !== 'checkbox') showFieldError(e.target, fieldMessage(e.target));
    });
    var recheck = function (e) {
      var el = e.target;
      if (isControl(el) && (el.type === 'checkbox' || el.getAttribute('aria-invalid') === 'true')) showFieldError(el, fieldMessage(el));
    };
    contactForm.addEventListener('input', recheck);
    contactForm.addEventListener('change', recheck);

    var firstInvalid = function () {
      var controls = contactForm.querySelectorAll('input[name], select[name], textarea[name]');
      var first = null;
      for (var i = 0; i < controls.length; i += 1) {
        var el = controls[i];
        if (!isControl(el)) continue;
        if (!showFieldError(el, fieldMessage(el)) && !first) first = el;
      }
      return first;
    };

    var collect = function () {
      var payload = {};
      Array.prototype.forEach.call(contactForm.elements, function (el) {
        if (!el.name || el.disabled) return;
        if (el.type === 'submit' || el.type === 'button') return;
        if (el.type === 'checkbox' && !el.checked) return; // 未勾選不送值
        payload[el.name] = el.value;
      });
      /* 廣告來源只放進內部通知（LINE 與 Email），讓業務知道這筆諮詢從哪個廣告來；不送分析平台 */
      try { payload.source = window.ClinicOSTrack.attribution.describe(); } catch (err) { /* optional */ }
      return payload;
    };

    var lastSentAt = 0;                                   // 防止成功後短時間重複提交
    var RESUBMIT_GAP_MS = 60 * 1000;

    /* R3-08 名單唯一識別：每次有效提交一個隨機 submission_id，網路重試沿用同一個；
       伺服器確認成功後才回傳 lead_id。lead_submit 只在拿到「這個瀏覽器沒算過」的 lead_id 時觸發一次，
       事件參數只有 form 與 lead_id（隨機值），不含任何表單內容。 */
    var COUNTED_KEY = 'clinicos_leads_counted_v1';
    var submissionId = '';
    var newSubmissionId = function () {
      try { if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID(); } catch (err) { /* fall back */ }
      var s = 'r3';
      for (var i = 0; i < 4; i += 1) s += '-' + Math.random().toString(36).slice(2, 10);
      return s;
    };
    var counted = function (leadId) {
      var store = safeStore('localStorage') || safeStore('sessionStorage');
      var list = [];
      try { list = JSON.parse((store && store.getItem(COUNTED_KEY)) || '[]'); } catch (err) { list = []; }
      if (list.indexOf(leadId) !== -1) return true;
      list.push(leadId);
      try { if (store) store.setItem(COUNTED_KEY, JSON.stringify(list.slice(-20))); } catch (err) { /* best effort */ }
      return false;
    };

    contactForm.addEventListener('submit', function (e) {
      e.preventDefault();
      if (busy) return;
      if (lastSentAt && Date.now() - lastSentAt < RESUBMIT_GAP_MS) {
        showStatus(['您的資料剛剛已經送出，我們會盡快與您聯繫。', '如需補充，請稍候一分鐘再送出，或直接透過官方 LINE 告訴我們。'], false, true);
        return;
      }

      var invalid = firstInvalid();
      if (invalid) {
        var msg = invalid.type === 'checkbox'
          ? ['請先閱讀並勾選個人資料蒐集告知。']
          : ['請確認表單內容：' + fieldLabel(invalid) + '尚未正確填寫。', '標示 * 的欄位為必填，電話請填寫可聯繫的格式；Email 若有填寫也請確認格式。'];
        showStatus(msg, true, false);
        invalid.focus();
        return;                                          // 前端驗證失敗：不送 API
      }

      setBusy(true);
      showStatus(['正在送出…'], false, false);

      if (!submissionId) submissionId = newSubmissionId();   // 失敗重試時沿用同一個
      var payload = collect();
      payload.submission_id = submissionId;

      fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
        .then(function (res) {
          return res.json().catch(function () { return null; })
            .then(function (data) { return { ok: res.ok, data: data }; });
        })
        .then(function (result) {
          if (!result.ok || !result.data || result.data.ok !== true) throw new Error('request failed');
          lastSentAt = Date.now();
          submissionId = '';                                  // 下一次送出是新的一筆
          contactForm.reset();
          showStatus(['已收到您的訊息。', '我們會透過您留下的聯絡方式與您聯繫。'], false, false);
          /* 主要轉換：只有伺服器確認成功、且是這個瀏覽器沒算過的 lead_id 才記一次；不帶任何表單內容 */
          var leadId = result.data.lead_id;
          if (typeof leadId === 'string' && leadId && !counted(leadId)) {
            /* lead_id 只用於本機去重（counted），不送任何分析服務（C21 OD-44） */
            track('lead_submit', { form: contactForm.getAttribute('data-form-id') || 'contact' });
          }
        })
        .catch(function () {
          showStatus(['訊息暫時無法送出。', '請稍後再試，或直接透過官方 LINE 與我們聯繫。'], true, true);
        })
        .then(function () {
          setBusy(false);
          if (status) status.focus();
        });
    });
  }

  /* ---------------------------------------------------------------
     Scroll reveal — one observer, staggered by data-reveal-group
     --------------------------------------------------------------- */
  var revealables = document.querySelectorAll('[data-reveal], [data-reveal-line]');

  if (reduceMotion || !('IntersectionObserver' in window)) {
    Array.prototype.forEach.call(revealables, function (el) { el.classList.add('is-in'); });
  } else {
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-in');
        observer.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -12% 0px', threshold: 0.08 });

    Array.prototype.forEach.call(revealables, function (el) {
      var step = parseInt(el.getAttribute('data-reveal-step') || '0', 10);
      if (step) el.style.setProperty('--reveal-delay', step * 90 + 'ms');
      observer.observe(el);
    });
  }

  /* ---------------------------------------------------------------
     Hero band — a very slight parallax. Restraint is the point.
     --------------------------------------------------------------- */
  var parallax = document.querySelector('[data-parallax]');
  if (parallax && !reduceMotion) {
    var ticking = false;
    var apply = function () {
      var rect = parallax.getBoundingClientRect();
      var progress = 1 - (rect.top / window.innerHeight);
      var shift = Math.max(-24, Math.min(24, progress * 28 - 14));
      parallax.style.transform = 'translate3d(0,' + shift.toFixed(2) + 'px, 0) scale(1.06)';
      ticking = false;
    };
    window.addEventListener('scroll', function () {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(apply);
    }, { passive: true });
    apply();
  }

  /* ---------------------------------------------------------------
     Year stamp
     --------------------------------------------------------------- */
  var year = document.querySelector('[data-year]');
  if (year) year.textContent = String(new Date().getFullYear());

  /* ---------------------------------------------------------------
     Anonymous click events (WEB-GAME-001) — Microsoft Clarity only,
     event name only (no names, contact details, game choices or
     scores). Silently skipped when Clarity is not loaded (localhost,
     blocked script); tracking must never break the page.
     --------------------------------------------------------------- */
  function trackEvent(name) {
    try {
      if (typeof window.clarity === 'function') window.clarity('event', name);
    } catch (e) { /* never block the page */ }
  }

  /* ---------------------------------------------------------------
     Game invite (WEB-GAME-001) — 首頁第一次進站約 1.5 秒後，邀請試玩
     《院長，今天又出事了！》（同網域 /game/）。
     - 只在首頁；同一瀏覽工作階段最多自動顯示一次（sessionStorage
       clinicos_game_invite_v1，實際顯示的當下就記錄）。
     - 從遊戲（?from=game）或互動式診所（?from=clinic）返回不顯示，並記錄為已處理。
     - sessionStorage 不可用時不自動顯示；手機選單開著時這次不顯示
       （不強行關閉選單）。
     - X、點遮罩、Esc、「先逛逛官網」都能關閉；關閉後焦點回到原位。
     - 沒有圖片、沒有輸入欄位；只送匿名的 Clarity 事件名稱。
     - AD-LANDING-001：Facebook／Instagram 廣告進站（任何頁面）這次工作階段都不自動邀請，
       讓首屏 CTA 直接可點；首頁「先自己看看」與浮動「互動體驗」的遊戲入口不變。
     Styles live in components.css (.game-invite).
     --------------------------------------------------------------- */
  /* AD-LANDING-001：進站網址是否為 Meta（Facebook／Instagram）廣告。
     url-guard.js 會在 site.js 之前把 utm_*／fbclid 從網址列移除，所以讀「這次導覽的原始網址」
     （Navigation Timing 的 name 不受 history.replaceState 影響）；讀不到時退回目前網址。
     只在記憶體判斷一次是／否，不保存、不送出任何參數值。
     規則：utm_source 為 facebook／instagram（含 Meta 動態參數 fb／ig，大小寫不拘）或帶有 fbclid。 */
  function isMetaAdLanding() {
    var href = '';
    try {
      var nav = window.performance && window.performance.getEntriesByType && window.performance.getEntriesByType('navigation')[0];
      if (nav && nav.name) href = String(nav.name);
    } catch (e) { href = ''; }
    if (!href) href = String(window.location.href || '');
    var q = href.split('#')[0].split('?')[1] || '';
    return /(?:^|&)fbclid=/.test(q) || /(?:^|&)utm_source=(?:facebook|instagram|fb|ig)(?:&|$)/i.test(q);
  }

  (function gameInvite() {
    var KEY = 'clinicos_game_invite_v1';
    var adLanding = isMetaAdLanding();
    var path = window.location.pathname.toLowerCase().replace(/\/+$/, '').replace(/\.html$/, '');
    if (adLanding) {                                          // 廣告進站：本工作階段不自動邀請（任何頁面都記錄）
      try { window.sessionStorage.setItem(KEY, 'from-ad'); } catch (e) { /* 無法記錄：至少這一頁不彈出 */ }
      return;
    }
    if (path !== '' && path !== '/index') return;            // 首頁才自動邀請
    // C23：Cookie 選擇尚未完成時不自動彈出，避免與同意橫幅重疊（做出選擇後的下一次造訪才邀請）
    // C24 FINAL RELEASE Owner D-10：面板不再主動顯示時，就沒有重疊問題 → 只在面板會主動顯示時才延後邀請
    // Owner 2026-12-29 告知型：按「知道了」後 state 仍為 unknown → 改以 promptPending()（面板仍待處理）判斷
    try {
      var cs = window.ClinicOSConsent;
      if (cs && (typeof cs.promptPending === 'function' ? cs.promptPending() : (cs.autoPrompt === true && cs.state() === 'unknown'))) return;
    } catch (e) { /* ignore */ }

    var store = null;
    try {
      store = window.sessionStorage;
      store.setItem('__clinicos_probe__', '1');
      store.removeItem('__clinicos_probe__');
    } catch (e) { store = null; }
    if (!store) return;                                       // 無法記錄就不自動顯示，避免每次都彈出

    try {
      var from = /(?:^|[?&])from=(game|clinic)(?:&|$)/.exec(window.location.search);
      if (from) {
        store.setItem(KEY, 'from-' + from[1]);                // 從遊戲／互動式診所返回：不再邀請
        return;
      }
      if (store.getItem(KEY)) return;
    } catch (e) { return; }

    window.setTimeout(function () {
      if (document.body.classList.contains('is-locked')) return; // 選單開著：這次不顯示
      if (document.querySelector('[data-game-invite]')) return;
      try { store.setItem(KEY, 'shown'); } catch (e) { return; }
      open();
    }, 1500);

    function open() {
      var previousFocus = document.activeElement;
      var root = document.createElement('div');
      root.className = 'game-invite';
      root.setAttribute('data-game-invite', '');
      root.innerHTML =
        '<div class="game-invite__backdrop" data-invite-close></div>' +
        '<div class="game-invite__dialog" role="dialog" aria-modal="true" aria-labelledby="game-invite-title" aria-describedby="game-invite-desc" tabindex="-1">' +
          '<button type="button" class="game-invite__close" aria-label="關閉遊戲邀請" data-invite-close>' +
            '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>' +
          '</button>' +
          '<h2 class="game-invite__title" id="game-invite-title">院長，今天又出事了！</h2>' +
          '<p class="game-invite__desc" id="game-invite-desc">選擇院長或店長，在 3D 診所面對一天的九個挑戰。</p>' +
          '<div class="game-invite__actions">' +
            '<a class="game-invite__start" href="/game/" data-invite-start>開始挑戰</a>' +
            '<button type="button" class="game-invite__later" data-invite-close>先逛逛官網</button>' +
          '</div>' +
        '</div>';

      var dialog = root.querySelector('.game-invite__dialog');
      var inerted = [];
      Array.prototype.forEach.call(document.body.children, function (el) {
        if (el.tagName === 'SCRIPT' || el.hasAttribute('inert')) return;
        el.setAttribute('inert', '');                          // 背景不接受鍵盤與點擊
        inerted.push(el);
      });
      document.body.appendChild(root);
      document.body.classList.add('has-game-invite');          // 背景不捲動、浮動入口暫時隱藏
      dialog.focus();

      var focusables = function () {
        return Array.prototype.slice.call(dialog.querySelectorAll('a[href], button'));
      };
      var onKey = function (e) {
        if (e.key === 'Escape') {
          e.preventDefault();
          close(true);
          return;
        }
        if (e.key !== 'Tab') return;
        var items = focusables();
        var first = items[0];
        var last = items[items.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      };
      function close(dismissed) {
        document.removeEventListener('keydown', onKey, true);
        inerted.forEach(function (el) { el.removeAttribute('inert'); });
        document.body.classList.remove('has-game-invite');
        if (root.parentNode) root.parentNode.removeChild(root);
        if (dismissed) trackEvent('gameInviteDismiss');
        if (previousFocus && typeof previousFocus.focus === 'function' && document.contains(previousFocus)) {
          previousFocus.focus({ preventScroll: true });
        }
      }
      document.addEventListener('keydown', onKey, true);
      Array.prototype.forEach.call(root.querySelectorAll('[data-invite-close]'), function (el) {
        el.addEventListener('click', function () { close(true); });
      });
      root.querySelector('[data-invite-start]').addEventListener('click', function () {
        trackEvent('gameInviteStartClick');                    // 同一分頁前往 /game/（一般連結）
      });
    }
  })();

  /* ---------------------------------------------------------------
     Screenshot zoom (CONTINUATION-06 UAT-R2-002) — one shared lightbox for the
     product screenshots that carry data-zoom-src (the high-resolution original,
     downloaded only when opened). Opens fitted to the screen; wheel, the ＋／−
     buttons, pinch or double-click zoom; drag pans once zoomed; 「完整顯示」 resets.
     Esc, ✕ or a click on the dark backdrop closes it. The page, the system.html
     tab and the scroll position never change; focus returns to the screenshot.
     Styles live in components.css (.is-zoomable / .zoom).
     --------------------------------------------------------------- */
  (function screenshotZoom() {
    var triggers = document.querySelectorAll('img[data-zoom-src]');
    if (!triggers.length) return;

    var titleOf = function (img) {
      var own = img.getAttribute('data-zoom-title');
      if (own) return own;
      var card = img.closest('.v2-feat, .v2-trio__card, .v2-panel__intro, .v2-split, figure, article, li, section');
      var h = card && card.querySelector('.v2-feat__name, .v2-trio__name, .v2-panel__title, h3, h4, h2, figcaption');
      return (h && h.textContent.replace(/\s+/g, ' ').trim()) || '系統畫面';
    };

    Array.prototype.forEach.call(triggers, function (img) {
      img.classList.add('is-zoomable');
      img.setAttribute('tabindex', '0');
      img.setAttribute('role', 'button');
      img.setAttribute('aria-haspopup', 'dialog');
      img.setAttribute('aria-label', (img.getAttribute('alt') || titleOf(img)) + '（按一下放大查看）');
      var frame = img.closest('.v2-frame') || img.parentElement;
      if (frame) frame.classList.add('has-zoom');
    });

    var root = null, stage, pic, titleEl, statusEl, lastTrigger = null, openToken = 0;
    var scale = 1, maxScale = 4, tx = 0, ty = 0;
    var pointers = {}, pinch = null, drag = null, moved = false;

    var clamp = function () {
      var w = pic.offsetWidth * scale, h = pic.offsetHeight * scale;
      var mx = Math.max(0, (w - stage.clientWidth) / 2), my = Math.max(0, (h - stage.clientHeight) / 2);
      tx = Math.min(mx, Math.max(-mx, tx));
      ty = Math.min(my, Math.max(-my, ty));
    };
    var apply = function () {
      clamp();
      pic.style.transform = 'translate(' + tx + 'px, ' + ty + 'px) scale(' + scale + ')';
      root.classList.toggle('is-zoomed', scale > 1.01);
    };
    /* zoom so that the point (cx, cy) — relative to the stage centre — stays under the pointer */
    var zoomTo = function (next, cx, cy) {
      next = Math.min(maxScale, Math.max(1, next));
      cx = cx || 0; cy = cy || 0;
      tx = cx - (cx - tx) * (next / scale);
      ty = cy - (cy - ty) * (next / scale);
      scale = next;
      if (scale === 1) { tx = 0; ty = 0; }
      apply();
    };
    var reset = function () { scale = 1; tx = 0; ty = 0; apply(); };
    var centreOf = function (x, y) {
      var r = stage.getBoundingClientRect();
      return { x: x - (r.left + r.width / 2), y: y - (r.top + r.height / 2) };
    };

    function build() {
      root = document.createElement('div');
      root.className = 'zoom';
      root.hidden = true;
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      root.setAttribute('aria-labelledby', 'zoom-title');
      root.innerHTML =
        '<div class="zoom__bar">' +
          '<p class="zoom__title" id="zoom-title"></p>' +
          '<div class="zoom__tools">' +
            '<button type="button" class="zoom__btn" data-zoom-act="out" aria-label="縮小">−</button>' +
            '<button type="button" class="zoom__btn" data-zoom-act="in" aria-label="放大">＋</button>' +
            '<button type="button" class="zoom__btn zoom__btn--text" data-zoom-act="reset" aria-label="恢復完整顯示">完整顯示</button>' +
            '<button type="button" class="zoom__btn zoom__btn--close" data-zoom-act="close" aria-label="關閉放大檢視">✕</button>' +
          '</div>' +
        '</div>' +
        '<div class="zoom__stage"><img class="zoom__img" alt="" draggable="false"><p class="zoom__status" role="status" aria-live="polite"></p></div>' +
        '<p class="zoom__hint">滾輪、雙指或 ＋／− 縮放・放大後可拖曳・Esc 關閉</p>';
      document.body.appendChild(root);
      stage = root.querySelector('.zoom__stage');
      pic = root.querySelector('.zoom__img');
      titleEl = root.querySelector('.zoom__title');
      statusEl = root.querySelector('.zoom__status');

      root.addEventListener('click', function (e) {
        var act = e.target.closest && e.target.closest('[data-zoom-act]');
        if (act) {
          var a = act.getAttribute('data-zoom-act');
          if (a === 'close') close();
          else if (a === 'reset') reset();
          else zoomTo(scale * (a === 'in' ? 1.5 : 1 / 1.5));
          return;
        }
        // the dark backdrop around the picture closes; a drag that just ended does not
        if (!moved && (e.target === stage || e.target === root)) close();
      });
      stage.addEventListener('wheel', function (e) {
        if (root.hidden) return;
        e.preventDefault();
        var c = centreOf(e.clientX, e.clientY);
        zoomTo(scale * (e.deltaY < 0 ? 1.2 : 1 / 1.2), c.x, c.y);
      }, { passive: false });
      pic.addEventListener('dblclick', function (e) {
        var c = centreOf(e.clientX, e.clientY);
        zoomTo(scale > 1.01 ? 1 : Math.min(2.5, maxScale), c.x, c.y);
      });
      stage.addEventListener('pointerdown', function (e) {
        pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
        moved = false;
        try { stage.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        var ids = Object.keys(pointers);
        if (ids.length === 2) {
          var a = pointers[ids[0]], b = pointers[ids[1]];
          pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, scale: scale };
          drag = null;
        } else if (ids.length === 1) {
          drag = { x: e.clientX, y: e.clientY, tx: tx, ty: ty };
        }
      });
      stage.addEventListener('pointermove', function (e) {
        if (!pointers[e.pointerId]) return;
        pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
        var ids = Object.keys(pointers);
        if (pinch && ids.length >= 2) {
          var a = pointers[ids[0]], b = pointers[ids[1]];
          var mid = centreOf((a.x + b.x) / 2, (a.y + b.y) / 2);
          moved = true;
          zoomTo(pinch.scale * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.dist), mid.x, mid.y);
        } else if (drag && scale > 1.01) {
          var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
          if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
          tx = drag.tx + dx; ty = drag.ty + dy;
          apply();
        }
      });
      var lift = function (e) {
        delete pointers[e.pointerId];
        if (Object.keys(pointers).length < 2) pinch = null;
        if (!Object.keys(pointers).length) drag = null;
      };
      stage.addEventListener('pointerup', lift);
      stage.addEventListener('pointercancel', lift);
      root.addEventListener('keydown', function (e) {
        if (e.isComposing) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
        if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomTo(scale * 1.5); return; }
        if (e.key === '-') { e.preventDefault(); zoomTo(scale / 1.5); return; }
        if (e.key === '0') { e.preventDefault(); reset(); return; }
        if (scale > 1.01 && /^Arrow/.test(e.key)) {
          e.preventDefault();
          tx += e.key === 'ArrowLeft' ? 60 : e.key === 'ArrowRight' ? -60 : 0;
          ty += e.key === 'ArrowUp' ? 60 : e.key === 'ArrowDown' ? -60 : 0;
          apply();
          return;
        }
        if (e.key === 'Tab') {                                // keep focus inside the dialog
          var f = root.querySelectorAll('button');
          var first = f[0], last = f[f.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      });
      window.addEventListener('resize', function () { if (!root.hidden) apply(); });
    }

    function open(img) {
      if (!root) build();
      openToken += 1;
      var token = openToken;
      lastTrigger = img;
      pointers = {}; pinch = null; drag = null; moved = false;
      scale = 1; tx = 0; ty = 0; maxScale = 4;
      pic.style.transform = '';
      titleEl.textContent = titleOf(img);
      pic.alt = img.getAttribute('alt') || '';
      root.classList.remove('is-zoomed', 'is-error');
      root.classList.add('is-loading');
      statusEl.textContent = '載入中…';
      pic.onload = function () {
        if (token !== openToken) return;
        root.classList.remove('is-loading');
        statusEl.textContent = '';
        // up to 2× the original's own pixels relative to the fitted size, at least 2×, at most 6×
        maxScale = Math.max(2, Math.min(6, (pic.naturalWidth / Math.max(1, pic.offsetWidth)) * 2));
        reset();
      };
      pic.onerror = function () {
        if (token !== openToken) return;
        root.classList.remove('is-loading');
        root.classList.add('is-error');
        statusEl.textContent = '圖片暫時無法載入，請關閉後再試一次。';
      };
      pic.src = img.getAttribute('data-zoom-src');
      root.hidden = false;
      document.documentElement.classList.add('has-zoom-open');
      root.querySelector('.zoom__btn--close').focus({ preventScroll: true });
    }

    function close() {
      if (!root || root.hidden) return;
      openToken += 1;                                         // a late load or error after closing is ignored
      root.hidden = true;
      pic.onload = null;
      pic.onerror = null;
      pic.removeAttribute('src');                             // let the browser free the large image
      document.documentElement.classList.remove('has-zoom-open');
      if (lastTrigger && document.contains(lastTrigger)) lastTrigger.focus({ preventScroll: true });
    }

    document.addEventListener('click', function (e) {
      var img = e.target && e.target.closest ? e.target.closest('img[data-zoom-src]') : null;
      if (!img) return;
      e.preventDefault();
      open(img);
    });
    document.addEventListener('keydown', function (e) {
      if (e.isComposing || (e.key !== 'Enter' && e.key !== ' ')) return;
      var img = e.target;
      if (!img || !img.matches || !img.matches('img[data-zoom-src]')) return;
      e.preventDefault();
      open(img);
    });
  })();

  /* ---------------------------------------------------------------
     Floating entries — right-bottom stack on every public page, top to bottom
     (CLINICOS-WEBSITE-INTERACTIVE-004: three independent entries):
       1.「探索互動式診所」→ /clinic/（Clarity 事件 clinicFloatingClick）
       2.「挑戰當一天院長」→ /game/（WEB-GAME-001；文字、圖示、樣式與事件 gameFloatingClick 照舊）
       3.「診所營運健檢」（原有入口；網址、文字、aria、出現時機與事件都不變）
     CONTINUATION-05-V2 UAT-WEBSITE-001: the three entries no longer stack as three large pills.
       - Every public page (home included since CONTINUATION-14 BUG-WEBSITE-FLOATING-ENTRY-001; the home
         page also keeps its own 「先自己看看」 section): one compact 「互動體驗」 launcher; the three entries
         (same links, words and click events as before) open above it as a small menu, and close on a second
         click, Escape or a click outside.
     Never rendered on the checkup page itself (any query/hash).
     The launcher appears after the reader scrolls 20% or stays 3 seconds (one shared timer).
     Styles live in components.css (.float-stack / .float-launcher / .float-menu / .float-entry).
     --------------------------------------------------------------- */
  (function floatingEntry() {
    var CHECKUP_PATH = '/clinic-checkup';
    var path = window.location.pathname.toLowerCase().replace(/\/+$/, '').replace(/\.html$/, '');
    if (path === CHECKUP_PATH) return;                       // the questionnaire page: no entry
    if (!document.querySelector('main')) return;             // not a content page (verification file etc.)
    if (document.querySelector('.float-entry')) return;

    var stack = document.createElement('div');
    stack.className = 'float-stack';

    /* Entries 1 and 2: same pill (white, teal icon), each with its own link, words, icon and click event. */
    var FLOAT_ICONS = {
      gamepad: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="11" rx="5.5"></rect><path d="M8 11v3M6.5 12.5h3"></path><circle cx="15.5" cy="11.5" r="0.9" fill="currentColor" stroke="none"></circle><circle cx="17.5" cy="13.5" r="0.9" fill="currentColor" stroke="none"></circle></svg>',
      clinic: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20.5h18"></path><path d="M5 20.5V9.5L12 4l7 5.5v11"></path><path d="M12 8.5v5M9.5 11h5"></path><path d="M10 20.5v-3.5h4v3.5"></path></svg>',
    };
    var FLOAT_ENTRIES = [
      { cls: 'float-entry--clinic', href: '/clinic/', aria: '探索互動式診所：走進六大空間，體驗 ClinicOS', title: '探索互動式診所', sub: '走進六大空間，體驗 ClinicOS', icon: 'clinic', event: 'clinicFloatingClick' },
      { cls: 'float-entry--game', href: '/game/', aria: '挑戰當一天院長：3D 診所經營小遊戲', title: '挑戰當一天院長', sub: '3D 診所經營小遊戲', icon: 'gamepad', event: 'gameFloatingClick' },
    ];
    var pills = FLOAT_ENTRIES.map(function (entry) {
      var a = document.createElement('a');
      a.className = 'float-entry ' + entry.cls;
      a.href = entry.href;
      a.setAttribute('aria-label', entry.aria);
      a.innerHTML =
        '<span class="float-entry__icon" aria-hidden="true">' + FLOAT_ICONS[entry.icon] + '</span>' +
        '<span class="float-entry__text"><span class="float-entry__title">' + entry.title + '</span><span class="float-entry__sub">' + entry.sub + '</span></span>' +
        '<span class="float-entry__arrow" aria-hidden="true">›</span>';
      a.addEventListener('click', function () { trackEvent(entry.event); });
      return a;
    });

    var link = document.createElement('a');
    link.className = 'float-entry';
    link.href = CHECKUP_PATH + '?from=floating-entry';
    link.setAttribute('aria-label', '診所營運健檢，3 到 5 分鐘看看診所哪裡最卡');

    var icon = document.createElement('span');
    icon.className = 'float-entry__icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><path d="M12 8v8M8 12h8"></path></svg>';

    var text = document.createElement('span');
    text.className = 'float-entry__text';
    var title = document.createElement('span');
    title.className = 'float-entry__title';
    title.textContent = '診所營運健檢';
    var sub = document.createElement('span');
    sub.className = 'float-entry__sub';
    sub.textContent = '3–5 分鐘看看哪裡最卡';
    text.appendChild(title);
    text.appendChild(sub);

    var arrow = document.createElement('span');
    arrow.className = 'float-entry__arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '›';

    link.appendChild(icon);
    link.appendChild(text);
    link.appendChild(arrow);

    /* One launcher; the three entries open above it. */
    var menu = document.createElement('div');
    menu.className = 'float-menu';
    menu.id = 'float-menu';
    menu.hidden = true;
    pills.forEach(function (a) { menu.appendChild(a); });
    menu.appendChild(link);

    var launcher = document.createElement('button');
    launcher.type = 'button';
    launcher.className = 'float-launcher';
    launcher.setAttribute('aria-expanded', 'false');
    launcher.setAttribute('aria-controls', 'float-menu');
    launcher.setAttribute('aria-label', '互動體驗：互動式診所、挑戰當一天院長、診所營運健檢');
    launcher.innerHTML =
      '<span class="float-entry__icon" aria-hidden="true">' + FLOAT_ICONS.clinic + '</span>' +
      '<span class="float-launcher__text">互動體驗</span>' +
      '<span class="float-launcher__caret" aria-hidden="true">›</span>';

    var setOpen = function (open) {
      menu.hidden = !open;
      launcher.setAttribute('aria-expanded', String(open));
      stack.classList.toggle('is-open', open);
    };
    launcher.addEventListener('click', function () { setOpen(menu.hidden); });
    document.addEventListener('click', function (e) {
      if (!menu.hidden && !stack.contains(e.target)) setOpen(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !e.isComposing && !menu.hidden) { setOpen(false); launcher.focus(); }
    });

    stack.appendChild(menu);
    stack.appendChild(launcher);
    document.body.appendChild(stack);

    link.addEventListener('click', function () {
      try {
        if (window.ClinicOSAnalytics) window.ClinicOSAnalytics.event('clinic_checkup_floating_click');
        // Microsoft Clarity：只送事件名稱，不送任何個資。Clarity 沒載入時直接略過。
        if (typeof window.clarity === 'function') window.clarity('event', 'clinicCheckupFloatingClick');
      } catch (e) { /* tracking must never block navigation */ }
    });

    var shown = false;
    var show = function () {
      if (shown) return;
      shown = true;
      launcher.classList.add('is-visible');
      pills.forEach(function (a) { a.classList.add('is-visible'); });
      link.classList.add('is-visible');
      window.removeEventListener('scroll', onScrollCheck);
    };
    var onScrollCheck = function () {
      var doc = document.documentElement;
      var max = doc.scrollHeight - window.innerHeight;
      if (max <= 0 || window.scrollY / max >= 0.2) show();
    };
    window.addEventListener('scroll', onScrollCheck, { passive: true });
    window.setTimeout(show, 3000);

    /* AD-LANDING-001：往下捲動閱讀時收起啟動鈕，往上捲動或回到頁首附近再出現，
       避免捲動時壓住內文；選單打開時不收。表單區在畫面上時整組隱藏（見 mobileCta 的 v2-form-in-view）。 */
    var lastY = window.scrollY || 0;
    var travel = 0;
    window.addEventListener('scroll', function () {
      var y = window.scrollY || 0;
      var d = y - lastY;
      lastY = y;
      if (!d) return;
      travel = (d > 0) === (travel > 0) ? travel + d : d;   // 同方向累計，換方向重新計算
      if (y < 120 || travel < -48) stack.classList.remove('is-scroll-hidden');
      else if (travel > 24 && menu.hidden) stack.classList.add('is-scroll-hidden');
    }, { passive: true });
  })();

  /* ---------------------------------------------------------------
     V2 mobile fixed CTA (ADDENDUM-01 §1) — phones/tablets < 900px only.
     - Chapter pages already carry a fixed bottom pager: the CTA is placed
       inside it (between 上一章 and 下一章), so nothing new covers content.
     - Other pages (system.html, intro/) get one slim bar with the CTA and LINE.
     - Hidden while the lead form itself is on screen, and never on the
       checkup questionnaire. Target: contact.html#start-form, or #lead-form
       when the page has its own form.
     --------------------------------------------------------------- */
  (function mobileCta() {
    if (!document.querySelector('main')) return;
    var p = window.location.pathname.toLowerCase();
    if (/clinic-checkup/.test(p)) return;
    var localForm = document.getElementById('lead-form');
    var target = localForm ? '#lead-form' : (/contact(\.html)?$/.test(p) ? '#start-form' : 'contact.html#start-form');
    if (/^\/intro\//.test(p) && !localForm) target = '../contact.html#start-form';
    var label = '預約免費產品展示';
    var formEl = localForm || document.getElementById('start-form');
    var OFFICIAL_LINE = 'https://lin.ee/sp5MbgH';

    var cta;
    var pager = document.querySelector('.mobile-chapter-pager');
    if (pager) {
      cta = document.createElement('a');
      cta.className = 'v2-mcta v2-mcta--inline';
      cta.href = target;
      cta.setAttribute('data-cta', 'mobile_fixed');
      cta.textContent = label;
      var next = pager.querySelector('.mobile-chapter-pager__link--next');
      pager.insertBefore(cta, next || null);
      /* Owner 2026-12-29（FB 廣告量測）：章節頁底部也提供 LINE（緊接在預約展示之後） */
      var lineInline = document.createElement('a');
      lineInline.className = 'v2-mcta__line v2-mcta__line--inline';
      lineInline.href = OFFICIAL_LINE;
      lineInline.target = '_blank';
      lineInline.rel = 'noopener noreferrer';
      lineInline.setAttribute('data-cta', 'mobile_line');
      lineInline.setAttribute('aria-label', 'LINE 詢問（官方 LINE，另開視窗）');
      lineInline.textContent = 'LINE';
      pager.insertBefore(lineInline, next || null);
      pager.classList.add('has-v2-cta');
    } else {
      cta = document.createElement('div');
      cta.className = 'v2-mcta v2-mcta--bar';
      cta.setAttribute('role', 'region');
      cta.setAttribute('aria-label', '預約免費產品展示');
      cta.innerHTML =
        '<a class="v2-mcta__main" data-cta="mobile_fixed" href="' + target + '">' + label + '</a>' +
        '<a class="v2-mcta__line" data-cta="mobile_line" href="' + OFFICIAL_LINE + '" target="_blank" rel="noopener noreferrer">LINE 詢問</a>';
      document.body.appendChild(cta);
      document.body.classList.add('has-v2-mcta-bar');
    }

    /* Owner 2026-12-29（FB 廣告量測）：桌機（≥ 900px）固定左下角「LINE 諮詢」；諮詢入口沿用頁首固定的「預約免費產品展示」。
       手機版由上方固定底部 CTA 提供（v2.css 只在 ≥ 900px 顯示本按鈕）。頁首 CTA 補固定代碼供 contact_click 的 placement 使用。 */
    var headerCta = document.querySelector('.header__cta');
    if (headerCta && !headerCta.getAttribute('data-cta')) headerCta.setAttribute('data-cta', 'header');
    var dline = document.createElement('a');
    dline.className = 'v2-dline';
    dline.href = OFFICIAL_LINE;
    dline.target = '_blank';
    dline.rel = 'noopener noreferrer';
    dline.setAttribute('data-cta', 'desktop_line');
    dline.setAttribute('aria-label', 'LINE 諮詢（官方 LINE，另開視窗）');
    dline.textContent = 'LINE 諮詢';
    document.body.appendChild(dline);

    if (formEl && 'IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) { cta.classList.toggle('is-idle', entry.isIntersecting); });
      }, { threshold: 0.15 }).observe(formEl);
      /* AD-LANDING-001：表單區只要出現在畫面上，底部翻頁列／固定 CTA 與浮動「互動體驗」都讓開，
         不遮表單標籤、欄位與送出鈕（components.css／v2.css 的 body.v2-form-in-view） */
      new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) { document.body.classList.toggle('v2-form-in-view', entry.isIntersecting); });
      }, { threshold: 0 }).observe(formEl);
    }
  })();

  /* ---------------------------------------------------------------
     V2 system intro — desktop / tablet / mobile tabs (system.html).
     Plain ARIA tabs: arrow keys move, the URL hash keeps the choice
     (#desktop / #tablet / #mobile) so a link can open a given tab.
     --------------------------------------------------------------- */
  (function deviceTabs() {
    var list = document.querySelector('[data-v2-tabs]');
    if (!list) return;
    var tabs = Array.prototype.slice.call(list.querySelectorAll('[role="tab"]'));
    var select = function (tab, focus, fromUser) {
      tabs.forEach(function (t) {
        var on = t === tab;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        var panel = document.getElementById(t.getAttribute('aria-controls'));
        if (panel) panel.hidden = !on;
      });
      if (focus) tab.focus();
      if (fromUser) {
        var key = tab.getAttribute('data-device');
        try { history.replaceState(history.state, '', '#' + key); } catch (e) { /* file:// etc. */ }
        track('view_system', { target: 'tab_' + key });
      }
    };
    tabs.forEach(function (tab, i) {
      tab.addEventListener('click', function () { select(tab, false, true); });
      tab.addEventListener('keydown', function (e) {
        var to = null;
        if (e.key === 'ArrowRight') to = tabs[(i + 1) % tabs.length];
        if (e.key === 'ArrowLeft') to = tabs[(i - 1 + tabs.length) % tabs.length];
        if (e.key === 'Home') to = tabs[0];
        if (e.key === 'End') to = tabs[tabs.length - 1];
        if (to) { e.preventDefault(); select(to, true, true); }
      });
    });
    var byHash = function () {
      var key = window.location.hash.replace('#', '');
      return tabs.filter(function (t) { return t.getAttribute('data-device') === key; })[0] || null;
    };
    /* C23 ADDENDUM-04：從其他頁面以 system.html#desktop／#mobile／#tablet 進入時，除了選好裝置，
       也直接捲到分頁列（#desktop 等不是元素 id，瀏覽器本身不會定位）。標頭高度由 scroll-padding-top 處理。 */
    var reveal = function () {
      try { list.scrollIntoView({ block: 'start', behavior: 'instant' }); } catch (e) { list.scrollIntoView(true); }
    };
    var initial = byHash();
    select(initial || tabs[0], false, false);
    if (initial) reveal();
    /* same-page links such as system.html#tablet while already on the page */
    window.addEventListener('hashchange', function () {
      var want = byHash();
      if (want) { select(want, false, false); reveal(); }
    });
    /* links elsewhere on the page that point at a tab (#tablet …) switch it */
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[data-open-tab]') : null;
      if (!a) return;
      var want = tabs.filter(function (t) { return t.getAttribute('data-device') === a.getAttribute('data-open-tab'); })[0];
      if (want) select(want, false, true);
    });
  })();
})();
