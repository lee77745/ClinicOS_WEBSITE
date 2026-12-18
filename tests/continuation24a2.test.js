/* =====================================================================
   ClinicOS 官網 — CONTINUATION-24 ADDENDUM-02（OD-C24-FAST-02 GA4 首發備援）
   - ga4.js 單一發布開關 GA4_LAUNCH：只有字面 true 才可能載入；缺少、拼錯或其他值一律停用
   - 停用時：正式網域＋已同意＋網址已清理，仍不載入 gtag.js、不送 page_view 與事件、不建立 dataLayer 設定
   - 目前出貨值維持 true（§21：GA4 證據仍可在其他前置工作期間取得）；release-gate 能辨識開關，GA4 專屬證據只在開啟時列入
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
  return { inserted, dataLayer: win.dataLayer, enabled: win.ClinicOSAnalytics && win.ClinicOSAnalytics.enabled, ev, cookie: doc.cookie };
}

test('A2-GA4-01 出貨值目前為 true（未提前切換）；開關在 start() 的第一個條件', () => {
  assert.ok(GA4.includes(ON));
  assert.match(GA4, /if \(GA4_LAUNCH !== true \|\| started \|\| !hostAllowed/);
  const r = run(GA4);
  assert.equal(r.inserted.filter((s) => /googletagmanager/.test(String(s))).length, 1, '目前行為不變：已同意＋正式網域載入一次');
});

test('A2-GA4-02 切到 false 或任何非 true 值：正式網域＋已同意（GAME 頁）仍不載入 gtag.js、沒有 dataLayer、不送事件、不設 Cookie；API 仍在（網站不壞）', () => {
  for (const v of ['false', "'true'", '1', 'null', 'undefined']) {
    const r = run(GA4.replace(ON, `var GA4_LAUNCH = ${v};`));
    assert.deepEqual(r.inserted, [], v);
    assert.equal(r.dataLayer, undefined, v);
    assert.equal(r.enabled, false, v);
    assert.equal(r.cookie, '', v);
  }
});

test('A2-GA4-03 release-gate 辨識 GA4 開關；缺少守門或開關 → 無法確認（fail-closed）；GA4 專屬證據 requiredWhen = ga4-enabled', async () => {
  const { ga4Launch } = await gate();
  assert.deepEqual(ga4Launch(ROOT), { enabled: true, guarded: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c24a2-ga4-'));
  try {
    fs.mkdirSync(path.join(dir, 'assets', 'js'), { recursive: true });
    const put = (s) => fs.writeFileSync(path.join(dir, 'assets', 'js', 'ga4.js'), s);
    put(GA4.replace(ON, 'var GA4_LAUNCH = false;'));
    assert.deepEqual(ga4Launch(dir), { enabled: false, guarded: true });
    put(GA4.replace('GA4_LAUNCH !== true || ', ''));
    assert.equal(ga4Launch(dir).enabled, null);
    put(GA4.replace(ON, ''));
    assert.equal(ga4Launch(dir).enabled, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const ev = JSON.parse(read('scripts/release-evidence.json')).items;
  for (const id of ['R8-PROVIDER-GA4', 'R2-GA4-ADMIN']) assert.equal(ev.find((i) => i.id === id).requiredWhen, 'ga4-enabled', id);
});

test('A2-GA4-04 GA4 開啟時 GA4 證據仍是發布必要條件（R2E、R8 照常擋下）', async () => {
  const { runGate } = await gate();
  const out = runGate(ROOT, { mode: 'release' }).results;
  assert.match(out.find((r) => r.id === 'R8').errors.join('\n'), /R8-PROVIDER-GA4/);
  assert.match(out.find((r) => r.id === 'R2E').errors.join('\n'), /R2-GA4-ADMIN/);
});
