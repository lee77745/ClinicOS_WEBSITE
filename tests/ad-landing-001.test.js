/* =====================================================================
   ClinicOS 官網 — AD-LANDING-001 廣告落地修正（只讀靜態檔案）
   - Facebook／Instagram 廣告進站（utm_source facebook／instagram／fb／ig 或 fbclid）不自動彈出遊戲邀請；
     一般訪客維持原行為。
   - 全站「預約免費產品展示」統一指向 contact.html#start-form（intro/ 用自己頁內的 #lead-form）。
   - 聯絡表單電話規則與伺服器 PHONE_PATTERN 完全相同，前端不會擋下伺服器會接受的號碼。
   瀏覽器實測（390×844／1280×900）另見任務證據資料夾。
   ===================================================================== */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SITE = read('assets/js/site.js');

/** 從 site.js 取出 isMetaAdLanding()，在 vm 中以指定的「原始導覽網址」執行 */
const adLanding = (navUrl) => {
  const start = SITE.indexOf('function isMetaAdLanding()');
  const close = /\r?\n  \}\r?\n/.exec(SITE.slice(start));   // 函式結尾（site.js 可能是 CRLF）
  const end = start + close.index + close[0].length;
  const ctx = { window: { performance: { getEntriesByType: () => [{ name: navUrl }] }, location: { href: 'https://clinicos.com.tw/' } } };
  vm.runInNewContext(SITE.slice(start, end) + '\nresult = isMetaAdLanding();', ctx);
  return ctx.result;
};

test('AL-01 廣告來源判斷：Meta 廣告參數為是；其他來源與一般訪客為否', () => {
  for (const u of ['https://clinicos.com.tw/?utm_source=facebook&utm_medium=paid_social',
    'https://clinicos.com.tw/?utm_medium=paid_social&utm_source=Instagram',
    'https://clinicos.com.tw/?utm_source=fb', 'https://clinicos.com.tw/?utm_source=IG&utm_campaign=x',
    'https://clinicos.com.tw/contact.html?fbclid=IwAR0abc#start-form']) assert.equal(adLanding(u), true, u);
  for (const u of ['https://clinicos.com.tw/', 'https://clinicos.com.tw/?utm_source=google&utm_medium=cpc',
    'https://clinicos.com.tw/?utm_source=facebookx', 'https://clinicos.com.tw/?from=game',
    'https://clinicos.com.tw/#utm_source=facebook']) assert.equal(adLanding(u), false, u);
});

test('AL-02 遊戲邀請：廣告進站先記錄工作階段再返回；其餘既有條件不變', () => {
  const src = SITE.slice(SITE.indexOf('(function gameInvite()'), SITE.indexOf('function open()', SITE.indexOf('(function gameInvite()')));
  assert.match(src, /if \(adLanding\) \{[^}]*sessionStorage\.setItem\(KEY, 'from-ad'\)[\s\S]*?return;/);
  assert.ok(src.indexOf('if (adLanding)') < src.indexOf("if (path !== '' && path !== '/index') return;"), '廣告判斷在首頁判斷之前（任何頁面進站都記錄）');
  assert.match(src, /window\.setTimeout\(function \(\) \{[\s\S]*?open\(\);\s*\}, 1500\);/, '一般訪客：首頁 1.5 秒後邀請照舊');
});

test('AL-03 「預約免費產品展示」連結：12 個對外頁面全部指向 contact.html#start-form；intro/ 指向頁內 #lead-form', () => {
  const pages = ['index.html', 'day.html', 'day-to-day.html', 'trust.html', 'management.html', 'future.html', 'together.html',
    'system.html', 'security.html', 'privacy.html', 'contact.html', 'clinic-checkup.html'];
  for (const f of pages) {
    const links = [...read(f).matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>預約免費產品展示<\/a>/g)].map((m) => m[1]);
    assert.ok(links.length >= 2, `${f} 至少有頁首與頁尾兩處`);
    for (const h of links) assert.equal(h, 'contact.html#start-form', `${f}：${h}`);
  }
  const intro = [...read('intro/index.html').matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>預約免費產品展示<\/a>/g)].map((m) => m[1]);
  for (const h of intro) assert.equal(h, '#lead-form');
});

test('AL-04 電話規則與伺服器相同（同一 regex＋至少 7 個數字）；欄位錯誤以 aria-describedby 連結', () => {
  const server = /const PHONE_PATTERN = (\/.+\/);/.exec(read('server.js'))[1];
  const client = /var PHONE_RULE = (\/.+\/);/.exec(SITE)[1];
  assert.equal(client, server);
  assert.match(read('server.js'), /\(data\.phone\.match\(\/\\d\/g\) \|\| \[\]\)\.length < 7/);
  assert.match(SITE, /\(v\.match\(\/\\d\/g\) \|\| \[\]\)\.length < 7/);
  assert.match(SITE, /el\.setAttribute\('aria-describedby', ids\.join\(' '\)\)/);
  assert.match(read('assets/css/typography.css'), /html body \.field__error \{/);
});

test('AL-05 表單區在畫面上時，底部翻頁列／固定 CTA／浮動入口讓開；手機選單底部 CTA 固定可見', () => {
  assert.match(SITE, /document\.body\.classList\.toggle\('v2-form-in-view', entry\.isIntersecting\)/);
  assert.match(read('assets/css/v2.css'), /body\.v2-form-in-view \.mobile-chapter-pager \{ opacity: 0; visibility: hidden; pointer-events: none; \}/);
  assert.match(read('assets/css/components.css'), /body\.v2-form-in-view \.float-stack \.float-launcher,/);
  assert.match(read('assets/css/components.css'), /\.menu__foot \{\s*position: sticky;/);
});
