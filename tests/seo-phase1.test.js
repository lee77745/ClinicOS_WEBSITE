/* =====================================================================
   ClinicOS 官網 — SEO Phase 1 測試（CONTINUATION-13：C01、C02、C03、索引一致性）

   執行： npm test

   - 只讀靜態檔案，並以本機測試伺服器檢查轉址與狀態碼；不呼叫任何外部服務。
   - 憑證一律在 require('../server') 之前填入假值或空值，dotenv 不會覆蓋，
     因此不會用到 .env 的正式值；本檔不送出任何表單。
   ===================================================================== */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

process.env.LINE_CHANNEL_ACCESS_TOKEN = 'test-access-token';
process.env.LINE_CHANNEL_SECRET = 'test-channel-secret-do-not-use-in-production';
process.env.LINE_CONTACT_TARGET_ID = 'Utest0000000000000000000000000000';
for (const k of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'CHECKUP_EMAIL_FROM', 'CHECKUP_EMAIL_TO', 'CONTACT_EMAIL_TO']) process.env[k] = '';

const app = require('../server');

const ROOT = path.join(__dirname, '..');
const SITE = 'https://clinicos.com.tw';
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const one = (s, re) => { const m = s.match(re); return m ? m[1].trim() : null; };
const title = (s) => one(s, /<title>([^<]*)<\/title>/);
const meta = (s, attr, name) => one(s, new RegExp(`<meta ${attr}="${name}" content="([^"]*)">`));
const canonical = (s) => one(s, /<link rel="canonical" href="([^"]+)">/);
const jsonLdBlocks = (s) => [...s.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const nodes = (s) => jsonLdBlocks(s).flatMap((j) => j['@graph'] || [j]);
const typeIs = (n, t) => (Array.isArray(n['@type']) ? n['@type'].includes(t) : n['@type'] === t);

let server; let base;
test.before(async () => { await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); }); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { if (server) server.close(); });
const get = (p) => fetch(base + p, { redirect: 'manual' });

/* --- C02：一天、未來、同行 ------------------------------------------- */
const C02 = {
  'day.html': { chapter: '一天', title: '一天｜從開診到打烊的診所工作流程｜ClinicOS 珂立雲' },
  'future.html': { chapter: '未來', title: '未來｜診所數位化與產品藍圖｜ClinicOS 珂立雲' },
  'together.html': { chapter: '同行', title: '同行｜診所管理系統導入服務與常見問題｜ClinicOS 珂立雲' },
};
for (const [file, spec] of Object.entries(C02)) {
  test(`SEO-T04/T05 ${file}：Title、Description 已更新；章節名稱、H1 與麵包屑不變`, () => {
    const html = read(file);
    const t = title(html);
    const d = meta(html, 'name', 'description');
    assert.equal(t, spec.title);
    assert.ok(t.startsWith(`${spec.chapter}｜`), '保留章節名稱');
    assert.equal(meta(html, 'property', 'og:title'), t);
    assert.equal(meta(html, 'name', 'twitter:title'), t);
    assert.ok(d.includes('診所管理系統'), 'Description 說明產品類別');
    // 「第一位顧客」是原有敘事；這裡擋的是最高級宣稱（與 seo-positioning.test.js 相同口徑）
    assert.doesNotMatch(`${t} ${d}`, /平板|醫美|(市場|業界|台灣|全台)第一|第一名|第一品牌|最佳|最好|唯一|No\.?\s?1/i, '不新增未確認的宣稱');
    const page = nodes(html).find((n) => typeIs(n, 'WebPage'));
    assert.equal(page.name, t);
    assert.equal(page.description, d);
    const crumb = nodes(html).find((n) => typeIs(n, 'BreadcrumbList'));
    assert.equal(crumb.itemListElement.at(-1).name, spec.chapter, '麵包屑仍用章節名稱');
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
    assert.equal(canonical(html), `${SITE}/${file}`);
  });
}
test('SEO-T05 導覽：三個章節的導覽文字不變', () => {
  const html = read('index.html');
  for (const [href, label] of [['day.html', '一天'], ['future.html', '未來'], ['together.html', '同行']]) {
    assert.match(html, new RegExp(`href="${href}"[^>]*>[^<]*${label}`), `${href} 導覽`);
  }
});

/* --- 首頁 --------------------------------------------------------------- */
test('SEO-T01/T02/T03 首頁：單一 H1 不變、定位文字為備案、Title／Description／Canonical 不變', () => {
  const html = read('index.html');
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  assert.match(html, /<h1 class="home-hero__title"[^>]*><span class="v2-keep">讓診所營運，<\/span><br><span class="v2-keep">更專注在<\/span><span class="v2-keep"><span class="home-hero__accent">重要的事<\/span>。<\/span><\/h1>/);
  assert.match(html, /<p class="home-hero__position" data-reveal data-reveal-step="1">診所管理系統・智慧營運管理<\/p>/);
  assert.equal(title(html), '診所管理系統｜ClinicOS 珂立雲・診所營運管理');
  assert.equal(canonical(html), `${SITE}/`);
  const org = nodes(html).find((n) => typeIs(n, 'Organization'));
  assert.equal(org.slogan, '讓每一天都算數', 'OD-SEO-09：品牌標語保留');
});

/* --- C01：solutions.html 301 ------------------------------------------- */
test('SEO-T06/T07/T08 solutions 以 HTTP 301 轉到 /system.html，目的頁 200、沒有轉址鏈', async () => {
  for (const p of ['/solutions.html', '/solutions', '/Solutions.html', '/solutions/']) {
    const r = await get(p);
    assert.equal(r.status, 301, p);
    assert.equal(r.headers.get('location'), '/system.html', p);
  }
  const q = await get('/solutions.html?utm_source=x&utm_medium=y');
  assert.equal(q.status, 301);
  assert.equal(q.headers.get('location'), '/system.html?utm_source=x&utm_medium=y', '保留查詢參數');
  const target = await get('/system.html');
  assert.equal(target.status, 200, '目的頁直接 200，沒有第二次轉址');
  assert.equal(canonical(await target.text()), `${SITE}/system.html`);
  const robots = read('robots.txt');
  assert.doesNotMatch(robots, /Disallow:\s*\/solutions/i, 'robots 不擋舊網址，搜尋引擎才讀得到 301');
});

/* --- 索引一致性 ----------------------------------------------------------- */
const sitemapLocs = () => [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
test('SEO-T09/T10 sitemap：只含正式網域、可收錄、HTTP 200 的頁面；canonical 一致', async () => {
  const locs = sitemapLocs();
  assert.ok(locs.length > 0);
  for (const loc of locs) {
    assert.ok(loc.startsWith(`${SITE}/`), loc);
    const p = loc.slice(SITE.length);
    assert.doesNotMatch(p, /solutions|faq|platform|method|why-clinicos|products|intro|clinic-checkup|game|clinic\/|guides|appointment|treatment|consent|paperless|crm|revenue|prepaid|inventory|bonus|mobile|clinical-photography/, `sitemap 不應含 ${p}`);
    const r = await get(p);
    assert.equal(r.status, 200, `${p} 應為 200（不是轉址或 404）`);
    const html = await r.text();
    assert.doesNotMatch(html, /<meta name="robots" content="[^"]*noindex/i, `${p} 不應為 noindex`);
    assert.equal(canonical(html), loc, `${p} canonical`);
  }
});
test('SEO-T11 robots.txt 不擋正式公開頁面', () => {
  const robots = read('robots.txt');
  assert.match(robots, /Allow:\s*\/\s*$/m);
  assert.doesNotMatch(robots, /Disallow:\s*\/\s*$/m);
  assert.match(robots, /Sitemap:\s*https:\/\/clinicos\.com\.tw\/sitemap\.xml/);
});
test('SEO-T12 廣告頁、健檢、GAME、3D 維持 noindex', () => {
  for (const f of ['intro/index.html', 'clinic-checkup.html', 'game/index.html', 'clinic/index.html']) {
    assert.match(read(f), /<meta name="robots" content="noindex/i, f);
  }
});
test('SEO-T17 不存在的網址回 404', async () => {
  assert.equal((await get('/does-not-exist-seo-phase1')).status, 404);
  assert.equal((await get('/appointment/')).status, 404, '功能頁尚未建立');
  assert.equal((await get('/guides/')).status, 404, '/guides/ 尚未建立');
});

/* --- C03：結構化資料 ------------------------------------------------------ */
const FORBIDDEN = ['offers', 'price', 'priceCurrency', 'priceRange', 'aggregateRating', 'review', 'reviewCount', 'ratingValue', 'bestRating', 'numberOfEmployees'];
function walkKeys(v, out) { if (Array.isArray(v)) v.forEach((x) => walkKeys(x, out)); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.add(k); walkKeys(x, out); } }
const htmlFiles = () => {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
    const rel = d ? `${d}/${e.name}` : e.name;
    if (e.isDirectory()) { if (!['node_modules', 'tests', 'scripts', 'lib', '.git', '.github', '.claude'].includes(e.name)) walk(rel); }
    else if (e.name.endsWith('.html')) out.push(rel); } };
  walk('');
  return out;
};
test('SEO-T13/T14 全站 JSON-LD 可解析，且沒有價格、評價、評分或人數欄位', () => {
  for (const f of htmlFiles()) {
    const html = read(f);
    let blocks;
    assert.doesNotThrow(() => { blocks = jsonLdBlocks(html); }, `${f} JSON-LD 解析失敗`);
    const keys = new Set(); walkKeys(blocks, keys);
    for (const k of FORBIDDEN) assert.ok(!keys.has(k), `${f} 不得含 ${k}`);
  }
});
test('SEO-T13/T15 system.html：SoftwareApplication 與 BreadcrumbList 正確、與頁面一致', () => {
  const html = read('system.html');
  const all = nodes(html);
  const page = all.find((n) => typeIs(n, 'WebPage'));
  const app = all.find((n) => typeIs(n, 'SoftwareApplication'));
  const crumb = all.find((n) => typeIs(n, 'BreadcrumbList'));
  assert.ok(app && crumb, '有 SoftwareApplication 與 BreadcrumbList');
  assert.equal(page.about['@id'], app['@id']);
  assert.equal(page.breadcrumb['@id'], crumb['@id']);
  assert.equal(app.applicationCategory, 'BusinessApplication');
  assert.equal(app.url, canonical(html));
  assert.equal(app.publisher['@id'], `${SITE}/#organization`);
  assert.ok(html.includes('三種介面共用同一份資料與同一套權限'), 'description 的依據在頁面可見文字中');
  const shot = app.screenshot.replace(`${SITE}/`, '');
  assert.ok(fs.existsSync(path.join(ROOT, shot)), 'screenshot 檔案存在');
  assert.ok(html.includes(shot.replace('-1200.jpg', '')), 'screenshot 是頁面上實際出現的畫面');
  assert.deepEqual(crumb.itemListElement.map((i) => i.item), [`${SITE}/`, `${SITE}/system.html`]);
  assert.match(html, /<a href="system\.html">系統介紹<\/a>/, '麵包屑名稱與導覽一致');
});

/* --- 圖片與範圍 ------------------------------------------------------------ */
test('SEO-T18 本次修改的頁面，所有圖片都有 alt', () => {
  for (const f of ['index.html', 'day.html', 'future.html', 'together.html', 'system.html']) {
    for (const tag of read(f).match(/<img\b[^>]*>/g) || []) assert.match(tag, /\balt="/, `${f}: ${tag.slice(0, 80)}`);
  }
});
test('SEO-T20 沒有建立 11 個功能頁或 /guides/ 占位頁', () => {
  for (const d of ['appointment', 'treatment', 'consent', 'paperless', 'crm', 'revenue', 'prepaid', 'inventory', 'bonus', 'mobile', 'clinical-photography', 'guides', 'payroll', 'refund']) {
    assert.ok(!fs.existsSync(path.join(ROOT, d)), `${d}/ 不應存在`);
  }
});
