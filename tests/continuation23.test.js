/* =====================================================================
   ClinicOS 官網 — CONTINUATION-23
   Cookie 事前同意（consent.js）、GA4／Clarity 同意後才載入、UTM 資料最小化（U-2）、
   字型自行託管、視覺密度檔、表單告知政策連結、發布 Gate G13／R8／R9。
   只讀檔案；JavaScript 在 vm 內以替身 window／document 執行，不連網、不送任何分析資料。
   ===================================================================== */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const same = (a, b, msg) => assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), msg);
const CONSENT_SRC = read('assets/js/consent.js');
/* C24 A2 Owner D-7：出貨值 GA4_LAUNCH = false（首發停用）；本檔驗證「啟用時」的既有保護（ON 分支），測試環境中把開關換成 true，斷言不變。OFF 分支見 continuation24a2.test.js。 */
const GA4_SRC = read('assets/js/ga4.js').replace('var GA4_LAUNCH = false;', 'var GA4_LAUNCH = true;');
const CLARITY_SRC = require('./url-guard-harness.js').clarityEnabledForTest(read('assets/js/clarity.js'));   // C24 ADDENDUM-01：首發停用；這裡以測試替身打開開關，驗證未來啟用時的行為（預設停用另由 continuation24a1 驗證）
const { URL_GUARD_SRC, attachHistory } = require('./url-guard-harness.js');
const PAGES = ['index.html', 'day.html', 'day-to-day.html', 'trust.html', 'management.html', 'future.html', 'contact.html',
  'together.html', 'system.html', 'clinic-checkup.html', 'security.html', 'privacy.html', 'intro/index.html'];
const FORMS = ['contact.html', 'intro/index.html', 'clinic-checkup.html'];
const DAY = 24 * 60 * 60 * 1000;

/* ---------- 替身環境 ---------- */
function makeStorage(initial, opts = {}) {
  const map = new Map(Object.entries(initial || {}));
  return {
    map,
    getItem: (k) => { if (opts.broken) throw new Error('blocked'); return map.has(k) ? map.get(k) : null; },
    setItem: (k, v) => { if (opts.broken) throw new Error('blocked'); map.set(k, String(v)); },
    removeItem: (k) => { if (opts.broken) throw new Error('blocked'); map.delete(k); },
  };
}
function makeEnv(opts = {}) {
  const cookieWrites = [];
  let cookieJar = opts.cookies || '';
  const appended = [];
  const listeners = {};
  const reloads = [];
  const doc = {
    readyState: 'loading',                       // 不觸發 UI（只測狀態邏輯）
    addEventListener: (t, fn) => { (listeners[t] = listeners[t] || []).push(fn); },
    get cookie() { return cookieJar; },
    set cookie(v) { cookieWrites.push(v); },
    referrer: '',
    head: { appendChild: (el) => appended.push(el) },
    documentElement: { appendChild: (el) => appended.push(el) },
    createElement: (tag) => ({ tag }),
    querySelector: () => null,
    getElementsByTagName: () => [{ parentNode: { insertBefore: (el) => appended.push(el) } }],
  };
  const href = opts.href || 'https://clinicos.com.tw/';
  const u = new URL(href);
  const win = {
    location: { hostname: u.hostname, href: u.href, reload: () => reloads.push(1) },
    localStorage: opts.storage || makeStorage(opts.saved ? { clinicos_consent_v1: JSON.stringify(opts.saved) } : {}),
  };
  attachHistory(win);
  const ctx = vm.createContext({ window: win, document: doc, URL, Date, Object, Array, String, JSON, Math });
  return { win, doc, ctx, appended, cookieWrites, reloads, setCookies: (c) => { cookieJar = c; } };
}
/* C23 ADDENDUM-05（測試環境變更，斷言不變）：頁面在 consent.js 之後、ga4.js／clarity.js 之前同步載入 url-guard.js；
   替身環境比照頁面順序，第一次執行 ga4.js 或 clarity.js 前先載入 url-guard.js。 */
const run = (env, src) => {
  if ((src === GA4_SRC || src === CLARITY_SRC) && !env.win.ClinicOSUrlGuard) vm.runInContext(URL_GUARD_SRC, env.ctx);
  return vm.runInContext(src, env.ctx);
};
const dataLayer = (env) => (env.win.dataLayer || []).map((a) => Array.prototype.slice.call(a));
const record = (analytics, ts = Date.now(), policy = '2026-12-v2ga4') => ({ v: 1, policy, analytics, ts });

/* ---------------- 同意狀態 ---------------- */

test('CONSENT-01／04 首次訪客（Owner 2026-12-29 告知型）：狀態 unknown；GA4 進站即載入一次；Clarity 仍需同意、不載入；本站程式不寫 Cookie', () => {
  const env = makeEnv();
  run(env, CONSENT_SRC); run(env, GA4_SRC); run(env, CLARITY_SRC);
  assert.equal(env.win.ClinicOSConsent.state(), 'unknown');
  assert.equal(env.win.ClinicOSConsent.analyticsAllowed(), true);
  same(env.appended.map((e) => e.src), ['https://www.googletagmanager.com/gtag/js?id=G-EVWRZJ0137'], '只有 GA4，沒有 Clarity');
  assert.equal(env.win.ClinicOSAnalytics.enabled, true);
  assert.equal(env.win.clarity, undefined);
  assert.equal(env.cookieWrites.length, 0);
});

test('CONSENT-05／08 接受：只保存選擇、政策版本與時間；重新整理後仍為 granted', () => {
  const env = makeEnv();
  run(env, CONSENT_SRC);
  env.win.ClinicOSConsent.grant();
  const saved = JSON.parse(env.win.localStorage.getItem('clinicos_consent_v1'));
  same(Object.keys(saved).sort(), ['analytics', 'policy', 'ts', 'v']);
  assert.equal(saved.analytics, 'granted');
  const again = makeEnv({ storage: env.win.localStorage });
  run(again, CONSENT_SRC);
  assert.equal(again.win.ClinicOSConsent.state(), 'granted');
});

test('CONSENT-06／07 關閉（拒絕）：保存 denied；告知型從 unknown 關閉也重新載入（GA4 已在執行）；已關閉者再關閉不重新載入；重新整理後仍關閉、不載入', () => {
  const env = makeEnv();
  run(env, CONSENT_SRC);
  env.win.ClinicOSConsent.deny();
  assert.equal(env.win.ClinicOSConsent.state(), 'denied');
  assert.equal(env.reloads.length, 1, 'Owner 2026-12-29：unknown 時 GA4 已執行，關閉後重新載入使其停止');
  env.win.ClinicOSConsent.deny();
  assert.equal(env.reloads.length, 1, '已關閉：不再重新載入');
  const again = makeEnv({ storage: env.win.localStorage });
  run(again, CONSENT_SRC); run(again, GA4_SRC); run(again, CLARITY_SRC);
  assert.equal(again.appended.length, 0);
});

test('CONSENT-15／16 政策版本變更或超過 180 天：視為尚未選擇並移除舊紀錄', () => {
  for (const saved of [record('granted', Date.now() - 181 * DAY), record('granted', Date.now(), '2025-01-old'), { v: 2, analytics: 'granted', ts: Date.now(), policy: '2026-12-v2ga4' }]) {
    const env = makeEnv({ saved });
    run(env, CONSENT_SRC);
    assert.equal(env.win.ClinicOSConsent.state(), 'unknown');
    assert.equal(env.win.localStorage.getItem('clinicos_consent_v1'), null);
  }
  const fresh = makeEnv({ saved: record('granted', Date.now() - 179 * DAY) });
  run(fresh, CONSENT_SRC);
  assert.equal(fresh.win.ClinicOSConsent.state(), 'granted');
});

test('CONSENT-17／18 儲存不可用或資料毀損：視為尚未選擇（告知型：GA4 預設執行）；關閉選擇只在本頁有效', () => {
  const broken = makeEnv({ storage: makeStorage({}, { broken: true }) });
  run(broken, CONSENT_SRC);
  assert.equal(broken.win.ClinicOSConsent.state(), 'unknown');
  broken.win.ClinicOSConsent.deny();
  assert.equal(broken.win.ClinicOSConsent.state(), 'denied');
  const corrupt = makeEnv({ storage: makeStorage({ clinicos_consent_v1: '{not json' }) });
  run(corrupt, CONSENT_SRC); run(corrupt, GA4_SRC);
  assert.equal(corrupt.win.ClinicOSConsent.state(), 'unknown');
  assert.equal(corrupt.appended.length, 1, 'Owner 2026-12-29：告知型，unknown 預設載入 GA4');
});

test('CONSENT-11／13 撤回：通知監聽者、只清除本站分析 Cookie、重新載入頁面', () => {
  const env = makeEnv({ saved: record('granted') });
  env.setCookies('_ga=GA1.1.1; _ga_EVWRZJ0137=GS1; _gid=x; _clck=a; _clsk=b; clinicos_other=keep; session=keep');
  run(env, CONSENT_SRC);
  const seen = [];
  env.win.ClinicOSConsent.onChange((v) => seen.push(v));
  env.win.ClinicOSConsent.deny();
  same(seen, ['denied']);
  assert.equal(env.reloads.length, 1, '撤回後重新載入，使已載入的分析程式不再執行');
  const cleared = new Set(env.cookieWrites.map((w) => w.split('=')[0]));
  same([...cleared].sort(), ['_clck', '_clsk', '_ga', '_ga_EVWRZJ0137', '_gid']);
  for (const w of env.cookieWrites) assert.match(w, /Max-Age=0; path=\//);
});

/* ---------------- GA4 ---------------- */

test('CONSENT-02／19 GA4（Owner 2026-12-29 告知型）：已關閉、沒有 consent.js、非正式網域 → 一律不下載 gtag.js；unknown 在正式網域會載入', () => {
  const unknown = makeEnv();
  run(unknown, CONSENT_SRC); run(unknown, GA4_SRC);
  assert.equal(unknown.appended.length, 1, 'unknown：告知型預設載入');
  const cases = [
    { name: 'denied', env: makeEnv({ saved: record('denied') }), consent: true },
    { name: 'local unknown', env: makeEnv({ href: 'http://127.0.0.1:4372/' }), consent: true },
    { name: 'no consent.js', env: makeEnv(), consent: false },
    { name: 'local granted', env: makeEnv({ href: 'http://127.0.0.1:4372/', saved: record('granted') }), consent: true },
    { name: 'onrender granted', env: makeEnv({ href: 'https://clinicos-website.onrender.com/', saved: record('granted') }), consent: true },
  ];
  for (const c of cases) {
    if (c.consent) run(c.env, CONSENT_SRC);
    run(c.env, GA4_SRC);
    assert.equal(c.env.appended.length, 0, c.name);
    assert.equal(c.env.win.dataLayer, undefined, c.name);
    assert.equal(c.env.win.ClinicOSAnalytics.enabled, false, c.name);
    c.env.win.ClinicOSAnalytics.event('lead_submit', { form: 'contact' });
    assert.equal(c.env.win.dataLayer, undefined, `${c.name}：事件不送`);
  }
});

test('CONSENT-05／26／28／30 GA4：同意後只載入一次；Consent Mode 只授予 analytics_storage，廣告類 denied', () => {
  const env = makeEnv({ saved: record('granted') });
  run(env, CONSENT_SRC); run(env, GA4_SRC); run(env, GA4_SRC);
  assert.equal(env.appended.length, 1);
  assert.equal(env.appended[0].src, 'https://www.googletagmanager.com/gtag/js?id=G-EVWRZJ0137');
  const calls = dataLayer(env);
  same(calls.map((c) => c[0]), ['consent', 'js', 'set', 'config'], '只有一次 config（不重複 page_view）');
  same(calls[0], ['consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' }]);
});

test('CONSENT-29 GA4（Owner 2026-12-29 告知型）：進站即送事件（含 contact_click）；關閉後不再送、不暫存；之後按接受也不重複初始化', () => {
  const env = makeEnv();
  run(env, CONSENT_SRC); run(env, GA4_SRC);
  env.win.ClinicOSAnalytics.event('contact_click', { method: 'line', placement: 'mobile_line' });
  same(dataLayer(env).filter((c) => c[0] === 'event'), [['event', 'contact_click', { method: 'line', placement: 'mobile_line' }]]);
  env.win.ClinicOSConsent.grant();
  same(dataLayer(env).filter((c) => c[0] === 'config').length, 1, '已在執行：接受不重複 config');
  env.win.ClinicOSConsent.deny();
  const before = dataLayer(env).length;
  env.win.ClinicOSAnalytics.event('click_demo', { cta: 'home_hero' });
  assert.equal(dataLayer(env).length, before, '關閉後不再送事件');
});

test('CONSENT-11／12 GA4：撤回後更新為 denied、設定官方停用旗標、之後不再送事件', () => {
  const env = makeEnv({ saved: record('granted') });
  run(env, CONSENT_SRC); run(env, GA4_SRC);
  env.win.ClinicOSConsent.deny();
  const calls = dataLayer(env);
  same(calls[calls.length - 1], ['consent', 'update', { analytics_storage: 'denied' }]);
  assert.equal(env.win['ga-disable-G-EVWRZJ0137'], true);
  const before = calls.length;
  env.win.ClinicOSAnalytics.event('click_demo', { cta: 'home_hero' });
  assert.equal(dataLayer(env).length, before);
});

/* ---------------- Clarity ---------------- */

test('CONSENT-03／27 Clarity：未同意或非正式網域不建立 window.clarity；同意後載入一次並傳 consentv2', () => {
  for (const env of [makeEnv(), makeEnv({ saved: record('denied') }), makeEnv({ href: 'http://127.0.0.1:4372/', saved: record('granted') })]) {
    run(env, CONSENT_SRC); run(env, CLARITY_SRC);
    assert.equal(env.win.clarity, undefined);
    assert.equal(env.appended.length, 0);
  }
  const env = makeEnv({ saved: record('granted') });
  run(env, CONSENT_SRC); run(env, CLARITY_SRC);
  assert.equal(env.appended.length, 1);
  assert.equal(env.appended[0].src, 'https://www.clarity.ms/tag/yohi4nm3vo');
  same(env.win.clarity.q.map((a) => Array.prototype.slice.call(a)), [['consentv2', { ad_Storage: 'denied', analytics_Storage: 'granted' }]]);
  env.win.ClinicOSConsent.deny();
  const q = env.win.clarity.q.map((a) => Array.prototype.slice.call(a));
  same(q[q.length - 1], ['consentv2', { ad_Storage: 'denied', analytics_Storage: 'denied' }]);
});

test('CONSENT-14 重新接受：撤回後再同意可再次載入（新頁面）', () => {
  const env = makeEnv({ saved: record('denied') });
  run(env, CONSENT_SRC); run(env, GA4_SRC);
  env.win.ClinicOSConsent.grant();
  assert.equal(env.appended.length, 1);
  assert.equal(env.win.ClinicOSAnalytics.enabled, true);
});

/* ---------------- UTM 資料最小化（U-2） ---------------- */

test('UTM-01 只保留 source／medium／campaign；受控值原樣、其他一律 other；utm_term／utm_content／其他參數與 fragment 不送', () => {
  const env = makeEnv(); run(env, CONSENT_SRC); run(env, GA4_SRC);
  const clean = env.win.ClinicOSAnalytics.cleanLocation;
  assert.equal(clean('https://clinicos.com.tw/intro/?utm_source=google&utm_medium=cpc&utm_campaign=x&utm_term=a&utm_content=b&gclid=1&q=hi#frag'),
    'https://clinicos.com.tw/intro/?utm_source=google&utm_medium=cpc&utm_campaign=other');
  const hostile = ['chen.meiling@example.invalid', '0912-345-678', '0912345678', '123e4567-e89b-42d3-a456-426614174000', 'x'.repeat(500),
    '%40%40', '%2540', '王小明', 'https://evil.example/?a=1', '<script>alert(1)</script>', 'dr_wang_clinic', 'line user', 'GOOGLE ', 'google​'];
  for (const v of hostile) {
    const out = clean('https://clinicos.com.tw/?utm_source=' + encodeURIComponent(v) + '&utm_campaign=' + encodeURIComponent(v) + '&utm_medium=' + encodeURIComponent(v));
    const q = new URL(out).searchParams;
    for (const k of ['utm_source', 'utm_medium', 'utm_campaign']) {
      assert.ok(['other', 'google'].includes(q.get(k)), `${k}=${v} → ${q.get(k)}`);
    }
    assert.ok(!out.includes(encodeURIComponent(v)) || v.trim().toLowerCase() === 'google', `不得含原始值：${v}`);
  }
  // 重複參數只取第一個且同樣受控
  assert.equal(clean('https://clinicos.com.tw/?utm_source=line&utm_source=chen%40x.invalid'), 'https://clinicos.com.tw/?utm_source=line');
  same(env.win.ClinicOSAnalytics.campaignTags('https://clinicos.com.tw/?utm_source=Facebook&utm_campaign=spring&utm_term=x'), { utm_source: 'facebook', utm_campaign: 'other' });
  assert.equal(env.win.ClinicOSAnalytics.controlledUtm('utm_campaign', 'anything'), 'other', '活動代碼清冊為空時一律 other');
});

test('UTM-02 site.js 送 Clarity 的來源／活動只用受控值；GA4 原始碼不再出現 utm_term／utm_content', () => {
  const site = read('assets/js/site.js');
  assert.match(site, /window\.clarity\('set', 'utm_source', ctl\('utm_source', last\.utm_source\)\)/);
  assert.match(site, /window\.clarity\('set', 'utm_campaign', ctl\('utm_campaign', last\.utm_campaign\)\)/);
  assert.doesNotMatch(site, /clarity\('set', 'utm_[a-z]+', last\./);
  assert.doesNotMatch(GA4_SRC.replace(/\/\*[\s\S]*?\*\//g, ''), /utm_term|utm_content/);
});

/* ---------------- 頁面整合 ---------------- */

test('PAGE-01 13 個對外頁面：consent.js 一次且在 ga4.js／clarity.js 之前；載入 fonts／density／consent 樣式；無 Google Fonts', () => {
  for (const f of PAGES) {
    const html = read(f);
    const head = html.slice(0, html.indexOf('</head>'));
    assert.equal((head.match(/assets\/js\/consent\.js/g) || []).length, 1, f);
    const c = head.indexOf('assets/js/consent.js');
    assert.ok(c < head.indexOf('assets/js/ga4.js') && c < head.indexOf('assets/js/clarity.js'), `${f} 順序`);
    for (const css of ['fonts.css', 'density.css', 'typography.css', 'consent.css']) assert.ok(head.includes(`assets/css/${css}`), `${f} ${css}`);
    const sheets = [...head.matchAll(/<link rel="stylesheet" href="(?:\.\.\/)?assets\/css\/([a-z0-9-]+)\.css(?:\?[^"]*)?">/g)].map((m) => m[1]);
    // ADDENDUM-03 REV-02 規格變更：全域排版標準 typography.css 載入於 density 之後、consent 之前
    assert.deepEqual(sheets.slice(-3), ['density', 'typography', 'consent'], `${f}：density、typography、consent 是最後載入的樣式`);
    assert.doesNotMatch(html, /fonts\.(googleapis|gstatic)\.com/, f);
  }
});

test('PAGE-02／CONSENT-10 頁尾「Cookie 設定」：每頁一個，沒有 JavaScript 時連到政策的 Cookie 段落', () => {
  for (const f of PAGES) {
    const footer = (read(f).match(/<footer[\s\S]*?<\/footer>/) || [''])[0];
    const pre = f.startsWith('intro/') ? '\\.\\./' : '';
    assert.equal((footer.match(new RegExp(`<a href="${pre}privacy\\.html#pp-cookie-title" data-consent-open>Cookie 設定</a>`, 'g')) || []).length, 1, f);
  }
});

test('PAGE-03 三張表單告知：一致、含政策連結與同意說明；表單同意欄位與 Cookie 同意分開且不預先勾選', () => {
  const block = (f) => (read(f).match(/<ul data-privacy-notice="c19">[\s\S]*?<\/ul>/) || [''])[0].replace(/\s+/g, ' ');
  const a = block('contact.html');
  assert.ok(a.includes('<a href="/privacy.html">隱私權政策</a>'));
  assert.ok(a.includes('預設啟用，您可隨時透過頁尾「Cookie 設定」關閉'));   // Owner 2026-12-29：GA4 告知型，可關閉
  assert.ok(a.includes('十二個月'));
  for (const f of FORMS) {
    assert.equal(block(f), a, f);
    const html = read(f);
    for (const c of html.match(/<input[^>]*name="consent"[^>]*>/g) || []) {
      assert.doesNotMatch(c, /\bchecked\b/, f);
      assert.match(c, /\brequired\b/, f);
    }
    assert.doesNotMatch(html.replace(/<script[\s\S]*?<\/script>/g, ''), /data-consent-analytics/, `${f}：表單不得與 Cookie 同意共用勾選`);
  }
});

test('PAGE-04 consent.js 介面（Owner 2026-12-29 告知型）：橫幅只告知（知道了＋Cookie 設定＋隱私權政策）、不遮蔽整頁、文字符合指令；勾選反映實際設定；首頁遊戲邀請在告知待處理時不彈出', () => {
  assert.match(CONSENT_SRC, /var NOTICE_MODE = true;/);
  assert.match(CONSENT_SRC, /我們使用必要的網站儲存技術維持網站功能，並使用 Google Analytics 統計網站流量（不含表單內容；Microsoft Clarity 目前未啟用）。如不希望被統計，可在「Cookie 設定」關閉網站分析。/);
  assert.match(CONSENT_SRC, /class="consent__btn" type="button" data-consent-ack>知道了/);
  // 事前同意型的接受／拒絕按鈕保留在程式（NOTICE_MODE 不是 true 時使用），同一樣式
  assert.match(CONSENT_SRC, /class="consent__btn" type="button" data-consent-accept>接受分析服務/);
  assert.match(CONSENT_SRC, /class="consent__btn" type="button" data-consent-reject>拒絕非必要服務/);
  assert.match(CONSENT_SRC, /href="' \+ privacyHref\(\) \+ '">隱私權政策</, '保留隱私權政策連結');
  assert.doesNotMatch(CONSENT_SRC, /data-consent-analytics checked|id="consent-analytics" checked/, '分析勾選不寫死在標記中');
  assert.match(CONSENT_SRC, /\.checked = analyticsAllowed\(\)/, '勾選狀態只反映目前實際設定（告知型預設啟用）');
  const css = read('assets/css/consent.css');
  assert.doesNotMatch(css, /inset:\s*0|100vh|backdrop/, '不遮蔽整頁');
  assert.match(css, /min-height: 44px/);
  assert.match(read('assets/js/site.js'), /cs\.promptPending\(\)/);
});

/* ---------------- 字型、視覺密度 ---------------- */

test('FONT-01 字型自行託管：OFL 授權、只含 400／500 woff2、檔案齊全、總量 < 7 MB、無外部網址', () => {
  const css = read('assets/css/fonts.css');
  assert.doesNotMatch(css, /https?:\/\//);
  const urls = [...css.matchAll(/url\(\.\.\/fonts\/([^)]+)\)/g)].map((m) => m[1]);
  assert.ok(urls.length > 100);
  let bytes = 0;
  for (const u of urls) {
    assert.match(u, /-(400|500)-normal\.woff2$/);
    const p = path.join(ROOT, 'assets', 'fonts', u);
    assert.ok(fs.existsSync(p), u);
    bytes += fs.statSync(p).size;
  }
  assert.ok(bytes < 7 * 1024 * 1024, `字型總量 ${bytes}`);
  /* C23 ADDENDUM-04（OD-A3-04）：字型移入版本目錄 v1（規格變更：路徑，授權檔內容不變） */
  for (const d of ['noto-serif-tc', 'inter']) assert.match(read(`assets/fonts/v1/${d}/OFL.txt`), /SIL Open Font License/);
  const weights = new Set([...css.matchAll(/font-weight: (\d+);/g)].map((m) => m[1]));
  same([...weights].sort(), ['400', '500']);
});

test('CSS-01 視覺密度：不用 zoom／scale；頁首 68／60px；按鈕與浮動入口觸控 ≥ 44px；/intro/ 兩個版面缺陷已修', () => {
  const css = read('assets/css/density.css');
  const code = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(code, /\bzoom\s*:|transform\s*:\s*scale\(/);
  assert.match(code, /:root \{ --header-h: 60px; \}/);
  assert.match(code, /@media \(min-width: 900px\) \{ :root \{ --header-h: 68px; \} \}/);
  assert.match(code, /html body \.btn \{ min-height: 44px;/);
  assert.match(code, /html body \.float-launcher \{ min-height: 44px;/);
  assert.match(code, /html body \.v2-sec__body\.v2-steps \{ margin-top:/);
  // ADDENDUM-03 REV-02 規格變更：行高與文字色彩改由 typography.css（排版標準）統一管理，density.css 只保留版面修正
  assert.match(code, /html body \.v2-steps span \{ display: block; \}/);
  assert.match(read('assets/css/typography.css'), /--c-text-mute: #646B70;/);
});

/* ---------------- 隱私權政策 ---------------- */

test('POLICY-01 政策反映實作：GA4 告知與關閉（Owner 2026-12-29）、撤回方式、同意紀錄 180 天、字型自行託管、未登記活動代碼記為其他', () => {
  const html = read('privacy.html');
  const text = html.replace(/<[^>]+>/g, '');
  assert.doesNotMatch(text, /在您選擇「接受分析服務」之前，本網站不載入任何網站分析服務/, 'GA4 已改為告知型，不得再宣稱事前同意');
  for (const t of ['告知與關閉', '您進入網站時即會載入', 'Cookie 設定', '撤回前已傳送給分析服務的資料，本網站無法刪除', 'clinicos_consent_v1', '180 天',
    '廣告相關同意一律設為拒絕', '由本網站主機直接提供，不另連線第三方字型服務', '未登記的值一律以「其他」記錄']) assert.ok(text.includes(t), t);
  assert.doesNotMatch(html, /<dt class="details__term">Google Fonts<\/dt>/);
  // ADDENDUM-03 REV-02 規格變更：Cookie 清冊改為摘要表＋完整技術清冊（表格），服務提供者仍為 6 列 details__row
  assert.equal((html.match(/class="details__row"/g) || []).length, 6);
  assert.equal((html.match(/<span class="pp-id">/g) || []).length, 8);
});

/* ---------------- 發布 Gate ---------------- */

const gateMod = () => import(pathToFileURL(path.join(ROOT, 'scripts', 'release-gate.mjs')).href);

test('GATE23-01 G13 目前通過；R8／R9 在 release 模式擋下（缺人工證據）', async () => {
  const { runGate } = await gateMod();
  const preview = runGate(ROOT, { mode: 'preview' });
  const g13 = preview.results.find((r) => r.id === 'G13');
  same(g13.errors, []);
  const release = runGate(ROOT, { mode: 'release' });
  for (const id of ['R8', 'R9']) assert.equal(release.results.find((r) => r.id === id).fail, true, id);
  const r8 = release.results.find((r) => r.id === 'R8').errors.join('\n');
  for (const id of ['R8-INFRA-LOGS', 'R8-LEGAL', 'R8-OWNER']) assert.match(r8, new RegExp(id));
  assert.match(r8, /R8-PROVIDER-GA4/);   // Owner 2026-12-19：GA4 啟用 → GA4 服務商證據恢復為必要   // C24 ADDENDUM-01：Clarity 首發停用 → R8-PROVIDER-CLARITY 不列入
});

test('GATE23-02 R9 視覺驗收綁定 density.css 指紋；所有證據齊備（暫存 fixture）時 R8／R9 放行', async () => {
  const { runGate, fingerprints } = await gateMod();
  const prints = fingerprints(ROOT);
  assert.match(prints.visual, /^[0-9A-F]{16}$/);
  const items = JSON.parse(read('scripts/release-evidence.json')).items
    .map((i) => ({ ...i, status: 'PASS', approvedBy: 'Owner', date: '2026-12-31', ref: `FIXTURE-${i.id}`, appliesTo: i.bind ? prints[i.bind] : 'fixture' }));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c23-evidence-'));
  try {
    const file = path.join(dir, 'e.json');
    fs.writeFileSync(file, JSON.stringify({ items }));
    const out = runGate(ROOT, { mode: 'release', evidence: file });
    for (const id of ['R8', 'R9']) assert.equal(out.results.find((r) => r.id === id).fail, false, id);
    const stale = items.map((i) => (i.id === 'R9-UAT-C23' ? { ...i, appliesTo: '0000000000000000' } : i));
    fs.writeFileSync(file, JSON.stringify({ items: stale }));
    assert.equal(runGate(ROOT, { mode: 'release', evidence: file }).results.find((r) => r.id === 'R9').fail, true, '視覺檔改動後需重新驗收');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
