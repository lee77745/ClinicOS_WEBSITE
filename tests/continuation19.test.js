/* =====================================================================
   ClinicOS 官網 — CONTINUATION-19 個資告知（Owner 核准 P-01～P-12；只讀靜態檔案）
   三個表單頁（contact、intro、clinic-checkup）使用同一份告知；
   C21：Singapore 已確認，主機區域待補標記已移除；GA4 加入第五、九點。
   ===================================================================== */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const FORMS = ['contact.html', 'intro/index.html', 'clinic-checkup.html'];
const notice = (html) => {
  const m = html.match(/<ul data-privacy-notice="c19">([\s\S]*?)<\/ul>/);
  return m ? m[1].replace(/\s+/g, ' ').trim() : null;
};
const text = (s) => s.replace(/<[^>]+>/g, '');

test('PV-01 三個表單頁都有告知，且內容完全相同（單一版本）', () => {
  const all = FORMS.map((f) => notice(read(f)));
  all.forEach((n, i) => assert.ok(n, `${FORMS[i]} 缺少告知`));
  assert.equal(all[1], all[0], 'intro 與 contact 告知不同');
  assert.equal(all[2], all[0], 'clinic-checkup 與 contact 告知不同');
  for (const f of FORMS) assert.equal((read(f).match(/data-privacy-notice=/g) || []).length, 1, `${f} 只能有一份告知`);
});

test('PV-02 蒐集者與公開聯絡資料正確（Owner P-01、P-08）', () => {
  const n = notice(read('contact.html'));
  assert.match(n, /恩傳有限公司（統一編號：83037685）/);
  assert.match(n, /ClinicOS 珂立雲/);
  assert.match(n, /<a href="https:\/\/lin\.ee\/sp5MbgH" target="_blank" rel="noopener">https:\/\/lin\.ee\/sp5MbgH<\/a>/);
  assert.match(n, /<a href="mailto:clinicos@clinicos\.com\.tw">clinicos@clinicos\.com\.tw<\/a>/);
  assert.match(n, /<a href="tel:\+886222688833">02-2268-8833<\/a>/);
});

test('PV-03 不公開公司地址；不列特定目的或類別代碼（P-01、P-02、P-03 方案 A）', () => {
  const t = text(notice(read('contact.html')));
  assert.doesNotMatch(t, /地址|[市區]\S{0,8}[路街]\S{0,6}號/);
  assert.doesNotMatch(t, /\b0\d{2}\b|C0\d{2}/, '不列代碼');
});

/* C23 ADDENDUM-04 規格變更（OD-A3-06）：起算點改為「諮詢或服務聯繫結束之日」；例外須另行記錄保存原因及期限 */
test('PV-04 保存期間：自諮詢或服務聯繫結束之日起十二個月（P-04 → OD-A3-06）', () => {
  const t = text(notice(read('contact.html')));
  assert.match(t, /自諮詢或服務聯繫結束之日起保存十二個月/);
  assert.match(t, /尚在聯繫中的案件，不因首次蒐集已滿十二個月而刪除/);
  assert.match(t, /依法令規定必須保存、處理爭議或有其他合法保存依據者，得於必要範圍內繼續保存，並另行記錄保存原因及期限/);
});

test('PV-05 權利行使五項完整，期限依法令（不自訂 30 日）（P-08）', () => {
  const t = text(notice(read('contact.html')));
  for (const k of ['查詢或請求閱覽', '請求製給複製本', '請求補充或更正', '請求停止蒐集、處理或利用', '請求刪除']) assert.ok(t.includes(k), k);
  assert.match(t, /依相關法令規定及期限辦理/);
  assert.doesNotMatch(t, /30\s*日|三十日/);
});

/* C21 規格變更：Singapore 已確認（OD-34），區域標記移除；GA4 加入服務清單（OD-40）。 */
test('PV-06 利用地區揭露服務（含 GA4），不宣稱只在新加坡處理；區域已確認、標記已移除（P-05、OD-34、OD-40）', () => {
  const html = read('contact.html');
  const t = text(notice(html));
  for (const k of ['Render', 'Cloudflare', 'LINE', 'Gmail', 'Microsoft Clarity', 'Google Analytics']) assert.ok(t.includes(k), k);
  assert.match(t, /網站主機位於新加坡/);
  assert.match(t, /可能因各服務提供者之系統架構，於其他國家或地區進行必要的處理及傳輸/);
  assert.doesNotMatch(t, /僅於新加坡|只在新加坡|不會跨境/);
  assert.doesNotMatch(html, /data-pending-legal="render-region"/, 'Singapore 已確認，區域標記應移除');
});

test('PV-07 Cookie、Clarity 與 GA4 告知存在；不新增 Cookie 橫幅（P-11、P-12）；C22 OD-49 起有全站 privacy.html，表單告知仍保留', () => {
  const t = text(notice(read('contact.html')));
  // C24 ADDENDUM-02 Owner D-7：GA4 與 Clarity 首發都停用 → 告知寫明兩者「目前均未啟用」；必要 Cookie 與日後啟用條件保留
  assert.match(t, /必要的 Cookie 及瀏覽器儲存技術維持網站運作/);
  // Owner 2026-12-29：GA4 告知型（預設啟用、可關閉），Clarity 仍未啟用
  assert.match(t, /本網站使用 Google Analytics 網站分析服務，預設啟用，您可隨時透過頁尾「Cookie 設定」關閉（Microsoft Clarity 目前未啟用）/);
  // 規格變更：C21 OD-47 只規劃 → C22 OD-49 核准獨立政策頁；全站政策不取代表單告知
  assert.ok(fs.existsSync(path.join(ROOT, 'privacy.html')), 'OD-49：全站隱私權政策頁');
  for (const f of FORMS) assert.match(read(f), /data-privacy-notice="c19"/, `${f} 表單告知仍在`);
  for (const f of FORMS) assert.doesNotMatch(read(f), /cookie-banner|cookie-consent|data-cookie/i, `${f} 不新增 Cookie 橫幅`);
});

test('PV-08 生效日不虛構（P-10）', () => {
  const t = text(notice(read('contact.html')));
  assert.match(t, /本告知事項自官網 V2 正式發布日起生效/);
  assert.doesNotMatch(t, /20\d{2}\s*[年\/-]/, '發布前不填日期');
});

test('PV-09 同意框預設未勾選且必填；選填欄位維持選填（P-09）', () => {
  for (const f of FORMS) {
    const html = read(f);
    const box = html.match(/<input id="(f|ck)-consent"[^>]*>/);
    assert.ok(box, `${f} 同意框`);
    assert.doesNotMatch(box[0], /\bchecked\b/, `${f} 不得預設勾選`);
    assert.match(box[0], /\brequired\b/, `${f} 同意框必填`);
    for (const id of ['f-email', 'ck-email', 'ck-line', 'f-note', 'f-when', 'f-specialty', 'f-scale']) {
      const m = html.match(new RegExp(`<(input|select|textarea)[^>]*id="${id}"[^>]*>`));
      if (m) assert.doesNotMatch(m[0], /\brequired\b/, `${f} ${id} 應維持選填`);
    }
  }
});

test('PV-10 告知只寫內部通知；不新增自動回信或行銷用途（P-06、P-07）', () => {
  const t = text(notice(read('contact.html')));
  assert.match(t, /僅供本公司及經授權之內部人員/);
  assert.match(t, /透過電子郵件及 LINE 通知相關內部人員/);
  assert.doesNotMatch(t, /行銷|電子報|再行銷|廣告名單|合作廠商/);
});

test('PV-11 Clarity：只在正式網域載入；表單整區遮罩；全站沒有 unmask', () => {
  const loader = read('assets/js/clarity.js');
  assert.match(loader, /if \(ALLOWED_HOSTS\.indexOf\(host\) === -1\) return;/);
  assert.doesNotMatch(loader.match(/ALLOWED_HOSTS = \[([\s\S]*?)\]/)[1], /localhost|127\.0\.0\.1/);
  for (const f of FORMS) assert.match(read(f), /<form [^>]*data-clarity-mask="true"/, `${f} 表單遮罩`);
  const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html')).concat(['intro/index.html']);
  for (const f of pages) assert.doesNotMatch(read(f), /data-clarity-unmask/, `${f} 不得 unmask`);
});
