/* =====================================================================
   ClinicOS 官網 — /interactive/ 互動式診所靜態路由測試（WEB-INTEGRATION-002）

   執行： npm test

   - /interactive/ 由既有 express.static 提供（正式建置放在 interactive/，
     由 ClinicOS_INTERACTIVE 的 scripts/release-to-website.mjs 產生），比照 /game/。
   - 只驗證路由、資源、入口與既有防護沒有被影響；不讀取 .env 內容，也不呼叫 LINE。
   - 瀏覽器層級（六區顯示／點選、手機、console、水平捲動）由
     ClinicOS_INTERACTIVE scripts/website-smoke.mjs 以本機官網伺服器實測。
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
const DIR = path.join(ROOT, 'interactive');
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

test('/interactive/ 回傳互動式診所 HTML：正式標題、描述、noindex、只用相對路徑', async () => {
  const res = await get('/interactive/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /text\/html/);
  const html = await res.text();
  assert.match(html, /<title>ClinicOS 互動式診所｜探索診所管理功能<\/title>/);
  assert.doesNotMatch(html, /原型/);
  assert.match(html, /<meta name="description" content="走進 ClinicOS 互動式診所[^"]*" \/>/);
  assert.match(html, /<meta name="robots" content="noindex, follow" \/>/);
  assert.doesNotMatch(html, /(src|href)="\//, '互動診所 HTML 只能用相對路徑');
});

test('/interactive 以 301 轉到 /interactive/（相對資源路徑才會正確）', async () => {
  const res = await get('/interactive');
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), '/interactive/');
});

test('BUILD_INFO 由發布腳本管理、為正式建置、來自已提交版本、不含本機路徑', () => {
  assert.equal(BUILD_INFO.managedBy, 'ClinicOS_INTERACTIVE scripts/release-to-website.mjs');
  assert.equal(BUILD_INFO.build.mode, 'production');
  assert.equal(BUILD_INFO.build.base, './');
  assert.equal(BUILD_INFO.build.noindex, true);
  assert.equal(BUILD_INFO.interactive.dirty, false);
  assert.match(BUILD_INFO.interactive.commit, /^[0-9a-f]{40}$/);
  assert.doesNotMatch(JSON.stringify(BUILD_INFO), /[A-Za-z]:\\\\|\/Users\/|\/home\//);
});

test('interactive/ 只有 BUILD_INFO 列出的檔案、雜湊一致、無 source map，且六區＋外殼的模型與貼圖各一份', () => {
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
  assert.deepEqual(models, packages.flatMap((id) => [`models/${id}/${id}.glb`, `models/${id}/ao.png`, `models/${id}/lightmap.png`]).sort());
});

test('互動診所的 JS、CSS、GLB 與光照貼圖都能取得', async () => {
  const checks = [
    [BUILD_INFO.files.find((f) => /^assets\/index-.*\.js$/.test(f.path)).path, /javascript/],
    [BUILD_INFO.files.find((f) => /^assets\/clinicApp-.*\.js$/.test(f.path)).path, /javascript/],
    [BUILD_INFO.files.find((f) => /\.css$/.test(f.path)).path, /text\/css/],
    ['models/lobby/lobby.glb', /model\/gltf-binary/],
    ['models/nurse/lightmap.png', /image\/png/],
    ['models/shell/ao.png', /image\/png/],
  ];
  for (const [p, type] of checks) {
    const res = await get('/interactive/' + p);
    assert.equal(res.status, 200, p);
    assert.match(res.headers.get('content-type') || '', type, p);
    await res.arrayBuffer();
  }
});

test('不存在的互動診所資源回 404，既有阻擋規則不受影響', async () => {
  for (const p of ['/interactive/assets/index-doesnotexist.js', '/interactive/models/nobody/nobody.glb', '/interactive/../server.js', '/.env', '/server.js']) {
    const res = await get(p);
    assert.equal(res.status, 404, p);
    await res.arrayBuffer();
  }
});

test('只有「日常」頁有互動診所入口，首頁不載入任何 3D 資源', async () => {
  const day = await (await get('/day-to-day.html')).text();
  const links = day.match(/href="\/interactive\/"/g) || [];
  assert.equal(links.length, 1, '日常頁應有一個 /interactive/ 入口');
  assert.match(day, /走進 3D 互動診所，看看 ClinicOS 在每個空間能做什麼/);
  const home = await (await get('/')).text();
  assert.doesNotMatch(home, /interactive|\.glb/, '首頁不得引用互動診所或 3D 模型');
  const siteJs = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'site.js'), 'utf8');
  assert.doesNotMatch(siteJs, /interactive/, '不新增彈窗或浮動入口');
});

test('官網沒有把 /interactive/ 放進 sitemap，robots 不變', () => {
  const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  assert.doesNotMatch(sitemap, /\/interactive/);
  const robots = fs.readFileSync(path.join(ROOT, 'robots.txt'), 'utf8');
  assert.doesNotMatch(robots, /interactive/);
});
