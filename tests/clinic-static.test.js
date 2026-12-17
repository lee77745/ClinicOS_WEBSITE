/* =====================================================================
   ClinicOS 官網 — /clinic/ 互動式診所靜態路由測試（CLINICOS-WEBSITE-INTERACTIVE-002）

   執行： npm test

   - /clinic/ 由既有 express.static 提供（建置放在 clinic/，由 ClinicOS_INTERACTIVE
     的 scripts/release-to-website.mjs 產生），比照 /game/；取代舊的 /interactive/（純 3D 舊版，已移除）。
   - 人物圖只放 Owner 核准並登記 SHA-256 的 13 張（發布腳本逐張核對，見 BUILD_INFO.approvedCharacters）。
   - 只驗證路由、資源、入口與既有防護沒有被影響；不讀取 .env 內容，也不呼叫 LINE。
   - 瀏覽器層級（六區、功能總覽、搜尋、手機）另以本機官網伺服器實測。
   ===================================================================== */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

process.env.LINE_CHANNEL_ACCESS_TOKEN = 'test-access-token';
process.env.LINE_CHANNEL_SECRET = 'test-channel-secret-do-not-use-in-production';
process.env.LINE_CONTACT_TARGET_ID = 'Utest0000000000000000000000000000';
process.env.LINE_WEBHOOK_REVEAL_ID = '';

const app = require('../server');

/* 絕不讓測試真的打到 LINE。 */
const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async function (input, init) {
  const url = typeof input === 'string' ? input : String(input && input.url);
  if (url.startsWith('https://api.line.me/')) return { ok: true, status: 200 };
  return realFetch(input, init);
};

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'clinic');
const INDEX = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8');
const BUILD_INFO = JSON.parse(fs.readFileSync(path.join(DIR, 'BUILD_INFO.json'), 'utf8'));

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
  server.close();
});

const get = (p, opts = {}) => realFetch(baseUrl + p, { redirect: 'manual', ...opts });

test('/clinic/ 回傳互動式診所 HTML：正式標題、noindex、只用相對路徑', async () => {
  const res = await get('/clinic/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /text\/html/);
  const html = await res.text();
  assert.match(html, /<title>ClinicOS 互動式診所｜探索診所管理功能<\/title>/);
  assert.match(html, /<meta name="robots" content="noindex, follow" \/>/);
  assert.doesNotMatch(html, /(src|href)="\//, '互動診所 HTML 只能用相對路徑');
});

test('/clinic 以 301 轉到 /clinic/（相對資源路徑才會正確）', async () => {
  const res = await get('/clinic');
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), '/clinic/');
});

test('BUILD_INFO 由發布腳本管理、clinic 模式、來自已提交版本、不含本機路徑', () => {
  assert.equal(BUILD_INFO.managedBy, 'ClinicOS_INTERACTIVE scripts/release-to-website.mjs');
  assert.equal(BUILD_INFO.build.mode, 'production');
  assert.equal(BUILD_INFO.build.viteMode, 'clinic');
  assert.equal(BUILD_INFO.build.base, './');
  assert.equal(BUILD_INFO.build.noindex, true);
  assert.equal(BUILD_INFO.interactive.dirty, false);
  assert.match(BUILD_INFO.interactive.commit, /^[0-9a-f]{40}$/);
  assert.doesNotMatch(JSON.stringify(BUILD_INFO), /[A-Za-z]:\\\\|\/Users\/|\/home\//);
});

test('clinic/ 只有 BUILD_INFO 列出的檔案、雜湊一致、無 source map；模型齊全；人物圖只有核准登記的 13 張', () => {
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const onDisk = walk(DIR)
    .map((p) => path.relative(DIR, p).split(path.sep).join('/'))
    .filter((p) => p !== 'BUILD_INFO.json')
    .sort();
  assert.deepEqual(onDisk, BUILD_INFO.files.map((f) => f.path).sort());
  for (const f of BUILD_INFO.files) {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(DIR, f.path))).digest('hex');
    assert.equal(hash, f.sha256, `${f.path} 雜湊不符`);
  }
  assert.ok(!onDisk.some((p) => p.endsWith('.map')), '不得包含 source map');
  const packages = ['lobby', 'consult', 'doctor', 'treatment', 'nurse', 'office', 'shell'];
  const models = onDisk.filter((p) => p.startsWith('models/'));
  assert.deepEqual(models, [...packages.flatMap((id) => [`models/${id}/${id}.glb`, `models/${id}/ao.png`, `models/${id}/lightmap.png`]), 'models/characters/reception-cast.glb'].sort());
  const characters = onDisk.filter((p) => p.startsWith('characters/'));
  assert.equal(characters.length, 13);
  assert.ok(characters.every((p) => /^characters\/[a-z]+\/[a-z]+_(full|head)_idle\.png$/.test(p)), characters.join(', '));
  assert.equal(BUILD_INFO.approvedCharacters.length, 13, '發布腳本須核對 13 張皆經 Owner 核准登記');
});

test('互動診所的 JS、CSS、GLB 與光照貼圖都能取得', async () => {
  const js = INDEX.match(/src="\.\/(assets\/index-[^"]+\.js)"/)[1];
  const css = INDEX.match(/href="\.\/(assets\/index-[^"]+\.css)"/)[1];
  const checks = [
    [js, /javascript/],
    [css, /text\/css/],
    ['models/lobby/lobby.glb', /model\/gltf-binary/],
    ['models/nurse/lightmap.png', /image\/png/],
  ];
  for (const [p, type] of checks) {
    const res = await get('/clinic/' + p);
    assert.equal(res.status, 200, p);
    assert.match(res.headers.get('content-type') || '', type, p);
    await res.arrayBuffer();
  }
});

test('舊 /interactive/ 已移除；不存在的資源回 404，既有阻擋規則不受影響', async () => {
  for (const p of ['/interactive/', '/clinic/assets/index-doesnotexist.js', '/clinic/../server.js', '/.env', '/server.js']) {
    const res = await get(p);
    assert.equal(res.status, 404, p);
    await res.arrayBuffer();
  }
});

test('「日常」頁入口指向 /clinic/；公開頁面不再連到 /interactive/', async () => {
  const day = await (await get('/day-to-day.html')).text();
  // V2-MASTER-001：頁尾新增全站「探索」欄（系統介紹／GAME／互動式診所），所以只數頁尾之前的內文入口
  const dayBody = day.slice(0, day.indexOf('<footer'));
  assert.equal((dayBody.match(/href="\/clinic\/"/g) || []).length, 1, '日常頁內文應有一個 /clinic/ 入口');
  assert.ok(day.slice(day.indexOf('<footer')).includes('<li><a href="/clinic/">互動式診所</a></li>'), '頁尾探索欄有互動式診所');
  assert.match(day, /走進互動式診所，看看 ClinicOS 在每個空間能做什麼/);
  for (const f of fs.readdirSync(ROOT).filter((n) => n.endsWith('.html'))) {
    assert.doesNotMatch(fs.readFileSync(path.join(ROOT, f), 'utf8'), /\/interactive\//, f);
  }
  const home = await (await get('/')).text();
  assert.doesNotMatch(home, /\.glb/, '首頁不得載入 3D 模型');
});

test('三個獨立浮動入口：互動式診所 /clinic/、小遊戲 /game/、診所營運健檢；點擊事件各自獨立', () => {
  const siteJs = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'site.js'), 'utf8');
  assert.match(siteJs, /cls: 'float-entry--clinic', href: '\/clinic\/'.*event: 'clinicFloatingClick'/);
  assert.match(siteJs, /cls: 'float-entry--game', href: '\/game\/'.*title: '挑戰當一天院長'.*event: 'gameFloatingClick'/);
  assert.match(siteJs, /link\.href = CHECKUP_PATH \+ '\?from=floating-entry';/);
  assert.match(siteJs, /'clinicCheckupFloatingClick'/);
});

test('官網沒有把 /clinic/ 放進 sitemap，robots 不變', () => {
  const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  assert.doesNotMatch(sitemap, /\/clinic\/|\/interactive/);
  const robots = fs.readFileSync(path.join(ROOT, 'robots.txt'), 'utf8');
  assert.doesNotMatch(robots, /clinic\/|interactive/);
});
