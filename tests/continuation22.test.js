/* =====================================================================
   CONTINUATION-22：全站隱私權政策、頁尾入口、發布 Gate 強化（R2／R7／R8 人工證據）
   只讀檔案；Gate 情境用暫存的合成證據檔，不改動真實的 release-evidence.json。
   ===================================================================== */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const gateMod = () => import(pathToFileURL(path.join(ROOT, 'scripts', 'release-gate.mjs')).href);
const PAGES = ['index.html', 'day.html', 'day-to-day.html', 'trust.html', 'management.html', 'future.html', 'contact.html',
  'together.html', 'system.html', 'clinic-checkup.html', 'security.html', 'intro/index.html', 'privacy.html'];

function withEvidence(items) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c22-evidence-'));
  const file = path.join(dir, 'evidence.json');
  fs.writeFileSync(file, JSON.stringify({ items }));
  return { file, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
const realItems = () => JSON.parse(read('scripts/release-evidence.json')).items;

test('PP-01 privacy.html：標題、描述、canonical、可索引、載入 GA4／Clarity 各一次、沿用既有版型', () => {
  const html = read('privacy.html');
  assert.match(html, /<title>隱私權政策｜ClinicOS 珂立雲<\/title>/);
  assert.match(html, /<meta name="description" content="[^"]{30,}">/);
  assert.match(html, /<link rel="canonical" href="https:\/\/clinicos\.com\.tw\/privacy\.html">/);
  assert.doesNotMatch(html, /name="robots"/);
  assert.equal((html.match(/<script src="assets\/js\/ga4\.js"><\/script>/g) || []).length, 1);
  assert.equal((html.match(/<script src="assets\/js\/clarity\.js"><\/script>/g) || []).length, 1);
  assert.match(html, /<header class="header" data-header data-nav="v2">/);
  assert.match(html, /assets\/css\/security\.css/);
  assert.doesNotMatch(html, /<style/, '不新增頁面專屬樣式');
});

test('PP-02 政策內容：14 段、Owner 核准公司資訊、不公開地址、不填生效日期', () => {
  const html = read('privacy.html');
  for (const s of ['scope', 'operator', 'data', 'purpose', 'forms', 'analytics', 'cookies', 'vendors', 'demos', 'retention', 'transfer', 'security', 'rights', 'updates']) {
    assert.ok(html.includes(`data-pp="${s}"`), s);
  }
  for (const t of ['恩傳有限公司', '83037685', 'clinicos@clinicos.com.tw', '02-2268-8833', 'https://lin.ee/sp5MbgH']) assert.ok(html.includes(t), t);
  assert.doesNotMatch(html, /地址|路\d|號\d*樓|負責人/, '不得新增地址或負責人');
  // C24 FINAL RELEASE（OD-C24-DIRECT-RELEASE-001 §14）：生效日期依實際正式發布日期登錄
  assert.doesNotMatch(html, /data-pending-legal="effective-date"/);
  assert.match(html, /生效日期：2026 年 12 月 18 日（官網 V2 正式發布日）/);
});

test('PP-03 政策不宣稱未經驗證的事項', () => {
  const text = read('privacy.html').replace(/<[^>]+>/g, '');
  for (const bad of [/完全匿名/, /不含任何個人資料/, /自動(?:清理|刪除)/, /已(?:確認|驗證).{0,10}後台/, /不保存.{0,6}IP/, /符合.{0,6}所有.{0,6}法/]) {
    assert.doesNotMatch(text, bad, String(bad));
  }
  assert.match(text, /十二個月/);
  assert.match(text, /分別管理/);
  assert.match(text, /網站主機位於新加坡/);
  assert.match(text, /實際處理地區依各服務提供者之規範/, '不把新加坡套用到所有服務');
  assert.match(text, /依各服務提供者的規範處理連線資訊/);
});

test('PP-04 Cookie 表與程式實際使用的瀏覽器儲存 key 一致（防漂移）', () => {
  const html = read('privacy.html');
  const src = read('assets/js/site.js') + read('assets/js/clinic-checkup/checkup-state.js');
  const keys = [...new Set([...src.matchAll(/'(clinicos_[a-z0-9_]+_v[0-9_]+)'/g)].map((m) => m[1]))];
  assert.ok(keys.length >= 5, `找到 ${keys.length} 個 key`);
  for (const k of keys) assert.ok(html.includes(k), `privacy.html 未列出 ${k}`);
  for (const c of ['_ga', '_clck', '_clsk']) assert.ok(html.includes(c), c);
});

test('PP-05 GAME／互動式診所：說明與實際一致（不使用瀏覽器儲存、不連外、模擬資料）', () => {
  const html = read('privacy.html');
  assert.match(html, /模擬資料/);
  assert.match(html, /不會傳送至伺服器/);
  const bundles = ['game', 'clinic'].flatMap((d) => fs.readdirSync(path.join(ROOT, d, 'assets')).filter((f) => f.endsWith('.js')).map((f) => path.join(d, 'assets', f)));
  for (const f of bundles) {
    const js = read(f);
    assert.doesNotMatch(js, /localStorage|sessionStorage|indexedDB|document\.cookie/, f);
    assert.doesNotMatch(js, /sendBeacon|XMLHttpRequest|WebSocket/, f);
  }
});

test('PP-06 全站頁尾：13 個對外頁面各一個「隱私權政策」連結，位置在資訊安全之後', () => {
  for (const f of PAGES) {
    const footer = (read(f).match(/<footer[\s\S]*?<\/footer>/) || [''])[0];
    const pre = f.startsWith('intro/') ? '\\.\\./' : '';
    const links = footer.match(new RegExp(`<a href="${pre}privacy\\.html"[^>]*>隱私權政策</a>`, 'g')) || [];
    assert.equal(links.length, 1, f);
    assert.ok(footer.indexOf('security.html') < footer.indexOf('privacy.html'), `${f} 順序`);
  }
  assert.match(read('privacy.html'), /<a href="privacy\.html" aria-current="page">隱私權政策<\/a>/);
});

test('PP-07 三張表單告知未被修改：仍一致、同意欄位未預先勾選', () => {
  const block = (f) => (read(f).match(/<ul data-privacy-notice="c19">[\s\S]*?<\/ul>/) || [''])[0].replace(/\s+/g, ' ');
  const a = block('contact.html');
  assert.ok(a.length > 500);
  assert.equal(block('intro/index.html'), a);
  assert.equal(block('clinic-checkup.html'), a);
  for (const f of ['contact.html', 'intro/index.html', 'clinic-checkup.html']) {
    const consent = read(f).match(/<input[^>]*name="consent"[^>]*>/g) || [];
    assert.ok(consent.length >= 1, f);
    for (const c of consent) assert.doesNotMatch(c, /\bchecked\b/, f);
  }
});

test('PP-08 sitemap 本輪不變（政策頁靠頁尾入口；SEO Phase 2 未啟動）', () => {
  assert.doesNotMatch(read('sitemap.xml'), /privacy\.html/);
});

test('GATE22-01 真實清冊：沒有任何項目被預設為 PASS／NOT_APPLICABLE（只有 Owner 能填）', () => {
  /* C24 規格變更：Owner 於 C24 §0／§5 核准 C23 視覺（CF-UAT-01／02 PASS、C23_DESIGN_FREEZE APPROVED），只有 R9-UAT-C23 依此填 PASS，
     且必須綁 visual 指紋並填齊 Owner、日期、引用。其他項目仍不得預設放行。 */
  // C24 ADDENDUM-01：Owner 核准 OD-C24-02（V2 首發停用 Clarity）→ 只登錄「發布策略」，不代表 R8 其他項目通過
  const OWNER_APPROVED = { 'R9-UAT-C23': { appliesTo: '655EB31BA69E913A', date: '2026-12-18', ref: /C24-MASTER/ }, 'R8-CLARITY-LAUNCH-STRATEGY': { appliesTo: 'V2 首發（clarity.js CLARITY_LAUNCH=false）', date: '2026-12-18', ref: /OD-C24-02/ } };
  for (const i of realItems()) {
    const ok = OWNER_APPROVED[i.id];
    if (ok) {
      assert.equal(i.status, 'PASS', i.id);
      assert.equal(i.approvedBy, 'Owner', i.id);
      assert.equal(i.date, ok.date, i.id);
      assert.equal(i.appliesTo, ok.appliesTo, i.id);
      assert.match(i.ref, ok.ref, i.id);
      continue;
    }
    assert.ok(!['PASS', 'NOT_APPLICABLE'].includes(i.status), `${i.id} 不得預設放行`);
    assert.equal(i.approvedBy, null, i.id);
  }
  const ids = realItems().map((i) => i.id);
  for (const id of ['R2-UAT-VISUAL', 'R2-GA4-ADMIN', 'R2-CLARITY-ADMIN', 'R2-NOTIFY-TARGET', 'R2-NOTIFY-RECEIPT', 'R2-RETENTION-PRACTICE',
    // C23 規格變更：R8 拆為 PROVIDER／LEGAL／OWNER（技術條件改由 G13 自動檢查）；新增 R9
    'R7-OWNER-APPROVAL', 'R7-EFFECTIVE-DATE', 'R8-PROVIDER-GA4', 'R8-PROVIDER-CLARITY', 'R8-CLARITY-LAUNCH-STRATEGY', 'R8-INFRA-LOGS', 'R8-LEGAL', 'R8-OWNER', 'R9-UAT-C23', 'R9-HOTFIX-INTEGRATION']) assert.ok(ids.includes(id), id);
  const text = JSON.stringify(realItems()); // 只檢查項目本身；說明文字裡的「不放密碼」不算
  assert.doesNotMatch(text, /[A-Z]:\\\\|password|密碼|token|83037685/i, '清冊項目不得含路徑、憑證或公司識別資料');
});

test('GATE22-02 R2 技術條件通過但人工證據缺少 → preview 通過、release 擋下', async () => {
  const { runGate } = await gateMod();
  const preview = runGate(ROOT, { mode: 'preview' });
  assert.equal(preview.results.find((r) => r.id === 'G12').fail, false);
  assert.equal(preview.results.find((r) => r.id === 'R2E').fail, false, 'preview 只提示');
  assert.ok(preview.results.find((r) => r.id === 'R2E').errors.length > 0, 'preview 仍要列出待辦');
  const release = runGate(ROOT, { mode: 'release' });
  const r2e = release.results.find((r) => r.id === 'R2E');
  assert.equal(r2e.fail, true);
  assert.ok(r2e.errors.length > 0);
  assert.ok(!r2e.errors.some((e) => e.startsWith('R2-GA4-ADMIN')), 'C24 A2 Owner D-7：GA4 首發停用，R2-GA4-ADMIN 依 requiredWhen 不列入');
});

test('GATE22-03 R7：頁面存在但未經 Owner 核准、生效日期未定、GAME／3D 無入口 → 擋下', async () => {
  const { runGate } = await gateMod();
  const r7 = runGate(ROOT, { mode: 'release' }).results.find((r) => r.id === 'R7');
  assert.equal(r7.fail, true);
  const joined = r7.errors.join('\n');
  assert.match(joined, /R7-OWNER-APPROVAL/);
  assert.doesNotMatch(joined, /生效日期仍待確認/);   // C24 FINAL RELEASE：生效日期已登錄；R7 仍因 Owner 證據擋下（OWNER_APPROVED_DEFERRED_AFTER_RELEASE 不視為通過）
  /* C24 規格變更：GAME／3D 已在原始碼加入隱私權政策與 Cookie 設定入口並重新建置 → 不再列為缺口；
     缺入口、順序錯誤的擋下情境改由 tests/continuation24.test.js 以暫存 fixture 驗證。 */
  assert.doesNotMatch(joined, /尚無隱私權政策入口|尚無 Cookie 設定入口|載入順序不正確/);
});

test('GATE22-04 Cookie 要求未確認 → R8 擋下；證據檔讀不到也擋下', async () => {
  const { runGate } = await gateMod();
  assert.equal(runGate(ROOT, { mode: 'release' }).results.find((r) => r.id === 'R8').fail, true);
  const missing = runGate(ROOT, { mode: 'release', evidence: path.join(os.tmpdir(), 'no-such-evidence.json') });
  for (const id of ['R2E', 'R7', 'R8']) assert.equal(missing.results.find((r) => r.id === id).fail, true, id);
});

test('GATE22-05 B8 仍在發布樹、非乾淨 checkout → R6 擋下（沿用 C21）', async () => {
  const { runGate } = await gateMod();
  const r6 = runGate(ROOT, { mode: 'release' }).results.find((r) => r.id === 'R6');
  /* C24：開發工作樹仍保留 B8 原始檔（不刪除）→ R6 必須擋下；乾淨 checkout（c24\rc-checkout）沒有 B8 → R6 應通過。
     兩種情況都檢查「R6 結果與 B8 是否存在完全一致」，不放寬。 */
  const retired = JSON.parse(read('lib/retired-assets.json'));
  const list = (Array.isArray(retired) ? retired : retired.paths || retired.files || []).map((x) => (typeof x === 'string' ? x : x.path));
  assert.ok(list.length >= 2, '撤回素材清冊');
  const present = list.some((p) => fs.existsSync(path.join(ROOT, p.replace(/^\//, ''))));
  assert.equal(r6.fail, present, `B8 ${present ? '存在' : '不存在'}`);
});

test('GATE22-06 人工證據規則：狀態、Owner、日期、引用、適用版本、內容指紋', async () => {
  const { evidenceProblem, fingerprints } = await gateMod();
  const prints = fingerprints(ROOT);
  assert.match(prints.notice, /^[0-9A-F]{16}$/);
  assert.match(prints.privacy, /^[0-9A-F]{16}$/);
  const ok = { id: 'X', status: 'PASS', approvedBy: 'Owner', date: '2026-12-31', ref: 'UAT-C22', appliesTo: 'v2-candidate' };
  assert.equal(evidenceProblem(ok, prints), null);
  assert.match(evidenceProblem({ ...ok, status: 'EVIDENCE_PENDING' }, prints), /EVIDENCE_PENDING/);
  assert.match(evidenceProblem({ ...ok, status: 'NOT_RUN' }, prints), /NOT_RUN/);
  assert.match(evidenceProblem({ ...ok, approvedBy: 'Claude' }, prints), /Owner/);
  assert.match(evidenceProblem({ ...ok, date: null }, prints), /日期/);
  assert.match(evidenceProblem({ ...ok, ref: '' }, prints), /引用/);
  assert.match(evidenceProblem({ ...ok, appliesTo: null }, prints), /適用版本/);
  assert.match(evidenceProblem({ ...ok, bind: 'privacy', appliesTo: '0000000000000000' }, prints), /重新核准/);
  assert.equal(evidenceProblem({ ...ok, bind: 'privacy', appliesTo: prints.privacy }, prints), null);
  assert.equal(evidenceProblem({ ...ok, status: 'NOT_APPLICABLE' }, prints), null, '例外仍需 Owner＋引用');
  assert.match(evidenceProblem(undefined, prints), /缺少/);
});

test('GATE22-07 合成情境：所有人工證據齊備（只用暫存 fixture）→ R2E、R8 通過；R7 仍由技術條件擋下', async () => {
  const { runGate, fingerprints } = await gateMod();
  const prints = fingerprints(ROOT);
  const items = realItems().map((i) => ({ ...i, status: 'PASS', approvedBy: 'Owner', date: '2026-12-31', ref: `FIXTURE-${i.id}`, appliesTo: i.bind ? prints[i.bind] : 'fixture' }));
  const ev = withEvidence(items);
  try {
    const out = runGate(ROOT, { mode: 'release', evidence: ev.file });
    assert.equal(out.results.find((r) => r.id === 'R2E').fail, false);
    assert.equal(out.results.find((r) => r.id === 'R8').fail, false);
    const r7 = out.results.find((r) => r.id === 'R7');
    assert.ok(r7.errors.every((e) => !/R7-OWNER-APPROVAL|R7-EFFECTIVE-DATE/.test(e)), '人工項目已放行');
    assert.equal(r7.fail, false, 'C24 FINAL RELEASE：生效日期已登錄、GAME／3D 入口已具備，人工證據齊備時 R7 放行');
  } finally {
    ev.done();
  }
  // C24：真實清冊只有 Owner 已核准的 R9-UAT-C23 為 PASS（見 GATE22-01）；其他項目未被 fixture 改動
  assert.equal(realItems().filter((i) => !['R9-UAT-C23', 'R8-CLARITY-LAUNCH-STRATEGY'].includes(i.id)).every((i) => i.status !== 'PASS'), true, '真實清冊未被改動');
});

test('GATE22-08 內容改動後，綁定指紋的核准自動失效', async () => {
  const { fingerprints } = await gateMod();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c22-fp-'));
  try {
    fs.writeFileSync(path.join(dir, 'privacy.html'), read('privacy.html').replace('隱私權政策</h1>', '隱私權政策（改）</h1>'));
    fs.mkdirSync(path.join(dir, 'intro'));
    fs.writeFileSync(path.join(dir, 'contact.html'), read('contact.html'));
    const a = fingerprints(ROOT);
    const b = fingerprints(dir);
    assert.notEqual(a.privacy, b.privacy);
    assert.equal(a.notice, b.notice);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SRV22-01 /privacy.html 不會被靜態路徑封鎖', () => {
  process.env.LINE_CHANNEL_ACCESS_TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN || 'test-access-token';
  const cwd = process.cwd();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'c22-srv-'));
  process.chdir(tmp); // dotenv 只看 cwd：空資料夾，不會讀到網站 .env
  try {
    const { isBlockedRequestPath } = require('../server').__test;
    assert.equal(isBlockedRequestPath('/privacy.html'), false);
    assert.equal(isBlockedRequestPath('/privacy'), false);
  } finally {
    process.chdir(cwd);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
