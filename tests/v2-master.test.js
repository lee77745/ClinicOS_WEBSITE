/* =====================================================================
   ClinicOS 官網 V2 — 三端整合 + 廣告轉換靜態守門
   （TASK-CLINICOS-WEBSITE-V2-MASTER-001 + ADDENDUM-01）

   執行： npm test
   只讀檔案，不啟動伺服器、不呼叫外部服務。守住：
   - 公開頁面不顯示任何內部開發／發布進度字眼（CONTINUATION-05-V2）；內部狀態清冊保留，
     平板功能不得被寫成「已上線」，正式發布時未上線功能由 release-gate R3 擋下。
   - 不出現未經驗證的法律效力、認證、保證或最高級宣稱。
   - 七個轉換事件都在；lead_submit 只在伺服器確認成功後觸發。
   - 預約表單只要求三個必填欄位 + 個資告知勾選。
   - /intro/ 到達頁 noindex 且不在 sitemap；system.html 在 sitemap。
   - 新頁面引用的圖片都存在。
   ===================================================================== */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const V2_PAGES = ['index.html', 'day.html', 'day-to-day.html', 'trust.html', 'management.html',
  'contact.html', 'together.html', 'system.html', 'intro/index.html'];
const strip = (html) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ');

test('三端定位：首頁、系統介紹與到達頁都有「一套系統，三種介面」', () => {
  for (const f of ['index.html', 'system.html', 'intro/index.html']) {
    assert.match(strip(read(f)), /一套系統，\s*(<br>)?\s*三種介面/, f);
  }
  const home = read('index.html');
  // 首屏下方的三端產品定位，各自連到系統介紹的對應分頁（UAT-WEBSITE-001 §3.6）
  const ends = home.slice(home.indexOf('class="shell home-hero__ends"'), home.indexOf('</nav>', home.indexOf('class="shell home-hero__ends"')));
  for (const [hash, device, role] of [['desktop', '電腦版', '營運管理中心'], ['tablet', '平板版', '無紙化服務中心'], ['mobile', '手機版', '行動作業中心']]) {
    assert.match(ends, new RegExp(`href="system\\.html#${hash}"><span class="home-hero__end-device">${device}</span><span class="home-hero__end-name">${role}</span>`), role);
  }
});

test('平板功能不顯示發布狀態，但內部清冊仍標示未上線；平板 14 項都在', () => {
  const sys = read('system.html');
  const tablet = sys.slice(sys.indexOf('id="panel-tablet"'), sys.indexOf('id="panel-mobile"'));
  const cards = tablet.split('<article class="v2-feat">').slice(1);
  assert.ok(cards.length >= 12, '平板至少 12 項功能');
  assert.match(sys, /id="panel-tablet"[^>]*data-feature-key="tablet"/, '平板分頁標出功能代號，供正式發布檢查');
  for (const card of cards) assert.doesNotMatch(card, /v2-badge|data-status|驗收中|開發中|已上線/, card.slice(0, 120));
  const dtd = read('day-to-day.html');
  const paperless = dtd.slice(dtd.indexOf('id="paperless"'), dtd.indexOf('Chapter CTA'));
  assert.equal((paperless.match(/<article class="v2-feat"/g) || []).length, 14, '平板無紙化專區 14 項（R3-03 統一清冊）');
  assert.doesNotMatch(paperless, /v2-badge|已上線|驗收中|開發中/);
  const cfg = JSON.parse(read('scripts/feature-status.json'));
  assert.notEqual(cfg.features.tablet.status, 'live', '內部清冊：平板仍未正式上線（不得因移除公開標籤而改成 live）');
  assert.equal(cfg.features['tablet.transfer'].status, 'dev');
});

test('沒有未經驗證的法律效力、認證、保證或最高級宣稱', () => {
  const banned = [
    [/具(有)?法律效力|等同(紙本|親筆)簽名|符合.{0,6}(法規|法令)/, '法律效力／法規符合'],
    [/通過.{0,8}認證|ISO\s?27001|HIPAA/, '認證'],
    [/保證|百分之百|100%/, '保證'],
    [/(市場|業界|台灣|全台)第一|第一名|第一品牌|最佳|唯一|No\.?\s?1/, '最高級'],
    [/提升\s?\d+\s?%|節省\s?\d+\s?(%|小時)|減少\s?\d+\s?%/, '未經驗證的效益數字'],
  ];
  for (const f of V2_PAGES) {
    const text = strip(read(f));
    for (const [re, label] of banned) assert.doesNotMatch(text, re, `${f}：${label}`);
  }
});

test('七個轉換事件都在 site.js；lead_submit 只在伺服器確認成功之後', () => {
  const js = read('assets/js/site.js');
  for (const name of ['landing_page_view', 'scroll_50', 'view_system', 'start_game', 'click_line', 'click_demo', 'lead_submit']) {
    assert.match(js, new RegExp(`'${name}'`), name);
  }
  const ok = js.indexOf("result.data.ok !== true) throw new Error('request failed')");
  const lead = js.indexOf("track('lead_submit'");
  const fail = js.indexOf('訊息暫時無法送出。');
  assert.ok(ok > 0 && lead > ok && lead < fail, 'lead_submit 必須在成功判斷之後、失敗處理之前');
  assert.equal((js.match(/track\('lead_submit'/g) || []).length, 1, 'lead_submit 只有一個觸發點');
  // 分析平台只拿事件與非個資參數：track() 不得讀取表單欄位
  const trackFn = js.slice(js.indexOf('function track(name, params)'), js.indexOf('function trackOnce('));
  assert.doesNotMatch(trackFn, /phone|email|clinic\b|contactForm|\.value/);
  // UTM 只用來源欄位送到官方 LINE；保留在 storage 跨頁不遺失
  assert.match(js, /clinicos_attr_first_v1/);
  assert.match(js, /payload\.source = window\.ClinicOSTrack\.attribution\.describe\(\)/);
});

test('預約表單：三個必填 + 個資告知勾選 + 防垃圾欄位；兩張表單一致', () => {
  for (const f of ['contact.html', 'intro/index.html']) {
    const html = read(f);
    const form = html.slice(html.indexOf('<form'), html.indexOf('</form>'));
    const required = [...form.matchAll(/name="([a-z]+)"[^>]*\brequired\b/g)].map((m) => m[1]).sort();
    assert.deepEqual(required, ['clinic', 'consent', 'name', 'phone'], f);
    assert.match(form, /name="website"/, `${f} honeypot`);
    assert.match(form, /個人資料蒐集告知/, `${f} 個資告知`);
    assert.match(form, /data-clarity-mask="true"/, `${f} Clarity 遮蔽表單`);
  }
});

test('到達頁 /intro/ noindex、不在 sitemap；system.html 在 sitemap', () => {
  const intro = read('intro/index.html');
  assert.match(intro, /<meta name="robots" content="noindex, follow">/);
  assert.match(intro, /id="lead-form"/);
  const xml = read('sitemap.xml');
  assert.ok(xml.includes('<loc>https://clinicos.com.tw/system.html</loc>'));
  assert.ok(!xml.includes('/intro/'));
  const sys = read('system.html');
  assert.doesNotMatch(sys, /noindex/);
  assert.equal((sys.match(/<h1[\s>]/g) || []).length, 1);
});

test('三大入口互通：系統介紹、GAME、互動式診所都有入口；頁尾有探索欄', () => {
  for (const f of ['index.html', 'system.html', 'intro/index.html']) {
    const html = read(f);
    assert.match(html, /href="(\.\.\/)?system\.html"/, `${f} → 系統介紹`);
    assert.match(html, /href="\/game\/"/, `${f} → GAME`);
  }
  for (const f of ['index.html', 'day.html', 'day-to-day.html', 'trust.html', 'management.html', 'future.html', 'contact.html', 'together.html', 'security.html', 'system.html']) {
    const foot = read(f).split('<footer')[1] || '';
    assert.ok(foot.includes('<p class="footer__col-title">探索</p>'), `${f} 頁尾探索欄`);
  }
});

test('新頁面引用的圖片都存在（不得出現破圖）', () => {
  for (const f of ['index.html', 'system.html', 'intro/index.html', 'day-to-day.html']) {
    const html = read(f);
    const base = path.dirname(path.join(ROOT, f));
    const refs = new Set();
    for (const m of html.matchAll(/(?:src|srcset)="([^"]+)"/g)) {
      for (const part of m[1].split(',')) {
        const url = part.trim().split(/\s+/)[0];
        if (/^(https?:)?\/\//.test(url) || url.startsWith('data:')) continue;
        if (/\.(png|jpe?g|webp|avif)$/.test(url)) refs.add(url);
      }
    }
    assert.ok(refs.size > 0, f);
    for (const url of refs) {
      const p = url.startsWith('/') ? path.join(ROOT, url) : path.join(base, url);
      assert.ok(fs.existsSync(p), `${f} 找不到 ${url}`);
    }
  }
});

test('預覽占位素材有明確標示，不冒充系統畫面', () => {
  const sys = read('system.html');
  // MOBILE-002 第四批之後已沒有占位；若之後又出現占位，仍必須明確標示
  const blocks = sys.match(/<div class="v2-placeholder"[\s\S]*?<\/div>/g) || [];
  for (const b of blocks) assert.match(b, /預覽占位素材/);
});

/* ---------------- OWNER REVIEW ROUND 01（R2） ---------------- */

test('R2-03 → UAT-WEBSITE-003 狀態清冊：公開頁面沒有狀態徽章；功能標記都對應清冊；徽章或未知代號會被偵測', async () => {
  const fsMod = await import(require('node:url').pathToFileURL(path.join(ROOT, 'scripts', 'feature-status.mjs')).href);
  const { count, problems } = fsMod.check(ROOT);
  assert.ok(count >= 30, `功能標記數 ${count}`);
  assert.deepEqual(problems, []);
  const cfg = fsMod.loadStatus(ROOT);
  assert.notEqual(cfg.features.tablet.status, 'live');
  assert.notEqual(cfg.features['tablet.transfer'].status, 'live');
  // 有人把舊徽章放回公開頁面，或寫了清冊沒有的代號，check 必須失敗
  assert.ok(fsMod.scan('<span class="v2-badge v2-badge--uat" data-status="tablet">驗收中</span>', cfg).some((it) => it.error));
  assert.ok(fsMod.scan('<p data-feature-key="tablet.new">x</p>', cfg).some((it) => it.error));
  assert.ok(fsMod.scan('<h4 data-feature="T99">x</h4>', cfg).some((it) => it.error));
  // 平板 14 項標記會對回內部狀態（正式發布檢查用）
  const uses = fsMod.featureUse(ROOT);
  assert.ok(uses.some((u) => u.tid === 'T10' && u.key === 'tablet.transfer' && u.status === 'dev'));
});

test('R2-01 專業背書：首頁、信任、同行、到達頁、頁尾都有；只引用公開資訊，無照片、無虛構經歷', () => {
  for (const [f, place] of [['index.html', 'home'], ['trust.html', 'trust'], ['together.html', 'together'], ['intro/index.html', 'intro']]) {
    const html = read(f);
    assert.match(html, new RegExp(`data-expert="${place}"`), `${f} data-expert`);
    assert.match(html, new RegExp(`href="https://stephen\\.clinicos\\.com\\.tw/about"[^>]*data-expert-link="${place}"`), `${f} 個人網站連結`);
  }
  for (const f of ['index.html', 'day.html', 'day-to-day.html', 'trust.html', 'management.html', 'future.html', 'contact.html', 'together.html', 'security.html', 'system.html', 'intro/index.html']) {
    const foot = read(f).split('<footer')[1] || '';
    assert.match(foot, /href="https:\/\/stephen\.clinicos\.com\.tw"[^>]*data-expert-link="footer"/, `${f} 頁尾個人網站連結`);
  }
  for (const f of ['index.html', 'trust.html', 'intro/index.html']) {
    const html = read(f);
    const sec = html.slice(html.indexOf('id="expert"'), html.indexOf('</section>', html.indexOf('id="expert"')));
    assert.doesNotMatch(sec, /<img|<picture/, `${f} 專業背書不得放照片`);
    assert.match(strip(sec).replace(/\s+/g, ''), /診所經營管理・制度設計・數位轉型顧問/, `${f} 職稱與個人網站一致`);
    assert.doesNotMatch(strip(sec), /\d+\s*年|年資|超過\s*\d+|\d+\s*(家|間)診所|證照|博士|碩士|執照|講師|認證/, `${f} 不得出現未經核對的經歷數字或頭銜`);
  }
  const js = read('assets/js/site.js');
  assert.match(js, /trackOnce\('view_expert'/);
  assert.match(js, /track\('click_expert_site'/);
  assert.match(js, /sig === lastSig && now - lastSigAt < 1000/, '事件 1 秒去重');
});

/* ---------------- OWNER REVIEW ROUND 03（R3） ---------------- */

const gateMod = () => import(require('node:url').pathToFileURL(path.join(ROOT, 'scripts', 'release-gate.mjs')).href);

test('R3 發布前檢查（preview 模式）全部通過；release 模式仍擋下占位素材、待補個資告知與未上線功能', async () => {
  const { runGate } = await gateMod();
  const preview = runGate(ROOT, { mode: 'preview' });
  const failed = preview.results.filter((r) => r.fail).map((r) => `${r.id} ${r.errors.join(' / ')}`);
  assert.deepEqual(failed, []);
  const release = runGate(ROOT, { mode: 'release' });
  assert.equal(release.ok, false, '個資告知、未上線功能與預覽限定素材處理前，release 模式不得通過');
  const ids = release.results.filter((r) => r.fail).map((r) => r.id);
  // MOBILE-002 第四批之後占位已全部補齊（R1 通過）；預覽限定素材改由 R5 擋下
  // C21：Singapore 已確認，R2 不再因區域標記失敗（規格變更）；開發樹保留 B8 原檔，release 模式由 R6 擋下
  // C24 ADDENDUM-02：15 張產品素材已全部以正式版合成資料重拍並取代，R5 改為通過；R3 仍擋下（平板等未上線功能）
  assert.ok(ids.includes('R3'), 'release 模式應擋下 R3');
  assert.ok(!ids.includes('R5'), 'R5 已無預覽限定素材');
  // C24 ADDENDUM-01：R6 只在 B8 原檔仍在時擋下（開發樹保留原檔＝擋下；乾淨 checkout 沒有＝通過），與 GATE22-05 相同規則
  const b8 = ['assets/img/v2/phone-employee-home-390.jpg', 'assets/img/v2/zoom/phone-employee-home.jpg'].some((p) => fs.existsSync(path.join(ROOT, p)));
  assert.equal(ids.includes('R6'), b8, `R6 應${b8 ? '' : '不'}擋下`);
  assert.ok(ids.every((id) => id.startsWith('R')), `G 項不應失敗：${ids.join(',')}`);
});

test('UAT-WEBSITE-003 公開內容沒有內部進度字眼；必要聲明與非發布狀態用語不受影響', async () => {
  const { runGate, progressWords, gameUnreleased } = await gateMod();
  const g8 = runGate(ROOT, { mode: 'preview' }).results.find((r) => r.id === 'G8');
  assert.deepEqual(g8.errors, []);
  for (const s of ['平板版驗收中', '桌機已上線', '尚未正式上線', '尚未開放', '開發中', '即將推出', 'COMING SOON', '狀態：UAT', 'LIVE', '規劃中']) {
    assert.ok(progressWords(s).length > 0, `應偵測到：${s}`);
  }
  for (const s of ['導入流程：需求討論、系統建置、教育訓練、正式上線', '已啟用', '可設定', '目前不提供', '任務完成', '遊戲模擬數據・不代表實際產品效益', '電子簽名的法律效力依相關法規而定']) {
    assert.deepEqual(progressWords(s), [], `不應誤判：${s}`);
  }
  // 必要聲明仍在
  assert.match(read('trust.html'), /不代為認定其法律效力/);
  assert.match(strip(read('system.html')), /所有姓名、電話與金額皆為示範或合成資料/);
  // GAME 內部狀態：未上線任務在 release 模式會被列出
  assert.deepEqual(gameUnreleased("  { id: 'P07', device: 'tablet', release: 'dev' },\n  { id: 'M04', device: 'mobile', release: 'live' },"), ['P07（tablet，dev）']);
});

test('UAT-WEBSITE-001 首頁首屏：雙欄、標題自然斷行、真實三端畫面、主次 CTA', () => {
  const home = read('index.html');
  const hero = home.slice(home.indexOf('<section class="home-hero'), home.indexOf('</section>', home.indexOf('<section class="home-hero')));
  assert.match(hero, /class="home-hero home-hero--split"/);
  // CONTINUATION-13 OD-SEO-08：平板公開資格確認前，定位文字採備案「診所管理系統・智慧營運管理」
  assert.match(hero, /<p class="home-hero__position"[^>]*>診所管理系統・智慧營運管理<\/p>/);
  // 每個片語各自不斷開，「事。」不會單獨成行
  assert.match(hero, /<span class="v2-keep">讓診所營運，<\/span><br><span class="v2-keep">更專注在<\/span><span class="v2-keep"><span class="home-hero__accent">重要的事<\/span>。<\/span>/);
  assert.match(strip(hero).replace(/\s+/g, ''), /整合診所營運管理、平板無紙化服務與手機行動作業，讓每一天的經營，都能有跡可循。/);
  assert.match(hero, /<span class="v2-keep">都能有跡可循。<\/span>/, '簡介結尾不讓「循。」單獨成行');
  assert.match(hero, /<a class="btn btn--primary" href="contact\.html#start-form" data-cta="home_hero">預約免費產品展示<\/a>/);
  assert.match(hero, /<a class="btn btn--ghost" href="system\.html">探索系統功能<\/a>/);
  for (const img of ['day-rt-workbench-800', 'v2/tab-workbench-800', 'v2/phone-switch-390']) assert.ok(hero.includes(`assets/img/${img}`), img);
  assert.doesNotMatch(hero, /tab-transfer/, '療程轉讓開發中畫面不放首屏');
  const css = read('assets/css/v2.css');
  assert.match(css, /\.home-hero--split \.home-hero__copy \{ max-width: none;/, '解除 46em 窄欄');
  assert.match(css, /@media \(min-width: 960px\) \{ \.home-hero__grid \{ grid-template-columns: minmax\(0, 1\.08fr\) minmax\(0, 1fr\); \} \}/);
});

/* ---------------- CONTINUATION-06（第二輪 Owner UAT） ---------------- */

test('UAT-R2-003 手機版完整功能：M01–M22 每項一張卡（依內部清冊），每張都有截圖或標示清楚的占位', () => {
  const sys = read('system.html');
  const mobile = sys.slice(sys.indexOf('id="panel-mobile"'), sys.indexOf('</section>', sys.indexOf('id="panel-mobile"')));
  const ids = [...mobile.matchAll(/data-mfeature="(M\d\d)"/g)].map((m) => m[1]);
  const expected = Array.from({ length: 22 }, (_, i) => `M${String(i + 1).padStart(2, '0')}`);
  assert.deepEqual(ids, expected, '依清冊順序，不重複、不漏項');
  for (const card of mobile.split('<article class="v2-feat"').slice(1)) {
    assert.match(card, /v2-shot--phone/, card.slice(0, 80));
    assert.match(card, /<img data-zoom-src=|<img data-zoom-pending="dpr1"|class="v2-placeholder"><span><strong>預覽占位素材<\/strong>/, card.slice(0, 80));
    assert.match(card, /<b>情境：<\/b>[^<]+<br><b>角色：<\/b>/);
  }
  for (const name of ['今日預約', '新客預約', '預約管理與報到', '舊客資料・行動客戶中心', '我的業績', '我的客戶', '客情與追蹤任務', '影像紀錄與術前術後比較', '上傳中心', '管理者中心首頁', '全隊客情', '費用申請', '零用金申請', '簽核中心', '電子同意書遠端簽署']) {
    assert.ok(mobile.includes(`>${name}</h5>`), name);
  }
  assert.match(sys, /id="panel-mobile"[^>]*data-feature-key="mobile"/);
  // 候選版權限行為與正式版不同的截圖（B2）只能作預覽：一定帶 preview-only 標記，正式發布由 R5 擋下
  const m10 = mobile.slice(mobile.indexOf('data-mfeature="M10"'), mobile.indexOf('</article>', mobile.indexOf('data-mfeature="M10"')));
  assert.doesNotMatch(m10, /phone-images-390\.jpg"[^>]*data-asset-use="preview-only"/);   // C24 A2：B2 已改為正式版實拍（合成照片）
});

test('UAT-R2-001 三端主要分類統一為電腦版、平板版、手機版；公開頁面不再用「桌機」', () => {
  for (const f of V2_PAGES.concat(['future.html', 'security.html', 'faq.html'])) {
    assert.doesNotMatch(read(f), /桌機/, f);
  }
  assert.match(read('system.html'), /id="tab-desktop"[^>]*>[\s\S]*?電腦版\s*<\/button>/);
});

test('UAT-R2-002 截圖放大：共用燈箱、原圖只在開啟時載入、鍵盤與觸控、關閉後焦點返回；不停用瀏覽器縮放', () => {
  const js = read('assets/js/site.js');
  const zoom = js.slice(js.indexOf('(function screenshotZoom()'), js.indexOf('(function floatingEntry()'));
  assert.ok(zoom.length > 0);
  assert.match(zoom, /root\.setAttribute\('role', 'dialog'\)/);
  assert.match(zoom, /root\.setAttribute\('aria-modal', 'true'\)/);
  assert.match(zoom, /aria-label="關閉放大檢視"/);
  assert.match(zoom, /pic\.src = img\.getAttribute\('data-zoom-src'\)/, '原圖在開啟時才指定');
  assert.match(zoom, /addEventListener\('wheel'/);
  assert.match(zoom, /pinch = \{ dist:/, '雙指縮放');
  assert.match(zoom, /e\.key === 'Escape'/);
  assert.match(zoom, /lastTrigger\.focus\(\{ preventScroll: true \}\)/, '關閉後焦點返回');
  assert.match(zoom, /pic\.removeAttribute\('src'\)/, '關閉後釋放大圖');
  assert.match(zoom, /token !== openToken/, '快速切換時忽略過時的載入結果');
  assert.match(zoom, /圖片暫時無法載入/);
  assert.doesNotMatch(zoom, /window\.open|location\.href\s*=/, '不跳轉、不開新分頁');
  const css = read('assets/css/components.css');
  assert.match(css, /\.zoom__stage \{[\s\S]*?touch-action: none;/);
  assert.doesNotMatch(css.replace(/\.zoom__stage \{[\s\S]*?\}/, ''), /touch-action: none/, '只有燈箱內停用觸控手勢');
  for (const f of V2_PAGES) assert.doesNotMatch(read(f), /user-scalable\s*=\s*no|maximum-scale\s*=\s*1/, `${f} 不得停用瀏覽器縮放`);
  // 系統介紹的放大原圖解析度高於頁面縮圖
  const sys = read('system.html');
  for (const m of sys.matchAll(/<img data-zoom-src="([^"]+)" src="([^"]+)"/g)) {
    assert.ok(fs.statSync(path.join(ROOT, m[1])).size > fs.statSync(path.join(ROOT, m[2])).size, `${m[1]} 應比 ${m[2]} 清晰`);
  }
  // DPR 3 重拍後（CONTINUATION-07）手機截圖恢復放大，且放大原圖寬度必須大於頁面縮圖（不做假性放大）
  assert.doesNotMatch(sys, /data-zoom-pending=/, '不再有暫停放大的截圖');
  // M12 於第四批改用疊圖輔助線截圖（phone-capture-guide，取代 phone-capture-list）
  for (const n of ['phone-images', 'phone-capture', 'phone-capture-guide']) {
    assert.match(sys, new RegExp(`<img data-zoom-src="assets/img/v2/zoom/${n}\\.jpg" src="assets/img/v2/${n}-390\\.jpg"`), n);
  }
});

test('UAT-WEBSITE-001 浮動入口：首頁不浮動、三項入口放在內文；其他頁一個精簡入口，連結與事件不變', () => {
  const home = read('index.html');
  const entries = home.slice(home.indexOf('v2-entries--four'), home.indexOf('</section>', home.indexOf('v2-entries--four')));
  for (const href of ['href="/clinic/"', 'href="/game/"', 'href="/clinic-checkup?from=home-entry"']) assert.ok(entries.includes(href), href);
  const js = read('assets/js/site.js');
  // CONTINUATION-14 BUG-WEBSITE-FLOATING-ENTRY-001：首頁也顯示精簡入口（內文四卡保留）；只有健檢問卷頁不顯示
  assert.doesNotMatch(js, /path === '' \|\| path === '\/index'/);
  assert.match(js, /if \(path === CHECKUP_PATH\) return;/);
  assert.match(js, /launcher\.className = 'float-launcher';/);
  assert.match(js, /launcher\.setAttribute\('aria-expanded', 'false'\);/);
  assert.match(js, /e\.key === 'Escape' && !e\.isComposing && !menu\.hidden/);
  for (const ev of ['clinicFloatingClick', 'gameFloatingClick', 'clinicCheckupFloatingClick']) assert.match(js, new RegExp(`'${ev}'`), ev);
});

test('R3-05 正式價格不公開：價格與預覽隱藏機制都已移除，檢查能抓到殘留', async () => {
  const { PRICE_PATTERNS } = await gateMod();
  const intro = read('intro/index.html');
  const sec = intro.slice(intro.indexOf('id="pricing"'), intro.indexOf('</section>', intro.indexOf('id="pricing"')));
  assert.match(strip(sec).replace(/\s+/g, ''), /依照診所需求，規劃適合的導入方案。/);
  assert.match(strip(sec), /ClinicOS 提供雲端與診所本機部署方案，依照診所規模、管理需求及使用情境，於產品展示時說明適合的導入方式與完整費用。/);
  assert.doesNotMatch(sec, /NT\$|／月|\/月/);
  for (const sample of ['NT$8,000<small>／月', 'NT$12,000', '8,000／月', '12000/月', 'data-preview-only', 'Owner 預覽候選']) {
    assert.ok(PRICE_PATTERNS.some((re) => re.test(sample)), `應偵測到：${sample}`);
  }
  // GAME 的虛構療程價格不是訂閱費用，不得被誤判
  for (const sample of ["price: 8000 }", '體驗三堂（虛構）NT 8000 元']) {
    assert.ok(!PRICE_PATTERNS.some((re) => re.test(sample)), `不應誤判：${sample}`);
  }
});

test('R3-06 主要 CTA 統一為「預約免費產品展示」；免費只指產品展示', () => {
  for (const f of V2_PAGES.concat(['future.html', 'security.html'])) {
    const html = read(f);
    assert.doesNotMatch(html, />預約產品展示</, `${f} 仍有舊 CTA 文字`);
    assert.match(html, />預約免費產品展示</, `${f} 有主要 CTA`);
    assert.doesNotMatch(strip(html).replace(/免費產品展示/g, ''), /免費/, `${f}「免費」只能用於產品展示`);
  }
  const home = read('index.html');
  assert.match(home, /data-cta="home_hero">預約免費產品展示</);
  assert.match(read('intro/index.html'), /data-cta="intro_hero">預約免費產品展示</);
  assert.match(read('assets/js/site.js'), /var label = '預約免費產品展示';/, '手機固定 CTA');
});

test('R3-03 平板 14 項清冊：唯一、對應頁面；檢查能抓到改名與漏項', async () => {
  const { proseProblems } = await gateMod();
  const cfg = JSON.parse(read('scripts/feature-status.json'));
  const items = cfg.tablet14.items;
  assert.equal(items.length, 14);
  assert.equal(new Set(items.map((it) => it.name)).size, 14);
  assert.equal(items.find((it) => it.id === 'T10').statusKey, 'tablet.transfer');
  assert.equal(items.find((it) => it.id === 'T10').ad, 'not_allowed', '療程轉讓開發中畫面不得作為正式廣告素材');
  assert.match(items.find((it) => it.id === 'T14').desc, /不能新增、修改或刪除影像/);
  for (const it of items) assert.notEqual(it.ad, 'allowed', `${it.id} 平板未上線，不得可用於正式廣告`);
  // 敘事檢查
  assert.ok(proseProblems('平板版已上線，歡迎使用').length > 0);
  assert.ok(proseProblems('平板無紙化現已提供').length > 0);
  assert.deepEqual(proseProblems('桌機版與手機版已上線；平板版驗收中，尚未正式上線'), []);
  assert.deepEqual(proseProblems('療程轉讓：平板開發中、桌機已上線'), []);
});

test('R3-07 GAME 狀態比對：與官網不一致會被抓到', async () => {
  const { gameProblems, clinicProblems } = await gateMod();
  const cfg = JSON.parse(read('scripts/feature-status.json'));
  const ok = [
    "  { id: 'P02', code: 'X', device: 'tablet', group: 'paperless', title: '健康聲明書', release: 'uat', requires: [] },",
    "  { id: 'P07', code: 'X', device: 'tablet', group: 'paperless', title: '療程轉讓與確認', release: 'dev', requires: [] },",
    "  { id: 'M01', code: 'X', device: 'mobile', group: 'mobile', title: '顧客查詢', release: 'live', requires: [] },",
  ].join('\n');
  assert.deepEqual(gameProblems(ok, cfg), []);
  assert.equal(gameProblems(ok.replace("release: 'uat'", "release: 'live'"), cfg).length, 1);
  assert.equal(gameProblems(ok.replace("release: 'dev'", "release: 'uat'"), cfg).length, 1);
  // 3D 情境
  const line = (feature, device, key) => `  { zone: 'lobby', device: '${device}', feature: '${feature}', statusKey: '${key}' },`;
  assert.deepEqual(clinicProblems([line('健康聲明書', 'tablet', 'tablet'), line('財務日結', 'desktop', 'desktop')].join('\n'), cfg), []);
  assert.equal(clinicProblems(line('健康聲明書', 'tablet', 'desktop'), cfg).length, 1);
  assert.equal(clinicProblems(line('療程轉讓', 'tablet', 'tablet'), cfg).length, 1);
});

// C21 規格變更（OD-44）：lead_id 仍由伺服器發、仍用來去重，但不再送進分析事件
test('R3-08 名單去重：同一 lead_id 只算一次；lead_id 不送分析服務；送出沿用 submission_id', () => {
  const js = read('assets/js/site.js');
  assert.match(js, /payload\.submission_id = submissionId/);
  assert.match(js, /if \(!submissionId\) submissionId = newSubmissionId\(\)/);
  assert.match(js, /typeof leadId === 'string' && leadId && !counted\(leadId\)/);
  assert.match(js, /track\('lead_submit', \{ form: [^}]* \}\)/);
  assert.doesNotMatch(js, /track\('lead_submit',[^)]*lead_id/);
  const server = read('server.js');
  assert.match(server, /leadBySubmission/);
  assert.match(server, /lead_id: leadId/);
});

test('R3-10 到達頁效能：字型樣式表不阻擋首屏（有 noscript 備援）、首屏圖有尺寸與優先載入、不預載 GAME／3D', () => {
  const intro = read('intro/index.html');
  const head = intro.slice(0, intro.indexOf('</head>'));
  // C23 規格變更（OD-C22-04）：字型改由本站 fonts.css 提供，仍維持不阻擋首屏的 preload＋noscript 寫法
  assert.match(head, /<link rel="preload" as="style" href="\.\.\/assets\/css\/fonts\.css" onload="this\.onload=null;this\.rel='stylesheet'">/);
  assert.match(head, /<noscript><link rel="stylesheet" href="\.\.\/assets\/css\/fonts\.css"><\/noscript>/);
  assert.doesNotMatch(head.replace(/<noscript>[\s\S]*?<\/noscript>/g, ''), /<link rel="stylesheet" href="[^"]*fonts/, '不得再有阻擋繪製的字型樣式表');
  assert.doesNotMatch(head, /fonts\.(googleapis|gstatic)\.com/, '不再連線 Google Fonts');
  assert.match(intro, /fetchpriority="high"/);
  for (const m of intro.matchAll(/<img [^>]*>/g)) assert.match(m[0], /width="\d+" height="\d+"/, `圖片須有尺寸：${m[0].slice(0, 80)}`);
  assert.doesNotMatch(head, /\/(game|clinic)\//, '到達頁不預載 GAME 或 3D 資源');
});

// CONTINUATION-19：Owner 已核准 P-01～P-12（規格變更）。原本的「待 Owner 提供」占位改為正式告知。
// CONTINUATION-21：Singapore 已確認（OD-34），主機區域的 data-pending-legal 標記移除（規格變更）。
test('R3-09 個資告知：正式告知已填入；主機區域已確認，沒有待補標記', () => {
  for (const f of ['contact.html', 'intro/index.html', 'clinic-checkup.html']) {
    const html = read(f);
    assert.doesNotMatch(html, /待 Owner 提供/, `${f} 不再有待 Owner 提供的占位`);
    assert.match(html, /<li><strong>五、個人資料利用地區<\/strong>/, `${f} 主機區域已確認`);
    assert.doesNotMatch(html, /data-pending-legal/, `${f} 不再有待補標記`);
    // C23 ADDENDUM-04 規格變更（OD-A3-07）：告知改寫為「經您同意網站分析後記錄之廣告來源分類」
    assert.match(html, /經您同意網站分析後記錄之廣告來源分類/, `${f} 告知含 UTM 來源（同意後、受控分類）`);
    // 實際通道：Email 與 LINE 通知內部人員，且不會寄給填表者（表單提示）
    assert.match(html, /透過電子郵件及 LINE 通知相關內部人員/, `${f} 告知寫明通知通道`);
    assert.match(html, /系統不會另外寄(信|送報告)給(您|你)/, `${f} 不寄給填表者`);
  }
  // 營運健檢表單也有告知與同意（CONTINUATION-12）
  const ck = read('clinic-checkup.html');
  assert.match(ck, /<input id="ck-consent" name="consent" type="checkbox" value="已閱讀並同意" required>/);
});
