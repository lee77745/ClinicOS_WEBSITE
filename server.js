/* =====================================================================
   ClinicOS 官網 — 最小 Node 服務
   同一個 Render Web Service 同時提供：
     1. 靜態網站（專案根目錄）
     2. POST /api/contact        — Contact 表單 → LINE Push Message ＋ Email（內部收件人；任一成功即成功）
     2b. POST /api/clinic-checkup/lead — 營運健檢 → LINE 摘要 ＋ Email 完整報告（同上）
     3. POST /api/line/webhook   — LINE Webhook（簽章驗證 + 取得 target ID）

   原則：少依賴、無資料庫、不記錄表單內容、不外洩 Token／Secret。
   ===================================================================== */
'use strict';

require('dotenv').config();

const crypto = require('crypto');
const path = require('path');
const express = require('express');
const rateLimit = require('express-rate-limit');

/* ---------------------------------------------------------------------
   常數
   --------------------------------------------------------------------- */
const ROOT = __dirname;
const LINE_PUSH_ENDPOINT = 'https://api.line.me/v2/bot/message/push';
const LINE_PUSH_TIMEOUT_MS = 8000;
const LINE_TEXT_LIMIT = 4900;          // LINE 文字訊息上限 5000，保留邊界
const CONTACT_BODY_LIMIT = '32kb';
const WEBHOOK_BODY_LIMIT = '64kb';
const RATE_WINDOW_MS = 15 * 60 * 1000; // 15 分鐘
const RATE_MAX = 5;                    // 同 IP 最多 5 次

/* 對外訊息一律固定字串 —— 不回傳 Token／Secret／Stack Trace／LINE 原始錯誤 */
const RESPONSES = Object.freeze({
  success:     { ok: true,  message: '已收到您的訊息。' },
  invalid:     { ok: false, message: '請確認表單內容。' },
  rateLimited: { ok: false, message: '送出次數過多，請稍後再試。' },
  upstream:    { ok: false, message: '訊息暫時無法送出。' },
  server:      { ok: false, message: '伺服器暫時無法處理，請稍後再試。' },
});

/* 表單欄位定義 —— 與 contact.html／intro/ 表單的 name 屬性一一對應。
   V2（ADDENDUM-01 廣告轉換）：必填只留「診所名稱、聯絡人、聯絡電話」；
   科別與 Email 改為選填（Email 有填才檢查格式）。
   source = 廣告來源（訪客同意網站分析後才有；受控的 utm_source／utm_medium／utm_campaign 與到達頁），
            伺服器再以 lib/attribution-policy.js 整理一次，只放進內部通知（LINE 與 Email），不送任何分析平台。
   consent = 個資蒐集告知的勾選結果（前端必勾），只作為紀錄。 */
const CONTACT_FIELDS = Object.freeze([
  { name: 'clinic',    label: '診所名稱',         required: true,  max: 100 },
  { name: 'specialty', label: '科別',             required: false, max: 100 },
  { name: 'name',      label: '聯絡人',           required: true,  max: 50 },
  { name: 'scale',     label: '院所數',           required: false, max: 20 },
  { name: 'phone',     label: '聯絡電話',         required: true,  max: 30 },
  { name: 'email',     label: 'Email',            required: false, max: 254 },
  { name: 'when',      label: '希望聯絡時段',     required: false, max: 20 },
  { name: 'note',      label: '最想改善的一件事', required: false, max: 2000, multiline: true },
  { name: 'source',    label: '來源',             required: false, max: 400 },
  { name: 'consent',   label: '個資告知',         required: false, max: 20 },
]);

const HONEYPOT_FIELD = 'website';
const EMPTY_PLACEHOLDER = '未填寫';
/* CONTINUATION-12：個資告知同意勾選的值（前端 checkbox value）。後端獨立驗證，不只靠前端阻擋 */
const CONSENT_VALUE = '已閱讀並同意';

/* 控制字元：單行欄位連換行一併移除；多行欄位保留 \n */
const CONTROL_SINGLE_LINE = /[\u0000-\u001F\u007F\u2028\u2029]/g;
const CONTROL_MULTI_LINE  = /[\u0000-\u0009\u000B-\u001F\u007F\u2028\u2029]/g;

const EMAIL_PATTERN = /^[^\s@]{1,64}@[^\s@]{1,186}\.[^\s@.]{2,}$/;
const PHONE_PATTERN = /^[+()\-.\s\d#]{7,30}$/;

/* 不對外提供的專案檔案 */
const BLOCKED_PATH = /^\/(?:node_modules|tests|scripts|lib)(?:\/|$)|^\/(?:package(?:-lock)?\.json|server\.js)$/i;

/* 已撤回、不得對外提供的素材（OD-30／C21 OD-45）。檔案保留在本機，網站一律回 404。
   只列精確路徑（小寫），不封鎖整個目錄；清單與 release-gate 共用 lib/retired-assets.json。 */
const RETIRED_ASSETS = new Set(require('./lib/retired-assets.json').paths.map((p) => p.toLowerCase()));

/* 表單廣告來源的伺服器端最小化（C23 ADDENDUM-04，OD-A3-07） */
const ATTRIBUTION = require('./lib/attribution-policy.js');

/**
 * 以靜態伺服器實際讀檔的方式解讀請求路徑，再拿來比對封鎖清單：
 * URL 解碼、反斜線、重複斜線、. 與 ..，並去掉 Windows 會忽略的結尾點與空白。
 * 回傳小寫路徑；無法安全解讀（解碼失敗、NUL、冒號）回傳 null，由呼叫端直接回 404。
 */
function normalizeRequestPath(rawPath) {
  let p;
  try { p = decodeURIComponent(String(rawPath || '')); } catch (e) { return null; }
  if (p.includes('\0') || p.includes(':')) return null;
  p = path.posix.normalize('/' + p.replace(/\\/g, '/'));
  p = p.split('/').map((seg) => seg.replace(/[. ]+$/, '')).join('/');
  return p.toLowerCase();
}

function isBlockedRequestPath(rawPath) {
  const normalized = normalizeRequestPath(rawPath);
  if (normalized === null) return true;
  return BLOCKED_PATH.test(rawPath) || BLOCKED_PATH.test(normalized) || RETIRED_ASSETS.has(normalized);
}

/* ---------------------------------------------------------------------
   工具
   --------------------------------------------------------------------- */
function sanitizeText(value, multiline) {
  const normalized = multiline ? String(value).replace(/\r\n?/g, '\n') : String(value);
  const pattern = multiline ? CONTROL_MULTI_LINE : CONTROL_SINGLE_LINE;
  return normalized.replace(pattern, '').trim();
}

/**
 * 驗證並清理 Contact 表單內容。
 * 失敗時只回報 ok:false —— 對外訊息一律相同，不洩漏哪一欄有問題。
 */
function validateContact(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false };

  const data = {};

  for (const field of CONTACT_FIELDS) {
    const raw = body[field.name];

    // 只接受字串；缺漏視為空字串，其他型別（數字／物件／陣列）一律拒絕
    if (raw === undefined || raw === null) {
      if (field.required) return { ok: false };
      data[field.name] = '';
      continue;
    }
    if (typeof raw !== 'string') return { ok: false };

    const value = sanitizeText(raw, field.multiline);

    if (!value) {
      if (field.required) return { ok: false };
      data[field.name] = '';
      continue;
    }
    if (value.length > field.max) return { ok: false };

    data[field.name] = value;
  }

  if (data.email && !EMAIL_PATTERN.test(data.email)) return { ok: false };
  if (!PHONE_PATTERN.test(data.phone)) return { ok: false };
  if ((data.phone.match(/\d/g) || []).length < 7) return { ok: false };
  if (data.consent !== CONSENT_VALUE) return { ok: false };   // 未同意個資告知：後端拒絕

  /* C23 ADDENDUM-04（OD-A3-07）：廣告來源只留受控內容（不拒絕表單；原始 UTM、utm_term／utm_content、網址、自由文字一律丟棄） */
  data.source = ATTRIBUTION.normalizeSource(data.source);

  return { ok: true, data };
}

/** 台灣時間（UTC+8），格式 YYYY-MM-DD HH:mm:ss (UTC+8) */
function formatTaipeiTime(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date).reduce((acc, part) => {
    acc[part.type] = part.value;
    return acc;
  }, {});

  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second} (UTC+8)`;
}

/** 依 CONTACT_FIELDS 組出 LINE 通知文字 */
function buildContactMessage(data, requestId, now) {
  const lines = ['【ClinicOS 官網新諮詢】'];

  for (const field of CONTACT_FIELDS) {
    lines.push('', `${field.label}：`, data[field.name] || EMPTY_PLACEHOLDER);
  }

  lines.push('', '送出時間：', formatTaipeiTime(now));
  lines.push('', 'Request ID：', requestId);

  const text = lines.join('\n');
  return text.length > LINE_TEXT_LIMIT ? text.slice(0, LINE_TEXT_LIMIT - 1) + '…' : text;
}

/**
 * 送出 LINE Push Message。
 * 回傳 true/false —— 呼叫端只知道成敗，LINE 的原始錯誤不會往外傳。
 */
async function pushToLine(text, requestId) {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  const target = process.env.LINE_CONTACT_TARGET_ID;

  if (!token || !target) {
    console.error(`[contact] ${requestId} LINE 尚未設定完成（缺少 access token 或 target id）`);
    return false;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LINE_PUSH_TIMEOUT_MS);

  try {
    const response = await fetch(LINE_PUSH_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ to: target, messages: [{ type: 'text', text }] }),
      signal: controller.signal,
    });

    if (!response || !response.ok) {
      // 只記錄狀態碼，不記錄 LINE 回應內容與 token
      console.error(`[contact] ${requestId} LINE push 失敗，status=${response ? response.status : 'n/a'}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[contact] ${requestId} LINE push 例外：${err && err.name ? err.name : 'Error'}`);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** 遮蔽 LINE ID，僅保留頭尾以便辨識 */
function maskId(id) {
  if (typeof id !== 'string' || id.length < 10) return '(已遮蔽)';
  return `${id.slice(0, 5)}…${id.slice(-4)}`;
}

/**
 * 解析 webhook events 的 source，回傳可安全記錄的描述。
 * 不回傳給瀏覽器，只用於本機／伺服器 log。
 */
function describeWebhookSources(rawBody) {
  let payload;
  try {
    payload = JSON.parse(rawBody.toString('utf8'));
  } catch (err) {
    return null;
  }

  const events = payload && Array.isArray(payload.events) ? payload.events : [];

  return events.map((event) => {
    const source = (event && event.source) || {};
    const sourceType = typeof source.type === 'string' ? source.type : 'unknown';

    let idKind = 'unknown';
    let id = '';
    if (typeof source.groupId === 'string' && source.groupId) { idKind = 'groupId'; id = source.groupId; }
    else if (typeof source.roomId === 'string' && source.roomId) { idKind = 'roomId'; id = source.roomId; }
    else if (typeof source.userId === 'string' && source.userId) { idKind = 'userId'; id = source.userId; }

    return { sourceType, idKind, id, maskedId: maskId(id) };
  });
}

function logWebhookSources(rawBody) {
  const sources = describeWebhookSources(rawBody);

  if (sources === null) {
    console.warn('[webhook] 簽章正確，但 body 不是 JSON');
    return;
  }
  if (!sources.length) {
    console.log('[webhook] 簽章正確，events 數量 0');
    return;
  }

  const reveal = process.env.LINE_WEBHOOK_REVEAL_ID === '1';

  for (const source of sources) {
    console.log(`[webhook] source.type=${source.sourceType} ${source.idKind}=${source.maskedId}`);
    if (reveal && source.id) {
      console.log(`[webhook] LINE_WEBHOOK_REVEAL_ID=1 → ${source.idKind}=${source.id}`);
    }
  }
  console.log('[webhook] 請將完整 ID 填入 .env 的 LINE_CONTACT_TARGET_ID 與 Render Environment Variables；切勿寫入程式碼或 commit。');
  if (!reveal) {
    console.log('[webhook] 需要看到完整 ID 時，於本機設定 LINE_WEBHOOK_REVEAL_ID=1 後重啟，取得後請立即移除。');
  }
}

/* ---------------------------------------------------------------------
   App
   --------------------------------------------------------------------- */
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // Render 位於反向代理之後，取得真實來源 IP

/* C23 ADDENDUM-05（OD-A4-01）：明確宣告 Referrer-Policy，不依賴各瀏覽器預設。
   對外站（分析服務、LINE 等外部連結）只送出本站網域，不送路徑與查詢參數；站內換頁仍保留路徑（網址已由 url-guard.js 清理）。 */
app.use((req, res, next) => {
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

/* --- LINE Webhook ---------------------------------------------------
   必須先於任何 JSON parser 掛載，並保留 raw body 供簽章驗證。       */
app.post(
  '/api/line/webhook',
  express.raw({ type: '*/*', limit: WEBHOOK_BODY_LIMIT }),
  (req, res) => {
    const secret = process.env.LINE_CHANNEL_SECRET;
    if (!secret) {
      console.error('[webhook] 尚未設定 LINE_CHANNEL_SECRET');
      return res.sendStatus(401);
    }

    const signature = req.get('X-Line-Signature');
    if (!signature) return res.sendStatus(401);

    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const provided = Buffer.from(signature, 'base64');
    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();

    if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
      console.warn('[webhook] 簽章驗證失敗');
      return res.sendStatus(401);
    }

    logWebhookSources(rawBody);
    return res.sendStatus(200); // 不回傳任何 ID 給呼叫端
  }
);

/* --- Contact -------------------------------------------------------- */
const contactLimiter = rateLimit({
  windowMs: RATE_WINDOW_MS,
  limit: RATE_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => res.status(429).json(RESPONSES.rateLimited),
});

/* --- Lead idempotency (R3-08) -----------------------------------------
   每次有效提交由前端帶一個 submission_id（隨機值，重試時沿用）。
   伺服器確認 LINE 送出成功後才發 lead_id，前端只在拿到新的 lead_id 時記一次 lead_submit。
   - 同一個 submission_id：重試、連點、併發請求只送一次 LINE，回傳同一個 lead_id（duplicate:true）。
   - 內容完全相同的再次送出（例如成功後重新整理又送一次）：LEAD_FINGERPRINT_TTL_MS 內視為同一筆。
     指紋是表單內容的 SHA-256，只存在記憶體，不記錄、不回傳、不送任何分析平台。
   - 送出失敗不留紀錄，使用者重試時會再嘗試。
   - 只存在單一程序的記憶體：重新部署或重啟後清空（不新增資料庫、不使用外部服務）。 */
const LEAD_ID_TTL_MS = 24 * 60 * 60 * 1000;
const LEAD_FINGERPRINT_TTL_MS = 10 * 60 * 1000;
const LEAD_CACHE_MAX = 2000;
const SUBMISSION_ID_PATTERN = /^[A-Za-z0-9-]{16,64}$/;
const leadBySubmission = new Map();   // submission_id → { at, promise }
const leadByFingerprint = new Map();  // sha256(content) → { at, leadId }

function pruneLeadCache(map, ttl, now) {
  for (const [key, entry] of map) {
    if (now - entry.at > ttl || map.size > LEAD_CACHE_MAX) map.delete(key);
    else break;                       // Map keeps insertion order: the rest is newer
  }
}

function leadFingerprint(data) {
  const parts = CONTACT_FIELDS.filter((f) => f.name !== 'source').map((f) => data[f.name] || '');
  return crypto.createHash('sha256').update(parts.join('\u0001')).digest('hex');
}

/**
 * CONTINUATION-12：同一筆（同 submission_id 或內容相同）只通知一次（預約展示與營運健檢共用）。
 * task() 送出通知並回傳 lead_id（任一通道成功）或 ''（全部失敗）。
 * 回傳 { leadId, duplicate }；失敗不留紀錄，讓使用者可以重試。
 */
async function runLeadOnce(maps, submissionId, fingerprint, now, task) {
  pruneLeadCache(maps.bySubmission, LEAD_ID_TTL_MS, now);
  pruneLeadCache(maps.byFingerprint, LEAD_FINGERPRINT_TTL_MS, now);
  const earlier = (submissionId && maps.bySubmission.get(submissionId)) || maps.byFingerprint.get(fingerprint);
  if (earlier) {
    const earlierLeadId = await earlier.promise;
    if (earlierLeadId) return { leadId: earlierLeadId, duplicate: true };
    // 先前那次失敗：往下重試
  }
  const entry = { at: now, promise: task() };
  if (submissionId) maps.bySubmission.set(submissionId, entry);
  maps.byFingerprint.set(fingerprint, entry);
  const leadId = await entry.promise;
  if (!leadId) {
    if (submissionId && maps.bySubmission.get(submissionId) === entry) maps.bySubmission.delete(submissionId);
    if (maps.byFingerprint.get(fingerprint) === entry) maps.byFingerprint.delete(fingerprint);
  }
  return { leadId, duplicate: false };
}
const CONTACT_LEAD_MAPS = { bySubmission: leadBySubmission, byFingerprint: leadByFingerprint };
const CHECKUP_LEAD_MAPS = { bySubmission: new Map(), byFingerprint: new Map() };

app.post(
  '/api/contact',
  contactLimiter,
  express.json({ limit: CONTACT_BODY_LIMIT }),
  async (req, res) => {
    const requestId = crypto.randomUUID();
    const body = req.body;

    // Honeypot：真人看不到也 focus 不到；有值就當作機器人，靜默成功
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      const trap = body[HONEYPOT_FIELD];
      const trapped = typeof trap === 'string' ? trap.trim() !== '' : trap !== undefined && trap !== null;
      if (trapped) {
        console.warn(`[contact] ${requestId} honeypot 觸發，未呼叫 LINE`);
        return res.status(200).json(RESPONSES.success);
      }
    }

    const result = validateContact(body);
    if (!result.ok) {
      console.warn(`[contact] ${requestId} 表單驗證未通過`); // 不記錄表單內容
      return res.status(400).json(RESPONSES.invalid);
    }

    const submissionId = typeof body.submission_id === 'string' && SUBMISSION_ID_PATTERN.test(body.submission_id)
      ? body.submission_id : '';

    /* CONTINUATION-12-ADDENDUM-01：LINE 通知與 Email 完整資料兩條通道平行送給內部接收對象（不寄給填表者）；
       任一成功即成功，兩者都失敗才回錯誤。同一筆只通知一次（重試、連點不重送）。 */
    const { leadId, duplicate } = await runLeadOnce(CONTACT_LEAD_MAPS, submissionId, leadFingerprint(result.data), Date.now(), async () => {
      const sentAt = new Date();
      const [lineOk, emailResult] = await Promise.all([
        pushToLine(buildContactMessage(result.data, requestId, sentAt), requestId),
        CHECKUP_MAILER.sendContactNotice(result.data, CONTACT_FIELDS, requestId, formatTaipeiTime(sentAt)),
      ]);
      const emailOk = !!(emailResult && emailResult.ok);
      console.log(`[contact] ${requestId} lineOk=${lineOk} emailOk=${emailOk}${emailOk ? '' : ` emailReason=${emailResult && emailResult.reason}`}`);
      return lineOk || emailOk ? crypto.randomUUID() : '';
    });

    if (!leadId) return res.status(502).json(RESPONSES.upstream);
    if (duplicate) {
      console.log(`[contact] ${requestId} 重複提交，未再通知`);
      return res.status(200).json({ ...RESPONSES.success, lead_id: leadId, duplicate: true });
    }
    return res.status(200).json({ ...RESPONSES.success, lead_id: leadId });
  }
);

/* --- 診所營運健檢 Lead ----------------------------------------------
   /clinic-checkup.html 結果頁的「準備 Demo」表單。與 Contact 共用
   sanitize、rate limit、honeypot 與 LINE push；不落地、不進資料庫。
   摘要只接受白名單內的分類 key，顯示文字由伺服器端查表，不信任前端字串。 */
const CHECKUP_CONFIG = require('./assets/js/clinic-checkup/checkup-config.js');
const CHECKUP_REPORT = require('./lib/CheckupEmailReport.js');   // 完整報告：驗證 + 組資料 + HTML / text
const CHECKUP_MAILER = require('./lib/CheckupMailer.js');        // SMTP 寄送（設定不全時自動停用）
const CHECKUP_CATEGORY_LABELS = CHECKUP_CONFIG.CATEGORY_LABELS;
const CHECKUP_PRIMARY_KEYS = CHECKUP_CONFIG.PRIMARY_CATEGORY_KEYS;     // TOP 3 只接受主要分類
const CHECKUP_SYSTEMIC_KEYS = CHECKUP_CONFIG.SYSTEMIC_CATEGORY_KEYS;   // 系統性觀察只接受這兩個
const CHECKUP_SYSTEMIC_LABELS = Object.freeze({ DATA_FRAGMENTATION: '資料分散', MANUAL_WORK: '人工整理' });
const CHECKUP_SYSTEMIC_MIN = 50;
function optionLabelMap(qid) {
  return Object.freeze(CHECKUP_CONFIG.QUESTION_BY_ID[qid].options.reduce((acc, o) => { acc[o.value] = o.label; return acc; }, {}));
}
const CHECKUP_STAGE_LABELS = optionLabelMap('Q30A');
const CHECKUP_TIMELINE_LABELS = optionLabelMap('Q30B');
const CHECKUP_PROFILE_FIELDS = Object.freeze(['branchCount', 'doctorCount', 'staffCount', 'dailyCustomerCount', 'currentSystemState']);
const CHECKUP_PROFILE_LABELS = Object.freeze(
  CHECKUP_CONFIG.QUESTIONS.filter((q) => q.profile).reduce((acc, q) => {
    acc[q.profile] = { title: q.title, options: q.options.reduce((m, o) => { m[o.value] = o.label; return m; }, {}) };
    return acc;
  }, {})
);
const CHECKUP_LEAD_FIELDS = Object.freeze([
  { name: 'clinicName',  label: '診所名稱', required: true,  max: 100 },
  { name: 'contactName', label: '聯絡人',   required: true,  max: 50 },
  { name: 'phone',       label: '聯絡電話', required: true,  max: 30 },
  { name: 'email',       label: 'Email',    required: false, max: 254 },
  { name: 'lineId',      label: 'LINE ID',  required: false, max: 50 },
]);
const CHECKUP_TOP_MAX = 3;
const CHECKUP_DEMO_MAX = 5;
const CHECKUP_TEXT_MAX = 100;

function checkupString(value, max, required) {
  if (value === undefined || value === null) return required ? null : '';
  if (typeof value !== 'string') return null;
  const clean = sanitizeText(value, false);
  if (!clean) return required ? null : '';
  if (clean.length > max) return null;
  return clean;
}

/** 驗證並清理健檢 Lead。失敗只回 ok:false，不說明哪一欄。 */
function validateCheckupLead(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false };
  const lead = body.lead;
  const summary = body.summary;
  if (!lead || typeof lead !== 'object' || Array.isArray(lead)) return { ok: false };
  if (!summary || typeof summary !== 'object' || Array.isArray(summary)) return { ok: false };

  const data = { lead: {}, answers: null, summary: { topPainPoints: [], recommendedDemo: [], clinicProfile: {}, sales: { stage: '', implementationTimeline: '' }, systemicObservations: [] } };

  for (const field of CHECKUP_LEAD_FIELDS) {
    const value = checkupString(lead[field.name], field.max, field.required);
    if (value === null) return { ok: false };
    data.lead[field.name] = value;
  }
  if (!PHONE_PATTERN.test(data.lead.phone)) return { ok: false };
  if ((data.lead.phone.match(/\d/g) || []).length < 7) return { ok: false };
  if (data.lead.email && !EMAIL_PATTERN.test(data.lead.email)) return { ok: false };
  if (lead.consent !== CONSENT_VALUE) return { ok: false };   // CONTINUATION-12：未同意個資告知，後端拒絕

  if (!Array.isArray(summary.topPainPoints) || summary.topPainPoints.length > CHECKUP_TOP_MAX) return { ok: false };
  for (const item of summary.topPainPoints) {
    if (!item || typeof item !== 'object') return { ok: false };
    if (!CHECKUP_PRIMARY_KEYS.includes(item.key)) return { ok: false };
    if (!Number.isInteger(item.score) || item.score < 0 || item.score > 100) return { ok: false };
    data.summary.topPainPoints.push({ key: item.key, score: item.score });
  }

  const priority = checkupString(summary.primaryPriority, CHECKUP_TEXT_MAX, false);
  if (priority === null) return { ok: false };
  data.summary.primaryPriority = priority;

  // V1.1：sales.stage / sales.implementationTimeline（白名單 key）；V1 的 salesIntent 仍可帶但只當顯示文字
  if (summary.sales !== undefined) {
    if (!summary.sales || typeof summary.sales !== 'object' || Array.isArray(summary.sales)) return { ok: false };
    const stage = checkupString(summary.sales.stage, 40, false);
    const timeline = checkupString(summary.sales.implementationTimeline, 40, false);
    if (stage === null || timeline === null) return { ok: false };
    if (stage && !CHECKUP_STAGE_LABELS[stage]) return { ok: false };
    if (timeline && !CHECKUP_TIMELINE_LABELS[timeline]) return { ok: false };
    data.summary.sales = { stage, implementationTimeline: timeline };
  }
  const intent = checkupString(summary.salesIntent, 80, false);
  if (intent === null) return { ok: false };
  data.summary.salesIntent = intent;

  /* V1.2：完整 answers 只供 Email 報告使用；LINE 摘要不會用到它。
     嚴格白名單驗證，任何未知題目／選項／痛苦指數越界一律 400。 */
  if (body.assessmentVersion !== undefined) {
    if (body.assessmentVersion !== CHECKUP_CONFIG.VERSION) return { ok: false };
  }
  if (body.answers !== undefined) {
    const answers = CHECKUP_REPORT.validateAnswers(body.answers);
    if (answers === null) return { ok: false };
    data.answers = answers;
  }

  if (summary.systemicObservations !== undefined) {
    if (!Array.isArray(summary.systemicObservations) || summary.systemicObservations.length > CHECKUP_SYSTEMIC_KEYS.length) return { ok: false };
    for (const item of summary.systemicObservations) {
      if (!item || typeof item !== 'object') return { ok: false };
      if (!CHECKUP_SYSTEMIC_KEYS.includes(item.key)) return { ok: false };
      if (!Number.isInteger(item.score) || item.score < 0 || item.score > 100) return { ok: false };
      if (item.score >= CHECKUP_SYSTEMIC_MIN) data.summary.systemicObservations.push({ key: item.key, score: item.score });
    }
  }

  if (summary.recommendedDemo !== undefined) {
    if (!Array.isArray(summary.recommendedDemo) || summary.recommendedDemo.length > CHECKUP_DEMO_MAX) return { ok: false };
    for (const item of summary.recommendedDemo) {
      const clean = checkupString(item, 40, true);
      if (clean === null) return { ok: false };
      data.summary.recommendedDemo.push(clean);
    }
  }

  const profile = summary.clinicProfile;
  if (profile !== undefined) {
    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return { ok: false };
    for (const key of CHECKUP_PROFILE_FIELDS) {
      const clean = checkupString(profile[key], 40, false);
      if (clean === null) return { ok: false };
      data.summary.clinicProfile[key] = clean;
    }
  }

  return { ok: true, data };
}

function buildCheckupMessage(data, requestId, now) {
  const lines = ['【ClinicOS 官網營運健檢 Demo 需求】'];

  for (const field of CHECKUP_LEAD_FIELDS) {
    lines.push('', `${field.label}：`, data.lead[field.name] || EMPTY_PLACEHOLDER);
  }

  lines.push('', '── 健檢摘要 ──');
  lines.push('', '最值得先改善：');
  if (data.summary.topPainPoints.length) {
    data.summary.topPainPoints.forEach((p, i) => {
      lines.push(`${i + 1}. ${CHECKUP_CATEGORY_LABELS[p.key]}（${p.score}）`);
    });
  } else {
    lines.push(EMPTY_PLACEHOLDER);
  }

  const priority = data.summary.primaryPriority;
  lines.push('', '最想先解決：', priority ? (CHECKUP_CATEGORY_LABELS[priority] || priority) : EMPTY_PLACEHOLDER);

  const { stage, implementationTimeline } = data.summary.sales;
  const legacyIntent = data.summary.salesIntent;   // V1 前端相容：沒有 sales.* 時退回顯示 salesIntent
  lines.push('', '目前階段：', stage ? CHECKUP_STAGE_LABELS[stage] : (legacyIntent || EMPTY_PLACEHOLDER));
  lines.push('', '希望時程：', implementationTimeline ? CHECKUP_TIMELINE_LABELS[implementationTimeline] : EMPTY_PLACEHOLDER);

  if (data.summary.systemicObservations.length) {
    lines.push('', '系統性觀察：');
    data.summary.systemicObservations.forEach((o) => {
      lines.push(`${CHECKUP_SYSTEMIC_LABELS[o.key]}：${o.score >= 70 ? '高' : '中'}`);
    });
  }

  lines.push('', '建議 Demo：', data.summary.recommendedDemo.length ? data.summary.recommendedDemo.join(' → ') : EMPTY_PLACEHOLDER);

  const profileLines = CHECKUP_PROFILE_FIELDS
    .filter((key) => data.summary.clinicProfile[key])
    .map((key) => {
      const meta = CHECKUP_PROFILE_LABELS[key];
      const value = data.summary.clinicProfile[key];
      return `${meta ? meta.title : key} ${meta && meta.options[value] ? meta.options[value] : value}`;
    });
  if (profileLines.length) lines.push('', '診所概況：', ...profileLines);

  lines.push('', '送出時間：', formatTaipeiTime(now));
  lines.push('', 'Request ID：', requestId);

  const text = lines.join('\n');
  return text.length > LINE_TEXT_LIMIT ? text.slice(0, LINE_TEXT_LIMIT - 1) + '…' : text;
}

app.post(
  '/api/clinic-checkup/lead',
  contactLimiter,
  express.json({ limit: CONTACT_BODY_LIMIT }),
  async (req, res) => {
    const requestId = crypto.randomUUID();
    const body = req.body;

    if (body && typeof body === 'object' && !Array.isArray(body)) {
      const trap = body[HONEYPOT_FIELD];
      const trapped = typeof trap === 'string' ? trap.trim() !== '' : trap !== undefined && trap !== null;
      if (trapped) {
        console.warn(`[checkup] ${requestId} honeypot 觸發，未呼叫 LINE`);
        return res.status(200).json(RESPONSES.success);
      }
    }

    const result = validateCheckupLead(body);
    if (!result.ok) {
      console.warn(`[checkup] ${requestId} 表單驗證未通過`); // 不記錄內容
      return res.status(400).json(RESPONSES.invalid);
    }

    const submissionId = typeof body.submission_id === 'string' && SUBMISSION_ID_PATTERN.test(body.submission_id)
      ? body.submission_id : '';
    const fingerprint = crypto.createHash('sha256').update(JSON.stringify(result.data)).digest('hex');

    /* LINE 摘要與 Email 完整報告是兩條獨立通道，平行送給內部接收對象（不寄給填表者）。
       只有兩邊都失敗才算整體失敗；一邊成功就不該讓另一邊的短暫故障蓋掉。
       CONTINUATION-12：同一筆只通知一次（重試、連點不重寄）。 */
    const { leadId, duplicate } = await runLeadOnce(CHECKUP_LEAD_MAPS, submissionId, fingerprint, Date.now(), async () => {
      const now = new Date();
      const lineTask = pushToLine(buildCheckupMessage(result.data, requestId, now), requestId);
      const emailTask = result.data.answers
        ? CHECKUP_MAILER.sendCheckupReport(
          CHECKUP_REPORT.buildReportData({ answers: result.data.answers, lead: result.data.lead, requestId, now }),
          requestId
        )
        : Promise.resolve({ ok: false, reason: 'no_answers' });

      const [lineOk, emailResult] = await Promise.all([lineTask, emailTask]);
      const emailOk = !!(emailResult && emailResult.ok);
      console.log(`[checkup] ${requestId} lineOk=${lineOk} emailOk=${emailOk}${emailOk ? '' : ` emailReason=${emailResult && emailResult.reason}`}`);
      return lineOk || emailOk ? crypto.randomUUID() : '';
    });

    if (!leadId) return res.status(502).json(RESPONSES.upstream);
    if (duplicate) console.log(`[checkup] ${requestId} 重複提交，未再通知`);
    return res.status(200).json({ ...RESPONSES.success, lead_id: leadId, ...(duplicate ? { duplicate: true } : {}) });
  }
);

/* --- 靜態網站 -------------------------------------------------------- */
app.use((req, res, next) => {
  /* C21：先解讀成實際檔案路徑再比對（擋下 %70ackage.json 這類編碼繞過），並擋撤回素材 */
  if (isBlockedRequestPath(req.path)) return res.status(404).type('text/plain; charset=utf-8').send('Not Found');
  next();
});

/* 已淘汰的頁面，永久轉往接手它的章節。必須排在 express.static 之前，
   否則檔案仍在磁碟上、會先被靜態伺服器送出。 */
const RETIRED_PAGES = new Map([
  ['/faq', '/together.html'],
  ['/platform', '/day-to-day.html'],
  ['/method', '/together.html'],
  ['/why-clinicos', '/'],
  ['/products', '/day-to-day.html'],
  ['/solutions', '/system.html'], // CONTINUATION-13 OD-SEO-07：角色與功能導向，由系統介紹承接
]);

app.use((req, res, next) => {
  // static 設了 extensions:['html']，所以 /faq 與 /faq.html 都會命中同一個檔案
  const key = req.path.toLowerCase().replace(/\/+$/, '').replace(/\.html$/, '');
  const target = RETIRED_PAGES.get(key);
  if (!target) return next();
  const q = req.originalUrl.indexOf('?');
  return res.redirect(301, q === -1 ? target : target + req.originalUrl.slice(q));
});

/* C23 ADDENDUM-04（OD-A3-04）：只有「版本目錄內的 woff2 字型」（assets/fonts/v<數字>/…，內容固定、清冊 lib/font-manifest.json）
   使用一年長期快取；HTML、CSS、JavaScript、隱私權政策、API 與其他檔案維持原本的預設（每次重新驗證）。 */
const VERSIONED_FONT = /[\\/]assets[\\/]fonts[\\/]v\d+[\\/][a-z0-9-]+[\\/][a-z0-9-]+\.woff2$/i;

app.use(express.static(ROOT, {
  dotfiles: 'ignore',   // 避免 .env 等檔案被靜態伺服器讀出
  index: 'index.html',  // 首頁回傳 index.html
  extensions: ['html'],
  setHeaders(res, filePath) {
    if (VERSIONED_FONT.test(filePath)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  },
}));

app.use('/api', (req, res) => res.status(404).json({ ok: false, message: '找不到此 API。' }));

/* --- 錯誤處理 -------------------------------------------------------- */
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  // JSON 解析失敗 / body 超過上限 → 對 Contact 一律回 400，不外洩細節
  if (req.path === '/api/contact' || req.path === '/api/clinic-checkup/lead') {
    console.warn(`[contact] 請求本體無法解析或過大（${err && err.type ? err.type : 'unknown'}）`);
    return res.status(400).json(RESPONSES.invalid);
  }
  if (req.path === '/api/line/webhook') {
    console.warn('[webhook] 請求本體無法讀取');
    return res.sendStatus(401);
  }
  console.error(`[server] 未預期錯誤（${err && err.type ? err.type : 'unknown'}）`);
  return res.status(500).json(RESPONSES.server);
});

/* ---------------------------------------------------------------------
   啟動（被 require 時不自動 listen，方便自動測試）
   --------------------------------------------------------------------- */
if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => {
    console.log(`ClinicOS 官網服務啟動：http://localhost:${port}`);
  });
}

module.exports = app;
module.exports.__test = {
  resetLeadCache: () => { leadBySubmission.clear(); leadByFingerprint.clear(); CHECKUP_LEAD_MAPS.bySubmission.clear(); CHECKUP_LEAD_MAPS.byFingerprint.clear(); },
  CONSENT_VALUE,
  CONTACT_FIELDS,
  buildCheckupMessage,
  validateCheckupLead,
  CHECKUP_REPORT,
  CHECKUP_MAILER,
  buildContactMessage,
  describeWebhookSources,
  formatTaipeiTime,
  validateContact,
  isBlockedRequestPath,
  normalizeRequestPath,
  RETIRED_ASSETS,
};
