'use strict';
/* =====================================================================
   ClinicOS 官網 — 表單廣告來源（source 欄位）伺服器端最小化
   C23 ADDENDUM-04（OD-A3-07）：前端已只送受控來源，但不能只依賴前端；
   任何人都可以直接呼叫 /api/contact，所以伺服器在寫進 LINE／Email 內部通知前再整理一次：

   - 只保留 utm_source／utm_medium／utm_campaign（值不在受控清冊內一律 other，不保留原始字串）、
     到達頁與目前頁面的路徑（只限路徑字元，不含查詢參數）、建立日期（YYYY-MM-DD）。
   - utm_term、utm_content、點擊識別碼、完整網址、referrer 與任何其他欄位或自由文字一律丟棄。
   - 沒有任何受控來源參數時回傳空字串（通知顯示「未填寫」）。
   - 只整理、不拒絕：來源欄位不影響表單是否成功送出（長度上限仍由 CONTACT_FIELDS 檢查）。

   受控清冊必須與 assets/js/url-guard.js 的 CONTROLLED 完全相同（C23 ADDENDUM-05 起由 ga4.js 移入；tests/continuation23-a4.test.js 會比對）。
   活動代碼清冊只有 Owner 2026-12-29 核准的 clinicos（FB 廣告）；其他 utm_campaign 一律為 other。
   ===================================================================== */

const UTM_KEYS = Object.freeze(['utm_source', 'utm_medium', 'utm_campaign']);
const CONTROLLED = Object.freeze({
  utm_source: Object.freeze(['google', 'facebook', 'instagram', 'line', 'youtube', 'threads', 'linkedin', 'newsletter', 'email', 'stephen', 'clinicos', 'qr']),
  utm_medium: Object.freeze(['cpc', 'ppc', 'paid_social', 'social', 'email', 'referral', 'organic', 'display', 'video', 'qr', 'offline', 'sms']),
  utm_campaign: Object.freeze(['clinicos']),   // Owner 2026-12-29：FB 廣告活動代碼
});
const PATH_PATTERN = /^\/[a-z0-9\-_.\/]{0,80}$/i;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const GROUP_ORDER = Object.freeze(['utm_source', 'utm_medium', 'utm_campaign', 'landing', 'at']);

function controlledUtm(key, value) {
  if (typeof value !== 'string' || value.trim() === '') return '';
  const v = value.trim().toLowerCase();
  return CONTROLLED[key].includes(v) ? v : 'other';
}

/* 一組「k=v; k=v」→ 只留核准欄位，依固定順序輸出；同一欄位重複時只採第一個 */
function normalizeGroup(text) {
  const kept = {};
  for (const pair of String(text).split(';')) {
    const i = pair.indexOf('=');
    if (i < 1) continue;
    const key = pair.slice(0, i).trim().toLowerCase();
    const value = pair.slice(i + 1).trim();
    if (!value || Object.prototype.hasOwnProperty.call(kept, key)) continue;
    if (UTM_KEYS.includes(key)) kept[key] = controlledUtm(key, value);
    else if (key === 'landing' && PATH_PATTERN.test(value)) kept[key] = value;
    else if (key === 'at' && DATE_PATTERN.test(value)) kept[key] = value;
  }
  const hasUtm = UTM_KEYS.some((k) => kept[k]);
  return hasUtm ? GROUP_ORDER.filter((k) => kept[k]).map((k) => `${k}=${kept[k]}`).join('; ') : '';
}

/**
 * 整理前端送來的 source（格式：「最近一次 | first: 第一次 | page=/目前頁面」）。
 * 回傳只含受控內容的一行文字；沒有受控來源時回傳 ''。
 */
function normalizeSource(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return '';
  let last = null;
  let first = null;
  let page = null;
  for (const seg of raw.split('|').map((s) => s.trim()).filter(Boolean)) {
    if (/^first:/i.test(seg)) { if (first === null) first = normalizeGroup(seg.replace(/^first:/i, '')); continue; }
    if (/^page=/i.test(seg)) { const v = seg.slice(5).trim(); if (page === null && PATH_PATTERN.test(v)) page = v; continue; }
    if (last === null) last = normalizeGroup(seg);
  }
  const parts = [];
  if (last) parts.push(last);
  if (first && first !== last) parts.push(`first: ${first}`);
  if (!parts.length) return '';
  if (page) parts.push(`page=${page}`);
  return parts.join(' | ');
}

module.exports = { UTM_KEYS, CONTROLLED, controlledUtm, normalizeSource };
