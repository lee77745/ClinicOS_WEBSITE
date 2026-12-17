'use strict';
/* =====================================================================
   C23 ADDENDUM-05 測試輔助（不是測試檔）：在 vm 替身 window 上提供 History API 替身，並載入 assets/js/url-guard.js。
   ga4.js／clarity.js 自 ADDENDUM-05 起必須先有 url-guard.js 完成網址清理才會啟動，
   既有測試的替身環境因此需要先執行本模組（測試斷言本身不變）。
   ===================================================================== */
const fs = require('node:fs');
const path = require('node:path');

const URL_GUARD_SRC = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'url-guard.js'), 'utf8');

/**
 * 為替身 window 加上 history。opts.throws：replaceState 拋出例外；opts.noop：呼叫成功但網址沒有改變（驗證失敗情境）。
 * 回傳 replaceState 呼叫紀錄。
 */
function attachHistory(win, opts = {}) {
  const calls = [];
  const loc = win.location;
  win.history = {
    state: opts.state === undefined ? null : opts.state,
    length: 1,
    replaceState(state, title, url) {
      calls.push({ state, url });
      if (opts.throws) throw new Error('SecurityError (synthetic)');
      if (opts.noop) return;
      const u = new URL(url, loc.href);
      loc.href = u.href;
      if ('pathname' in loc) loc.pathname = u.pathname;
      if ('search' in loc) loc.search = u.search;
      if ('hash' in loc) loc.hash = u.hash;
      this.state = state;
    },
  };
  return calls;
}

/**
 * C24 ADDENDUM-01（OD-C24-02）：clarity.js 首發停用（CLARITY_LAUNCH = false）。既有測試要驗證「未來啟用時」的同意、網址與 referrer 行為，
 * 只在測試記憶體中把開關改成 true；開關不存在就丟出例外（避免測試默默失效）。正式檔案不變。
 */
function clarityEnabledForTest(src) {
  const off = 'var CLARITY_LAUNCH = false;';
  if (!src.includes(off)) throw new Error('clarity.js 找不到首發停用開關');
  return src.replace(off, 'var CLARITY_LAUNCH = true;');
}

module.exports = { URL_GUARD_SRC, attachHistory, clarityEnabledForTest };
