/* =====================================================================
   CONTINUATION-12（＋ADDENDUM-01）：兩張表單的通知制度、個資同意與安全
   - 營運健檢：LINE 摘要 ＋ Email 完整報告；預約展示：LINE ＋ Email 完整資料。
   - 通知對象都是內部接收者（非填表者）；任一通道成功即成功，兩者都失敗才回錯誤。
   - LINE 全部 mock（不連 api.line.me）；Email 用注入的 mock transport（不連任何 SMTP）。
   ===================================================================== */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

/* 假設定，必須早於 require('../server')；dotenv 不會覆蓋已存在的值 */
process.env.LINE_CHANNEL_ACCESS_TOKEN = 'test-access-token';
process.env.LINE_CHANNEL_SECRET = 'test-secret';
process.env.LINE_CONTACT_TARGET_ID = 'Utest-target';
process.env.CHECKUP_EMAIL_FROM = 'noreply@example.test';
process.env.CHECKUP_EMAIL_TO = 'owner-inbox@example.test';
process.env.CONTACT_EMAIL_TO = '';
delete process.env.SMTP_HOST;

const ROOT = path.join(__dirname, '..');
const app = require('../server');
const mailer = require('../lib/CheckupMailer.js');
const { CONSENT_VALUE } = app.__test;

const realFetch = globalThis.fetch.bind(globalThis);
let lineCalls = [];
let lineFail = false;
let lineDelay = 0;
globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : String(input && input.url);
  if (url.startsWith('https://api.line.me/')) {
    lineCalls.push(JSON.parse(init.body));
    if (lineDelay) await new Promise((r) => setTimeout(r, lineDelay));
    return lineFail ? { ok: false, status: 500 } : { ok: true, status: 200 };
  }
  return realFetch(input, init);
};

let sentMail = [];
let mailFail = false;
const mockTransport = { sendMail: async (m) => { if (mailFail) throw Object.assign(new Error('boom'), { responseCode: 535 }); sentMail.push(m); return {}; } };

let server;
let baseUrl;
test.before(async () => {
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { globalThis.fetch = realFetch; mailer.__setTransport(null); if (server) server.close(); });
test.beforeEach(() => { lineCalls = []; sentMail = []; lineFail = false; mailFail = false; lineDelay = 0; mailer.__setTransport(mockTransport); app.__test.resetLeadCache(); });

let ip = 0;
async function post(url, body) {
  ip += 1;
  const res = await realFetch(`${baseUrl}${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.77.${Math.floor(ip / 250)}.${(ip % 250) + 1}` }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
}

const contact = (o) => Object.assign({ clinic: '光點診所（測試）', name: '測試聯絡人', phone: '02-12345678', email: 'visitor@example.test', note: '想了解預約', specialty: '', scale: '', when: '', source: 'utm_source=test', consent: CONSENT_VALUE, website: '' }, o || {});
const checkup = (lead) => ({
  website: '',
  lead: Object.assign({ clinicName: '光點診所（測試）', contactName: '測試聯絡人', phone: '0912345678', email: 'visitor@example.test', lineId: '', consent: CONSENT_VALUE }, lead || {}),
  summary: { topPainPoints: [{ key: 'CUSTOMER_RETENTION', score: 80 }], primaryPriority: 'CUSTOMER_RETENTION', sales: { stage: 'COMPARING', implementationTimeline: 'WITHIN_3_MONTHS' }, systemicObservations: [], recommendedDemo: [], clinicProfile: {} },
});

/* ---------- FORM-T01／T02／T03：通道與通知對象 ---------- */
test('FORM-T01 營運健檢：LINE 摘要送給內部接收對象；Email 完整報告通道維持（同時送出與成敗組合見 clinic-checkup-email.test.js E14–E17）', async () => {
  const r = await post('/api/clinic-checkup/lead', checkup());   // 這裡沒帶完整作答：Email 報告略過（no_answers），只驗 LINE 通道
  assert.equal(r.status, 200);
  assert.equal(lineCalls.length, 1);
  assert.equal(lineCalls[0].to, 'Utest-target');
  const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const handler = server.slice(server.indexOf("'/api/clinic-checkup/lead'"), server.indexOf('/* --- 靜態網站'));
  assert.match(handler, /pushToLine\(buildCheckupMessage\(/);
  assert.match(handler, /CHECKUP_MAILER\.sendCheckupReport\(/);
  assert.match(handler, /return lineOk \|\| emailOk \? crypto\.randomUUID\(\) : '';/);
});

test('FORM-T02 預約展示：LINE ＋ Email 都送；Email 主旨、內容與收件人正確', async () => {
  const r = await post('/api/contact', contact());
  assert.equal(r.status, 200);
  assert.equal(lineCalls.length, 1);
  assert.equal(sentMail.length, 1);
  const m = sentMail[0];
  assert.equal(m.subject, '[ClinicOS 產品展示預約] 光點診所（測試）');
  assert.equal(m.to, 'owner-inbox@example.test');               // CONTACT_EMAIL_TO 空 → 沿用 CHECKUP_EMAIL_TO
  assert.equal(m.from, 'ClinicOS <noreply@example.test>');
  // C23 ADDENDUM-04 規格變更（OD-A3-07）：來源經伺服器受控整理，test 不在清冊內 → other（不保留原始值）
  for (const s of ['診所名稱', '光點診所（測試）', '聯絡人', '聯絡電話', '02-12345678', '最想改善的一件事', '想了解預約', '來源', 'utm_source=other', '送出時間', 'Request ID']) assert.ok(m.text.includes(s), s);
  assert.ok(!m.text.includes('utm_source=test'), '原始來源值不得出現在通知');
  for (const s of ['科別', '院所數', '希望聯絡時段']) assert.ok(!m.text.includes(s), `${s} 沒填就不列`);
  assert.match(m.text, /尚未確認時段/);                         // 不描述成已完成預約
});

test('FORM-T03 通知只寄內部收件人，不寄填表者（填表者 Email 只作 replyTo）', async () => {
  await post('/api/contact', contact());
  assert.notEqual(sentMail[0].to, 'visitor@example.test');
  assert.equal(sentMail[0].replyTo, 'visitor@example.test');
  const own = await mailer.sendContactNotice(contact(), app.__test.CONTACT_FIELDS, 'rid', 'now', { CHECKUP_EMAIL_FROM: 'a@b.c', CHECKUP_EMAIL_TO: 'x@y.z', CONTACT_EMAIL_TO: 'sales@y.z' });
  assert.equal(own.ok, true);
  assert.equal(sentMail.at(-1).to, 'sales@y.z');                 // 有設定 CONTACT_EMAIL_TO 時用它
});

/* ---------- FORM-T04／T05／T15：成功判定與失敗 ---------- */
test('FORM-T04 任一通道成功即成功（LINE 失敗＋Email 成功、LINE 成功＋Email 失敗）', async () => {
  lineFail = true;
  assert.equal((await post('/api/contact', contact({ note: 'a' }))).status, 200);
  lineFail = false; mailFail = true;
  assert.equal((await post('/api/contact', contact({ note: 'b' }))).status, 200);
});

test('FORM-T05 兩條都失敗 → 502，訊息固定，不含 SMTP 或內部資訊', async () => {
  lineFail = true; mailFail = true;
  const r = await post('/api/contact', contact());
  assert.equal(r.status, 502);
  assert.deepEqual(r.body, { ok: false, message: '訊息暫時無法送出。' });
  const c = await post('/api/clinic-checkup/lead', checkup());
  assert.equal(c.status, 502);
  assert.deepEqual(c.body, { ok: false, message: '訊息暫時無法送出。' });
});

test('FORM-T15 SMTP 沒設定時不假裝成功：Email 停用；LINE 也失敗 → 502', async () => {
  mailer.__setTransport(null);                                   // 沒有注入、也沒有 SMTP_HOST → disabled
  const off = await mailer.sendContactNotice(contact(), app.__test.CONTACT_FIELDS, 'rid', 'now');
  assert.deepEqual(off, { ok: false, reason: 'disabled' });
  lineFail = true;
  assert.equal((await post('/api/contact', contact())).status, 502);
  lineFail = false;
  assert.equal((await post('/api/contact', contact({ note: 'line only' }))).status, 200);   // 只有 LINE 也算成功
});

/* ---------- FORM-T08：後端獨立驗證個資同意 ---------- */
test('FORM-T08 未同意個資告知 → 後端 400，兩條通道都不送', async () => {
  for (const consent of [undefined, '', 'yes', 'true']) {
    const c = contact({ consent });
    if (consent === undefined) delete c.consent;
    assert.equal((await post('/api/contact', c)).status, 400, String(consent));
    assert.equal((await post('/api/clinic-checkup/lead', checkup({ consent }))).status, 400, String(consent));
  }
  assert.equal(lineCalls.length, 0);
  assert.equal(sentMail.length, 0);
});

/* ---------- FORM-T11：重複點擊、重試不重複通知 ---------- */
test('FORM-T11 同一 submission_id 併發連點 → 兩張表單各只通知一次，回同一個 lead_id', async () => {
  lineDelay = 60;
  const sid = 'form-t11-submission-0001';
  const [a, b] = await Promise.all([post('/api/contact', contact({ submission_id: sid })), post('/api/contact', contact({ submission_id: sid }))]);
  assert.equal(a.body.lead_id, b.body.lead_id);
  assert.equal(lineCalls.length, 1);
  assert.equal(sentMail.length, 1);
  const ck = Object.assign(checkup(), { submission_id: 'form-t11-checkup-0001' });
  const [c, d] = await Promise.all([post('/api/clinic-checkup/lead', ck), post('/api/clinic-checkup/lead', ck)]);
  assert.equal(c.body.lead_id, d.body.lead_id);
  assert.equal(lineCalls.length, 2);
});

/* ---------- FORM-T14：環境變數範本與程式一致 ---------- */
test('FORM-T14 .env.example 列出程式用到的每個環境變數，且全部是空值或示意值', () => {
  const used = new Set();
  for (const f of ['server.js', 'lib/CheckupMailer.js']) {
    for (const m of fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/(?:process\.env|\be)\.([A-Z][A-Z0-9_]+)/g)) used.add(m[1]);
  }
  const tpl = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
  const keys = new Map([...tpl.matchAll(/^([A-Z][A-Z0-9_]+)=(.*)$/gm)].map((m) => [m[1], m[2]]));
  for (const k of used) assert.ok(keys.has(k), `.env.example 缺 ${k}`);
  for (const k of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'CHECKUP_EMAIL_FROM', 'CHECKUP_EMAIL_TO', 'CONTACT_EMAIL_TO']) assert.ok(keys.has(k), k);
  for (const [k, v] of keys) assert.ok(['', '3000', '587', 'false'].includes(v), `${k} 只能是空值或示意值`);
});

/* ---------- FORM-T16：標頭與 HTML 注入 ---------- */
test('FORM-T16 標頭單行化（防 Header Injection）；HTML 內容跳脫使用者輸入', async () => {
  assert.equal(mailer.headerSafe('A\r\nBcc: evil@example.test'), 'A Bcc: evil@example.test');
  assert.ok(!/[\r\n]/.test(mailer.buildContactSubject({ clinic: 'X\r\nBcc: evil@example.test' })));
  await post('/api/contact', contact({ clinic: '<script>alert(1)</script>', note: '<img src=x onerror=alert(1)>' }));
  const m = sentMail[0];
  assert.ok(!m.html.includes('<script>') && m.html.includes('&lt;script&gt;'));
  assert.ok(!m.html.includes('<img src=x'));
  assert.ok(!/[\r\n]/.test(m.subject));
});

/* ---------- FORM-T17：前端不含 SMTP 憑證或內部收件人設定 ---------- */
test('FORM-T17 公開檔案不含 SMTP／收件人設定；伺服器不提供 lib、server.js、.env', async () => {
  const publicFiles = ['contact.html', 'clinic-checkup.html', 'intro/index.html', 'assets/js/site.js', ...fs.readdirSync(path.join(ROOT, 'assets/js/clinic-checkup')).map((f) => `assets/js/clinic-checkup/${f}`)];
  for (const f of publicFiles) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    for (const w of ['SMTP_', 'CHECKUP_EMAIL_TO', 'CONTACT_EMAIL_TO', 'CHECKUP_EMAIL_FROM', 'LINE_CHANNEL_ACCESS_TOKEN', 'owner-inbox@example.test']) assert.ok(!s.includes(w), `${f} 含 ${w}`);
  }
  for (const p of ['/lib/CheckupMailer.js', '/server.js', '/.env', '/.env.example']) {
    const res = await realFetch(`${baseUrl}${p}`);
    assert.equal(res.status, 404, p);
  }
});

/* ---------- FORM-T09／T10／T12：前端轉換事件與 LINE 入口（原始碼邊界；互動由瀏覽器驗證） ---------- */
test('FORM-T09／T10 轉換事件只在後端成功後觸發，失敗不觸發，且不含個資', () => {
  const site = fs.readFileSync(path.join(ROOT, 'assets/js/site.js'), 'utf8');
  const okBranch = site.slice(site.indexOf("if (!result.ok || !result.data || result.data.ok !== true) throw new Error('request failed');"), site.indexOf('.catch(function () {', site.indexOf("throw new Error('request failed')")));
  // C21 規格變更（OD-44）：轉換事件只帶固定表單類型，不帶 lead_id；lead_id 仍用於本機去重
  assert.match(okBranch, /track\('lead_submit', \{ form: [^}]+ \}\)/);
  assert.doesNotMatch(okBranch, /track\('lead_submit',[^)]*lead_id/);
  assert.match(okBranch, /!counted\(leadId\)/);
  const app2 = fs.readFileSync(path.join(ROOT, 'assets/js/clinic-checkup/checkup-app.js'), 'utf8');
  const ok2 = app2.slice(app2.indexOf('if (r.ok) {'), app2.indexOf('} else {', app2.indexOf('if (r.ok) {')));
  // C21 資料最小化：健檢送出事件不帶銷售階段或時程
  assert.match(ok2, /track\('clinic_checkup_lead_submit'\)/);
  assert.doesNotMatch(ok2, /track\([^)]*(phone|email|contactName|clinicName)/);
});

test('FORM-T12 官方 LINE 聯絡入口仍在（聯絡頁、廣告頁、健檢頁）', () => {
  for (const f of ['contact.html', 'intro/index.html']) assert.match(fs.readFileSync(path.join(ROOT, f), 'utf8'), /https:\/\/lin\.ee\//, f);
  assert.match(fs.readFileSync(path.join(ROOT, 'assets/js/clinic-checkup/checkup-app.js'), 'utf8'), /LINE_URL = 'https:\/\/lin\.ee\//);
});
