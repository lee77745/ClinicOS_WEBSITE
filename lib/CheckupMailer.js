/* =====================================================================
   ClinicOS 診所營運健檢 — Email 寄送

   全部設定來自環境變數，程式碼裡沒有任何帳號、密碼或收件人：
     SMTP_HOST / SMTP_PORT / SMTP_SECURE / SMTP_USER / SMTP_PASS
     CHECKUP_EMAIL_FROM / CHECKUP_EMAIL_TO

   本機沒有設定 SMTP 時視為 disabled：回 { ok:false, reason:'disabled' }，
   不丟例外、不影響 LINE 通知與 API 回應。

   測試用 __setTransport() 注入 mock，絕不會真的連到 Gmail。
   Log 只記 requestId 與錯誤類別，不記收件人、內容或密碼。
   ===================================================================== */
'use strict';

const nodemailer = require('nodemailer');
const report = require('./CheckupEmailReport.js');

const SEND_TIMEOUT_MS = 15000;
const FROM_NAME = 'ClinicOS';

let injectedTransport = null;   // 只給自動測試用

/** 測試注入；傳 null 還原成真實 transport */
function __setTransport(t) { injectedTransport = t; }

function readConfig(env) {
  const e = env || process.env;
  return {
    host: e.SMTP_HOST || '',
    port: Number(e.SMTP_PORT) || 0,
    secure: String(e.SMTP_SECURE || '').toLowerCase() === 'true',
    user: e.SMTP_USER || '',
    pass: e.SMTP_PASS || '',
    from: e.CHECKUP_EMAIL_FROM || '',
    to: e.CHECKUP_EMAIL_TO || '',
    /* CONTINUATION-12：預約展示通知的內部收件人。沒有另外設定時，與營運健檢共用 CHECKUP_EMAIL_TO（見 .env.example） */
    contactTo: e.CONTACT_EMAIL_TO || e.CHECKUP_EMAIL_TO || '',
  };
}

/** 設定是否齊全到可以寄信；kind = 'checkup'（預設）或 'contact' */
function isConfigured(env, kind) {
  const c = readConfig(env);
  const to = kind === 'contact' ? c.contactTo : c.to;
  return !!(c.host && c.port && c.user && c.pass && c.from && to);
}

/** 郵件標頭只能是單行：移除換行與控制字元（含 U+2028／U+2029；防 Email Header Injection），並限制長度 */
const HEADER_UNSAFE = new RegExp('[\\u0000-\\u001F\\u007F\\u2028\\u2029]', 'g');
function headerSafe(value, max) {
  return String(value || '').replace(HEADER_UNSAFE, ' ').replace(/\s+/g, ' ').trim().slice(0, max || 120);
}

function createTransport(env) {
  const c = readConfig(env);
  return nodemailer.createTransport({
    host: c.host,
    port: c.port,
    secure: c.secure,                 // 587 + secure:false → STARTTLS
    requireTLS: !c.secure,            // 明確要求升級成 TLS，不接受明文
    auth: { user: c.user, pass: c.pass },
    connectionTimeout: SEND_TIMEOUT_MS,
    greetingTimeout: SEND_TIMEOUT_MS,
    socketTimeout: SEND_TIMEOUT_MS,
  });
}

/**
 * 寄出完整健檢報告。
 * 回傳 { ok, reason? }；任何失敗都不丟例外給呼叫端。
 */
async function sendCheckupReport(reportData, requestId, env) {
  const c = readConfig(env);
  const transport = injectedTransport || (isConfigured(env) ? createTransport(env) : null);

  if (!transport) {
    console.warn(`[checkup-mail] ${requestId} SMTP 尚未設定完成，略過寄信`);
    return { ok: false, reason: 'disabled' };
  }

  const message = {
    from: `${FROM_NAME} <${c.from}>`,
    to: c.to,
    subject: headerSafe(report.buildSubject(reportData), 200),   // 標頭單行化（防 Header Injection），內容不變
    text: report.renderText(reportData),
    html: report.renderHtml(reportData),
  };

  /* 填表者留了有效 Email 才設 replyTo，方便業務直接回信 */
  if (reportData.lead && reportData.lead.email) message.replyTo = reportData.lead.email;

  try {
    await transport.sendMail(message);
    console.log(`[checkup-mail] ${requestId} 健檢報告已寄出`);   // 不記收件人與內容
    return { ok: true };
  } catch (err) {
    // 只記錯誤類別與 SMTP code，不記帳密、收件人或信件內容
    const code = err && (err.code || err.responseCode);
    console.error(`[checkup-mail] ${requestId} 寄信失敗（${err && err.name ? err.name : 'Error'}${code ? ' / ' + code : ''}）`);
    return { ok: false, reason: 'send_failed' };
  }
}

/* ---------------------------------------------------------------------
   CONTINUATION-12：預約免費產品展示 → Email 通知（與 LINE 通知並行）
   共用同一組 SMTP 設定；收件人是內部信箱（CONTACT_EMAIL_TO，未設定時用 CHECKUP_EMAIL_TO），
   不寄給填表者。只列出使用者實際填寫的欄位；使用者輸入在 HTML 一律跳脫、在標頭一律單行化。
   --------------------------------------------------------------------- */
const CONTACT_SUBJECT_PREFIX = '[ClinicOS 產品展示預約]';

function buildContactSubject(data) {
  return headerSafe(`${CONTACT_SUBJECT_PREFIX} ${data.clinic || ''}`, 160);
}

/** fields：server.js 的 CONTACT_FIELDS；必填欄位一定列出，選填欄位只列有填的 */
function contactRows(data, fields) {
  return fields
    .filter((f) => f.required || (data[f.name] && String(data[f.name]).trim()))
    .map((f) => ({ label: f.label, value: String(data[f.name] || '') }));
}

function buildContactText(data, fields, requestId, sentAt) {
  const lines = ['ClinicOS 官網：預約免費產品展示（展示需求，尚未確認時段）', ''];
  contactRows(data, fields).forEach((r) => { lines.push(`${r.label}：`, r.value, ''); });
  lines.push('送出時間：', sentAt, '', 'Request ID：', requestId);
  return lines.join('\n');
}

function buildContactHtml(data, fields, requestId, sentAt) {
  const esc = report.escapeHtml;
  const rows = contactRows(data, fields)
    .concat([{ label: '送出時間', value: sentAt }, { label: 'Request ID', value: requestId }])
    .map((r) => `<tr><td style="padding:6px 16px 6px 0;color:#5b6b66;white-space:nowrap;vertical-align:top;">${esc(r.label)}</td>`
      + `<td style="padding:6px 0;color:#16211e;white-space:pre-wrap;vertical-align:top;">${esc(r.value)}</td></tr>`)
    .join('');
  return '<!doctype html><html><head><meta charset="utf-8">'
    + `<title>${esc(buildContactSubject(data))}</title></head>`
    + '<body style="font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',sans-serif;font-size:14px;">'
    + '<p style="margin:0 0 12px;font-weight:600;">ClinicOS 官網：預約免費產品展示（展示需求，尚未確認時段）</p>'
    + `<table role="presentation" style="border-collapse:collapse;">${rows}</table></body></html>`;
}

/**
 * 寄出預約展示通知。回傳 { ok, reason? }；任何失敗都不丟例外給呼叫端。
 * SMTP 或收件人沒設定 → { ok:false, reason:'disabled' }（不假裝成功）。
 */
async function sendContactNotice(data, fields, requestId, sentAt, env) {
  const c = readConfig(env);
  const transport = injectedTransport || (isConfigured(env, 'contact') ? createTransport(env) : null);
  if (!transport) {
    console.warn(`[contact-mail] ${requestId} SMTP 尚未設定完成，略過寄信`);
    return { ok: false, reason: 'disabled' };
  }
  const message = {
    from: `${FROM_NAME} <${c.from}>`,
    to: c.contactTo,
    subject: buildContactSubject(data),
    text: buildContactText(data, fields, requestId, sentAt),
    html: buildContactHtml(data, fields, requestId, sentAt),
  };
  if (data.email) message.replyTo = headerSafe(data.email, 254);   // 已通過 Email 格式驗證
  try {
    await transport.sendMail(message);
    console.log(`[contact-mail] ${requestId} 展示預約通知已寄出`);   // 不記收件人與內容
    return { ok: true };
  } catch (err) {
    const code = err && (err.code || err.responseCode);
    console.error(`[contact-mail] ${requestId} 寄信失敗（${err && err.name ? err.name : 'Error'}${code ? ' / ' + code : ''}）`);
    return { ok: false, reason: 'send_failed' };
  }
}

module.exports = {
  FROM_NAME,
  CONTACT_SUBJECT_PREFIX,
  readConfig,
  isConfigured,
  createTransport,
  headerSafe,
  sendCheckupReport,
  sendContactNotice,
  buildContactSubject,
  buildContactText,
  buildContactHtml,
  __setTransport,
};
