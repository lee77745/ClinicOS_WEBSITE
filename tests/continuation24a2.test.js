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
const GA4_OFF = GA4.replace(ON, OFF);   // Owner 2026-12-19：出貨值改為 true；OFF 分支（緊急停用）以測試環境切換驗證

function run(ga4src) {
  const inserted = [];
  const ls = new Map([['clinicos_consent_v1', JSON.stringify({ v: 1, policy: '2026-12-v2ga4', analytics: 'granted', ts: Date.now() })]]);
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

test('A2-GA4-01 Owner 2026-12-19：出貨值為 true（GA4 啟用）；已同意＋正式網域載入一次；開關仍在 start() 第一個條件；改為 false（緊急停用）時不載入', () => {
  assert.ok(GA4.includes(ON) && !GA4.includes(OFF));
  assert.match(GA4, /if \(GA4_LAUNCH !== true \|\| started \|\| !hostAllowed/);
  const shipped = run(GA4);
  assert.equal(shipped.inserted.filter((s) => /googletagmanager/.test(String(s))).length, 1, '出貨：已同意＋正式網域載入一次');
  assert.equal(shipped.launch, true);
  const off = run(GA4_OFF);
  assert.deepEqual(off.inserted, []);
  assert.equal(off.dataLayer, undefined);
  assert.equal(off.launch, false);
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

test('A2-GA4-03 release-gate 辨識 GA4 開關（目前 ON）；缺少守門或開關 → 無法確認（fail-closed）；GA4 專屬證據 requiredWhen = ga4-enabled', async () => {
  const { ga4Launch } = await gate();
  assert.deepEqual(ga4Launch(ROOT), { enabled: true, guarded: true });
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

test('A2-GA4-04 Owner 2026-12-19：GA4 啟用時 GA4 專屬證據（R8-PROVIDER-GA4、R2-GA4-ADMIN）恢復為必要並擋下 release；R8 其餘條件照常擋下', async () => {
  const { runGate } = await gate();
  const out = runGate(ROOT, { mode: 'release' }).results;
  const r8 = out.find((r) => r.id === 'R8');
  assert.match(r8.errors.join('\n'), /R8-PROVIDER-GA4/);
  assert.match(out.find((r) => r.id === 'R2E').errors.join('\n'), /R2-GA4-ADMIN/);
  assert.ok(r8.errors.length > 0);
  assert.match(r8.errors.join('\n'), /R8-INFRA-LOGS|R8-LEGAL|R8-OWNER/);
});

test('A2-D7-01 site.js 廣告來源紀錄：Owner 2026-12-19 維持 D-11 停用，GA4 啟用後即使已同意也不建立（analyticsLaunched 固定 false）', () => {
  const site = read('assets/js/site.js');
  assert.match(site, /function analyticsLaunched\(\) \{\r?\n[^\n]*\r?\n\s*return false;\r?\n\s*\}/);
  assert.match(site, /state\(\) === 'granted'\) && analyticsLaunched\(\)/);
  assert.match(read('assets/js/clarity.js'), /window\.ClinicOSClarityLaunch = CLARITY_LAUNCH === true;[^\n]*\r?\n\s*if \(CLARITY_LAUNCH !== true\) return;/);
});

test('A2-D10-01 Owner 2026-12-29（告知型）：首次進站顯示告知一次（AUTO_PROMPT = true），按「知道了」後不再顯示且不寫成同意；頁尾入口保留；遊戲邀請在告知待處理時延後', () => {
  const c = read('assets/js/consent.js');
  assert.match(c, /var AUTO_PROMPT = true;/);
  assert.match(c, /if \(AUTO_PROMPT === true && state\(\) === 'unknown' && !\(NOTICE_MODE === true && noticeAcked\(\)\)\) open\(false\);/);
  assert.match(c, /closest\('\[data-consent-open\]'\)/);
  assert.match(c, /autoPrompt: AUTO_PROMPT === true/);
  assert.match(c, /function ackNotice\(\) \{[\s\S]*?NOTICE_KEY[\s\S]*?close\(\);\r?\n  \}/);
  assert.doesNotMatch(c.match(/function ackNotice\(\) \{[\s\S]*?\r?\n  \}/)[0], /save\(|grant\(/, '知道了不等於同意');
  assert.match(read('assets/js/site.js'), /typeof cs\.promptPending === 'function' \? cs\.promptPending\(\)/);
  for (const f of ['index.html', 'contact.html', 'privacy.html']) assert.match(read(f), /data-consent-open/, `${f} 頁尾入口`);
});
