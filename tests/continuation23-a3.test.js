/* =====================================================================
   ClinicOS 官網 — CONTINUATION-23 ADDENDUM-03 REVISION-02
   CLINICOS WEBSITE TYPOGRAPHY & SPACING STANDARD V1.0（assets/css/typography.css）：
   標準字級／行高／間距變數、四種頁面版型、中文換行、表單共用規格、隱私權政策 Cookie 清冊、
   局部語意群組保護（只加標記、不改文字）。只讀檔案，不連網。
   ===================================================================== */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const TYPO = read('assets/css/typography.css');
const CODE = TYPO.replace(/\/\*[\s\S]*?\*\//g, '');
const LAYOUT = {
  'index.html': 'brand', 'day.html': 'brand', 'day-to-day.html': 'brand', 'trust.html': 'brand', 'management.html': 'brand',
  'future.html': 'brand', 'together.html': 'brand', 'contact.html': 'brand', 'system.html': 'product', 'intro/index.html': 'product',
  'clinic-checkup.html': 'task', 'security.html': 'read', 'privacy.html': 'read',
};

/** 取出 :root, html body main 區塊（依斷點）中的變數值 */
function tokens() {
  const out = { mobile: {}, tablet: {}, desktop: {} };
  const grab = (block, into) => { for (const m of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) into[m[1]] = m[2].trim(); };
  const base = CODE.match(/:root,\s*html body main\s*\{([\s\S]*?)\n\}/);
  grab(base[1], out.mobile);
  const t = CODE.match(/@media \(min-width: 768px\) \{\s*:root,\s*html body main \{([\s\S]*?)\}\s*\}/);
  grab(t[1], out.tablet);
  const d = CODE.match(/@media \(min-width: 1024px\) \{\s*:root,\s*html body main \{([\s\S]*?)\}\s*\}/);
  grab(d[1], out.desktop);
  const at = (bp, k) => out[bp][k] || (bp === 'desktop' ? out.tablet[k] || out.mobile[k] : out.mobile[k]);
  return { at };
}

test('TYPO-01 字級標準：品牌 H1／頁面 H1／H2／H3／H4／內文／欄位名稱／輸入／輔助說明，依電腦、平板、手機', () => {
  const { at } = tokens();
  const spec = {
    '--fs-brand-h1': ['3rem', '2.5rem', '2rem'], '--fs-page-h1': ['2.25rem', '2rem', '1.75rem'], '--fs-h2': ['1.875rem', '1.75rem', '1.5rem'],
    '--fs-h3': ['1.5rem', '1.375rem', '1.25rem'], '--fs-h4': ['1.25rem', '1.1875rem', '1.125rem'], '--fs-body': ['1.125rem', '1.0625rem', '1.0625rem'],
    '--fs-label': ['1rem', '1rem', '1rem'], '--fs-input': ['1.125rem', '1.0625rem', '1rem'], '--fs-aux': ['0.9375rem', '0.9375rem', '0.875rem'],
    '--fs-nav': ['1rem', '1rem', '1rem'], '--fs-button': ['1rem', '1rem', '1rem'],
  };
  for (const [k, [d, t, m]] of Object.entries(spec)) {
    assert.equal(at('desktop', k), d, `${k} 電腦`); assert.equal(at('tablet', k), t, `${k} 平板`); assert.equal(at('mobile', k), m, `${k} 手機`);
  }
});

test('TYPO-02 行高與間距標準：內文 1.75、H1 1.25、H2 1.35、H3／H4 1.45；段落 16／16／12；章節 48／40／32', () => {
  const { at } = tokens();
  assert.equal(at('mobile', '--lh-body'), '1.75');
  assert.equal(at('mobile', '--lh-h1'), '1.25');
  assert.equal(at('mobile', '--lh-h2'), '1.35');
  assert.equal(at('mobile', '--lh-h3'), '1.45');
  const scale = { '--s-3': '0.75rem', '--s-4': '1rem', '--s-6': '2rem', '--s-7': '2.5rem', '--s-8': '3rem' };
  for (const [k, v] of Object.entries(scale)) assert.equal(at('mobile', k), v, k);
  assert.equal(at('mobile', '--sp-para'), 'var(--s-3)');
  assert.equal(at('tablet', '--sp-para'), 'var(--s-4)');
  assert.equal(at('mobile', '--sp-section'), 'var(--s-6)');
  assert.equal(at('tablet', '--sp-section'), 'var(--s-7)');
  assert.equal(at('desktop', '--sp-section'), 'var(--s-8)');
  // 舊變數一律指向標準，不再有競爭的字級來源
  for (const [k, v] of Object.entries({ '--fs-hero': 'var(--fs-brand-h1)', '--fs-display': 'var(--fs-brand-h1)', '--fs-h1': 'var(--fs-page-h1)', '--fs-small': 'var(--fs-aux)' })) {
    assert.equal(at('mobile', k), v, k);
  }
});

test('TYPO-03 13 頁：typography.css 在 density 之後、consent 之前；<main> 指定版型；預約表單區為 TYPE-C', () => {
  for (const [f, lay] of Object.entries(LAYOUT)) {
    const html = read(f);
    const head = html.slice(0, html.indexOf('</head>'));
    const sheets = [...head.matchAll(/<link rel="stylesheet" href="(?:\.\.\/)?assets\/css\/([a-z0-9-]+)\.css">/g)].map((m) => m[1]);
    assert.deepEqual(sheets.slice(-3), ['density', 'typography', 'consent'], f);
    assert.match(html, new RegExp(`<main id="main" data-layout="${lay}"`), f);
  }
  assert.match(read('contact.html'), /<section class="st-form" id="start-form" data-layout="task"/);
  // 換行一致：沒有 CRLF 與裸 LF 混用（C24：Windows 工作樹為 CRLF、Git 與乾淨 checkout／Linux 部署為 LF，兩者都合格）
  for (const f of ['day-to-day.html', 'clinic-checkup.html']) {
    const s = read(f);
    const crlf = (s.match(/\r\n/g) || []).length;
    const bare = (s.match(/(?<!\r)\n/g) || []).length;
    assert.ok(crlf === 0 || bare === 0, `${f} 換行混用：CRLF ${crlf}、LF ${bare}`);
  }
});

test('TYPO-04 禁止事項：無 zoom／scale、無 !important、無固定高度裁切、無全域 keep-all／nowrap；density.css 不再宣告字級（浮動入口例外）', () => {
  assert.doesNotMatch(CODE, /\bzoom\s*:|transform\s*:\s*scale\(|!important/);
  assert.doesNotMatch(CODE, /word-break\s*:\s*keep-all/);
  assert.doesNotMatch(CODE, /(^|[\s,{])(html|body|main)\s*\{[^}]*white-space\s*:\s*nowrap/);
  // 固定高度只允許無障礙「視覺隱藏」用的 1px（手機卡片清冊的表頭）
  assert.doesNotMatch(CODE, /(^|;|\{)\s*height\s*:\s*(?!1px)\d/);
  const density = read('assets/css/density.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const fsRules = density.split('\n').filter((l) => /font-size|line-height/.test(l));
  assert.ok(fsRules.every((l) => /float-(launcher|entry__title)/.test(l)), fsRules.join('\n'));
  assert.doesNotMatch(density, /--fs-|--lh-/);
});

test('TYPO-05 中文換行：標題平衡換行、段落 pretty、標點禁則、長網址可斷；<br> 標題取消寬度上限；時間軸多欄不用固定換行', () => {
  assert.match(CODE, /html body main \{ text-wrap: pretty; line-break: strict; overflow-wrap: break-word; \}/);
  assert.match(CODE, /html body main :is\(h1, h2, h3, h4,[\s\S]*?\) \{ text-wrap: balance; \}/);
  assert.match(CODE, /a\[href\^="http"\][\s\S]*?overflow-wrap: anywhere;/);
  assert.match(CODE, /:has\(> br\) \{ max-width: none; \}/);
  assert.match(CODE, /html body \.tl__text br \{ display: none; \}/);
});

test('TYPO-06 局部語意群組保護只加標記、不改文字', () => {
  const strip = (s) => s.replace(/<[^>]+>/g, '');
  const cases = [
    ['day.html', '還沒有人推門進來，今天的樣子已經在那裡。'], ['day.html', '她坐下來的時候，上一次的事還記得。'],
    ['day.html', '一通電話，整個下午重排一次。'], ['day.html', '走到櫃檯前，金額不必再算一次。'], ['day.html', '療程結束，留下的不只是「已完成」。'],
    ['index.html', '真正好的系統，不是讓診所依賴它。'], ['management.html', '數據不是為了記錄過去，而是讓未來更值得期待。'],
    ['together.html', '陪伴每一間診所，走向下一個十年。'], ['together.html', '開始，其實沒有想像中困難'],
    ['contact.html', '重要的不是今天看了什麼，是明天開始，會不會容易一點。'], ['system.html', '角色：醫師、護理與療程人員、諮詢師'],
  ];
  for (const [f, text] of cases) assert.ok(strip(read(f)).replace(/\s+/g, '').includes(text), `${f}：${text}`);
  assert.match(read('assets/css/v2.css'), /\.v2-keep \{ display: inline-block; \}/);
});

test('TYPO-07 表單共用規格：欄位名稱 16px 一般字體、輸入框完整邊框 ≥ 3:1、焦點外框、placeholder 不透明、填寫時浮動入口不遮擋', () => {
  assert.match(CODE, /html body \.field__label \{[^}]*font-size: var\(--fs-label\);[^}]*text-transform: none;[^}]*color: var\(--c-text\);/);
  assert.match(CODE, /html body \.field__textarea \{[^}]*border: 1px solid var\(--c-field-line\);/);
  assert.match(CODE, /--c-field-line: #7E858A;/);
  assert.match(CODE, /outline: 2px solid var\(--c-accent\);/);
  assert.match(CODE, /::placeholder \{ color: var\(--c-text-mute\); opacity: 1; \}/);
  assert.match(CODE, /body:has\(main form :is\(input, select, textarea\):focus\) :is\(\.float-stack, \.float-entry, \.float-launcher, \.v2-mcta--bar\) \{ visibility: hidden; \}/);
  // 預約表單標題容器不再以 24em 限寬（「所。」孤行根因）
  assert.match(CODE, /\[data-layout="task"\] \.st-form__head \{ max-width: var\(--w-form\); \}/);
  assert.doesNotMatch(read('contact.html').match(/<h2 class="st-form__title"[^>]*>[^<]*<\/h2>/)[0], /<br/);
});

test('TYPO-08 隱私權政策 Cookie 清冊：摘要表 5 列 4 欄＋完整技術清冊 8 項；手機卡片欄名；內容沿用原清冊', () => {
  const html = read('privacy.html');
  const sec = html.match(/data-pp="cookies"[\s\S]*?<\/section>/)[0];
  const summary = sec.match(/<table class="pp-table" data-reveal data-pp-cookie-summary>[\s\S]*?<\/table>/)[0];
  assert.equal((summary.match(/<th scope="col">/g) || []).length, 4);
  assert.equal((summary.match(/<tr>/g) || []).length, 6); // 表頭 1 + 5 列
  const detail = sec.match(/<details class="pp-details"[\s\S]*?<\/details>/)[0];
  assert.doesNotMatch(detail, /<details[^>]*\sopen/);
  const ids = [...detail.matchAll(/<span class="pp-id">([^<]+)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(ids, ['_ga、_ga_（識別碼）', '_clck、_clsk', 'clinicos_consent_v1', 'clinicos_attr_first_v1', 'clinicos_attr_last_v1',
    'clinicos_leads_counted_v1', 'clinicos_checkup_v1_1', 'clinicos_game_invite_v1']);
  for (const td of sec.match(/<td[^>]*>/g)) assert.match(td, /data-label="[^"]+"/);
  for (const t of ['180 天；政策重大變更時會重新詢問', '最長約兩年', '依 Microsoft 規範', 'Microsoft 自有網域上的 Cookie 無法由本網站清除', '保留至您清除瀏覽器資料', '關閉瀏覽器分頁後清除']) {
    assert.ok(sec.includes(t), t);
  }
  assert.match(CODE, /@media \(max-width: 767px\) \{[\s\S]*?\.pp-table td::before \{ content: attr\(data-label\) "："/);
});

test('TYPO-10 沒有「使用但未定義、也無後備值」的 CSS 變數（只容許已登記待 Owner 決策的 trust 時間軸版面變數）', () => {
  const dir = path.join(ROOT, 'assets', 'css');
  const defs = new Set(); const used = new Set();
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.css'))) {
    const t = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of t.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)) defs.add(m[1]);
    for (const m of t.matchAll(/var\(\s*(--[a-zA-Z0-9-]+)\s*\)/g)) used.add(m[1]);
  }
  const missing = [...used].filter((v) => !defs.has(v)).sort();
  assert.deepEqual(missing, ['--tr-band', '--tr-dot', '--tr-rail']);
  for (const [f, sel] of [['future.css', '.fu {'], ['trust.css', '.tr {'], ['management.css', '.mg {']]) assert.ok(read(`assets/css/${f}`).includes(sel), f);
});

test('TYPO-09 對比：次要灰字 ≥ 4.5:1；深色影片卡眉標改淺色；深色底次要字提高', () => {
  const lum = (hex) => { const c = hex.match(/\w\w/g).map((x) => parseInt(x, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  assert.ok(ratio('646B70', 'F7F5F2') >= 4.5);
  assert.ok(ratio('5E6B66', 'F7F5F2') >= 4.5);
  assert.ok(ratio('9AA3A5', '1A3B32') >= 4.5);
  assert.ok(ratio('A9C7BC', '14171A') >= 4.5);
  assert.ok(ratio('7E858A', 'FFFFFF') >= 3);
  assert.match(CODE, /html body \.v2-video \.v2-sec__eyebrow \{ color: #A9C7BC; \}/);
});
