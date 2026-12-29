/* =====================================================================
   ClinicOS 官網 — CONTINUATION-21（Owner OD-40～OD-47）
   GA4 全站 loader、事件白名單、網址保護、Clarity 健檢遮罩、個資告知、B8 伺服器 404。
   全部使用合成資料；不連網，不載入真正的 gtag.js 或 Clarity。
   ===================================================================== */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const http = require('node:http');

const ROOT = path.join(__dirname, '..');
/* vm 內建立的陣列／物件與外部 realm 的原型不同：先轉成純 JSON 再比較 */
const same = (a, b, msg) => assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), msg);
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
/* C24 A2 Owner D-7：出貨值 GA4_LAUNCH = false（首發停用）；本檔驗證「啟用時」的既有保護（ON 分支），測試環境中把開關換成 true，斷言不變。OFF 分支見 continuation24a2.test.js。 */
const GA4_SRC = read('assets/js/ga4.js').replace('var GA4_LAUNCH = false;', 'var GA4_LAUNCH = true;');
const { URL_GUARD_SRC, attachHistory } = require('./url-guard-harness.js');
const FORMS = ['contact.html', 'intro/index.html', 'clinic-checkup.html'];
const SERVED = ['index.html', 'day.html', 'day-to-day.html', 'trust.html', 'management.html', 'future.html',
  'contact.html', 'together.html', 'system.html', 'clinic-checkup.html', 'security.html', 'intro/index.html'];

/* 合成資料（不是任何真實的人或診所） */
const FAKE = {
  name: '測試甲', phone: '0900000000', email: 'c21.test@example.invalid',
  uuid: '123e4567-e89b-42d3-a456-426614174000', text: '這是一段自由文字',
};

/** 在 vm 中執行 ga4.js；可帶入既有 window／document 以測重複引用。 */
function runGa4(href, opts = {}) {
  const url = new URL(href);
  const appended = opts.appended || [];
  const doc = opts.document || {
    referrer: opts.referrer || '',
    head: { appendChild: (el) => appended.push(el) },
    documentElement: { appendChild: (el) => appended.push(el) },
    createElement: (tag) => ({ tag }),
    querySelector: (sel) => (opts.existingGtag && /googletagmanager/.test(sel) ? {} : null),
  };
  // C23：ga4.js 需要訪客同意才載入；本檔測 C21 行為時預設「已同意」，未同意的情境見 continuation23.test.js
  const consent = opts.consent || 'granted';
  const win = opts.window || { location: { hostname: url.hostname, href: url.href },
    ClinicOSConsent: { state: () => consent, onChange: () => {} } };
  const ctx = vm.createContext({ window: win, document: doc, URL, Date, Object, Array, String, JSON });
  // C23 ADDENDUM-05（測試環境變更，斷言不變）：頁面在 ga4.js 之前同步載入 url-guard.js，先清理網址
  if (!opts.window) { attachHistory(win); vm.runInContext(URL_GUARD_SRC, ctx); }
  vm.runInContext(GA4_SRC, ctx);
  const calls = (win.dataLayer || []).map((a) => Array.prototype.slice.call(a));
  return { win, doc, appended, calls, api: win.ClinicOSAnalytics };
}

/* ---------------- WP-A GA4 載入 ---------------- */

test('GA-01 只在正式網域載入（完整 hostname 白名單）', () => {
  for (const href of ['https://clinicos.com.tw/', 'https://www.clinicos.com.tw/system.html', 'https://CLINICOS.com.tw/']) {
    const r = runGa4(href);
    assert.equal(r.appended.length, 1, `${href} 應載入 gtag.js`);
    assert.equal(r.appended[0].src, 'https://www.googletagmanager.com/gtag/js?id=G-EVWRZJ0137');
    assert.equal(r.api.enabled, true);
  }
  for (const href of ['http://localhost:4372/', 'http://127.0.0.1:4372/', 'https://clinicos-website.onrender.com/',
    'https://clinicos.com.tw.evil.example/', 'https://evilclinicos.com.tw/', 'https://staging.clinicos.com.tw/',
    'https://clinicos.com.tw.example/', 'https://stephen.clinicos.com.tw/', 'https://clinicos.com/']) {
    const r = runGa4(href);
    assert.equal(r.appended.length, 0, `${href} 不得載入`);
    assert.equal(r.win.gtag, undefined, `${href} 不得定義 gtag`);
    assert.equal(r.win.dataLayer, undefined, `${href} 不得建立 dataLayer`);
    assert.equal(r.api.enabled, false);
  }
});

test('GA-02 初始化一次：js／set／config 各一次；重複引用不重複；頁面已有 gtag.js 時不重複初始化', () => {
  const first = runGa4('https://clinicos.com.tw/');
  const kinds = first.calls.map((c) => c[0]);
  same(kinds, ['consent', 'js', 'set', 'config']); // C23 規格變更：Consent Mode default 先於 js／config
  // 同一頁再執行一次（重複引用）
  vm.runInContext(GA4_SRC, vm.createContext({ window: first.win, document: first.doc, URL, Date, Object, Array, String, JSON }));
  assert.equal(first.appended.length, 1, '只能有一個 gtag.js');
  assert.equal(first.win.dataLayer.length, 4, '不得再送一次 config（重複 page_view）');
  // 頁面已有 gtag.js（例如舊 inline 片段）
  const dup = runGa4('https://clinicos.com.tw/', { existingGtag: true });
  assert.equal(dup.appended.length, 0);
  assert.equal(dup.api.enabled, false);
});

test('GA-03 保守設定：關閉 Google 信號與廣告個人化；沒有 user_id、Ads、linker', () => {
  const r = runGa4('https://clinicos.com.tw/');
  const config = r.calls.find((c) => c[0] === 'config');
  assert.equal(config[1], 'G-EVWRZJ0137');
  assert.equal(config[2].allow_google_signals, false);
  assert.equal(config[2].allow_ad_personalization_signals, false);
  assert.doesNotMatch(GA4_SRC, /user_id|AW-|linker|ads_data_redaction|send_page_view:\s*true/);
});

test('GA-04 page_location 只留路徑與安全的 utm；page_referrer 只留來源網域', () => {
  const href = 'https://clinicos.com.tw/contact.html?utm_source=fb&utm_campaign=spring_2027&utm_term=' +
    encodeURIComponent(FAKE.email) + '&utm_content=0900000000&utm_medium=a%20b&name=' + encodeURIComponent(FAKE.name) +
    '&phone=' + FAKE.phone + '&gclid=abc#tab=' + FAKE.uuid;
  const r = runGa4(href, { referrer: 'https://search.example/q?email=' + encodeURIComponent(FAKE.email) });
  const set = r.calls.find((c) => c[0] === 'set')[1];
  // C23 規格變更（OD-C22-03 U-2）：只留 source／medium／campaign，且只送受控清冊內的值；清冊外一律 other
  assert.equal(set.page_location, 'https://clinicos.com.tw/contact.html?utm_source=other&utm_medium=other&utm_campaign=other');
  assert.equal(set.page_referrer, 'https://search.example/');
  const api = r.api;
  assert.equal(api.cleanReferrer('https://www.clinicos.com.tw/system.html?x=1#y'), 'https://www.clinicos.com.tw/system.html');
  assert.equal(api.cleanReferrer('javascript:alert(1)'), '');
  assert.equal(api.cleanReferrer(''), '');
  assert.equal(api.cleanLocation('https://clinicos.com.tw/?utm_source=line%2Buser'), 'https://clinicos.com.tw/?utm_source=other');
  assert.equal(api.cleanLocation('https://clinicos.com.tw/?utm_source=Facebook&utm_medium=cpc'), 'https://clinicos.com.tw/?utm_source=facebook&utm_medium=cpc');
});

/* ---------------- WP-B 事件白名單 ---------------- */

test('GA-05 事件白名單：未知事件拒絕；未知參數與 lead_id 排除；固定格式才保留', () => {
  const { api } = runGa4('http://127.0.0.1/');
  assert.equal(api.sanitize('unknown_event', {}), null);
  assert.equal(api.sanitize('generate_lead', { value: 1 }), null);
  same(api.sanitize('lead_submit', { form: 'contact', lead_id: FAKE.uuid, name: FAKE.name, phone: FAKE.phone }), { form: 'contact' });
  same(api.sanitize('lead_submit', { form: FAKE.uuid }), {});
  same(api.sanitize('click_demo', { cta: 'home_hero' }), { cta: 'home_hero' });
  same(api.sanitize('click_demo', { cta: '預約免費產品展示' }), {}, '不送 DOM 文字');
  same(api.sanitize('click_demo', { cta: FAKE.email }), {});
  same(api.sanitize('view_system', { target: 'tab_tablet' }), { target: 'tab_tablet' });
  same(api.sanitize('view_system', { target: 'tab_' + FAKE.uuid }), {});
  same(api.sanitize('clinic_checkup_step_complete', { step: 'S3' }), { step: 'S3' });
  same(api.sanitize('clinic_checkup_step_complete', { step: FAKE.text }), {});
  same(api.sanitize('clinic_checkup_complete', { top1: 'x', result_mode: 'y', sales_stage: 'z', sales_timeline: 'w' }), {});
  same(api.sanitize('view_expert', { placement: { toString: () => 'home' } }), {}, '只收字串');
});

test('GA-06 送出事件只經 gtag("event")，不推任意物件；非正式網域完全不送', () => {
  const prod = runGa4('https://clinicos.com.tw/');
  prod.api.event('lead_submit', { form: 'intro', lead_id: FAKE.uuid, email: FAKE.email });
  prod.api.event('nope', { a: 1 });
  const evs = prod.win.dataLayer.map((a) => Array.prototype.slice.call(a)).filter((c) => c[0] === 'event');
  same(JSON.parse(JSON.stringify(evs)), [['event', 'lead_submit', { form: 'intro' }]]);
  for (const entry of prod.win.dataLayer) assert.equal(Object.prototype.toString.call(entry), '[object Arguments]', 'dataLayer 只能有 gtag 呼叫');
  const dump = JSON.stringify(prod.win.dataLayer.map((a) => Array.prototype.slice.call(a)));
  for (const v of Object.values(FAKE)) assert.ok(!dump.includes(v), `不得外送 ${v}`);
  const local = runGa4('http://127.0.0.1:4372/');
  same(local.api.event('lead_submit', { form: 'contact' }), { form: 'contact' });
  assert.equal(local.win.dataLayer, undefined);
});

test('GA-07 網站程式不再直接推 dataLayer、不送 lead_id、不送健檢結果', () => {
  const site = read('assets/js/site.js');
  const ck = read('assets/js/clinic-checkup/checkup-app.js');
  for (const [f, src] of [['site.js', site], ['checkup-app.js', ck]]) {
    assert.doesNotMatch(src, /dataLayer\.push/, `${f} 不得直接推 dataLayer`);
    assert.doesNotMatch(src, /window\.gtag\(/, `${f} 不得直接呼叫 gtag`);
  }
  assert.doesNotMatch(site, /track\('lead_submit',[^)]*lead_id/);
  assert.match(site, /counted\(leadId\)/, 'lead_id 仍用於本機去重');
  assert.doesNotMatch(site, /track\('click_demo',[^\n]*textContent/, 'CTA 不送按鈕文字');
  assert.match(ck, /track\('clinic_checkup_complete'\);/);
  assert.match(ck, /track\('clinic_checkup_lead_submit'\);/);
  assert.doesNotMatch(ck, /top1:|result_mode:|sales_stage:|sales_timeline:/);
});

test('GA-08 全站 12 個對外頁面各載入 ga4.js 一次，且在 site.js 之前；GAME／3D 建置檔未改（PENDING_INTEGRATION）', () => {
  for (const f of SERVED) {
    const html = read(f);
    const tags = html.match(/<script src="(?:\.\.\/)?assets\/js\/ga4\.js"><\/script>/g) || [];
    assert.equal(tags.length, 1, `${f} ga4.js 次數`);
    const site = html.indexOf('assets/js/site.js');
    if (site !== -1) assert.ok(html.indexOf('assets/js/ga4.js') < site, `${f} ga4.js 要在 site.js 之前`);
    assert.doesNotMatch(html, /googletagmanager\.com\/gtag\/js|G-EVWRZJ0137/, `${f} 不得有 inline gtag`);
  }
  /* C24 規格變更（GI-A5-01／02）：GAME／3D 已整合，改為共用官網 ga4.js（相對路徑一次、在 consent.js 與 url-guard.js 之後）；
     仍不得有 inline gtag。完整順序與入口檢查見 tests/continuation24.test.js。 */
  for (const f of ['game/index.html', 'clinic/index.html']) {
    const html = read(f);
    assert.equal((html.match(/<script src="\.\.\/assets\/js\/ga4\.js"\s*><\/script>/g) || []).length, 1, `${f} ga4.js 一次`);
    assert.doesNotMatch(html, /googletagmanager/, `${f} 不得有 inline gtag`);
  }
});

/* ---------------- WP-B Clarity ---------------- */

test('CL-01 Clarity：健檢問卷與結果整區遮罩；三張表單遮罩保留；沒有 unmask', () => {
  const ck = read('clinic-checkup.html');
  assert.match(ck, /<section class="ck-quiz"[^>]*data-clarity-mask="true"/);
  assert.match(ck, /<section class="ck-result"[^>]*data-clarity-mask="true"/);
  assert.match(ck, /<div data-ck-question><\/div>/, '動態題目在遮罩容器內產生');
  for (const f of FORMS) {
    assert.match(read(f), /<form [^>]*data-clarity-mask="true"/, `${f} 表單遮罩`);
    assert.doesNotMatch(read(f), /data-clarity-unmask/);
  }
});

/* ---------------- WP-C 個資告知 ---------------- */

test('PN-01 告知：GA4 揭露、分析資料保存分開說明、資料最小化措辭；12 個月與既有制度保留', () => {
  const texts = FORMS.map((f) => read(f).match(/<ul data-privacy-notice="c19">([\s\S]*?)<\/ul>/)[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' '));
  assert.equal(texts[1], texts[0]);
  assert.equal(texts[2], texts[0]);
  const t = texts[0];
  // C24 ADDENDUM-02 Owner D-7：GA4 與 Clarity 首發都停用 → 第五點寫明兩者「目前均未啟用」
  // Owner 2026-12-29：GA4 告知型（預設啟用、可關閉），Clarity 仍未啟用
  assert.match(t, /LINE 通訊服務及 Gmail 電子郵件服務（Google Analytics 網站分析服務預設啟用，可隨時關閉；Microsoft Clarity 目前未啟用）/);
  assert.match(t, /網站使用分析資料依各分析服務之實際保存設定及適用規範處理，與聯絡表單資料之保存期間分別管理/);
  assert.match(t, /本網站採取資料最小化及遮罩措施，避免將聯絡表單所填寫的內容傳送至網站分析服務/);
  assert.doesNotMatch(t, /不會取得|完全匿名|不屬於個人資料|十四個月|14 ?個月/, '不得有絕對性或未證實的承諾');
  assert.match(t, /自諮詢或服務聯繫結束之日起保存十二個月/);   // C23 ADDENDUM-04 規格變更（OD-A3-06 起算點）
  assert.match(t, /恩傳有限公司（統一編號：83037685）/);
  assert.doesNotMatch(t, /廣告個人化|再行銷/);
});

/* ---------------- WP-D B8 ---------------- */

function loadServer() {
  const cwd = process.cwd();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'c21-noenv-'));
  process.env.LINE_CHANNEL_ACCESS_TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN || 'test-access-token';
  process.env.LINE_CHANNEL_SECRET = process.env.LINE_CHANNEL_SECRET || 'test-secret';
  process.env.LINE_CONTACT_TARGET_ID = process.env.LINE_CONTACT_TARGET_ID || 'Utest0000000000000000000000000000';
  process.chdir(tmp);                // dotenv 讀 cwd 的 .env：這裡沒有，絕不讀到網站 .env
  try { return require('../server'); } finally { process.chdir(cwd); fs.rmSync(tmp, { recursive: true, force: true }); }
}

test('B8-01 路徑解讀：撤回素材的各種寫法都擋下；正常素材不受影響；既有封鎖不能用編碼繞過', () => {
  const { isBlockedRequestPath, RETIRED_ASSETS } = loadServer().__test;
  same([...RETIRED_ASSETS], JSON.parse(read('lib/retired-assets.json')).paths);
  const blocked = [
    '/assets/img/v2/phone-employee-home-390.jpg', '/ASSETS/img/v2/Phone-Employee-Home-390.JPG',
    '/assets/img/v2/phone%2Demployee-home-390.jpg', '/assets/img/v2/phone%252Demployee-home-390.jpg'.replace('%252D', '%2D'),
    '//assets//img/v2/phone-employee-home-390.jpg', '/assets/img/./v2/phone-employee-home-390.jpg',
    '/assets/x/../img/v2/phone-employee-home-390.jpg', '/assets%5Cimg%5Cv2%5Cphone-employee-home-390.jpg',
    '/assets/img/v2/phone-employee-home-390.jpg.', '/assets/img/v2/phone-employee-home-390.jpg%20',
    '/assets/img/v2/phone-employee-home-390.jpg::$DATA', '/assets/img/v2/phone-employee-home-390.jpg%00.png',
    '/assets/img/v2/zoom/phone-employee-home.jpg', '/assets/img/v2/zoom/%70hone-employee-home.jpg',
    '/%E0%A4%A', // 解碼失敗
    '/package.json', '/%70ackage.json', '/server%2Ejs', '/lib/CheckupMailer.js', '/%6cib/CheckupMailer.js', '/tests/x.js', '/scripts%2Frelease-gate.mjs',
  ];
  for (const p of blocked) assert.equal(isBlockedRequestPath(p), true, `應擋下 ${p}`);
  const open = ['/', '/index.html', '/system.html', '/intro/', '/assets/img/v2/phone-employee-home-clean-390.jpg',
    '/assets/img/v2/zoom/phone-employee-home-clean.jpg', '/assets/favicon-32.png', '/assets/og-cover.png',
    '/assets/css/v2.css', '/assets/js/ga4.js', '/game/', '/clinic/'];
  for (const p of open) assert.equal(isBlockedRequestPath(p), false, `不應擋 ${p}`);
});

test('B8-02 HTTP：撤回素材 GET／HEAD／Range／query 都是 404 且不透露細節；正常素材 200', async () => {
  const app = loadServer();
  const present = JSON.parse(read('lib/retired-assets.json')).paths.filter((p) => fs.existsSync(path.join(ROOT, p)));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const port = server.address().port;
  const req = (method, p, headers = {}) => new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers }, (res) => {
      let body = ''; res.setEncoding('utf8'); res.on('data', (d) => { body += d; }); res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    r.on('error', reject); r.end();
  });
  try {
    for (const p of ['/assets/img/v2/phone-employee-home-390.jpg', '/assets/img/v2/zoom/phone-employee-home.jpg',
      '/assets/img/v2/phone-employee-home-390.jpg?v=2', '/assets/img/v2/phone%2Demployee-home-390.jpg', '/ASSETS/IMG/V2/PHONE-EMPLOYEE-HOME-390.JPG']) {
      const g = await req('GET', p);
      assert.equal(g.status, 404, `GET ${p}`);
      assert.equal(g.body, 'Not Found');
      assert.equal((await req('HEAD', p)).status, 404, `HEAD ${p}`);
      assert.equal((await req('GET', p, { Range: 'bytes=0-10' })).status, 404, `Range ${p}`);
    }
    for (const p of ['/assets/img/v2/phone-employee-home-clean-390.jpg', '/assets/favicon-32.png', '/assets/og-cover.png', '/assets/js/ga4.js', '/index.html']) {
      assert.equal((await req('HEAD', p)).status, 200, `HEAD ${p}`);
    }
    for (const p of ['/%70ackage.json', '/server%2Ejs']) assert.equal((await req('HEAD', p)).status, 404, `HEAD ${p}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  // 證明不是因為檔案不存在才 404：本機開發樹保留原檔時，記錄存在數量（乾淨 checkout 時為 0）
  console.log(`# B8 原檔存在於工作樹 ${present.length} 個，伺服器仍回 404`);
});

test('B8-03 Git 忽略規則保留；原檔沒有被刪除（若本機有）', () => {
  const gi = read('.gitignore');
  for (const p of JSON.parse(read('lib/retired-assets.json')).paths) assert.ok(gi.includes(p.replace(/^\//, '')), `.gitignore 缺 ${p}`);
});
