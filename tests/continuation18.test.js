/* =====================================================================
   ClinicOS 官網 — CONTINUATION-18 產品宣稱一致性（只讀靜態檔案）
   OD-15：正式版採購／進貨頁仍為示範資料（中央 WEB-ELIG-01 F-09b），官網不宣稱庫存採購／進貨；
          已驗證的庫存管理（品項、領用、盤點）保留。
   OD-16：醫師電子簽署（T11b）在正式版尚未啟用，官網不宣稱醫師簽名；顧客簽名相關功能保留。
   products.html 已由 RETIRED_PAGES 301 轉址（訪客看不到），不在掃描範圍。
   ===================================================================== */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const RETIRED = new Set(['products.html', 'solutions.html', 'faq.html', 'platform.html', 'method.html', 'why-clinicos.html']);
const PAGES = [
  ...fs.readdirSync(ROOT).filter((f) => f.endsWith('.html') && !RETIRED.has(f)),
  'intro/index.html',
];
/* 頁面文字（含 meta、JSON-LD），去掉圖片替代文字：預覽限定截圖的 alt 必須如實描述畫面，另由 PS-03 確認已限制 */
const claimText = (html) => html.replace(/\salt="[^"]*"/g, '');

test('PC-01 公開頁面不再宣稱庫存採購／進貨流程', () => {
  const words = /庫存採購|採購與收貨|採購管理|進貨管理|採購單|進貨單|請購|供應商採購|進貨/;
  for (const f of PAGES) {
    const m = claimText(read(f)).match(words);
    assert.equal(m, null, `${f} 仍含「${m && m[0]}」`);
  }
});

test('PC-02 已驗證的庫存管理保留（首頁描述、首頁內文、系統介紹、廣告頁）', () => {
  const home = read('index.html');
  assert.equal((home.match(/營收分析、庫存管理及臨床影像管理/g) || []).length, 5, 'description／og／twitter／JSON-LD／內文 共 5 處');
  assert.match(home, /<li>庫存管理與經營分析<\/li>/);
  assert.match(read('system.html'), /<h4 class="v2-feat__name">庫存管理<\/h4>\s*<p class="v2-feat__desc">品項、領用與盤點；用掉的東西也有人管。<\/p>/);
  assert.match(read('intro/index.html'), /<h3 class="v2-feat__name">庫存管理<\/h3><p class="v2-feat__desc">品項、領用與盤點，用掉的東西也有人管。<\/p>/);
});

test('PS-01 公開頁面不宣稱醫師簽署的法律效力（C24 A2 Owner D-4 取代 OD-16：只描述已驗證能力）', () => {
  const words = /具(備|有)?法律效力|等同.{0,4}親筆|符合.{0,10}(電子簽章|法規)|以本人身分簽名|永久不可修改/;
  for (const f of PAGES) {
    const m = claimText(read(f)).match(words);
    assert.equal(m, null, `${f} 仍含「${m && m[0]}」`);
  }
});

test('PS-02 醫師治療紀錄（T11）採 D-4 已驗證文字，顧客簽名相關功能保留', () => {
  const sys = read('system.html');
  assert.match(sys, /data-feature="T11">醫師治療紀錄<\/h4>\s*<p class="v2-feat__desc">醫師在平板上完成治療紀錄後，以本人密碼確認醫師簽署；簽署後該版本改為唯讀，修改需建立修訂並重新簽署。<\/p>/);
  assert.match(sys, /data-feature="T04 T05">電子同意書與電子簽名<\/h4>/);
  assert.match(sys, /標註施作部位、治療紀錄、耗療簽名扣堂。/);
  assert.match(read('day-to-day.html'), /data-feature="T11">醫師治療紀錄<\/h3>\s*<p class="v2-feat__desc">醫師在平板上完成治療紀錄後，以本人密碼確認醫師簽署；簽署後該版本改為唯讀，修改需建立修訂並重新簽署。<\/p>/);
  assert.match(read('day-to-day.html'), /data-feature="T05">電子簽名<\/h3>/);
  assert.match(read('day.html'), /醫師在平板上的人體圖標註施作部位，留下治療紀錄。<\/span>/);
});

test('PS-03 tab-doctor-record 改為正式版實拍（含真實醫師簽署列，Owner D-2），不再是預覽限定', () => {
  assert.doesNotMatch(read('system.html'), /tab-doctor-record-800\.jpg"[^>]*data-asset-use="preview-only"/);
});

test('PS-04 功能清冊 T11 說明採 D-4 已驗證文字，狀態值不變', () => {
  const cfg = JSON.parse(read('scripts/feature-status.json'));
  const t11 = cfg.tablet14.items.find((it) => it.id === 'T11');
  assert.ok(t11.desc.startsWith('醫師在平板上完成治療紀錄後，以本人密碼確認醫師簽署；簽署後該版本改為唯讀，修改需建立修訂並重新簽署。'));
  assert.equal(t11.statusKey, 'tablet');
  assert.equal(cfg.features.tablet.status, 'uat');
  assert.equal(cfg.features['tablet.transfer'].status, 'dev');
});
