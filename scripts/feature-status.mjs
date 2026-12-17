#!/usr/bin/env node
/**
 * 官網功能發布狀態清冊工具（TASK-CLINICOS-WEBSITE-V2-MASTER-001 R2-03；CONTINUATION-05-V2 改版）。
 *
 * 唯一來源：scripts/feature-status.json（scripts/ 不對外提供，只供內部與發布檢查使用）。
 *
 * Owner 決策（CONTINUATION-05-V2 UAT-WEBSITE-003）：官網與所有對外展示入口不得出現任何內部開發／發布進度字眼，
 * 原本的狀態徽章（v2-badge、data-status）全部移除。頁面只用
 *   data-feature-key="<feature-status.json 的功能代號>"
 * 標出「這一段在介紹哪個功能」，不帶任何狀態值；平板 14 項另以 data-feature="T01…T14" 標示。
 * 正式發布檢查（release-gate.mjs，release 模式）用這些標記找出仍在介紹「尚未具備正式發布資格」功能的內容。
 *
 * 用法：
 *   node scripts/feature-status.mjs check    公開頁面沒有狀態徽章；data-feature-key／data-feature 都對應清冊（測試會呼叫）
 *   node scripts/feature-status.mjs report   列出每頁介紹到的功能與其內部狀態（內部使用，不得貼到公開頁面）
 *
 * GAME 的內部狀態在 ClinicOS_GAME/src/threeEnds/releaseStatus.ts（執行時期不載入），須另外同步。
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
/** 舊版狀態徽章與屬性：公開頁面上一律不得再出現。 */
const BADGE_RE = /class="v2-badge|data-status(?:-text|-prefix|-fixed)?(?=[=\s>])/g;
const KEY_RE = /data-feature-key="([^"]*)"/g;
const TID_RE = /data-feature="([^"]*)"/g;

export function loadStatus(root = ROOT) {
  return JSON.parse(readFileSync(join(root, 'scripts', 'feature-status.json'), 'utf8'));
}

export function pageFiles(root = ROOT) {
  const files = readdirSync(root).filter((f) => f.endsWith('.html'));
  if (existsSync(join(root, 'intro', 'index.html'))) files.push('intro/index.html');
  return files;
}

const lineAt = (html, index) => html.slice(0, index).split('\n').length;

/** 一頁的檢查結果：殘留的狀態徽章、每個功能標記（含內部狀態）與未知代號。 */
export function scan(html, cfg) {
  const items = [];
  for (const m of html.matchAll(BADGE_RE)) {
    items.push({ line: lineAt(html, m.index), error: '公開頁面不得顯示發布狀態徽章（v2-badge／data-status）' });
  }
  for (const m of html.matchAll(KEY_RE)) {
    const key = m[1];
    const feat = cfg.features[key];
    items.push({ line: lineAt(html, m.index), key, status: feat?.status ?? null, error: feat ? null : `未知的功能代號 data-feature-key="${key}"` });
  }
  const byId = Object.fromEntries((cfg.tablet14?.items || []).map((it) => [it.id, it]));
  for (const m of html.matchAll(TID_RE)) {
    for (const id of m[1].split(' ').filter(Boolean)) {
      const it = byId[id];
      const key = it?.statusKey;
      items.push({ line: lineAt(html, m.index), key, tid: id, status: key ? cfg.features[key]?.status ?? null : null, error: it ? null : `未知的平板功能編號 ${id}` });
    }
  }
  return items;
}

export function check(root = ROOT) {
  const cfg = loadStatus(root);
  const problems = [];
  let count = 0;
  for (const f of pageFiles(root)) {
    for (const it of scan(readFileSync(join(root, f), 'utf8'), cfg)) {
      if (it.key) count++;
      if (it.error) problems.push(`${f}:${it.line} ${it.error}`);
    }
  }
  return { count, problems };
}

/** 每頁介紹到的功能（含內部狀態）；release-gate 用來找出未具發布資格的公開內容。 */
export function featureUse(root = ROOT) {
  const cfg = loadStatus(root);
  const out = [];
  for (const f of pageFiles(root)) {
    for (const it of scan(readFileSync(join(root, f), 'utf8'), cfg)) {
      if (it.key) out.push({ file: f, line: it.line, key: it.key, tid: it.tid || null, status: it.status });
    }
  }
  return out;
}

function report(root = ROOT) {
  const byFile = new Map();
  for (const u of featureUse(root)) {
    if (!byFile.has(u.file)) byFile.set(u.file, []);
    byFile.get(u.file).push(u);
  }
  for (const [file, uses] of byFile) {
    const summary = {};
    for (const u of uses) summary[`${u.key}(${u.status})`] = (summary[`${u.key}(${u.status})`] || 0) + 1;
    console.log(`${file}  ${Object.entries(summary).map(([k, n]) => `${k}×${n}`).join('  ')}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const mode = process.argv[2] || 'check';
  if (mode === 'report') report();
  else {
    const { count, problems } = check();
    problems.forEach((p) => console.log(p));
    console.log(`${count} 個功能標記，${problems.length} 個問題。`);
    process.exitCode = problems.length ? 1 : 0;
  }
}
