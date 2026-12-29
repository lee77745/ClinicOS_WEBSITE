/* =====================================================================
   ClinicOS 官網 — FB 廣告量測（Owner 2026-12-29）
   - contact_click 事件：白名單（method line／form、placement 固定代碼），site.js 在諮詢與 LINE 連結點擊時送出
   - LINE 按鈕：手機章節頁底部翻頁列（mobile_line）、手機獨立底部列（mobile_line）、桌機固定左下（desktop_line，≥ 900px）
   只讀靜態檔案＋vm 替身；不連網。
   ===================================================================== */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SITE = read('assets/js/site.js');

test('FB-01 contact_click 在 GA4 白名單：method 只收 line／form，placement 只收固定代碼；其他參數與自由文字丟棄', () => {
  const ctx = vm.createContext({ window: { location: { hostname: 'localhost', href: 'http://localhost/' } }, document: { querySelector: () => null }, URL, Object, Array, String, JSON, Date });
  vm.runInContext(read('assets/js/ga4.js'), ctx);
  const s = ctx.window.ClinicOSAnalytics.sanitize;
  assert.deepEqual({ ...s('contact_click', { method: 'line', placement: 'mobile_line' }) }, { method: 'line', placement: 'mobile_line' });
  assert.deepEqual({ ...s('contact_click', { method: 'form', placement: 'header' }) }, { method: 'form', placement: 'header' });
  assert.deepEqual({ ...s('contact_click', { method: 'phone', placement: '王小姐 0912', name: 'x' }) }, {});
});

test('FB-02 site.js：LINE 連結送 click_line＋contact_click(line)；諮詢連結送 click_demo＋contact_click(form)；placement 用 data-cta', () => {
  assert.match(SITE, /track\('click_line'\);\r?\n\s*track\('contact_click', \{ method: 'line', placement: a\.getAttribute\('data-cta'\) \|\| 'other' \}\);/);
  assert.match(SITE, /track\('click_demo', \{ cta: [^\n]*\r?\n\s*track\('contact_click', \{ method: 'form', placement: a\.getAttribute\('data-cta'\) \|\| 'other' \}\);/);
});

test('FB-03 LINE 按鈕：章節頁翻頁列與獨立底部列都有 LINE（mobile_line），桌機固定左下 desktop_line；頁首 CTA 補 data-cta=header', () => {
  assert.match(SITE, /lineInline\.setAttribute\('data-cta', 'mobile_line'\)/);
  assert.match(SITE, /class="v2-mcta__line" data-cta="mobile_line"/);
  assert.match(SITE, /dline\.setAttribute\('data-cta', 'desktop_line'\)/);
  assert.match(SITE, /headerCta\.setAttribute\('data-cta', 'header'\)/);
  for (const m of SITE.matchAll(/(?:lineInline|dline)\.href = ([A-Z_]+);/g)) assert.equal(m[1], 'OFFICIAL_LINE');
  assert.match(SITE, /var OFFICIAL_LINE = 'https:\/\/lin\.ee\/sp5MbgH';/);
  const css = read('assets/css/v2.css');
  assert.match(css, /\.v2-dline \{ display: none; \}/, '預設（手機）不顯示桌機按鈕');
  assert.match(css, /@media \(min-width: 900px\) \{\r?\n  \.v2-dline \{\r?\n    position: fixed;/);
  assert.match(css, /body\.v2-form-in-view \.v2-dline \{ opacity: 0; visibility: hidden; pointer-events: none; \}/, '表單在畫面上時讓開');
});
