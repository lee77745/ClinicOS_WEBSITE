/* =====================================================================
   ClinicOS 官網 — CONTINUATION-24（GAME／3D 最終整合：GI-A5-01～10、GI-CF-01～03、OD-24／OD-16）
   - url-guard.js：GAME／3D 實際使用的網址參數登記（路徑＋固定值），其他一律移除
   - GAME（/game/）、3D（/clinic/）共用官網 consent.js → url-guard.js → ga4.js；不載入 Clarity；隱私權政策與 Cookie 設定入口
   - 建置來源：BUILD_INFO 為乾淨 commit；名稱與醫師簽署宣稱
   - release-gate R7 新增的應用程式檢查（暫存 fixture，不動真實檔案）
   JavaScript 在 vm 內以替身 window 執行；全部合成資料；不連網、不送任何分析資料。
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
const { URL_GUARD_SRC, attachHistory } = require('./url-guard-harness.js');
const CONSENT_SRC = read('assets/js/consent.js');
/* C24 A2 Owner D-7：出貨值 GA4_LAUNCH = false（首發停用）；本檔驗證「啟用時」的既有保護（ON 分支），測試環境中把開關換成 true，斷言不變。OFF 分支見 continuation24a2.test.js。 */
const GA4_SRC = read('assets/js/ga4.js').replace('var GA4_LAUNCH = false;', 'var GA4_LAUNCH = true;');
const FAKE = { email: 'c24.synthetic@example.invalid', phone: '0900000000' };
const GTAG = 'script:https://www.googletagmanager.com/gtag/js?id=G-EVWRZJ0137';
const APPS = { game: { commit: 'e123020a053f3084f0fc0bdb2b546d5db5b664d0', key: 'game' }, clinic: { commit: '049fb77772f97b53d24677b2220f7c64d9c7dbf5', key: 'interactive' } };   /* C24 ADDENDUM-01 重建（原 4eb94e7／96f926d；ADDENDUM-01 最終 e123020／049fb77） */
const bundles = (app) => fs.readdirSync(path.join(ROOT, app, 'assets')).filter((f) => f.endsWith('.js')).map((f) => read(`${app}/assets/${f}`)).join('\n');

function storage() {
  const map = new Map();
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}
/** 應用程式頁面：index.html 的順序 consent.js → url-guard.js → ga4.js（GAME／3D 不載入 clarity.js、site.js）。 */
function appPage({ href, consent, policy = '2026-12-v2ga4' }) {
  const u = new URL(href);
  const log = [];
  const ls = storage();
  if (consent) ls.setItem('clinicos_consent_v1', JSON.stringify({ v: 1, policy, analytics: consent, ts: Date.now() }));
  const win = {
    location: { hostname: u.hostname, href: u.href, pathname: u.pathname, search: u.search, hash: u.hash, reload() {} },
    localStorage: ls, sessionStorage: storage(), addEventListener() {},
  };
  attachHistory(win, {});
  const insert = (el) => log.push('script:' + el.src);
  const doc = { readyState: 'loading', addEventListener() {}, cookie: '', referrer: '', head: { appendChild: insert }, documentElement: { appendChild: insert },
    createElement: (t) => ({ tag: t }), querySelector: () => null };
  const ctx = vm.createContext({ window: win, document: doc, URL, URLSearchParams, Date, Object, Array, String, JSON, Math });
  for (const s of [CONSENT_SRC, URL_GUARD_SRC, GA4_SRC]) vm.runInContext(s, ctx);
  return { win, log, ls, dataLayer: () => (win.dataLayer || []).map((a) => Array.prototype.slice.call(a)) };
}
const guard = () => appPage({ href: 'https://clinicos.com.tw/' }).win.ClinicOSUrlGuard;

/* ---------------- GI-A5-03／04：應用程式網址參數 ---------------- */

test('C24-URL-01 GAME／3D 參數登記：只在各自路徑、只接受固定值；除錯參數、個資、未知參數、#hash 一律移除', () => {
  const g = guard();
  const keep = [
    'https://clinicos.com.tw/game/?mode=three', 'https://clinicos.com.tw/game/?quality=low', 'https://clinicos.com.tw/game/index.html?mode=three&quality=low',
    'https://clinicos.com.tw/clinic/?zone=doctor', 'https://clinicos.com.tw/clinic/?zone=office&reception=2d', 'https://clinicos.com.tw/clinic/?quality=low',
    'https://clinicos.com.tw/clinic/?debug=1&zone=lobby', 'https://clinicos.com.tw/game/?forceFallback=', 'https://clinicos.com.tw/clinic/?forceFallback=1',
  ];
  for (const h of keep) assert.equal(g.cleanHref(h), h, h);
  const strip = [
    ['https://clinicos.com.tw/game/?mode=Three', 'https://clinicos.com.tw/game/'],
    ['https://clinicos.com.tw/game/?mode=three2', 'https://clinicos.com.tw/game/'],
    ['https://clinicos.com.tw/game/?debug=1&devChapters=1&loadTimeout=1&debugHang', 'https://clinicos.com.tw/game/'],
    ['https://clinicos.com.tw/game/?forceFallback', 'https://clinicos.com.tw/game/?forceFallback='],
    ['https://clinicos.com.tw/game/?forceFallback=yes', 'https://clinicos.com.tw/game/'],
    ['https://clinicos.com.tw/clinic/?debug=true', 'https://clinicos.com.tw/clinic/'],
    ['https://clinicos.com.tw/game/?mode=three&utm_source=google&gclid=x', 'https://clinicos.com.tw/game/?mode=three'],
    [`https://clinicos.com.tw/game/?mode=three&email=${encodeURIComponent(FAKE.email)}#tel-${FAKE.phone}`, 'https://clinicos.com.tw/game/?mode=three'],
    ['https://clinicos.com.tw/game/?zone=doctor', 'https://clinicos.com.tw/game/'],
    ['https://clinicos.com.tw/clinic/?mode=three', 'https://clinicos.com.tw/clinic/'],
    ['https://clinicos.com.tw/clinic/?zone=../../x', 'https://clinicos.com.tw/clinic/'],
    ['https://clinicos.com.tw/clinic/?zone=doctor&debug=2', 'https://clinicos.com.tw/clinic/?zone=doctor'],
    ['https://clinicos.com.tw/clinic/?reception=4d', 'https://clinicos.com.tw/clinic/'],
    ['https://clinicos.com.tw/clinic/#doctor', 'https://clinicos.com.tw/clinic/'],
    ['https://clinicos.com.tw/?mode=three&zone=doctor&quality=low', 'https://clinicos.com.tw/'],
    ['https://clinicos.com.tw/system.html?mode=three', 'https://clinicos.com.tw/system.html'],
    ['https://clinicos.com.tw/game/sub/?mode=three', 'https://clinicos.com.tw/game/sub/'],
  ];
  for (const [a, b] of strip) assert.equal(g.cleanHref(a), b, a);
});

test('C24-URL-02 已同意：/game/?mode=three 帶廣告參數 → 清理後保留 mode；GA4 只載入一次，page_location 不含 mode、個資或原始參數', () => {
  const p = appPage({ href: `https://clinicos.com.tw/game/?mode=three&utm_source=Google&utm_term=kw&email=${encodeURIComponent(FAKE.email)}`, consent: 'granted' });
  assert.equal(p.win.location.href, 'https://clinicos.com.tw/game/?mode=three');
  assert.deepEqual(p.log.filter((l) => l === GTAG), [GTAG]);
  const cfg = p.dataLayer().find((a) => a[0] === 'config');
  assert.ok(cfg, 'config');
  assert.equal(cfg[2].page_location, 'https://clinicos.com.tw/game/?utm_source=google');
  assert.doesNotMatch(JSON.stringify(p.dataLayer()), /mode=|utm_term|example\.invalid|0900000000/);
});

test('C24-URL-03 Owner 2026-12-29 告知型：已關閉 → GAME 與 3D 都不載入 GA4；尚未選擇／政策版本不同 → 載入一次且帶受控來源；都不保存來源紀錄、網址照樣清理', () => {
  for (const app of ['game', 'clinic']) {
    const off = appPage({ href: `https://clinicos.com.tw/${app}/?utm_source=google&utm_medium=cpc`, consent: 'denied' });
    assert.equal(off.log.length, 0, `${app} denied 不得載入分析`);
    assert.equal(off.win.location.href, `https://clinicos.com.tw/${app}/`);
    for (const opt of [{}, { consent: 'granted', policy: '2025-old' }]) {
      const p = appPage({ href: `https://clinicos.com.tw/${app}/?utm_source=google&utm_medium=cpc`, ...opt });
      assert.deepEqual(p.log, ['script:https://www.googletagmanager.com/gtag/js?id=G-EVWRZJ0137'], `${app} ${JSON.stringify(opt)} 告知型載入一次`);
      assert.equal(p.dataLayer().find((a) => a[0] === 'config')[2].page_location, `https://clinicos.com.tw/${app}/?utm_source=google&utm_medium=cpc`);
      assert.equal(p.win.location.href, `https://clinicos.com.tw/${app}/`);
      assert.equal(p.ls.getItem('clinicos_attr_first_v1'), null);
    }
  }
});

test('C24-URL-04 非正式網域（本機預覽）即使已同意也不載入 GA4；同意狀態與官網共用同一個 localStorage 鍵', () => {
  const p = appPage({ href: 'http://127.0.0.1:4372/clinic/?zone=doctor', consent: 'granted' });
  assert.equal(p.log.length, 0);
  assert.equal(p.win.location.href, 'http://127.0.0.1:4372/clinic/?zone=doctor');
  assert.equal(p.win.ClinicOSConsent.KEY, 'clinicos_consent_v1');
  assert.equal(p.win.ClinicOSConsent.state(), 'granted', '官網的同意紀錄在 GAME／3D 一樣有效（同網域 localStorage）');
});

/* ---------------- GI-A5-01／02／05／07：建置檔 ---------------- */

test('C24-APP-01 GAME／3D index.html：tokens.css、consent.css；consent.js → url-guard.js → ga4.js 同步、相對路徑、在主程式之前；不載入 Clarity、無 inline gtag', () => {
  for (const app of Object.keys(APPS)) {
    const html = read(`${app}/index.html`);
    const at = ['consent.js', 'url-guard.js', 'ga4.js'].map((n) => html.search(new RegExp(`<script src="\\.\\./assets/js/${n.replace('.', '\\.')}"\\s*></script>`)));
    assert.ok(at.every((i) => i > 0), `${app} 三支共用程式都在`);
    assert.ok(at[0] < at[1] && at[1] < at[2], `${app} 順序`);
    assert.ok(at[2] < html.indexOf('type="module"'), `${app} 在主程式之前`);
    assert.doesNotMatch(html, /\b(async|defer)\b/, `${app} 不得 async／defer`);
    assert.match(html, /<link rel="stylesheet" href="\.\.\/assets\/css\/tokens\.css"\s*\/>/);
    assert.match(html, /<link rel="stylesheet" href="\.\.\/assets\/css\/consent\.css"\s*\/>/);
    assert.doesNotMatch(html, /clarity\.js|clarity\.ms|googletagmanager|gtag\(/, `${app} 不載入 Clarity、無 inline gtag`);
    assert.doesNotMatch(html, /(src|href)="\/(?!\/)/, `${app} 不用絕對路徑`);
    assert.match(html, /<meta name="robots" content="noindex/);
  }
});

test('C24-APP-02 建置來源：BUILD_INFO 為乾淨 commit（dirty:false），檔案雜湊與實際檔案一致', () => {
  const crypto = require('node:crypto');
  for (const [app, a] of Object.entries(APPS)) {
    const info = JSON.parse(read(`${app}/BUILD_INFO.json`));
    assert.equal(info[a.key].commit, a.commit, `${app} commit`);
    assert.equal(info[a.key].dirty, false, `${app} dirty`);
    if (Array.isArray(info.files)) {
      for (const f of info.files) {
        const sha = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, app, f.path))).digest('hex');
        assert.equal(sha, f.sha256, `${app}/${f.path}`);
      }
    }
  }
});

test('C24-APP-03 隱私權政策與 Cookie 設定入口在 GAME／3D 主程式內；名稱與醫師簽署：GAME 無「人體部位標註」「醫師簽名」，3D 無「以本人身分簽名」', () => {
  for (const app of Object.keys(APPS)) {
    const js = bundles(app);
    assert.ok(js.includes('/privacy.html'), `${app} 隱私權政策`);
    assert.ok(js.includes('/privacy.html#pp-cookie-title') && js.includes('data-consent-open'), `${app} Cookie 設定`);
    assert.ok(js.includes('治療紀錄'), `${app} 治療紀錄`);
    assert.doesNotMatch(js, /localStorage\.setItem\(["'`]clinicos_consent/, `${app} 不另建同意紀錄`);
  }
  const game = bundles('game');
  assert.doesNotMatch(game, /人體部位標註|醫師簽名/);
  const clinic = bundles('clinic');
  assert.doesNotMatch(clinic, /以本人身分簽名|簽名後紀錄鎖定/);
  // 3D 搜尋同義詞保留舊名作為別名（GI-CF-02）：只出現在同義詞清單，不是功能名稱
  assert.doesNotMatch(clinic, /title:\s*["'`]人體部位標註/);
});

/* ---------------- release-gate R7：應用程式檢查（暫存 fixture） ---------------- */

test('C24-GATE-01 R7：應用程式載入順序錯誤、async、缺 Cookie 設定入口 → 擋下；目前真實建置不再列缺口', async () => {
  const { runGate, appIntegrationErrors } = await import(pathToFileURL(path.join(ROOT, 'scripts', 'release-gate.mjs')).href);
  const real = runGate(ROOT, { mode: 'release' }).results.find((r) => r.id === 'R7');
  assert.doesNotMatch(real.errors.join('\n'), /game\/|clinic\/|GAME|互動式診所/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c24-gate-'));
  try {
    for (const app of ['game', 'clinic']) fs.mkdirSync(path.join(dir, app, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'game', 'index.html'), '<script src="../assets/js/url-guard.js"></script><script src="../assets/js/consent.js"></script><script src="../assets/js/ga4.js"></script><script type="module" src="./assets/index-x.js"></script>');
    fs.writeFileSync(path.join(dir, 'game', 'assets', 'index-x.js'), 'a("/privacy.html")');
    fs.writeFileSync(path.join(dir, 'clinic', 'index.html'), '<script src="../assets/js/consent.js"></script><script src="../assets/js/url-guard.js"></script><script async src="../assets/js/ga4.js"></script>');
    fs.writeFileSync(path.join(dir, 'clinic', 'assets', 'index-y.js'), 'a("/privacy.html");b("data-consent-open")');
    const files = ['game/index.html', 'game/assets/index-x.js', 'clinic/index.html', 'clinic/assets/index-y.js'];
    const joined = appIntegrationErrors(dir, files).join('\n');
    assert.match(joined, /game\/：consent\.js → url-guard\.js → ga4\.js 載入順序不正確/);
    assert.match(joined, /ClinicOS GAME（\/game\/）：尚無 Cookie 設定入口/);
    assert.match(joined, /clinic\/：共用同意與網址保護程式不得使用 async／defer/);
    assert.doesNotMatch(joined, /互動式診所（\/clinic\/）：尚無/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
