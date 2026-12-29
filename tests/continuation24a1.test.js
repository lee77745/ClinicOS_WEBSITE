/* =====================================================================
   ClinicOS 官網 — CONTINUATION-24 ADDENDUM-01（Owner OD-C24-01～05 方案 A）
   - OD-C24-02：V2 首發停用 Microsoft Clarity（單一發布開關，預設停用、缺少或無效都停用；程式保留）
   - 政策、表單告知、同意面板與首發行為一致（Clarity 目前未啟用；GA4 揭露保留）
   - R8 拆分：Clarity 服務商證據只在開啟時列入；新增 Cloudflare／Render 初始請求與日誌證據
   - RC-C24-CLEAN-BUILD-001：G14 素材引用完整、R10 發布引用完整（fixture）
   - UI-C24-CONSENT-BLOCKING-001／OD-C24-03：GAME／3D 建置檔含面板讓位、不再宣稱採購／進貨
   vm 替身＋暫存 fixture；合成資料；不連網。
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
const gate = () => import(pathToFileURL(path.join(ROOT, 'scripts', 'release-gate.mjs')).href);
const { URL_GUARD_SRC, attachHistory, clarityEnabledForTest } = require('./url-guard-harness.js');
const CLARITY = read('assets/js/clarity.js');
const FORMS = ['contact.html', 'intro/index.html', 'clinic-checkup.html'];
const bundles = (app) => fs.readdirSync(path.join(ROOT, app, 'assets')).filter((f) => f.endsWith('.js')).map((f) => read(`${app}/assets/${f}`)).join('\n');

/** 正式網域、已同意、網址已清理：只差 Clarity 開關。回傳插入的外部程式與 window.clarity。 */
function runClarity(src) {
  const inserted = [];
  const ls = new Map([['clinicos_consent_v1', JSON.stringify({ v: 1, policy: '2026-12-v2ga4', analytics: 'granted', ts: Date.now() })]]);
  const win = {
    location: { hostname: 'clinicos.com.tw', href: 'https://clinicos.com.tw/', pathname: '/', search: '', hash: '', reload() {} },
    localStorage: { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener() {},
  };
  attachHistory(win, {});
  const insert = (el) => inserted.push(el.src);
  const doc = { readyState: 'loading', addEventListener() {}, cookie: '', referrer: '', head: { appendChild: insert }, documentElement: { appendChild: insert },
    createElement: (t) => ({ tag: t }), querySelector: () => null, getElementsByTagName: () => [{ parentNode: { insertBefore: insert } }] };
  const ctx = vm.createContext({ window: win, document: doc, URL, URLSearchParams, Date, Object, Array, String, JSON, Math });
  for (const s of [read('assets/js/consent.js'), URL_GUARD_SRC, src]) vm.runInContext(s, ctx);
  return { inserted, clarity: win.clarity, cookie: doc.cookie };
}

/* ---------------- OD-C24-02 Clarity 首發停用 ---------------- */

test('A1-CL-01 出貨版本：正式網域＋已同意＋網址已清理，Clarity 仍不載入、不建立 window.clarity、不設 Cookie', () => {
  const r = runClarity(CLARITY);
  assert.deepEqual(r.inserted, []);
  assert.equal(r.clarity, undefined);
  assert.equal(r.cookie, '');
  // 對照：同樣條件把開關打開（只在測試記憶體）就會載入 → 證明上面是開關造成，不是條件不足
  const on = runClarity(clarityEnabledForTest(CLARITY));
  assert.equal(on.inserted.filter((s) => /clarity\.ms/.test(String(s))).length, 1);
});

test('A1-CL-02 開關只有字面 true 才開啟；缺少、拼錯或其他值一律停用；release-gate 能辨識', async () => {
  const { clarityLaunch } = await gate();
  assert.deepEqual(clarityLaunch(ROOT), { enabled: false, guarded: true });
  for (const bad of ["'true'", '1', '"yes"', 'null', 'undefined']) {
    const r = runClarity(CLARITY.replace('var CLARITY_LAUNCH = false;', `var CLARITY_LAUNCH = ${bad};`));
    assert.deepEqual(r.inserted, [], bad);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c24a1-cl-'));
  try {
    fs.mkdirSync(path.join(dir, 'assets', 'js'), { recursive: true });
    const put = (s) => fs.writeFileSync(path.join(dir, 'assets', 'js', 'clarity.js'), s);
    put(CLARITY.replace('var CLARITY_LAUNCH = false;', 'var CLARITY_LAUNCH = true;'));
    assert.deepEqual(clarityLaunch(dir), { enabled: true, guarded: true });
    put(CLARITY.replace('  if (CLARITY_LAUNCH !== true) return;\n', ''));
    assert.equal(clarityLaunch(dir).enabled, null, '沒有守門 → 無法確認停用（fail-closed）');
    put(CLARITY.replace('var CLARITY_LAUNCH = false;', ''));
    assert.equal(clarityLaunch(dir).enabled, null, '缺少開關 → 無法確認停用');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('A1-CL-03 不預先連線 Clarity；GAME／3D 不載入 Clarity；遮罩保留', () => {
  const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html')).concat(['intro/index.html', 'game/index.html', 'clinic/index.html']);
  for (const f of pages) assert.doesNotMatch(read(f), /<link[^>]*(?:preconnect|dns-prefetch|preload)[^>]*clarity/i, f);
  for (const f of ['game/index.html', 'clinic/index.html']) assert.doesNotMatch(read(f), /clarity\.js|clarity\.ms/, f);
  for (const f of FORMS) assert.match(read(f), /<form [^>]*data-clarity-mask="true"/, `${f} 遮罩保留`);
  assert.match(CLARITY, /PROJECT_ID = 'yohi4nm3vo'/, '程式保留（未刪除）');
});

test('A1-CL-04 R8：Clarity 停用時不要求 Clarity 服務商證據，但 GA4、日誌、法律、Owner 仍要求；發布策略已登錄 Owner 核准', async () => {
  const { runGate } = await gate();
  const r8 = runGate(ROOT, { mode: 'release' }).results.find((r) => r.id === 'R8');
  const t = r8.errors.join('\n');
  assert.equal(r8.fail, true);
  assert.doesNotMatch(t, /R8-PROVIDER-CLARITY/);
  // Owner 2026-12-19：GA4 啟用 → R8-PROVIDER-GA4 依 requiredWhen 恢復為必要（見 A2-GA4-03／04）；日誌、法律、Owner 仍要求
  assert.match(t, /R8-PROVIDER-GA4/);
  for (const id of ['R8-INFRA-LOGS', 'R8-LEGAL', 'R8-OWNER']) assert.match(t, new RegExp(id), id);
  assert.doesNotMatch(t, /R8-CLARITY-LAUNCH-STRATEGY/);
  const ev = JSON.parse(read('scripts/release-evidence.json')).items;
  const c = ev.find((i) => i.id === 'R8-PROVIDER-CLARITY');
  assert.equal(c.requiredWhen, 'clarity-enabled');
  assert.equal(c.status, 'EVIDENCE_PENDING', '未來啟用清冊仍保留');
});

test('A1-POL-01 政策、三張表單告知、同意面板：Clarity 寫成「目前未啟用」，不再用現行式宣稱使用；GA4 揭露保留；三份告知一致', () => {
  const pp = read('privacy.html');
  assert.match(pp, /Microsoft Clarity 目前未啟用/);
  assert.doesNotMatch(pp, /並使用 Microsoft Clarity 了解頁面使用情形|本網站使用 Microsoft Clarity/);
  // Owner 2026-12-19：GA4 啟用（僅同意後），政策、告知、面板改為使用中寫法；不得出現 GA4「目前未啟用」
  assert.match(pp, /Google Analytics 使用中<\/strong>：[^<]*您進入網站時即會載入[^<]*「Cookie 設定」關閉/);   // Owner 2026-12-29：告知型
  assert.doesNotMatch(pp, /Google Analytics 目前未啟用/);
  const notice = (f) => (read(f).match(/<ul[^>]*data-privacy-notice="c19"[\s\S]*?<\/ul>/) || [''])[0].replace(/\s+/g, ' ');   // 各頁縮排不同：比較正規化後的內容（同 G12）
  const n0 = notice(FORMS[0]);
  assert.match(n0, /本網站使用 Google Analytics 網站分析服務，預設啟用，您可隨時透過頁尾「Cookie 設定」關閉（Microsoft Clarity 目前未啟用）/);
  for (const f of FORMS.slice(1)) assert.equal(notice(f), n0, f);
  assert.match(read('assets/js/consent.js'), /本網站使用 Google Analytics 統計網站流量（不含表單內容），預設啟用；取消勾選並儲存即可關閉。Microsoft Clarity 目前未啟用。/);   // Owner 2026-12-29：告知型
});

/* ---------------- RC-C24-CLEAN-BUILD-001 ---------------- */

test('A1-RC-01 G14／R10：引用不存在 → G14 擋；引用未提交或預覽限定 → R10 擋；目前開發樹 G14 通過、R10 只列 26 個預覽限定檔', async () => {
  const { runGate, localReferences } = await gate();
  const out = runGate(ROOT, { mode: 'release' }).results;
  assert.equal(out.find((r) => r.id === 'G14').errors.length, 0);
  const r10 = out.find((r) => r.id === 'R10').errors;
  // C24 ADDENDUM-02：15 張產品素材全部以正式版合成資料重拍並提交 → 官網引用已無未提交或預覽限定檔（重建後尚未提交的 GAME／3D 建置檔仍會被列出）
  const site = r10.filter((e) => !/^(game|clinic)\/index\.html：/.test(e));
  assert.equal(site.length, 0);
  for (const e of site) assert.match(e, /^system\.html：引用的檔案未提交（發布樹不會有） assets\/img\/v2\//);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c24a1-ref-'));
  try {
    fs.mkdirSync(path.join(dir, 'assets', 'css'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'a.html'), '<img src="assets/x.png"><a href="/missing.html">x</a><a href="https://example.invalid/y.png">y</a><a href="/products">r</a><img srcset="assets/x.png 1x, assets/x2.png 2x">');
    fs.writeFileSync(path.join(dir, 'assets', 'x.png'), '');
    fs.writeFileSync(path.join(dir, 'assets', 'css', 's.css'), '.a{background:url("../gone.png")}');
    const refs = localReferences(dir, ['a.html', 'assets/x.png', 'assets/css/s.css']).map((r) => r.file).sort();
    assert.deepEqual(refs, ['assets/gone.png', 'assets/x.png', 'assets/x.png', 'assets/x2.png', 'missing.html'].sort());
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/* ---------------- UI-C24-CONSENT-BLOCKING-001／OD-C24-03（建置檔） ---------------- */

test('A1-APP-01 GAME／3D 建置檔：面板出現時應用程式讓出高度（--consent-h），不使用透明面板攔截', () => {
  for (const app of ['game', 'clinic']) {
    const js = bundles(app);
    const css = fs.readdirSync(path.join(ROOT, app, 'assets')).filter((f) => f.endsWith('.css')).map((f) => read(`${app}/assets/${f}`)).join('\n');
    assert.ok(js.includes('--consent-h'), `${app} js`);
    assert.match(css, /#app[^{}]*\{bottom:\s*var\(--consent-h,\s*0px\)/, `${app} css`);
    assert.doesNotMatch(css, /\.consent[^{}]*\{[^}]*pointer-events:\s*none/, `${app} 不用 pointer-events 穿透`);
  }
});

test('A1-APP-02 OD-C24-03：GAME 不再顯示採購申請／進貨／採購簽核；3D 不再展示採購申請單、進貨單、採購退貨單，也不概括宣稱「以上皆為正式版已提供的功能」', () => {
  const game = bundles('game').replace(/C24 ADDENDUM-01（OD-C24-03 方案 A）：[^'"`]*/g, '');   // 去掉不顯示的內部稽核註記
  assert.doesNotMatch(game, /提出採購申請|帶入採購申請|採購申請單|進貨驗收|耗材採購（示範）|庫存採購/);
  assert.match(game, /庫存管理/);
  const clinic = bundles('clinic');
  assert.doesNotMatch(clinic, /'採購申請單'|"採購申請單"|`採購申請單`|title:"進貨單"|採購退貨單|採購分析|採購趨勢|正式版已提供的功能/);
  assert.match(clinic, /功能介紹與示意情境/);
});

test('A1-APP-03 撤回不重新載入只限 GAME／3D（data-consent-reload="off"）；官網原生頁維持重新載入', () => {
  for (const app of ['game', 'clinic']) assert.match(read(`${app}/index.html`), /<html lang="zh-Hant" data-consent-reload="off">/, app);
  const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html')).concat(['intro/index.html']);
  for (const f of pages) assert.doesNotMatch(read(f), /data-consent-reload/, f);
  const c = read('assets/js/consent.js');
  assert.match(c, /getAttribute\('data-consent-reload'\) === 'off'/);
  assert.match(c, /if \(!keep\) \{ try \{ window\.location\.reload\(\); \}/);
});
