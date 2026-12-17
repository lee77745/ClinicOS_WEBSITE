/* =====================================================================
   ClinicOS 官網 — CONTINUATION-14 Owner UAT 缺失測試（只讀靜態檔案）
   - BUG-WEBSITE-FLOATING-ENTRY-001：浮動快捷入口在首頁也出現；健檢問卷頁仍排除；
     三項入口的名稱、說明、連結、事件、展開與收合方式不變。
   - UI-WEBSITE-HERO-TYPOGRAPHY-001：八個章節主標題共用同一組 token，字級以首頁 H1 為基準；
     規則不擴散到其他標題。
   ===================================================================== */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

/* --- 浮動入口 ------------------------------------------------------------ */
const floating = () => {
  const js = read('assets/js/site.js');
  return js.slice(js.indexOf('(function floatingEntry()'), js.indexOf('})();', js.indexOf('(function floatingEntry()')));
};

test('FE-01 只排除健檢問卷頁；首頁不再被排除', () => {
  const src = floating();
  assert.match(src, /if \(path === CHECKUP_PATH\) return;/);
  assert.doesNotMatch(src, /path === '\/index'/);
  assert.doesNotMatch(src, /path === ''\s*(\|\||\))/);
  assert.match(src, /if \(!document\.querySelector\('main'\)\) return;/, '非內容頁（驗證檔等）仍不顯示');
});

test('FE-02 三項入口的名稱、說明、連結、事件不變', () => {
  const src = floating();
  for (const s of ["href: '/clinic/'", "title: '探索互動式診所'", "sub: '走進六大空間，體驗 ClinicOS'", "event: 'clinicFloatingClick'",
    "href: '/game/'", "title: '挑戰當一天院長'", "sub: '3D 診所經營小遊戲'", "event: 'gameFloatingClick'",
    "CHECKUP_PATH + '?from=floating-entry'", "'診所營運健檢'", "'3–5 分鐘看看哪裡最卡'", "'clinicCheckupFloatingClick'"]) {
    assert.ok(src.includes(s), s);
  }
});

test('FE-03 展開與收合方式、出現時機不變', () => {
  const src = floating();
  assert.match(src, /launcher\.className = 'float-launcher';/);
  assert.match(src, /<span class="float-launcher__text">互動體驗<\/span>/);
  assert.match(src, /menu\.hidden = true;/, '預設收合');
  assert.match(src, /launcher\.addEventListener\('click', function \(\) \{ setOpen\(menu\.hidden\); \}\);/);
  assert.match(src, /e\.key === 'Escape' && !e\.isComposing && !menu\.hidden/);
  assert.match(src, /window\.setTimeout\(show, 3000\);/, '3 秒');
  assert.match(src, /window\.scrollY \/ max >= 0\.2/, '捲動 20%');
});

test('FE-04 首頁內文的四張入口卡保留', () => {
  const home = read('index.html');
  const entries = home.slice(home.indexOf('v2-entries--four'), home.indexOf('</section>', home.indexOf('v2-entries--four')));
  for (const href of ['href="/clinic/"', 'href="/game/"', 'href="/clinic-checkup?from=home-entry"']) assert.ok(entries.includes(href), href);
});

test('FE-05 浮動入口樣式沒有被修改成新設計（位置、層級、尺寸沿用）', () => {
  const css = read('assets/css/components.css');
  assert.match(css, /\.float-stack \{\s*position: fixed;\s*right: clamp\(16px, 2vw, 28px\);/);
  assert.match(css, /\.float-launcher \{\s*pointer-events: auto;[\s\S]*?min-height: 48px;/);
});

/* --- 主標題 ---------------------------------------------------------------- */
const CHAPTER_SELECTORS = ['html .home-hero__title', 'html .day .day-hero__title', 'html .dtd .dtd-hero__title', 'html .tr .tr-hero__claim',
  'html .mg .mg-hero__claim', 'html .fu .fu-hero__claim', 'html .st .st-hero__claim', 'html .tg .tg-hero__claim'];
const HOME_SIZE = 'clamp(2rem, 1.3rem + 2.6vw, 3.5rem)';

test('HT-01 共用字級 token 等於首頁 H1 的基準字級', () => {
  const css = read('assets/css/chapter-system.css');
  assert.match(css, new RegExp(`--fs-hero: ${HOME_SIZE.replace(/[()+.]/g, '\\$&')};`));
  const v2 = read('assets/css/v2.css');
  assert.ok(v2.includes(`html .home-hero--split .home-hero__title { font-size: ${HOME_SIZE}; }`), '首頁原有尺寸不變');
});

test('HT-02 八個章節主標題由同一條規則設定字級、字重、行高、字距', () => {
  const css = read('assets/css/chapter-system.css');
  const start = css.indexOf(CHAPTER_SELECTORS[0] + ',');
  const rule = css.slice(start, css.indexOf('}', start));
  for (const sel of CHAPTER_SELECTORS) assert.ok(rule.includes(sel), sel);
  for (const decl of ['font-size: var(--fs-hero);', 'font-weight: var(--fw-hero);', 'line-height: var(--lh-hero);', 'letter-spacing: var(--ls-hero);']) assert.ok(rule.includes(decl), decl);
});

test('HT-03 --fs-hero 只用在八章主標題規則；沒有擴散到其他標題', () => {
  const dir = path.join(ROOT, 'assets/css');
  let uses = 0;
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.css'))) uses += (fs.readFileSync(path.join(dir, f), 'utf8').match(/var\(--fs-hero\)/g) || []).length;
  assert.equal(uses, 1);
});

test('HT-04 八章主標題的 HTML 與文字不變（H1 單一、class 沿用）', () => {
  const pages = { 'index.html': 'home-hero__title', 'day.html': 'day-h1 day-hero__title', 'day-to-day.html': 'dtd-h1 dtd-hero__title', 'trust.html': 'tr-hero__claim',
    'management.html': 'mg-hero__claim', 'future.html': 'fu-hero__claim', 'contact.html': 'st-hero__claim', 'together.html': 'tg-hero__claim' };
  for (const [f, cls] of Object.entries(pages)) {
    const html = read(f);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, f);
    assert.match(html, new RegExp(`<h1 class="${cls}"`), f);
  }
});
