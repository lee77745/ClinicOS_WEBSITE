/* =====================================================================
   ClinicOS 官網 — C23 FINAL-UAT-CLOSEOUT（只讀靜態檔案）
   UI-WEBSITE-TABLET-TREATMENT-001：平板 T12「人體部位標註」依 Owner 確認更名為「治療紀錄」；
     T11「醫師治療紀錄」維持 CONTINUATION-18 OD-16 文字；平板功能卡片數量不變（12 張）。
   UI-WEBSITE-FOOTER-FONTSIZE-001：頁尾字級由 typography.css「七、共用頁尾排版」統一提供，
     桌機與平板 20／17／20／19／17／18px，手機 18／16／18／18／16／17px；次要文字改用 --c-text-soft。
   ===================================================================== */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const NATIVE = ['index.html', 'day.html', 'day-to-day.html', 'trust.html', 'management.html', 'future.html', 'together.html', 'contact.html',
  'system.html', 'intro/index.html', 'clinic-checkup.html', 'security.html', 'privacy.html'];
const T12_DESC = '於平板記錄療程施作部位及治療內容，並可透過<span class="v2-keep">人體圖（娃娃圖）</span>進行部位標註，與電腦版共用治療紀錄。';
const plain = (s) => s.replace(/<[^>]+>/g, '');
const tabletPanel = () => { const s = read('system.html'); return s.slice(s.indexOf('id="panel-tablet"'), s.indexOf('id="panel-mobile"')); };

test('CF-T12-01 system.html#tablet：T12 名稱「治療紀錄」、介紹、情境與角色', () => {
  const p = tabletPanel();
  assert.match(p, /data-feature="T12">治療紀錄<\/h4>/);
  assert.ok(p.includes(`<p class="v2-feat__desc">${T12_DESC}</p>`));
  assert.ok(p.includes('<b>情境：</b>查閱歷次治療內容及施作部位，掌握顧客的療程歷程。<br><b>角色：</b>醫師、護理與療程人員'));
  assert.match(p, /data-zoom-src="assets\/img\/v2\/zoom\/tab-body-chart\.jpg" src="assets\/img\/v2\/tab-body-chart-800\.jpg"/);
});

test('CF-T12-02 平板卡片數量與順序不變（12 張，T11 與 T12 各一張）', () => {
  const p = tabletPanel();
  assert.equal((p.match(/<article class="v2-feat"/g) || []).length, 12);
  assert.deepEqual((p.match(/data-feature="T\d+/g) || []).map((x) => x.slice(14)),
    ['T01', 'T03', 'T04', 'T06', 'T07', 'T08', 'T09', 'T10', 'T11', 'T12', 'T13', 'T14']);
});

test('CF-T11-01 醫師治療紀錄採 D-4 已驗證文字（不宣稱法律效力）', () => {
  const p = tabletPanel();
  assert.match(p, /data-feature="T11">醫師治療紀錄<\/h4>\s*<p class="v2-feat__desc">醫師在平板上完成治療紀錄後，以本人密碼確認醫師簽署；簽署後該版本改為唯讀，修改需建立修訂並重新簽署。<\/p>/);
  assert.doesNotMatch(plain(p.slice(p.indexOf('data-feature="T11"'), p.indexOf('data-feature="T12"'))), /電子簽章|法律效力/);
});

test('CF-T12-03 day-to-day.html T12 同步更名；feature-status 清冊一致', () => {
  const d = read('day-to-day.html');
  assert.match(d, /data-feature="T12">治療紀錄<\/h3>/);
  assert.ok(d.includes(`<p class="v2-feat__desc">${T12_DESC}</p>`));
  const items = JSON.parse(read('scripts/feature-status.json')).tablet14.items;
  assert.equal(items.length, 14);   // 平板功能數量不變（OD-R3-04：14 項；頁面以 12 張卡片合併展示）
  const t12 = items.find((f) => f.id === 'T12');
  assert.equal(t12.name, '治療紀錄');
  assert.equal(t12.system, '治療紀錄');
  assert.equal(t12.desc, plain(T12_DESC));
  assert.equal(t12.screenshot, 'tab-body-chart-800');
});

test('CF-T12-04 13 個原生頁面不再使用舊功能名稱「人體部位標註」', () => {
  for (const f of NATIVE) assert.doesNotMatch(read(f), /人體部位標註/, f);
});

test('CF-FT-01 typography.css 共用頁尾排版：桌機／平板與手機字級', () => {
  const css = read('assets/css/typography.css');
  const sec = css.slice(css.indexOf('七、共用頁尾排版'));
  assert.match(sec, /html body \.footer \{ --ft-brand: 1\.25rem; --ft-blurb: 1\.0625rem; --ft-title: 1\.25rem; --ft-ch-name: 1\.1875rem; --ft-ch-desc: 1\.0625rem; --ft-link: 1\.125rem; \}/);
  assert.match(sec, /@media \(max-width: 767px\) \{\s*html body \.footer \{ --ft-brand: 1\.125rem; --ft-blurb: 1rem; --ft-title: 1\.125rem; --ft-ch-name: 1\.125rem; --ft-ch-desc: 1rem; --ft-link: 1\.0625rem; \}/);
  for (const [sel, v] of [['.footer__brand-name', '--ft-brand'], ['.footer__blurb', '--ft-blurb'], ['.footer__col-title', '--ft-title'], ['.footer__list a', '--ft-link'], ['.footer__ch-name', '--ft-ch-name'], ['.footer__ch-desc', '--ft-ch-desc']]) {
    assert.ok(sec.includes(`html body ${sel} { font-size: var(${v})`), sel);
  }
});

test('CF-FT-02 頁尾次要文字對比提高；欄位標題半粗體；不改行高與間距', () => {
  const sec = read('assets/css/typography.css').split('七、共用頁尾排版')[1];
  assert.match(sec, /html body \.footer__col-title \{ font-size: var\(--ft-title\); font-weight: 600; color: var\(--c-text\); \}/);
  assert.match(sec, /html body \.footer__ch-desc \{ font-size: var\(--ft-ch-desc\); color: var\(--c-text-soft\); \}/);
  assert.doesNotMatch(sec.replace(/\/\*[\s\S]*?\*\//g, ''), /line-height|margin|padding|gap|grid-template/);
});

test('CF-FT-03 13 頁頁尾仍有八章節、隱私權政策與 Cookie 設定入口', () => {
  for (const f of NATIVE) {
    const s = read(f); const ft = s.slice(s.indexOf('<footer class="footer">'));
    assert.equal((ft.match(/class="footer__ch-name"/g) || []).length, 8, f);
    assert.match(ft, /href="(?:\.\.\/)?privacy\.html"/, f);
    assert.match(ft, /data-consent-open/, f);
  }
});
