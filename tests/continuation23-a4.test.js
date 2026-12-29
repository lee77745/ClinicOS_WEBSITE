/* =====================================================================
   ClinicOS 官網 — CONTINUATION-23 ADDENDUM-04
   - OD-A3-07 廣告來源追溯：同意控制、90 天到期、舊資料清除、撤回清除、受控值；伺服器端再整理（前端繞過）
   - OD-A3-04 版本化字型長期快取（只限版本目錄 woff2）
   - OD-A3-06／08、§7 隱私權政策與三處表單告知
   - §4 頁尾章節介紹、預約展示三端卡片連結、章節結尾不重複導覽；OD-A3-03 金色文字變數
   JavaScript 在 vm 內以替身 window 執行；LINE／Email 全部 mock；不連網、不送任何分析資料。
   ===================================================================== */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

process.env.LINE_CHANNEL_ACCESS_TOKEN = 'test-access-token';
process.env.LINE_CHANNEL_SECRET = 'test-secret';
process.env.LINE_CONTACT_TARGET_ID = 'Utest-target';
process.env.CHECKUP_EMAIL_FROM = 'noreply@example.test';
process.env.CHECKUP_EMAIL_TO = 'owner-inbox@example.test';
process.env.CONTACT_EMAIL_TO = '';
delete process.env.SMTP_HOST;

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const app = require('../server');
const mailer = require('../lib/CheckupMailer.js');
const policy = require('../lib/attribution-policy.js');
const { CONSENT_VALUE } = app.__test;

const PAGES = ['index.html', 'day.html', 'day-to-day.html', 'trust.html', 'management.html', 'future.html', 'together.html', 'contact.html',
  'system.html', 'intro/index.html', 'clinic-checkup.html', 'security.html', 'privacy.html'];
const DAY = 24 * 60 * 60 * 1000;
const CONSENT_SRC = read('assets/js/consent.js');
/* C24 A2 Owner D-7：出貨值 GA4_LAUNCH = false（首發停用）；本檔驗證「啟用時」的既有保護（ON 分支），測試環境中把開關換成 true，斷言不變。OFF 分支見 continuation24a2.test.js。 */
const GA4_SRC = read('assets/js/ga4.js').replace('var GA4_LAUNCH = false;', 'var GA4_LAUNCH = true;');
const { URL_GUARD_SRC, attachHistory } = require('./url-guard-harness.js');
/* Owner 2026-12-19：出貨版維持 D-11（analyticsLaunched 固定 false，來源紀錄停用）；本檔驗證「啟用時」的既有保護，測試環境切回啟用分支 */
const SITE_SRC = read('assets/js/site.js').replace(/return false;(\r?\n\s*\}\r?\n\s*function granted\(\))/, "return !!((window.ClinicOSAnalytics && window.ClinicOSAnalytics.launch === true) || window.ClinicOSClarityLaunch === true);$1");
if (!/ClinicOSAnalytics\.launch === true\) \|\| window\.ClinicOSClarityLaunch/.test(SITE_SRC)) throw new Error('attribution ON-branch patch did not apply');
/* site.js 只取「來源追溯」這一段（常數、safeStore、attribution），不載入整支（避免 DOM 依賴） */
const ATTR_SRC = SITE_SRC.slice(SITE_SRC.indexOf("var V2_ATTR_FIRST"), SITE_SRC.indexOf("var lastSig = ''")) + '\nwindow.__attr = attribution;';

/* ---------------- 替身環境 ---------------- */
function storage(initial) {
  const map = new Map(Object.entries(initial || {}));
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}
function env({ href = 'https://clinicos.com.tw/intro/', consent, local, session } = {}) {
  const u = new URL(href);
  const reloads = [];
  const ls = local || storage();
  if (consent) ls.setItem('clinicos_consent_v1', JSON.stringify({ v: 1, policy: '2026-12-v2ga4', analytics: consent, ts: Date.now() }));
  const win = {
    location: { hostname: u.hostname, href: u.href, pathname: u.pathname, search: u.search, reload: () => reloads.push(1) },
    localStorage: ls,
    sessionStorage: session || storage(),
  };
  const doc = {
    readyState: 'loading', addEventListener() {}, cookie: '', referrer: '',
    head: { appendChild() {} }, documentElement: { appendChild() {} }, createElement: (t) => ({ tag: t }), querySelector: () => null,
    getElementsByTagName: () => [{ parentNode: { insertBefore() {} } }],
  };
  attachHistory(win);
  const ctx = vm.createContext({ window: win, document: doc, URL, URLSearchParams, Date, Object, Array, String, JSON, Math });
  const run = (src) => vm.runInContext(src, ctx);
  // C23 ADDENDUM-05（測試環境變更）：比照頁面順序 consent.js → url-guard.js → ga4.js，site.js（defer）最後
  run(CONSENT_SRC); run(URL_GUARD_SRC); run(GA4_SRC); run(ATTR_SRC);
  return { win, reloads, attr: win.__attr, first: () => ls.getItem('clinicos_attr_first_v1'), last: () => win.sessionStorage.getItem('clinicos_attr_last_v1') };
}
const AD = 'https://clinicos.com.tw/intro/?utm_source=Facebook&utm_medium=cpc&utm_campaign=spring_sale&utm_term=0912345678&utm_content=wang%40mail.com&gclid=abc&q=hi';
const v2rec = (o) => JSON.stringify(Object.assign({ v: 2, utm_source: 'google', utm_medium: 'cpc', landing: '/intro/', created: Date.now() - DAY, expires: Date.now() + 89 * DAY }, o));

/* ---------------- 同意控制 ---------------- */

test('A4-ATTR-01 UNKNOWN／DENIED：不建立 localStorage／sessionStorage 來源紀錄，表單來源為空；既有紀錄一併清除', () => {
  for (const consent of [undefined, 'denied']) {
    const local = storage({ clinicos_attr_first_v1: v2rec() });
    const session = storage({ clinicos_attr_last_v1: v2rec() });
    const e = env({ href: AD, consent, local, session });
    assert.equal(e.first(), null, `${consent || 'unknown'}：不得保留持久性來源紀錄`);
    assert.equal(e.last(), null, `${consent || 'unknown'}：不得保留工作階段來源紀錄`);
    assert.equal(e.attr.describe(), '', '未同意：表單不帶任何來源');
    assert.equal(e.attr.last(), null);
  }
});

test('A4-ATTR-02 GRANTED：只存受控的 source／medium／campaign（other）、到達頁、建立與 90 天到期；不存 utm_term／utm_content／gclid／原始值', () => {
  const e = env({ href: AD, consent: 'granted' });
  const rec = JSON.parse(e.first());
  assert.deepEqual(Object.keys(rec).sort(), ['created', 'expires', 'landing', 'utm_campaign', 'utm_medium', 'utm_source', 'v']);
  assert.equal(rec.utm_source, 'facebook');
  assert.equal(rec.utm_medium, 'cpc');
  assert.equal(rec.utm_campaign, 'other', '沒有核准的活動代碼清冊 → other');
  assert.equal(rec.landing, '/intro/');
  assert.equal(rec.expires - rec.created, 90 * DAY);
  const raw = e.first() + e.last() + e.attr.describe();
  for (const bad of ['0912345678', 'wang', 'mail.com', 'spring_sale', 'gclid', 'abc', 'utm_term', 'utm_content', 'q=hi', 'Facebook']) assert.ok(!raw.includes(bad), bad);
  assert.match(e.attr.describe(), /^utm_source=facebook; utm_medium=cpc; utm_campaign=other; landing=\/intro\/; at=\d{4}-\d{2}-\d{2} \| page=\/intro\/$/);
});

test('A4-ATTR-03 回訪不延長：已有有效的第一次來源時，新的帶參數進站不覆寫、不延長到期', () => {
  const created = Date.now() - 30 * DAY;
  const local = storage({ clinicos_attr_first_v1: v2rec({ created, expires: created + 90 * DAY }) });
  const e = env({ href: 'https://clinicos.com.tw/contact.html?utm_source=line&utm_medium=social', consent: 'granted', local });
  const rec = JSON.parse(e.first());
  assert.equal(rec.created, created);
  assert.equal(rec.expires, created + 90 * DAY);
  assert.equal(rec.utm_source, 'google');
  assert.equal(JSON.parse(e.last()).utm_source, 'line', '本次工作階段記錄最近一次來源');
});

test('A4-ATTR-04 舊資料與到期：無到期時間的舊版、含原始 UTM／未知欄位、超過 90 天、到期過長、格式毀損 → 清除且不讀取、不傳送', () => {
  const old = [
    JSON.stringify({ utm_source: 'fb', utm_term: 'x', landing: '/intro/', at: '2026-01-01' }),     // v1 舊版：無到期
    v2rec({ utm_source: 'FB_raw' }),                                                                 // 非受控值
    v2rec({ click_id: 'gclid' }),                                                                     // 未知欄位
    v2rec({ utm_term: 'kw' }),                                                                        // 不允許的參數
    v2rec({ created: Date.now() - 91 * DAY, expires: Date.now() - DAY }),                            // 已到期
    v2rec({ created: Date.now(), expires: Date.now() + 365 * DAY }),                                 // 到期超過 90 天
    v2rec({ landing: 'https://evil.example/x?a=1' }),                                                 // 非路徑
    '{not json',
  ];
  for (const raw of old) {
    const local = storage({ clinicos_attr_first_v1: raw });
    const e = env({ href: 'https://clinicos.com.tw/contact.html', consent: 'granted', local });
    assert.equal(e.attr.first(), null, raw);
    assert.equal(e.first(), null, `應清除：${raw}`);
    assert.equal(e.attr.describe(), '', raw);
  }
});

test('A4-ATTR-05 撤回：立即清除兩筆來源紀錄並重新載入；重新接受不復原', () => {
  const e = env({ href: AD, consent: 'granted' });
  assert.ok(e.first() && e.last());
  e.win.ClinicOSConsent.deny();
  assert.equal(e.first(), null);
  assert.equal(e.last(), null);
  assert.equal(e.reloads.length, 1);
  assert.equal(e.attr.describe(), '');
  const again = env({ href: 'https://clinicos.com.tw/contact.html', local: e.win.localStorage, session: e.win.sessionStorage });
  again.win.ClinicOSConsent.grant();
  assert.equal(again.first(), null, '重新同意後不得復原已清除的紀錄');
  assert.equal(again.attr.describe(), '');
});

/* C23 ADDENDUM-05 規格變更（OD-A4-01 §6.1）：原 A4 行為是「到站後才按接受，仍記錄本頁網址的受控來源」。
   現在到站時尚未同意 → url-guard.js 不分類、直接把原始參數從網址移除；之後按「接受」也不補記這一次來源。 */
test('A4-ATTR-06 同意當下（ADDENDUM-05 規格變更）：從 unknown 到站，網址參數已移除；之後按「接受」不補記這一次來源', () => {
  const e = env({ href: AD });
  assert.equal(e.first(), null);
  assert.equal(e.win.location.href, 'https://clinicos.com.tw/intro/', '尚未同意也要清理網址');
  e.win.ClinicOSConsent.grant();
  assert.equal(e.first(), null, '不得補記到站時（尚未同意）的來源');
  assert.equal(e.last(), null);
  assert.equal(e.attr.describe(), '');
});

test('A4-ATTR-07 同意紀錄到期（180 天）或政策版本變更 → 視為 unknown，來源紀錄一併清除', () => {
  for (const c of [{ v: 1, policy: '2026-12-v2ga4', analytics: 'granted', ts: Date.now() - 181 * DAY }, { v: 1, policy: 'old', analytics: 'granted', ts: Date.now() }]) {
    const local = storage({ clinicos_consent_v1: JSON.stringify(c), clinicos_attr_first_v1: v2rec() });
    const e = env({ href: AD, local });
    assert.equal(e.win.ClinicOSConsent.state(), 'unknown');
    assert.equal(e.first(), null);
  }
});

// C23 ADDENDUM-05：前端清冊由 ga4.js 移至 url-guard.js（比對對象隨之變更，比對標準不變；ga4.js 不得再有第二份清冊）
test('A4-ATTR-08 前端受控清冊與伺服器清冊完全相同（url-guard.js CONTROLLED ＝ lib/attribution-policy.js）', () => {
  assert.ok(!GA4_SRC.includes('var CONTROLLED = {'), 'ga4.js 不得另有一份清冊');
  const block = URL_GUARD_SRC.slice(URL_GUARD_SRC.indexOf('var CONTROLLED = {'), URL_GUARD_SRC.indexOf('};', URL_GUARD_SRC.indexOf('var CONTROLLED = {')) + 2);
  const ctl = vm.runInNewContext(block.replace('var CONTROLLED =', 'CONTROLLED =') + ';CONTROLLED', {});
  assert.deepEqual(JSON.parse(JSON.stringify(ctl)), JSON.parse(JSON.stringify(policy.CONTROLLED)));
  assert.deepEqual(policy.CONTROLLED.utm_campaign, ['clinicos'], 'Owner 2026-12-29：活動代碼清冊只有 FB 廣告 clinicos');
});

/* ---------------- 伺服器端整理（前端可被繞過） ---------------- */

test('A4-SRV-01 normalizeSource：惡意／重複／過長／含 Email 或電話／完整網址／未知欄位', () => {
  const n = policy.normalizeSource;
  assert.equal(n(''), '');
  assert.equal(n(undefined), '');
  assert.equal(n('page=/contact.html'), '', '只有頁面、沒有受控來源 → 空');
  assert.equal(n('utm_source=google; utm_medium=cpc; utm_campaign=x; landing=/intro/; at=2026-12-17 | page=/contact.html'),
    'utm_source=google; utm_medium=cpc; utm_campaign=other; landing=/intro/; at=2026-12-17 | page=/contact.html');
  assert.equal(n('utm_source=<script>alert(1)</script>; utm_medium=cpc'), 'utm_source=other; utm_medium=cpc');
  assert.equal(n('utm_source=wang@mail.com; utm_medium=0912345678'), 'utm_source=other; utm_medium=other');
  assert.equal(n('utm_source=google; utm_source=evil'), 'utm_source=google', '重複參數只採第一個');
  assert.equal(n('utm_source=' + 'g'.repeat(300)), 'utm_source=other');
  assert.equal(n('utm_term=keyword; utm_content=ad1; gclid=abc; click_id=gclid; ref=https://x.example/?a=1; utm_source=line'), 'utm_source=line');
  assert.equal(n('utm_source=google; landing=https://evil.example/?q=1 | page=/x?y=1'), 'utm_source=google');
  assert.equal(n('free text 王小明 0912345678'), '');
  assert.equal(n('utm_source=google | first: utm_source=line; utm_medium=social | page=/intro/'),
    'utm_source=google | first: utm_source=line; utm_medium=social | page=/intro/');
});

const realFetch = globalThis.fetch.bind(globalThis);
let lineCalls = [];
let sentMail = [];
globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : String(input && input.url);
  if (url.startsWith('https://api.line.me/')) { lineCalls.push(JSON.parse(init.body)); return { ok: true, status: 200 }; }
  return realFetch(input, init);
};
let server;
let baseUrl;
test.before(async () => {
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { globalThis.fetch = realFetch; mailer.__setTransport(null); if (server) server.close(); });
test.beforeEach(() => { lineCalls = []; sentMail = []; mailer.__setTransport({ sendMail: async (m) => { sentMail.push(m); return {}; } }); app.__test.resetLeadCache(); });
let ip = 0;
async function post(url, body) {
  ip += 1;
  const res = await realFetch(`${baseUrl}${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.88.${Math.floor(ip / 250)}.${(ip % 250) + 1}` }, body: JSON.stringify(body) });
  return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) };
}
const contact = (o) => Object.assign({ clinic: '合成測試診所', name: '測試聯絡人', phone: '02-12345678', email: '', note: '', specialty: '', scale: '', when: '', consent: CONSENT_VALUE, website: '' }, o || {});

test('A4-SRV-02 直接呼叫 /api/contact（繞過前端）：LINE 與 Email 只出現受控來源，不出現原始 UTM、utm_term／utm_content、完整網址', async () => {
  const raw = 'utm_source=Facebook; utm_medium=cpc; utm_campaign=wang_0912345678; utm_term=王小明; utm_content=x@y.z; landing=/intro/ | page=https://clinicos.com.tw/contact.html?utm_term=1';
  const r = await post('/api/contact', contact({ source: raw }));
  assert.equal(r.status, 200);
  const out = lineCalls[0].messages[0].text + '\n' + sentMail[0].text + '\n' + (sentMail[0].html || '');
  assert.match(out, /utm_source=facebook; utm_medium=cpc; utm_campaign=other; landing=\/intro\//);
  for (const bad of ['Facebook', 'wang', '0912345678', '王小明', 'x@y.z', 'utm_term', 'utm_content', 'https://clinicos.com.tw/contact.html?']) assert.ok(!out.includes(bad), bad);
});

test('A4-SRV-03 三處表單拒絕分析（不帶來源）時照常成功；營運健檢 API 不轉送任何來源欄位', async () => {
  for (const form of ['contact', 'intro']) {
    const r = await post('/api/contact', contact({ source: '', note: `合成 ${form} ${crypto.randomUUID()}` }));
    assert.equal(r.status, 200, form);
  }
  assert.equal(lineCalls.length, 2);
  const r = await post('/api/clinic-checkup/lead', {
    website: '', source: 'utm_term=kw; utm_source=x',
    lead: { clinicName: '合成測試診所', contactName: '測試聯絡人', phone: '0912000000', email: '', lineId: '', consent: CONSENT_VALUE, source: 'utm_content=y' },
    summary: { topPainPoints: [{ key: 'CUSTOMER_RETENTION', score: 80 }], primaryPriority: 'CUSTOMER_RETENTION', sales: { stage: 'COMPARING', implementationTimeline: 'WITHIN_3_MONTHS' }, systemicObservations: [], recommendedDemo: [], clinicProfile: {} },
  });
  assert.equal(r.status, 200);
  const out = lineCalls[2].messages[0].text + JSON.stringify(sentMail.map((m) => m.text));
  for (const bad of ['utm_term', 'utm_content', 'utm_source=x', 'kw']) assert.ok(!out.includes(bad), bad);
});

test('A4-SRV-04 去重不受來源影響：同內容、不同來源仍視為同一筆（指紋不含 source）', async () => {
  const a = await post('/api/contact', contact({ note: 'dedupe-a4', source: 'utm_source=google' }));
  const b = await post('/api/contact', contact({ note: 'dedupe-a4', source: 'utm_source=line' }));
  assert.equal(a.status, 200);
  assert.equal(b.body.duplicate, true);
  assert.equal(lineCalls.length, 1);
});

/* ---------------- 字型快取（OD-A3-04） ---------------- */

test('A4-FONT-01 只有版本目錄內的 woff2 使用一年 immutable 快取；HTML／CSS／JS／政策／舊字型與 API 維持原設定', async () => {
  const get = async (p) => realFetch(`${baseUrl}${p}`, { redirect: 'manual' });
  for (const p of ['/assets/fonts/v1/noto-serif-tc/noto-serif-tc-0-400-normal.woff2', '/assets/fonts/v1/inter/inter-latin-500-normal.woff2']) {
    const r = await get(p);
    assert.equal(r.status, 200, p);
    assert.equal(r.headers.get('cache-control'), 'public, max-age=31536000, immutable', p);
  }
  for (const p of ['/', '/privacy.html', '/assets/css/fonts.css', '/assets/js/consent.js', '/assets/fonts/iansui-subset.woff2', '/assets/fonts/v1/inter/OFL.txt']) {
    const r = await get(p);
    assert.equal(r.status, 200, p);
    assert.doesNotMatch(r.headers.get('cache-control') || '', /immutable|31536000/, p);
  }
  const api = await post('/api/contact', contact({ note: `cache ${crypto.randomUUID()}` }));
  assert.doesNotMatch(api.headers.get('cache-control') || '', /immutable|31536000/);
  for (const p of ['/server.js', '/server%2Ejs', '/%70ackage.json', '/lib/font-manifest.json', '/lib/attribution-policy.js', '/assets/fonts/v1/../../../server.js']) {
    assert.equal((await get(p)).status, 404, p);
  }
});

test('A4-FONT-02 版本化字型清冊：fonts.css 每個網址都在清冊內，檔案 SHA-256 與清冊一致；舊路徑不再引用', () => {
  const fm = JSON.parse(read('lib/font-manifest.json'));
  const css = read('assets/css/fonts.css');
  const urls = [...css.matchAll(/url\(\.\.\/(fonts\/[^)]+)\)/g)].map((m) => `assets/${m[1]}`);
  assert.equal(urls.length, 220);
  for (const u of urls) assert.ok(fm.files[u], u);
  for (const [rel, meta] of Object.entries(fm.files)) {
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex'), meta.sha256, rel);
  }
  assert.doesNotMatch(css, /url\(\.\.\/fonts\/(noto-serif-tc|inter)\//, '不得引用未版本化路徑');
  assert.match(read('assets/fonts/v1/noto-serif-tc/OFL.txt'), /SIL Open Font License/);
});

test('A4-GATE-01 Cookie／來源追溯制度指紋：R8 服務商證據與 Owner 核准綁定 consent 指紋；來源追溯程式一改，指紋即改變', async () => {
  const gate = await import(require('node:url').pathToFileURL(path.join(ROOT, 'scripts', 'release-gate.mjs')).href);
  const p = gate.fingerprints(ROOT);
  assert.match(p.consent || '', /^[0-9A-F]{16}$/);
  const ev = JSON.parse(read('scripts/release-evidence.json')).items;
  for (const id of ['R8-PROVIDER-GA4', 'R8-PROVIDER-CLARITY', 'R8-OWNER']) assert.equal(ev.find((i) => i.id === id).bind, 'consent', id);   // C24 ADDENDUM-01：R8-PROVIDER 拆分
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'a4-fp-'));
  try {
    // C23 ADDENDUM-05：consent 指紋另含 url-guard.js（測試複製清單隨之增加，斷言不變）
    for (const rel of ['assets/js/consent.js', 'assets/js/url-guard.js', 'assets/js/ga4.js', 'assets/js/clarity.js', 'assets/js/site.js', 'lib/attribution-policy.js']) {
      fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
      fs.copyFileSync(path.join(ROOT, rel), path.join(tmp, rel));
    }
    assert.equal(gate.fingerprints(tmp).consent, p.consent);
    fs.writeFileSync(path.join(tmp, 'assets/js/site.js'), read('assets/js/site.js').replace('var ATTR_MAX_AGE_MS = 90 *', 'var ATTR_MAX_AGE_MS = 365 *'));
    assert.notEqual(gate.fingerprints(tmp).consent, p.consent, '保存期限改變 → 舊核准失效');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

/* ---------------- 隱私權政策與告知（§7） ---------------- */

test('A4-PP-01 隱私權政策一致揭露：180 天、90 天、未同意不建立、撤回清除、第三方限制、已傳送資料、12 個月自聯繫結束、例外、兩種同意獨立', () => {
  const t = read('privacy.html').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
  for (const s of ['180 天', '最長 90 天', '未同意網站分析時，不建立也不傳送這項紀錄', '清除本網站可清除的分析 Cookie 及本網站的廣告來源紀錄',
    '本網站無法替您清除', '撤回同意不代表撤回前已依您的同意傳送給服務提供者的資料會一併刪除', '自諮詢或服務聯繫結束之日起保存十二個月',
    '不因首次蒐集已滿十二個月而刪除', '另行記錄保存原因及期限', '與 Cookie 的「網站分析」同意互相獨立', '撤回或刪除方式']) assert.ok(t.includes(s), s);
  assert.doesNotMatch(t, /可以刪除所有|刪除所有第三方/);
  const html = read('privacy.html');
  const row = html.slice(html.indexOf('clinicos_attr_first_v1</span>'), html.indexOf('</tr>', html.indexOf('clinicos_attr_first_v1</span>')));
  assert.match(row, /最長 90 天/);
  assert.match(row, /需要（網站分析）/);
  assert.doesNotMatch(read('sitemap.xml'), /privacy/, '隱私權政策暫不列入 sitemap');
});

test('A4-PP-02 三處表單告知相同，含 12 個月自聯繫結束起算、例外、兩種同意獨立、來源 90 天', () => {
  const blocks = ['contact.html', 'intro/index.html', 'clinic-checkup.html'].map((f) => {
    const s = read(f); const i = s.indexOf('<ul data-privacy-notice="c19">');
    return s.slice(i, s.indexOf('</ul>', i)).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
  });
  assert.equal(blocks[1], blocks[0]);
  assert.equal(blocks[2], blocks[0]);
  for (const s of ['自諮詢或服務聯繫結束之日起保存十二個月', '另行記錄保存原因及期限', '個人資料告知同意與網站分析同意互相獨立', '不建立廣告來源紀錄']) assert.ok(blocks[0].includes(s), s);   // Owner 2026-12-19：GA4 啟用，來源紀錄仍停用（D-11；政策保留日後啟用時的 90 天規則）
});

/* ---------------- 版面修正（§4） ---------------- */

const FOOTER = [['緣起', '我們為什麼打造 ClinicOS', 'index.html'], ['一天', '跟著診所走過一天的工作流程', 'day.html'], ['日常', '讓繁瑣的日常作業更有效率', 'day-to-day.html'],
  ['信任', '守護診所與顧客之間的信任', 'trust.html'], ['經營', '從營運數據掌握經營方向', 'management.html'], ['未來', '陪伴診所持續成長與發展', 'future.html'],
  ['啟程', '預約展示與系統導入', 'contact.html'], ['同行', '認識我們與顧問服務', 'together.html']];

test('A4-FOOT-01 13 頁頁尾：八個章節依序、核准介紹文字、整列為單一連結、目的地正確；支援欄、隱私權政策與 Cookie 設定保留', () => {
  for (const p of PAGES) {
    const s = read(p);
    const pre = p.startsWith('intro/') ? '../' : '';
    const ul = s.slice(s.indexOf('<ul class="footer__list footer__chapters">'), s.indexOf('</ul>', s.indexOf('footer__chapters')));
    const rows = [...ul.matchAll(/<li><a href="([^"]+)"><span class="footer__ch-name">([^<]+)<\/span><span class="footer__ch-desc">([^<]+)<\/span><\/a><\/li>/g)].map((m) => [m[2], m[3], m[1]]);
    assert.deepEqual(rows, FOOTER.map(([n, d, h]) => [n, d, pre + h]), p);
    assert.match(s, /<a href="(\.\.\/)?privacy\.html"( aria-current="page")?>隱私權政策<\/a>/, p);
    assert.match(s, /data-consent-open>Cookie 設定<\/a>/, p);
    assert.match(s, /footer__col-title">支援<\/p>/, p);
  }
});

test('A4-CARD-01 預約展示三張卡片：整張為單一連結到 system.html 對應裝置、含導覽提示；平板名稱統一；連結內無其他互動元件', () => {
  const s = read('contact.html');
  const ol = s.slice(s.indexOf('<ol class="v2-sec__body v2-flow" data-device-links>'), s.indexOf('</ol>', s.indexOf('data-device-links')));
  const links = [...ol.matchAll(/<a class="v2-flow__link" href="([^"]+)" data-device-link="(\w+)">([\s\S]*?)<\/a>/g)];
  assert.deepEqual(links.map((m) => [m[1], m[2]]), [['system.html#desktop', 'desktop'], ['system.html#mobile', 'mobile'], ['system.html#tablet', 'tablet']]);
  for (const [, , dev, inner] of links) {
    assert.doesNotMatch(inner, /<(a|button|input|select|textarea)\b/, '連結內不得有其他互動元件');
    assert.match(inner, new RegExp(`查看${{ desktop: '電腦', mobile: '手機', tablet: '平板' }[dev]}版功能介紹`));
    assert.doesNotMatch(inner, /target=/);
  }
  assert.match(ol, /平板：無紙化服務中心/);
  assert.doesNotMatch(s, /無紙化服務導覽/);
  for (const d of ['desktop', 'tablet', 'mobile']) assert.match(read('system.html'), new RegExp(`data-device="${d}"`));
  assert.match(SITE_SRC, /if \(initial\) reveal\(\);/, 'system.html 由 hash 進入時定位到分頁列');
});

test('A4-END-01 章節結尾：未來頁與經營頁不再有重複的下一章按鈕；NEXT CHAPTER 唯一且目的地不變；品牌結語與藍圖說明四要素保留', () => {
  const fu = read('future.html');
  const fuMain = fu.slice(fu.indexOf('<main'), fu.indexOf('<section class="next-chapter"'));
  assert.doesNotMatch(fuMain, /href="contact\.html"/, 'NEXT CHAPTER 之前不再有前往啟程的按鈕');
  assert.ok(fu.replace(/<[^>]+>/g, '').includes('我們會一直在，一起讓每一家診所更好。'), '品牌結語文字不變');
  for (const s of ['產品藍圖與發展方向', '非現行版本已提供的功能', '不是產品實際畫面', '實際推出時間與內容，將依開發進度與診所實際需求調整']) assert.ok(fu.includes(s), s);
  const mg = read('management.html');
  assert.doesNotMatch(mg.slice(mg.indexOf('<main'), mg.indexOf('<section class="next-chapter"')), /href="future\.html"/);
  const ORDER = [['index.html', 'day.html'], ['day.html', 'day-to-day.html'], ['day-to-day.html', 'trust.html'], ['trust.html', 'management.html'],
    ['management.html', 'future.html'], ['future.html', 'contact.html'], ['contact.html', 'together.html']];
  for (const [p, next] of ORDER) {
    const s = read(p);
    assert.equal((s.match(/<section class="next-chapter"/g) || []).length, 1, p);
    const nc = s.slice(s.indexOf('<section class="next-chapter"'));
    assert.match(nc.slice(0, nc.indexOf('</section>')), new RegExp(`href="${next.replace('.', '\\.')}"`), p);
  }
});

test('A4-GOLD-01 金色文字：一般尺寸文字改用文字專用變數（同色相）；裝飾與大字仍用原金色', () => {
  const home = read('assets/css/home.css');
  const fu = read('assets/css/future.css');
  assert.match(home, /--gold-text: #B28A53;/);
  assert.match(home, /\.mth__kicker \{ color: var\(--gold-text\);/);
  assert.match(fu, /--fu-gold-text: #C0985E;/);
  assert.match(fu, /\.fu-more__name \{[^}]*color: var\(--fu-gold-text\);/);
  assert.match(fu, /\.fu-more__icon \{[^}]*color: var\(--fu-gold\);/);
  assert.match(home, /--gold: {6}#A8814B;/, '品牌金色本身不變');
});

test('A4-WRAP-01 閱讀／任務／產品版型的導言改為自然流動（品牌版型維持平衡換行 E-7）；仍無全域 keep-all／nowrap', () => {
  const t = read('assets/css/typography.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(t.includes('html body :is(main, section)[data-layout]:not([data-layout="brand"]) :is(.lead, [class*="__lead"]) { text-wrap: pretty; }'));
  assert.equal(read('privacy.html').match(/<main id="main" data-layout="(\w+)"/)[1], 'read');
  assert.doesNotMatch(t.replace(/\.pp-tag[^}]*\}/g, '').replace(/\.pp-table thead[^}]*\}/g, ''), /word-break\s*:\s*keep-all|white-space\s*:\s*nowrap/);
});
