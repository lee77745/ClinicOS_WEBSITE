/* =====================================================================
   ClinicOS 官網 — CONTINUATION-23 ADDENDUM-05（OD-A4-01 方案 A，PRIVACY-WEBSITE-URL-SANITIZATION-001）
   - url-guard.js 網址清理：參數白名單、合法定位、清理失敗、History API 不可用
   - Cookie 狀態 × 來源追溯 × GA4／Clarity 初始化順序（清理先於分析）
   - Clarity referrer 安全條件、後續網址變化（hashchange／popstate）
   - 頁面載入順序、站內錨點登記、Referrer-Policy、伺服器日誌不含網址參數、release-gate 指紋
   JavaScript 在 vm 內以替身 window 執行；全部使用合成資料；不連網、不送任何分析資料；LINE／Email 全部 mock。
   ===================================================================== */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

process.env.LINE_CHANNEL_ACCESS_TOKEN = 'test-access-token';
process.env.LINE_CHANNEL_SECRET = 'test-secret';
process.env.LINE_CONTACT_TARGET_ID = 'Utest-target';
process.env.CONTACT_EMAIL_TO = '';
delete process.env.SMTP_HOST;

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const { URL_GUARD_SRC, attachHistory, clarityEnabledForTest } = require('./url-guard-harness.js');
const CONSENT_SRC = read('assets/js/consent.js');
/* C24 A2 Owner D-7：出貨值 GA4_LAUNCH = false（首發停用）；本檔驗證「啟用時」的既有保護（ON 分支），測試環境中把開關換成 true，斷言不變。OFF 分支見 continuation24a2.test.js。 */
const GA4_SRC = read('assets/js/ga4.js').replace('var GA4_LAUNCH = false;', 'var GA4_LAUNCH = true;');
const CLARITY_SRC = clarityEnabledForTest(read('assets/js/clarity.js'));   // C24 ADDENDUM-01：首發停用；這裡以測試替身打開開關，驗證未來啟用時的行為（預設停用另由 continuation24a1 驗證）
/* Owner 2026-12-19：出貨版維持 D-11（analyticsLaunched 固定 false，來源紀錄停用）；本檔驗證「啟用時」的既有保護，測試環境切回啟用分支 */
const SITE_SRC = read('assets/js/site.js').replace(/return false;(\r?\n\s*\}\r?\n\s*function granted\(\))/, "return !!((window.ClinicOSAnalytics && window.ClinicOSAnalytics.launch === true) || window.ClinicOSClarityLaunch === true);$1");
if (!/ClinicOSAnalytics\.launch === true\) \|\| window\.ClinicOSClarityLaunch/.test(SITE_SRC)) throw new Error('attribution ON-branch patch did not apply');
const ATTR_SRC = SITE_SRC.slice(SITE_SRC.indexOf('var V2_ATTR_FIRST'), SITE_SRC.indexOf("var lastSig = ''")) + '\nwindow.__attr = attribution;';
const PAGES = ['index.html', 'day.html', 'day-to-day.html', 'trust.html', 'management.html', 'future.html', 'together.html', 'contact.html',
  'system.html', 'intro/index.html', 'clinic-checkup.html', 'security.html', 'privacy.html'];
const DAY = 24 * 60 * 60 * 1000;
const same = (a, b, msg) => assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), msg);

/* 合成資料（不是任何真實的人或診所） */
const FAKE = { email: 'a5.synthetic@example.invalid', phone: '0900000000', name: '測試乙', uuid: '123e4567-e89b-42d3-a456-426614174000' };

/* ---------------- 替身環境 ---------------- */
function storage(initial) {
  const map = new Map(Object.entries(initial || {}));
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}
/** 頁面順序：consent.js → url-guard.js → ga4.js → clarity.js →（defer）site.js 來源追溯段落。log 記錄 replaceState 與外部腳本插入的先後。 */
function page({ href = 'https://clinicos.com.tw/', consent, ts = Date.now(), policy = '2026-12-v2ga4', local, session, referrer = '', history = {}, scripts = ['consent', 'guard', 'ga4', 'clarity', 'attr'] } = {}) {
  const u = new URL(href);
  const log = [];
  const listeners = {};
  const ls = local || storage();
  if (consent) ls.setItem('clinicos_consent_v1', JSON.stringify({ v: 1, policy, analytics: consent, ts }));
  const reloads = [];
  const win = {
    location: { hostname: u.hostname, href: u.href, pathname: u.pathname, search: u.search, hash: u.hash, reload: () => reloads.push(1) },
    localStorage: ls,
    sessionStorage: session || storage(),
    addEventListener: (t, fn) => { (listeners[t] = listeners[t] || []).push(fn); },
  };
  let replaceCalls = [];
  if (history !== null) {
    replaceCalls = attachHistory(win, history);
    const orig = win.history.replaceState;
    win.history.replaceState = function (s, t, url) { log.push('replaceState:' + url); return orig.call(this, s, t, url); };
  }
  const insert = (el) => log.push('script:' + el.src);
  const doc = {
    readyState: 'loading', addEventListener() {}, cookie: '', referrer,
    head: { appendChild: insert }, documentElement: { appendChild: insert }, createElement: (t) => ({ tag: t }), querySelector: () => null,
    getElementsByTagName: () => [{ parentNode: { insertBefore: insert } }],
  };
  const ctx = vm.createContext({ window: win, document: doc, URL, URLSearchParams, Date, Object, Array, String, JSON, Math });
  const SRC = { consent: CONSENT_SRC, guard: URL_GUARD_SRC, ga4: GA4_SRC, clarity: CLARITY_SRC, attr: ATTR_SRC };
  for (const s of scripts) vm.runInContext(SRC[s], ctx);
  const fire = (t) => (listeners[t] || []).forEach((fn) => fn({}));
  return {
    win, log, reloads, replaceCalls, fire,
    loaded: () => log.filter((l) => l.startsWith('script:')),
    dataLayer: () => (win.dataLayer || []).map((a) => Array.prototype.slice.call(a)),
    first: () => ls.getItem('clinicos_attr_first_v1'),
    last: () => win.sessionStorage.getItem('clinicos_attr_last_v1'),
    guard: win.ClinicOSUrlGuard,
  };
}
const GTAG = 'script:https://www.googletagmanager.com/gtag/js?id=G-EVWRZJ0137';
const CLARITY = 'script:https://www.clarity.ms/tag/yohi4nm3vo';
const guardOnly = () => page({ scripts: ['guard'] }).guard;

/* ---------------- 15.1 網址清理 ---------------- */

test('A5-URL-01 參數白名單：utm_*、廣告識別碼、含個資與未知參數一律移除；路徑與網域不變', () => {
  const g = guardOnly();
  const base = 'https://clinicos.com.tw/intro/';
  const cases = [
    '', '?utm_source=google&utm_medium=cpc&utm_campaign=spring', '?utm_source=fb_raw&utm_medium=x', '?utm_term=kw&utm_content=ad1',
    `?email=${encodeURIComponent(FAKE.email)}`, `?phone=${FAKE.phone}&tel=%2B886900000000`, `?name=${encodeURIComponent(FAKE.name)}`,
    '?utm_source=line&utm_source=x', '?utm_source=&from=', '?q=' + 'x'.repeat(5000), '?utm_source=%40%40&x=%2540%252540', '?a=%E0%A4%A&b=%',
    '?UTM_SOURCE=google&Utm_Medium=cpc', '?ref=partner&lead=' + FAKE.uuid, '?gclid=abc&fbclid=def&msclkid=ghi&wbraid=1&gbraid=2&dclid=3&ttclid=4&yclid=5&twclid=6&li_fat_id=7&mc_eid=8&_hsenc=9',
    '?from=game', '?from=clinic', '?from=home-entry', '?from=floating-entry',
  ];
  for (const q of cases) assert.equal(g.cleanHref(base + q), base, q.slice(0, 60));
  assert.equal(g.cleanHref('https://www.clinicos.com.tw/system.html?x=1'), 'https://www.clinicos.com.tw/system.html');
  assert.equal(g.cleanHref('http://127.0.0.1:4372/day.html?utm_source=google'), 'http://127.0.0.1:4372/day.html');
});

test('A5-URL-02 必要功能參數：只有首頁的 from=game／from=clinic 保留；大小寫、其他頁面、其他值、重複值都不保留', () => {
  const g = guardOnly();
  assert.equal(g.cleanHref('https://clinicos.com.tw/?from=game'), 'https://clinicos.com.tw/?from=game');
  assert.equal(g.cleanHref('https://clinicos.com.tw/index.html?from=clinic&utm_source=google'), 'https://clinicos.com.tw/index.html?from=clinic');
  assert.equal(g.cleanHref('https://clinicos.com.tw/?from=game&from=clinic'), 'https://clinicos.com.tw/?from=game', '重複只留第一個合法值');
  for (const q of ['?from=Game', '?FROM=game', '?from=game2', '?from=game%20', `?from=${encodeURIComponent(FAKE.email)}`, '?from=%67ame%00']) {
    assert.equal(g.cleanHref('https://clinicos.com.tw/' + q), 'https://clinicos.com.tw/', q);
  }
  assert.equal(g.cleanHref('https://clinicos.com.tw/contact.html?from=game'), 'https://clinicos.com.tw/contact.html', '其他頁面不需要');
});

test('A5-URL-03 頁內定位：合法錨點保留（#desktop／#mobile／#tablet 等）；未知、大小寫不同或可能含個資的 #hash 移除', () => {
  const g = guardOnly();
  for (const h of ['desktop', 'mobile', 'tablet', 'main', 'start-form', 'lead-form', 'ck-lead', 'pp-cookie-title', 'interfaces', 'paperless']) {
    assert.equal(g.cleanHref('https://clinicos.com.tw/system.html#' + h), 'https://clinicos.com.tw/system.html#' + h, h);
  }
  for (const h of ['Desktop', 'unknown', encodeURIComponent(FAKE.email), FAKE.email, 'tab=' + FAKE.uuid, 'access_token=abc', FAKE.phone, '', '%E0%A4%A']) {
    assert.equal(g.cleanHref('https://clinicos.com.tw/system.html#' + h), 'https://clinicos.com.tw/system.html', h);
  }
  assert.equal(g.cleanHref('https://clinicos.com.tw/system.html?utm_source=google#tablet'), 'https://clinicos.com.tw/system.html#tablet');
});

test('A5-URL-04 清理方式：replaceState 一次、保留 history.state、不重新載入、不新增歷史紀錄；本來就安全時不呼叫', () => {
  const state = { keep: 'synthetic-state' };
  const p = page({ href: 'https://clinicos.com.tw/system.html?utm_source=google&gclid=x#tablet', history: { state }, scripts: ['consent', 'guard'] });
  assert.equal(p.replaceCalls.length, 1);
  assert.equal(p.replaceCalls[0].url, '/system.html#tablet', '只改查詢參數，路徑與合法定位不變');
  assert.equal(p.replaceCalls[0].state, state, '保留既有 history.state');
  assert.equal(p.win.history.length, 1, '沒有新增歷史紀錄');
  assert.equal(p.reloads.length, 0, '沒有重新載入');
  assert.equal(p.win.location.href, 'https://clinicos.com.tw/system.html#tablet');
  assert.equal(p.guard.safe(), true);
  const clean = page({ href: 'https://clinicos.com.tw/system.html#desktop', scripts: ['consent', 'guard'] });
  assert.equal(clean.replaceCalls.length, 0);
});

test('A5-URL-05 清理失敗（History API 不可用／拋出例外／呼叫後網址未變）：GA4、Clarity 都不載入；網站照常（來源分類仍只留受控值）', () => {
  for (const [name, history, why] of [['無 History API', null, 'history'], ['replaceState 拋出', { throws: true }, 'history'], ['網址未改變', { noop: true }, 'verify']]) {
    const p = page({ href: `https://clinicos.com.tw/intro/?utm_source=Facebook&email=${encodeURIComponent(FAKE.email)}`, consent: 'granted', history });
    assert.equal(p.guard.safe(), false, name);
    assert.equal(p.guard.failure(), why, name);
    same(p.loaded(), [], `${name}：不得載入任何分析服務`);
    assert.equal(p.win.dataLayer, undefined, name);
    assert.equal(p.win.clarity, undefined, name);
    assert.equal(JSON.parse(p.first()).utm_source, 'facebook', `${name}：內部來源紀錄只含受控值`);
    assert.ok(!p.first().includes('a5.synthetic'), name);
  }
});

/* ---------------- 15.2 Cookie 狀態 × 來源追溯 ---------------- */

const AD = `https://clinicos.com.tw/intro/?utm_source=Facebook&utm_medium=cpc&utm_campaign=${encodeURIComponent(FAKE.name)}&utm_term=${FAKE.phone}&gclid=abc&email=${encodeURIComponent(FAKE.email)}`;

test('A5-CONS-01 DENIED（已關閉網站分析）：網址清理、不分類、不保存、不載入分析服務', () => {
  const p = page({ href: AD, consent: 'denied' });
  assert.equal(p.win.location.href, 'https://clinicos.com.tw/intro/');
  assert.equal(p.guard.landingTags(), null);
  assert.equal(p.first(), null);
  assert.equal(p.last(), null);
  same(p.loaded(), []);
  assert.equal(p.win.__attr.describe(), '');
});

test('A5-CONS-01b Owner 2026-12-29 告知型：UNKNOWN／同意到期／政策版本變更 → 網址清理、分類受控來源、只載入 GA4（page_location 帶受控來源）；不建立廣告來源紀錄、Clarity 不載入', () => {
  const variants = [['unknown', {}], ['expired', { consent: 'granted', ts: Date.now() - 181 * DAY }], ['policy', { consent: 'granted', policy: '2025-old' }]];
  for (const [name, o] of variants) {
    const p = page(Object.assign({ href: AD }, o));
    assert.equal(p.win.location.href, 'https://clinicos.com.tw/intro/', name);
    same(p.guard.landingTags(), { utm_source: 'facebook', utm_medium: 'cpc', utm_campaign: 'other' }, name);
    same(p.loaded(), [GTAG], name);
    const set = p.dataLayer().find((c) => c[0] === 'set')[1];
    assert.equal(set.page_location, 'https://clinicos.com.tw/intro/?utm_source=facebook&utm_medium=cpc&utm_campaign=other', name);
    assert.equal(p.first(), null, `${name}：廣告來源紀錄（D-11）仍只限到站時已同意`);
    assert.equal(p.last(), null, name);
  }
});

test('A5-CONS-01c Owner 2026-12-29：FB 廣告網址 utm_source=facebook&utm_medium=cpc&utm_campaign=clinicos → GA4 page_location 完整保留三個受控值（不被網址清理洗掉）', () => {
  const p = page({ href: 'https://clinicos.com.tw/?utm_source=facebook&utm_medium=cpc&utm_campaign=clinicos&fbclid=XYZ' });
  assert.equal(p.win.location.href, 'https://clinicos.com.tw/', '瀏覽器網址仍清理（fbclid 等移除）');
  const cfg = p.dataLayer().find((c) => c[0] === 'config');
  assert.equal(cfg[2].page_location, 'https://clinicos.com.tw/?utm_source=facebook&utm_medium=cpc&utm_campaign=clinicos');
  assert.doesNotMatch(JSON.stringify(p.dataLayer()), /fbclid|XYZ/);
});

test('A5-CONS-02 首次到站（unknown）後接受：GA4 已在到站時載入且帶受控來源、事件照常送出；接受後才載入 Clarity；不補記廣告來源紀錄', () => {
  const p = page({ href: AD });
  p.win.ClinicOSAnalytics.event('click_demo', { cta: 'home_hero' });
  same(p.dataLayer().filter((c) => c[0] === 'event'), [['event', 'click_demo', { cta: 'home_hero' }]]);
  p.win.ClinicOSConsent.grant();
  same(p.loaded(), [GTAG, CLARITY]);
  const set = p.dataLayer().find((c) => c[0] === 'set')[1];
  assert.equal(set.page_location, 'https://clinicos.com.tw/intro/?utm_source=facebook&utm_medium=cpc&utm_campaign=other');
  assert.equal(p.dataLayer().filter((c) => c[0] === 'config').length, 1, '不重複初始化');
  assert.equal(p.first(), null);
  assert.equal(p.last(), null);
});

test('A5-CONS-03 首次到站（unknown）後關閉：GA4 已載入 → 停止並重新載入；不保存來源；網站功能不受影響', () => {
  const p = page({ href: AD });
  same(p.loaded(), [GTAG]);
  p.win.ClinicOSConsent.deny();
  assert.equal(p.first(), null);
  assert.equal(p.reloads.length, 1, '告知型：關閉時 GA4 已在執行，重新載入使其停止');
  assert.equal(p.guard.landingTags(), null, '關閉後丟棄本頁分類');
});

test('A5-CONS-04 GRANTED 到站：先分類（受控值）→ 清理網址 → 確認 → 才載入 GA4／Clarity；分析服務只看到受控值', () => {
  const p = page({ href: AD, consent: 'granted' });
  const order = p.log.map((l) => l.split(':')[0] + (l.includes('clarity') ? ':clarity' : l.includes('googletag') ? ':gtag' : ''));
  same(order, ['replaceState', 'script:gtag', 'script:clarity'], '清理先於所有分析服務');
  same(p.guard.landingTags(), { utm_source: 'facebook', utm_medium: 'cpc', utm_campaign: 'other' });
  const set = p.dataLayer().find((c) => c[0] === 'set')[1];
  assert.equal(set.page_location, 'https://clinicos.com.tw/intro/?utm_source=facebook&utm_medium=cpc&utm_campaign=other');
  const dump = JSON.stringify(p.dataLayer()) + JSON.stringify((p.win.clarity && p.win.clarity.q || []).map((a) => Array.prototype.slice.call(a))) + p.first() + p.last() + p.win.location.href;
  for (const bad of [FAKE.phone, FAKE.email, 'a5.synthetic', encodeURIComponent(FAKE.name), FAKE.name, 'gclid', 'abc', 'Facebook', 'utm_term']) assert.ok(!dump.includes(bad), bad);
});

test('A5-CONS-05 已同意訪客再次到站（無參數）：不建立新來源、不覆寫既有第一次來源；網址不變', () => {
  const created = Date.now() - 10 * DAY;
  const local = storage({ clinicos_attr_first_v1: JSON.stringify({ v: 2, utm_source: 'google', landing: '/intro/', created, expires: created + 90 * DAY }) });
  const p = page({ href: 'https://clinicos.com.tw/contact.html', consent: 'granted', local });
  assert.equal(p.replaceCalls.length, 0);
  assert.equal(JSON.parse(p.first()).created, created);
  assert.equal(p.last(), null);
  same(p.loaded(), [GTAG, CLARITY]);
});

test('A5-CONS-06 撤回：清除來源紀錄、不再提供分類、重新載入；重新接受不復原、不恢復原始網址', () => {
  const p = page({ href: AD, consent: 'granted' });
  assert.ok(p.first());
  p.win.ClinicOSConsent.deny();
  assert.equal(p.first(), null);
  assert.equal(p.last(), null);
  assert.equal(p.guard.landingTags(), null, '撤回後不再提供本次分類');
  assert.equal(p.reloads.length, 1);
  p.win.ClinicOSConsent.grant();
  assert.equal(p.first(), null, '不復原');
  assert.equal(p.win.location.href, 'https://clinicos.com.tw/intro/', '不恢復原始網址');
});

test('A5-CONS-07 來源紀錄到期與舊版資料：仍清除（沿用 A4 規則，ADDENDUM-05 不改變）', () => {
  for (const raw of [JSON.stringify({ utm_source: 'fb', landing: '/intro/' }), JSON.stringify({ v: 2, utm_source: 'google', created: Date.now() - 91 * DAY, expires: Date.now() - DAY })]) {
    const p = page({ href: 'https://clinicos.com.tw/contact.html', consent: 'granted', local: storage({ clinicos_attr_first_v1: raw }) });
    assert.equal(p.first(), null, raw);
  }
});

/* ---------------- 15.3 分析初始化 ---------------- */

test('A5-INIT-01 非正式網域：網址照樣清理，但 GA4／Clarity 不載入', () => {
  for (const href of ['http://127.0.0.1:4372/intro/?utm_source=google', 'http://localhost:4372/?gclid=1', 'https://clinicos.com.tw.evil.example/?utm_source=x']) {
    const p = page({ href, consent: 'granted' });
    assert.ok(p.guard.safe(), href);
    same(p.loaded(), [], href);
  }
});

test('A5-INIT-02 沒有 url-guard.js：GA4／Clarity 一律不載入（fail-closed），GA4 不送任何來源值', () => {
  const p = page({ href: 'https://clinicos.com.tw/', consent: 'granted', scripts: ['consent', 'ga4', 'clarity'] });
  same(p.loaded(), []);
  assert.equal(p.win.ClinicOSAnalytics.controlledUtm('utm_source', 'google'), '');
  p.win.ClinicOSConsent.grant();
  same(p.loaded(), [], '之後再同意也不載入');
});

test('A5-INIT-03 重複引用與重複事件：url-guard／ga4／clarity 各只初始化一次；只有一次 config（不重複 page_view）', () => {
  const p = page({ href: AD, consent: 'granted', scripts: ['consent', 'guard', 'guard', 'ga4', 'ga4', 'clarity', 'clarity'] });
  assert.equal(p.replaceCalls.length, 1);
  same(p.loaded(), [GTAG, CLARITY]);
  assert.equal(p.dataLayer().filter((c) => c[0] === 'config').length, 1);
  p.fire('hashchange'); p.fire('popstate');
  assert.equal(p.replaceCalls.length, 1, '網址已安全時，後續事件不再改寫');
  p.win.ClinicOSConsent.grant();
  assert.equal(p.dataLayer().filter((c) => c[0] === 'config').length, 1);
});

test('A5-INIT-04 Clarity referrer：空白、本站已清理、外站只有網域 → 載入；外站含路徑／參數／#、本站未清理、無法解析 → 本頁不載入', () => {
  const ok = ['', 'https://clinicos.com.tw/day.html', 'https://www.clinicos.com.tw/?from=game', 'https://www.google.com/', 'https://l.facebook.com/'];
  const bad = ['https://search.example/q?email=' + encodeURIComponent(FAKE.email), 'https://partner.example/list/' + FAKE.phone, 'https://partner.example/#x',
    'https://clinicos.com.tw/intro/?utm_source=google', 'https://user:pw@partner.example/', 'not a url'];
  for (const referrer of ok) assert.ok(page({ consent: 'granted', referrer }).loaded().includes(CLARITY), `應載入：${referrer || '(空白)'}`);
  for (const referrer of bad) {
    const p = page({ consent: 'granted', referrer });
    assert.ok(!p.loaded().includes(CLARITY), `不得載入：${referrer}`);
    assert.ok(p.loaded().includes(GTAG), 'GA4 仍可載入（page_referrer 只送來源網域）');
    const set = p.dataLayer().find((c) => c[0] === 'set')[1];
    assert.ok(!/email|0900000000|utm_source|#x|user:pw/.test(set.page_referrer), set.page_referrer);
  }
});

test('A5-INIT-05 後續網址變化：hashchange／popstate 帶入未登記參數或含個資的 #hash 時再清理，合法定位保留', () => {
  const p = page({ href: 'https://clinicos.com.tw/system.html#desktop', consent: 'granted' });
  assert.equal(p.replaceCalls.length, 0);
  p.win.location.href = 'https://clinicos.com.tw/system.html#' + encodeURIComponent(FAKE.email);
  p.fire('hashchange');
  assert.equal(p.win.location.href, 'https://clinicos.com.tw/system.html');
  p.win.location.href = 'https://clinicos.com.tw/system.html?utm_source=x#mobile';
  p.fire('popstate');
  assert.equal(p.win.location.href, 'https://clinicos.com.tw/system.html#mobile');
  p.win.location.href = 'https://clinicos.com.tw/system.html#tablet';
  p.fire('hashchange');
  assert.equal(p.win.location.href, 'https://clinicos.com.tw/system.html#tablet');
  assert.ok(!/history\.(pushState|replaceState)\s*=/.test(URL_GUARD_SRC), '不覆寫瀏覽器 History API');
});

/* ---------------- 頁面與登記 ---------------- */

test('A5-PAGE-01 13 個原生頁面：consent.js → url-guard.js → ga4.js → clarity.js，皆同步載入一次', () => {
  for (const f of PAGES) {
    const head = read(f).slice(0, read(f).indexOf('</head>'));
    const at = (n) => head.search(new RegExp(`<script src="(?:\\.\\./)?assets/js/${n.replace('.', '\\.')}"></script>`));
    const [c, g, a, k] = ['consent.js', 'url-guard.js', 'ga4.js', 'clarity.js'].map(at);
    assert.ok(c >= 0 && c < g && g < a && a < k, `${f}：${[c, g, a, k]}`);
    assert.equal((read(f).match(/url-guard\.js/g) || []).length, 1, f);
  }
});

test('A5-REG-01 站內錨點與功能參數都已登記：13 頁的 #連結、site.js 產生的 #連結、遊戲／3D 返回參數', () => {
  const g = guardOnly();
  const keep = new Set(g.KEEP_HASH);
  for (const f of PAGES) {
    for (const m of read(f).matchAll(/href="(?:[a-z0-9\-/.]*\.html|\.\.\/[a-z0-9\-/.]*\.html|\/)?#([^"]+)"/g)) assert.ok(keep.has(m[1]), `${f}：#${m[1]} 未登記`);
  }
  for (const m of SITE_SRC.matchAll(/'#([a-z][a-z0-9-]*)'/g)) assert.ok(keep.has(m[1]), `site.js：#${m[1]} 未登記`);
  for (const t of ['desktop', 'mobile', 'tablet']) assert.ok(read('system.html').includes(`data-device="${t}"`), t);
  for (const ret of ['/?from=game', '/?from=clinic']) assert.equal(g.cleanHref('https://clinicos.com.tw' + ret), 'https://clinicos.com.tw' + ret, ret);
});

/* ---------------- 伺服器：Referrer-Policy、日誌 ---------------- */

const app = require('../server');
const realFetch = globalThis.fetch.bind(globalThis);
let server;
let baseUrl;
test.before(async () => {
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : String(input && input.url);
    if (url.startsWith('https://api.line.me/')) return { ok: true, status: 200 };
    return realFetch(input, init);
  };
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { globalThis.fetch = realFetch; if (server) server.close(); });

test('A5-SRV-01 Referrer-Policy: strict-origin-when-cross-origin（頁面、靜態檔、API、轉址、404）；快取設定不變', async () => {
  for (const p of ['/', '/intro/', '/assets/js/url-guard.js', '/api/nope', '/faq', '/nope.html', '/assets/fonts/v1/inter/OFL.txt']) {
    const r = await realFetch(baseUrl + p, { redirect: 'manual' });
    assert.equal(r.headers.get('referrer-policy'), 'strict-origin-when-cross-origin', p);
  }
  const js = await realFetch(baseUrl + '/assets/js/url-guard.js');
  assert.match(js.headers.get('cache-control') || '', /max-age=0/);
});

test('A5-SRV-02 伺服器日誌不記錄網址參數：帶個資參數的請求與表單送出，console 輸出不含原始值', async () => {
  const lines = [];
  const orig = { log: console.log, warn: console.warn, error: console.error };
  for (const k of Object.keys(orig)) console[k] = (...a) => lines.push(a.join(' '));
  try {
    await realFetch(`${baseUrl}/intro/?utm_source=x&email=${encodeURIComponent(FAKE.email)}&phone=${FAKE.phone}`);
    await realFetch(`${baseUrl}/faq?email=${encodeURIComponent(FAKE.email)}`, { redirect: 'manual' });
    await realFetch(`${baseUrl}/api/contact?email=${encodeURIComponent(FAKE.email)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad json' });
  } finally { Object.assign(console, orig); }
  const dump = lines.join('\n');
  for (const bad of [FAKE.email, encodeURIComponent(FAKE.email), FAKE.phone, 'utm_source']) assert.ok(!dump.includes(bad), bad);
});

/* ---------------- 發布 Gate 與政策 ---------------- */

test('A5-GATE-01 consent 指紋涵蓋 url-guard.js（不另建 Gate）；改動網址清冊即使 R8 核准失效；G13 檢查載入順序', async () => {
  const gate = await import(require('node:url').pathToFileURL(path.join(ROOT, 'scripts', 'release-gate.mjs')).href);
  const p = gate.fingerprints(ROOT);
  const os = require('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'a5-fp-'));
  try {
    for (const rel of ['assets/js/consent.js', 'assets/js/url-guard.js', 'assets/js/ga4.js', 'assets/js/clarity.js', 'assets/js/site.js', 'lib/attribution-policy.js']) {
      fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
      fs.copyFileSync(path.join(ROOT, rel), path.join(tmp, rel));
    }
    assert.equal(gate.fingerprints(tmp).consent, p.consent);
    fs.writeFileSync(path.join(tmp, 'assets/js/url-guard.js'), URL_GUARD_SRC.replace("'desktop', 'mobile', 'tablet'", "'desktop', 'mobile', 'tablet', 'anything'"));
    assert.notEqual(gate.fingerprints(tmp).consent, p.consent);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  const src = read('scripts/release-gate.mjs');
  assert.match(src, /url-guard\.js 應同步載入 1 次/);
  assert.match(src, /未共用 url-guard\.js/);
  const ev = JSON.parse(read('scripts/release-evidence.json')).items;
  for (const id of ['R8-PROVIDER-GA4', 'R8-PROVIDER-CLARITY', 'R8-OWNER']) assert.equal(ev.find((i) => i.id === id).bind, 'consent', id);   // C24 ADDENDUM-01：R8-PROVIDER 拆為 GA4／Clarity
});

test('A5-PP-01 隱私權政策：說明網址整理、整理未完成不啟動、無法改變已送出的請求、Clarity referrer 條件；不過度宣稱', () => {
  const t = read('privacy.html').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
  for (const s of ['網址整理', '整理未完成時，該頁不啟動分析服務', '無法改變您進入網站時已送出的請求', '仍可能依其運作取得原始網址',
    '所請求的網址', '進入網站當下尚未同意者，之後再同意也不會補記該次來源', '該頁不啟動 Microsoft Clarity']) assert.ok(t.includes(s), s);
  assert.doesNotMatch(t, /完全不(?:取得|蒐集|記錄)\s*IP|不會被(?:任何)?服務(?:提供)?商取得|完全符合.{0,10}法規/);
  assert.doesNotMatch(read('sitemap.xml'), /privacy/);
});
