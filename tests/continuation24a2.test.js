/* =====================================================================
   ClinicOS 官網 — CONTINUATION-24 ADDENDUM-02（OD-C24-FAST-02 GA4 首發備援 → Owner D-7 首發直接停用）
   - ga4.js 單一發布開關 GA4_LAUNCH：只有字面 true 才可能載入；缺少、拼錯或其他值一律停用
   - 停用時：正式網域＋已同意＋網址已清理，仍不載入 gtag.js、不送 page_view 與事件、不建立 dataLayer 設定
   - Owner D-7（2026-12-18）：出貨值改為 false（與 Clarity 一同停用）；啟用時的保護（ON 分支）仍以測試環境開啟驗證
   - release-gate 能辨識開關；GA4 專屬證據只在開啟時列入，R8 其餘條件照常擋下
   vm 替身；合成資料；不連網。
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
const { URL_GUARD_SRC, attachHistory } = require('./url-guard-harness.js');
const GA4 = read('assets/js/ga4.js');
const ON = 'var GA4_LAUNCH = true;';
const OFF = 'var GA4_LAUNCH = false;';
const GA4_ON = GA4.replace(OFF, ON);

function run(ga4src) {
  const inserted = [];
  const ls = new Map([['clinicos_consent_v1', JSON.stringify({ v: 1, policy: '2026-12-c23', analytics: 'granted', ts: Date.now() })]]);
  const win = {
    location: { hostname: 'clinicos.com.tw', href: 'https://clinicos.com.tw/game/?mode=three', pathname: '/game/', search: '?mode=three', hash: '', reload() {} },
    localStorage: { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener() {},
  };
  attachHistory(win, {});
  const insert = (el) => inserted.push(el.src);
  const doc = { readyState: 'loading', addEventListener() {}, cookie: '', referrer: '', head: { appendChild: insert }, documentElement: { appendChild: insert },
    createElement: (t) => ({ tag: t }), querySelector: () => null };
  const ctx = vm.createContext({ window: win, document: doc, URL, URLSearchParams, Date, Object, Array, String, JSON, Math });
  for (const s of [read('assets/js/consent.js'), URL_GUARD_SRC, ga4src]) vm.runInContext(s, ctx);
  const ev = win.ClinicOSAnalytics && win.ClinicOSAnalytics.event('start_game', {});
  return { inserted, dataLayer: win.dataLayer, enabled: win.ClinicOSAnalytics && win.ClinicOSAnalytics.enabled, launch: win.ClinicOSAnalytics && win.ClinicOSAnalytics.launch, ev, cookie: doc.cookie };
}

test('A2-GA4-01 D-7：出貨值為 false（首發停用）；已同意＋正式網域也不載入；開關仍在 start() 第一個條件；改回 true 時原行為不變（載入一次）', () => {
  assert.ok(GA4.includes(OFF) && !GA4.includes(ON));
  assert.match(GA4, /if \(GA4_LAUNCH !== true \|\| started \|\| !hostAllowed/);
  const shipped = run(GA4);
  assert.deepEqual(shipped.inserted, []);
  assert.equal(shipped.dataLayer, undefined);
  assert.equal(shipped.launch, false);
  const on = run(GA4_ON);
  assert.equal(on.inserted.filter((s) => /googletagmanager/.test(String(s))).length, 1, 'ON 分支：已同意＋正式網域載入一次');
  assert.equal(on.launch, true);
});

test('A2-GA4-02 任何非 true 值：正式網域＋已同意（GAME 頁）仍不載入 gtag.js、沒有 dataLayer、不送事件、不設 Cookie；API 仍在（網站不壞）', () => {
  for (const v of ['false', "'true'", '1', 'null', 'undefined']) {
    const r = run(GA4_ON.replace(ON, `var GA4_LAUNCH = ${v};`));
    assert.deepEqual(r.inserted, [], v);
    assert.equal(r.dataLayer, undefined, v);
    assert.equal(r.enabled, false, v);
    assert.equal(r.cookie, '', v);
  }
});

test('A2-GA4-03 release-gate 辨識 GA4 開關（目前 OFF）；缺少守門或開關 → 無法確認（fail-closed）；GA4 專屬證據 requiredWhen = ga4-enabled', async () => {
  const { ga4Launch } = await gate();
  assert.deepEqual(ga4Launch(ROOT), { enabled: false, guarded: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c24a2-ga4-'));
  try {
    fs.mkdirSync(path.join(dir, 'assets', 'js'), { recursive: true });
    const put = (s) => fs.writeFileSync(path.join(dir, 'assets', 'js', 'ga4.js'), s);
    put(GA4_ON);
    assert.deepEqual(ga4Launch(dir), { enabled: true, guarded: true });
    put(GA4_ON.replace('GA4_LAUNCH !== true || ', ''));
    assert.equal(ga4Launch(dir).enabled, null);
    put(GA4_ON.replace(ON, ''));
    assert.equal(ga4Launch(dir).enabled, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const ev = JSON.parse(read('scripts/release-evidence.json')).items;
  for (const id of ['R8-PROVIDER-GA4', 'R2-GA4-ADMIN']) assert.equal(ev.find((i) => i.id === id).requiredWhen, 'ga4-enabled', id);
});

test('A2-GA4-04 D-7：GA4 關閉時 GA4 專屬證據不列入，但 R8 其餘條件（日誌、法律、Owner）照常擋下，R8 不得整體 PASS', async () => {
  const { runGate } = await gate();
  const out = runGate(ROOT, { mode: 'release' }).results;
  const r8 = out.find((r) => r.id === 'R8');
  assert.doesNotMatch(r8.errors.join('\n'), /R8-PROVIDER-GA4/);
  assert.doesNotMatch(out.find((r) => r.id === 'R2E').errors.join('\n'), /R2-GA4-ADMIN/);
  assert.ok(r8.errors.length > 0);
  assert.match(r8.errors.join('\n'), /R8-INFRA-LOGS|R8-LEGAL|R8-OWNER/);
});

test('A2-D7-01 site.js 廣告來源紀錄：GA4 與 Clarity 首發都停用時，即使已同意也不建立；任一啟用才恢復', () => {
  const site = read('assets/js/site.js');
  assert.match(site, /function analyticsLaunched\(\)/);
  assert.match(site, /state\(\) === 'granted'\) && analyticsLaunched\(\)/);
  assert.match(read('assets/js/clarity.js'), /window\.ClinicOSClarityLaunch = CLARITY_LAUNCH === true;[^\n]*\r?\n\s*if \(CLARITY_LAUNCH !== true\) return;/);
});

test('A2-D10-01 Owner D-10：首發不主動跳出 Cookie 面板（AUTO_PROMPT = false），頁尾入口保留；未顯示不等於同意；遊戲邀請只在面板會主動顯示時延後', () => {
  const c = read('assets/js/consent.js');
  assert.match(c, /var AUTO_PROMPT = false;/);
  assert.match(c, /if \(AUTO_PROMPT === true && state\(\) === 'unknown'\) open\(false\);/);
  assert.match(c, /closest\('\[data-consent-open\]'\)/);
  assert.match(c, /autoPrompt: AUTO_PROMPT === true/);
  assert.match(read('assets/js/site.js'), /ClinicOSConsent\.autoPrompt === true && window\.ClinicOSConsent\.state\(\) === 'unknown'\) return;/);
  for (const f of ['index.html', 'contact.html', 'privacy.html']) assert.match(read(f), /data-consent-open/, `${f} 頁尾入口`);
});
