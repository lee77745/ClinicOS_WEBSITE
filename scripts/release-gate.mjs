#!/usr/bin/env node
/**
 * 官網發布前檢查（TASK-CLINICOS-WEBSITE-V2-MASTER-001 R3-05／R3-07）。
 *
 *   node scripts/release-gate.mjs [preview|release] [--game <ClinicOS_GAME/src/threeEnds/releaseStatus.ts>] [--clinic <threeEnds.ts>]
 *
 * preview（預設，npm test 使用）：只有「一定是錯」的項目會失敗。
 * release：另外把「正式發布前必須處理」的項目也當成失敗：占位素材（R1）、待 Owner 提供的個資欄位（R2）、
 *          仍在介紹尚未具備正式發布資格的功能（R3）、公開建置檔仍夾帶內部進度資料（R4）。
 *
 * CONTINUATION-05-V2 UAT-WEBSITE-003：公開頁面不再顯示發布狀態（G3／G8）；內部狀態只留在
 * scripts/feature-status.json 與 GAME releaseStatus.ts，正式發布的篩選由 R3 把關，不因拿掉標籤而放寬。
 *
 * C22：G12 檢查全站隱私權政策與三張表單告知的技術條件；R2E／R7／R8 讀 scripts/release-evidence.json 的人工證據
 *（只有 Owner 填的 PASS／NOT_APPLICABLE 才放行，綁定內容指紋的項目在內容變動後自動失效）。
 *   node scripts/release-gate.mjs fingerprints   ← 顯示目前告知／政策內容指紋
 *
 * 檢查範圍是伺服器會對外提供的所有檔案（與 server.js 的 BLOCKED_PATH 相同的排除規則）。
 * 只讀檔案，不連網、不改任何檔案。
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, relative, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { check as checkBadges, featureUse, loadStatus, pageFiles } from './feature-status.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BLOCKED_TOP = new Set(['node_modules', 'tests', 'scripts', 'lib', '.git', '.github', '.claude']);
const BLOCKED_FILE = /^(package(-lock)?\.json|server\.js|\.env.*)$/i;
const TEXT_EXT = new Set(['.html', '.js', '.mjs', '.cjs', '.css', '.json', '.xml', '.txt', '.map', '.svg', '.webmanifest', '.md']);
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.svg']);

/* R3-05：前一輪的候選價格（雲端 NT$8,000／月、本機 NT$12,000／月）不得留在任何公開檔案。
   只比對「訂閱月費」的寫法，不會誤判 GAME 的模擬療程價格（例如 8000 元的虛構療程）。 */
export const PRICE_PATTERNS = [
  /NT\$\s?8,?000(?!\d)/, /NT\$\s?12,?000(?!\d)/,
  /(?<!\d)8,?000\s*(元)?\s*[／/]\s*月/, /(?<!\d)12,?000\s*(元)?\s*[／/]\s*月/,
  /Owner 預覽候選/, /data-preview-only/, /is-local-preview/,
];
/* R3-06：「免費」只能用在「免費產品展示」 */
const FREE_OK = /免費產品展示/g;
const OTHER_COMMITMENTS = /試用期|免費試用|免費導入|免費顧問|免費資料移轉|免費設備|建置費|顧問費|合約期間|綁約|折扣|優惠價|限時/;

export function publicFiles(root = ROOT) {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const rel = relative(root, p);
      const top = rel.split(sep)[0];
      if (BLOCKED_TOP.has(top)) continue;
      if (dir === root && BLOCKED_FILE.test(name)) continue;
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else out.push(rel.split(sep).join('/'));
    }
  };
  walk(root);
  return out;
}

const textOf = (html) => html.replace(/<script(?![^>]*application\/ld\+json)[\s\S]*?<\/script>/g, ' ')
  .replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');

function lineOf(src, index) { return src.slice(0, index).split('\n').length; }

/* ---- G1 價格殘留 ---- */
function gatePrice(root, files) {
  const errors = [];
  for (const f of files) {
    const ext = extname(f).toLowerCase();
    if (/pric|price|fee/i.test(f) && IMAGE_EXT.has(ext)) errors.push(`${f}：檔名疑似價格素材，請人工確認`);
    if (ext === '.map') errors.push(`${f}：公開目錄不應有 source map`);
    if (!TEXT_EXT.has(ext)) continue;
    const src = readFileSync(join(root, f), 'utf8');
    for (const re of PRICE_PATTERNS) {
      const m = re.exec(src);
      if (m) errors.push(`${f}:${lineOf(src, m.index)} 候選價格殘留「${m[0]}」`);
    }
  }
  return { id: 'G1', name: '候選價格未殘留於公開檔案（HTML／JS／CSS／JSON／SEO／JSON-LD／source map／素材檔名）', errors };
}

/* ---- G2 免費字樣與商業承諾 ---- */
function gateFree(root, files) {
  const errors = [];
  const targets = files.filter((f) => /\.html$/.test(f) || f === 'assets/js/site.js');
  for (const f of targets) {
    const src = readFileSync(join(root, f), 'utf8');
    const text = f.endsWith('.html') ? textOf(src) : src;
    const rest = text.replace(FREE_OK, '');
    if (/免費/.test(rest)) errors.push(`${f}：「免費」只能用於「免費產品展示」`);
    const m = OTHER_COMMITMENTS.exec(text);
    if (m) errors.push(`${f}：出現未經核准的商業條件「${m[0]}」`);
  }
  // GAME／3D 建置檔裡的產品展示入口也必須用同一個 CTA 文案
  for (const f of files.filter((x) => /\.js$/.test(x))) {
    if (readFileSync(join(root, f), 'utf8').includes('預約產品展示')) errors.push(`${f}：仍使用舊 CTA「預約產品展示」`);
  }
  return { id: 'G2', name: '「免費」只指產品展示；沒有試用、導入、顧問、合約等承諾', errors };
}

/* ---- G3 狀態標籤已移除；功能標記對應內部清冊 ---- */
function gateBadges(root) {
  const { count, problems } = checkBadges(root);
  return { id: 'G3', name: `公開頁面沒有發布狀態徽章；功能標記（${count} 個）都對應內部清冊`, errors: problems };
}

/* ---- G8 公開內容沒有內部開發／發布進度字眼（UAT-WEBSITE-003） ----
   導入流程的「正式上線」步驟（診所自己的上線）不是功能發布狀態，不在清單內；
   「已啟用／可設定／不提供」等現況說明、模擬與法律聲明也不受影響。 */
export const PROGRESS_WORDS = /已上線|未上線|部分上線|開發中|驗收中|測試中|待發布|尚未發布|尚未開放|即將推出|尚未正式|規劃中|發布狀態|上線前|逐步推出|陸續推出|預計推出|敬請期待|COMING SOON|Coming Soon|\bUAT\b|\bLIVE\b|\bBETA\b/g;
export function progressWords(text) {
  return [...new Set([...String(text).matchAll(PROGRESS_WORDS)].map((m) => m[0]))];
}
const stripJsComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ');
function gateProgress(root, files) {
  const errors = [];
  for (const f of files) {
    let text = null;
    if (/\.html$/.test(f)) text = readFileSync(join(root, f), 'utf8');                 // 整份 HTML：內文、屬性、SEO、JSON-LD、註解都會公開
    else if (/^assets\/js\/.+\.js$/.test(f)) text = stripJsComments(readFileSync(join(root, f), 'utf8'));
    else if (/\.(xml|webmanifest|txt)$/.test(f)) text = readFileSync(join(root, f), 'utf8');
    if (text === null) continue;
    for (const w of progressWords(text)) errors.push(`${f}：出現內部進度字眼「${w}」`);
  }
  return { id: 'G8', name: '公開頁面、SEO、JSON-LD 與網站程式沒有內部開發／發布進度字眼', errors };
}

/* ---- G9 截圖放大（CONTINUATION-06 UAT-R2-002）：每個 data-zoom-src 都指向存在的原圖；
   系統介紹每張功能卡的真實截圖都可以放大 ---- */
function gateZoom(root) {
  const errors = [];
  let n = 0;
  for (const f of pageFiles(root)) {
    const html = readFileSync(join(root, f), 'utf8');
    const base = dirname(join(root, f));
    for (const m of html.matchAll(/data-zoom-src="([^"]+)"/g)) {
      n++;
      if (!existsSync(join(base, m[1]))) errors.push(`${f}：放大原圖不存在 ${m[1]}`);
    }
  }
  const sys = readFileSync(join(root, 'system.html'), 'utf8');
  for (const m of sys.matchAll(/<article class="v2-feat"[\s\S]*?<\/article>/g)) {
    const img = (m[0].match(/<img\b[^>]*>/) || [])[0];
    // data-zoom-pending：截圖解析度與縮圖相同（DPR 1），等待高解析度重拍；不做假性放大，正式發布由 R1 擋下
    if (img && !/data-zoom-src=|data-zoom-pending=/.test(img)) errors.push(`system.html：功能卡截圖不能放大「${(m[0].match(/v2-feat__name[^>]*>([^<]+)/) || [])[1] || '?'}」`);
  }
  return { id: 'G9', name: `產品截圖放大：${n} 個放大原圖都存在；系統介紹功能卡截圖都可放大`, errors };
}

/* ---- G4 平板 14 項清冊 ---- */
export function tabletSection(html, from, to) {
  const a = html.indexOf(from);
  return a < 0 ? '' : html.slice(a, html.indexOf(to, a));
}
function featureTags(part) {
  return [...part.matchAll(/class="v2-feat__name" data-feature="([^"]+)">([^<]+)</g)].map((m) => ({ ids: m[1].split(' '), name: m[2] }));
}
function gateTablet14(root, cfg) {
  const errors = [];
  const items = cfg.tablet14?.items || [];
  const ids = new Set(items.map((it) => it.id));
  const names = new Set(items.map((it) => it.name));
  if (items.length !== 14 || ids.size !== 14 || names.size !== 14) errors.push(`清冊應有 14 項且編號、名稱不重複（目前 ${items.length}）`);
  const byId = Object.fromEntries(items.map((it) => [it.id, it]));
  for (const it of items) {
    if (!cfg.features[it.statusKey]) errors.push(`${it.id} 未知的 statusKey ${it.statusKey}`);
    if (it.ad === 'allowed' && cfg.features[it.statusKey]?.status !== 'live') errors.push(`${it.id} 未正式上線，不得標為可用於正式廣告`);
  }
  const pages = [
    { f: 'system.html', from: 'id="panel-tablet"', to: 'id="panel-mobile"', field: 'system' },
    { f: 'day-to-day.html', from: 'id="paperless"', to: 'Chapter CTA', field: 'name' },
  ];
  for (const pg of pages) {
    const tags = featureTags(tabletSection(readFileSync(join(root, pg.f), 'utf8'), pg.from, pg.to));
    const covered = new Set();
    for (const t of tags) {
      for (const id of t.ids) {
        const it = byId[id];
        if (!it) { errors.push(`${pg.f}：未知的功能編號 ${id}`); continue; }
        covered.add(id);
        if (t.name !== it[pg.field]) errors.push(`${pg.f}：${id} 名稱「${t.name}」與清冊「${it[pg.field]}」不同`);
        // 合併卡片的標題必須包含每一個正式名稱（不得把合併誤算為新增）
        if (t.ids.length > 1 && !t.name.includes(it.name) && !(id === 'T02' && t.name.includes('基本資料填寫'))) {
          errors.push(`${pg.f}：合併卡片「${t.name}」未包含正式名稱「${it.name}」`);
        }
      }
    }
    const missing = [...ids].filter((id) => !covered.has(id));
    if (missing.length) errors.push(`${pg.f}：清冊項目未呈現 ${missing.join('、')}`);
  }
  // 影像中心（唯讀）：不得描述為可新增、修改或刪除
  for (const f of pageFiles(root)) {
    const text = textOf(readFileSync(join(root, f), 'utf8'));
    for (const m of text.matchAll(/影像中心（唯讀）[^。]*。/g)) {
      if (/(可|能)(以)?(新增|上傳|修改|編輯|刪除)/.test(m[0].replace(/不能新增、修改或刪除/g, ''))) errors.push(`${f}：影像中心（唯讀）被描述為可修改「${m[0].slice(0, 40)}」`);
    }
  }
  return { id: 'G4', name: '平板 14 項統一清冊：名稱、編號、合併展示一致', errors };
}

/* ---- G5 敘事文字與 SEO：平板不得被寫成已上線 ---- */
const TABLET_WORD = /平板/;
const LIVE_WORD = /已上線|正式上線(?!範圍|時間|後|前)|正式提供|現已提供|全面上線/;
const SAFE_WORD = /驗收中|開發中|尚未|桌機|電腦|手機|上線後|上線範圍|上線時間|公告為準|預約/;
export function proseProblems(text) {
  const out = [];
  for (const sentence of text.split(/[。；！？\n]|——/)) {
    const s = sentence.replace(/\s+/g, ' ').trim();
    if (!s || !TABLET_WORD.test(s) || !LIVE_WORD.test(s)) continue;
    if (SAFE_WORD.test(s)) continue;
    out.push(s.slice(0, 80));
  }
  return out;
}
function gateProse(root) {
  const errors = [];
  for (const f of pageFiles(root)) {
    const html = readFileSync(join(root, f), 'utf8');
    for (const s of proseProblems(textOf(html))) errors.push(`${f}：「${s}」`);
    const metas = [...html.matchAll(/<meta (?:name|property)="(?:description|og:description|twitter:description|og:title|twitter:title)" content="([^"]*)"/g)].map((m) => m[1]);
    const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || '';
    for (const s of proseProblems([title, ...metas].join('\n'))) errors.push(`${f} SEO：「${s}」`);
    // 療程轉讓：提到平板轉讓的句子必須寫開發中
    for (const s of textOf(html).split(/[。；\n]/)) {
      if (/平板/.test(s) && /療程轉讓|轉讓單/.test(s) && /已上線|提供/.test(s) && !/開發中|桌機|電腦/.test(s)) errors.push(`${f}：療程轉讓「${s.trim().slice(0, 60)}」`);
    }
  }
  return { id: 'G5', name: '敘事文字、SEO 描述、JSON-LD：平板與療程轉讓沒有被寫成已上線', errors };
}

/* ---- G6 GAME 狀態（GAME 不連網，只能在發布前比對原始碼） ---- */
export function gameProblems(src, cfg) {
  const errors = [];
  const toStatus = (key) => cfg.features[key]?.status;
  const statusOf = { tablet: toStatus('tablet'), mobile: toStatus('mobile'), desktop: toStatus('desktop') };
  let n = 0;
  for (const m of src.matchAll(/\{ id: '([A-Z0-9-]+)'[^\n]*?device: '(\w+)'[^\n]*?release: '(\w+)'/g)) {
    n++;
    const [, id, device, release] = m;
    const want = id === 'P07' ? toStatus('tablet.transfer') : statusOf[device];
    if (want && release !== want) errors.push(`GAME ${id}（${device}）release='${release}'，官網為 '${want}'`);
  }
  if (!n) errors.push('GAME releaseStatus.ts 沒有讀到任何任務（格式改變？或 --game 指到了 missions.ts）');
  return errors;
}
/** GAME 內部狀態中尚未正式上線的任務（release 模式：公開版須篩選或確認發布資格）。 */
export function gameUnreleased(src) {
  return [...src.matchAll(/\{ id: '([A-Z0-9-]+)'[^\n]*?device: '(\w+)'[^\n]*?release: '(\w+)'/g)]
    .filter((m) => m[3] !== 'live').map((m) => `${m[1]}（${m[2]}，${m[3]}）`);
}
function gateGame(cfg, file) {
  if (!file) return { id: 'G6', name: 'GAME 任務狀態與官網一致', skipped: '未指定 --game（GAME 在另一個 repo）', errors: [] };
  if (!existsSync(file)) return { id: 'G6', name: 'GAME 任務狀態與官網一致', errors: [`找不到 ${file}`] };
  return { id: 'G6', name: 'GAME 任務狀態與官網一致', errors: gameProblems(readFileSync(file, 'utf8'), cfg) };
}

/* ---- G7 3D 互動式診所情境狀態 ---- */
export function clinicProblems(src, cfg) {
  const errors = [];
  const names = new Map((cfg.tablet14?.items || []).map((it) => [it.name, it]));
  let n = 0;
  for (const line of src.split('\n')) {
    const key = (line.match(/statusKey: '([\w.-]+)'/) || [])[1];
    if (!key) continue;
    n++;
    if (!cfg.features[key]) { errors.push(`3D 未知的 statusKey '${key}'：${line.trim().slice(0, 80)}`); continue; }
    const feature = (line.match(/feature: '([^']+)'/) || [])[1];
    const device = (line.match(/device: '(\w+)'/) || [])[1];
    if (device === 'tablet' && !/^tablet/.test(key)) { errors.push(`3D 平板情境使用了 '${key}'：${line.trim().slice(0, 80)}`); continue; }
    if (feature && names.has(feature) && device === 'tablet' && names.get(feature).statusKey !== key) {
      errors.push(`3D「${feature}」statusKey '${key}' 與清冊 '${names.get(feature).statusKey}' 不同`);
    }
    if (feature && device === 'tablet' && /^平板/.test(feature) === false && !names.has(feature) && !/確認|查閱|簽署/.test(feature)) {
      errors.push(`3D 平板情境名稱「${feature}」不在 14 項清冊`);
    }
    // UAT-WEBSITE-003：情境文字會顯示在 3D 頁面上，不得帶內部進度字眼
    const words = progressWords(line.replace(/statusKey: '[^']*'/, ''));
    if (words.length) errors.push(`3D 情境文字出現內部進度字眼「${words.join('、')}」：${line.trim().slice(0, 60)}`);
  }
  if (!n) errors.push('3D 情境檔沒有讀到 statusKey（格式改變？）');
  return errors;
}
function gateClinic(cfg, file) {
  if (!file) return { id: 'G7', name: '3D 互動式診所情境狀態與官網一致', skipped: '未指定 --clinic（3D 在另一個 repo）', errors: [] };
  if (!existsSync(file)) return { id: 'G7', name: '3D 互動式診所情境狀態與官網一致', errors: [`找不到 ${file}`] };
  return { id: 'G7', name: '3D 互動式診所情境狀態與官網一致', errors: clinicProblems(readFileSync(file, 'utf8'), cfg) };
}

/* ---- R1 / R2 正式發布前必須處理（preview 模式只列出，不失敗） ---- */
function gateReleaseOnly(root, files) {
  const placeholders = [];
  const legal = [];
  for (const f of files.filter((x) => x.endsWith('.html'))) {
    const src = readFileSync(join(root, f), 'utf8');
    const n = (src.match(/class="v2-placeholder"/g) || []).length;
    if (n) placeholders.push(`${f}：預覽占位素材 ${n} 處`);
    const t = (textOf(src).match(/預覽占位素材|畫面待補/g) || []).length;
    if (t && !n) placeholders.push(`${f}：仍有「預覽占位素材／畫面待補」文字 ${t} 處`);
    const lowres = (src.match(/data-zoom-pending=/g) || []).length;
    if (lowres) placeholders.push(`${f}：待高解析度重拍的截圖 ${lowres} 張（目前不能放大）`);
    // privacy.html 的待確認欄位（生效日期）由 R7 把關
    if (f !== 'privacy.html' && /data-pending-legal|待 Owner 提供/.test(src)) legal.push(`${f}：個資告知仍有待 Owner 提供的欄位`);
  }
  return [
    { id: 'R1', name: '真實截圖補齊或移除占位展示', releaseOnly: true, errors: placeholders },
    { id: 'R2', name: '正式個資告知內容已確認（技術條件＋人工證據，見 scripts/release-evidence.json）', releaseOnly: true, errors: legal },
    { id: 'R5', name: '沒有「只能作預覽」的素材（候選版與正式版行為不同的截圖，data-asset-use="preview-only"）', releaseOnly: true,
      errors: files.filter((x) => x.endsWith('.html')).flatMap((f) => { const k = (readFileSync(join(root, f), 'utf8').match(/data-asset-use="preview-only"/g) || []).length; return k ? [`${f}：預覽限定素材 ${k} 張`] : []; }) },
  ];
}

/* ---- G10 撤回素材（OD-30／C21 OD-45）：不得被 Git 追蹤、不得被任何公開檔案引用、伺服器必須擋下 ----
   清單只有一份：lib/retired-assets.json（server.js 同一份）。 */
export function retiredAssets(root = ROOT) {
  return JSON.parse(readFileSync(join(root, 'lib', 'retired-assets.json'), 'utf8')).paths;
}
function gateRetired(root, files) {
  const errors = [];
  let list = [];
  try { list = retiredAssets(root); } catch (e) { return { id: 'G10', name: '撤回素材不追蹤、不引用、伺服器回 404', errors: ['讀不到 lib/retired-assets.json'] }; }
  const server = readFileSync(join(root, 'server.js'), 'utf8');
  if (!server.includes("require('./lib/retired-assets.json')") || !/isBlockedRequestPath\(req\.path\)/.test(server)) {
    errors.push('server.js 沒有以 lib/retired-assets.json 擋下撤回素材');
  }
  for (const p of list) {
    const rel = p.replace(/^\//, '');
    try {
      const tracked = execFileSync('git', ['-C', root, 'ls-files', '--', rel], { encoding: 'utf8' }).trim();
      if (tracked) errors.push(`${rel}：撤回素材被 Git 追蹤`);
    } catch (e) {
      errors.push(`${rel}：無法確認 Git 追蹤狀態`);
    }
    const needles = [rel, rel.split('/').slice(-2).join('/')];
    for (const f of files) {
      if (!TEXT_EXT.has(extname(f))) continue;
      const src = readFileSync(join(root, f), 'utf8');
      if (needles.some((n) => src.includes(n))) errors.push(`${f}：引用撤回素材 ${rel}`);
    }
  }
  return { id: 'G10', name: `撤回素材（${list.length} 個）不追蹤、不引用、伺服器回 404`, errors };
}

/* ---- G11 GA4（C21 OD-40）：每個對外頁面只載入一次 ga4.js；不得再有 inline gtag 或第二份追蹤碼 ---- */
const RETIRED_HTML = new Set(['faq.html', 'method.html', 'platform.html', 'products.html', 'solutions.html', 'why-clinicos.html']);
export function servedPages(files) {
  return files.filter((f) => f.endsWith('.html') && !/^(game|clinic)\//.test(f) && !/^google[0-9a-f]+\.html$/.test(f) && !RETIRED_HTML.has(f));
}
function gateGa4(root, files) {
  const errors = [];
  const pages = servedPages(files);
  for (const f of pages) {
    const n = (readFileSync(join(root, f), 'utf8').match(/<script src="(?:\.\.\/)?assets\/js\/ga4\.js"><\/script>/g) || []).length;
    if (n !== 1) errors.push(`${f}：ga4.js 應載入 1 次（目前 ${n}）`);
  }
  for (const f of files.filter((x) => ['.html', '.js'].includes(extname(x)) && x !== 'assets/js/ga4.js')) {
    const src = readFileSync(join(root, f), 'utf8');
    if (/googletagmanager\.com\/gtag\/js/.test(src)) errors.push(`${f}：另有 gtag.js 載入（請改用 assets/js/ga4.js）`);
    if (/\bG-[A-Z0-9]{8,12}\b/.test(src)) errors.push(`${f}：出現 GA4 追蹤 ID（只能在 assets/js/ga4.js）`);
  }
  return { id: 'G11', name: `GA4 全站一份載入器（${pages.length} 個對外頁面，各 1 次；無 inline gtag）`, errors };
}

/* ---- C24 ADDENDUM-01 RC-C24-CLEAN-BUILD-001：素材引用完整性 ----
   G14 PREVIEW_ASSET_INTEGRITY（預覽也檢查）：對外頁面、GAME／3D 入口頁與 assets/css 引用的本機檔案都存在（不得破圖、不得缺檔）。
   R10 RELEASE_REFERENCE_INTEGRITY（只在 release 失敗）：同一批引用必須是 Git 已提交的檔案，且不是預覽限定素材
   （Git checkout 用 git ls-files 判斷；非 Git 匯出目錄〔git archive〕只有已提交內容，以存在與否判斷）。
   素材資格本身仍由 R5（預覽限定）、R6／G10（撤回素材）負責，這裡不重複。 */
const REF_SKIP = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;
export function localReferences(root, files) {
  const refs = [];
  const add = (from, raw, base) => {
    const v = String(raw || '').trim();
    if (!v || REF_SKIP.test(v)) return;
    const pathPart = v.split(/[?#]/)[0];
    if (!pathPart) return;
    let rel = pathPart.startsWith('/') ? pathPart.slice(1) : join(base, pathPart).split(sep).join('/');
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    if (!extname(rel)) return;   // 路由（例如 /products）由伺服器轉址，不是檔案
    refs.push({ from, ref: v, file: rel.replace(/^\.\//, '') });
  };
  const pages = servedPages(files).concat(files.filter((f) => /^(game|clinic)\/index\.html$/.test(f)));
  for (const f of pages) {
    const src = readFileSync(join(root, f), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    const base = dirname(f);
    for (const m of src.matchAll(/\s(?:src|href|data-zoom-src|poster)="([^"]*)"/g)) add(f, m[1], base);
    for (const m of src.matchAll(/\ssrcset="([^"]*)"/g)) for (const part of m[1].split(',')) add(f, part.trim().split(/\s+/)[0], base);
  }
  for (const f of files.filter((x) => /^assets\/css\/.*\.css$/.test(x))) {
    const src = readFileSync(join(root, f), 'utf8');
    for (const m of src.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) add(f, m[1], dirname(f));
  }
  return refs;
}
function gateReferences(root, files) {
  const refs = localReferences(root, files);
  const missing = refs.filter((r) => !existsSync(join(root, r.file)));
  const preview = [];
  try { preview.push(...previewOnlyFiles(root, files)); } catch (e) { /* 由 R5 回報 */ }
  let tracked = null;
  if (existsSync(join(root, '.git'))) {
    try { tracked = new Set(execFileSync('git', ['-C', root, '-c', 'core.quotepath=false', 'ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean)); } catch (e) { tracked = null; }
  }
  const uniq = (list) => [...new Map(list.map((r) => [r.file, r])).values()];
  const g14 = uniq(missing).map((r) => `${r.from}：引用的檔案不存在 ${r.file}`);
  const r10 = [];
  for (const r of uniq(refs)) {
    if (!existsSync(join(root, r.file))) r10.push(`${r.from}：引用的檔案不在發布樹 ${r.file}`);
    else if (tracked && !tracked.has(r.file)) r10.push(`${r.from}：引用的檔案未提交（發布樹不會有） ${r.file}`);
    else if (preview.includes(r.file)) r10.push(`${r.from}：引用預覽限定素材 ${r.file}`);
  }
  if (!tracked && existsSync(join(root, '.git'))) r10.unshift('無法讀取 Git 追蹤清單（fail-closed）');
  return [
    { id: 'G14', name: `素材引用完整（${uniq(refs).length} 個本機檔案引用都存在；PREVIEW_ASSET_INTEGRITY）`, errors: g14 },
    { id: 'R10', name: '發布引用完整：所有引用都是已提交、非預覽限定的檔案（RELEASE_REFERENCE_INTEGRITY）', releaseOnly: true, errors: r10 },
  ];
}
/** data-asset-use="preview-only" 圖片的所有檔案（src、srcset、data-zoom-src）。 */
function previewOnlyFiles(root, files) {
  const out = new Set();
  for (const f of servedPages(files)) {
    const src = readFileSync(join(root, f), 'utf8');
    for (const m of src.matchAll(/<img\b[^>]*data-asset-use="preview-only"[^>]*>/g)) {
      for (const a of m[0].matchAll(/(?:src|data-zoom-src|srcset)="([^"]+)"/g)) for (const p of a[1].split(',')) {
        const v = p.trim().split(/\s+/)[0];
        if (v && !REF_SKIP.test(v)) out.add(v.startsWith('/') ? v.slice(1) : join(dirname(f), v).split(sep).join('/'));
      }
    }
  }
  return [...out];
}

/* ---- R6 發布樹不得含撤回素材檔案（開發工作樹保留原檔屬預期，所以只在 release 模式失敗） ---- */
function gateRetiredFiles(root) {
  let list = [];
  try { list = retiredAssets(root); } catch (e) { /* G10 已回報 */ }
  const errors = list.filter((p) => existsSync(join(root, p.replace(/^\//, '')))).map((p) => `${p.replace(/^\//, '')}：撤回素材仍在發布樹中`);
  return { id: 'R6', name: '發布樹不含撤回素材檔案（候選版本應為乾淨的 Git checkout）', releaseOnly: true, errors };
}

/* ---- R3 正式發布只能介紹已具備發布資格的功能（UAT-WEBSITE-003 §5.7） ----
   公開頁面已不顯示狀態，所以不能再靠標籤告知「尚未上線」：仍介紹未上線功能的內容，正式發布前必須隱藏或篩選，
   不得以拿掉標籤的方式視為已發布。GAME／3D 有指定來源時一併檢查。 */
function gateUnreleased(root, cfg, opts) {
  const errors = [];
  const perFile = new Map();
  for (const u of featureUse(root)) {
    if (u.status === 'live') continue;
    const k = `${u.file}｜${u.key}（${u.status}）`;
    perFile.set(k, (perFile.get(k) || 0) + 1);
  }
  for (const [k, n] of perFile) errors.push(`${k}：${n} 處`);
  const tabletLive = cfg.features.tablet?.status === 'live';
  if (!tabletLive) {
    for (const f of pageFiles(root)) {
      const html = readFileSync(join(root, f), 'utf8');
      const seo = [...html.matchAll(/<meta (?:name|property)="(?:description|og:description|twitter:description)" content="([^"]*)"/g)].map((m) => m[1]).join('\n')
        + [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');
      if (/平板/.test(seo)) errors.push(`${f}：SEO／JSON-LD 介紹平板版（tablet＝${cfg.features.tablet?.status}）`);
    }
  }
  if (opts.game && existsSync(opts.game)) {
    const list = gameUnreleased(readFileSync(opts.game, 'utf8'));
    if (list.length) errors.push(`GAME 三端任務含未上線功能 ${list.length} 項：${list.join('、')}`);
  }
  if (opts.clinic && existsSync(opts.clinic)) {
    const n = readFileSync(opts.clinic, 'utf8').split('\n')
      .filter((l) => { const k = (l.match(/statusKey: '([\w.-]+)'/) || [])[1]; return k && cfg.features[k]?.status !== 'live'; }).length;
    if (n) errors.push(`3D 三端情境含未上線功能 ${n} 項`);
  }
  return { id: 'R3', name: '只介紹已具備正式發布資格的功能（未上線者須隱藏或篩選）', releaseOnly: true, errors };
}

/* ---- R4 公開建置檔不夾帶內部進度資料（GAME／3D 打包後的 JS；畫面不顯示也要清掉） ---- */
function gateBundles(root, files) {
  const errors = [];
  for (const f of files.filter((x) => /^(game|clinic)\/.+\.js$/.test(x))) {
    const words = progressWords(readFileSync(join(root, f), 'utf8'));
    if (words.length) errors.push(`${f}：${words.join('、')}`);
  }
  return { id: 'R4', name: '公開建置檔（GAME／3D）不含內部開發／發布進度資料', releaseOnly: true, errors };
}

/* ---- C22：全站隱私權政策、個資人工證據與 Cookie 要求 ----
   G12（preview 也會失敗）：可自動驗證的技術條件。
   R2／R7／R8（release 才失敗）：人工證據只認 Owner 填的 PASS／NOT_APPLICABLE，缺證據一律不算通過。 */
const PRIVACY_SECTIONS = ['scope', 'operator', 'data', 'purpose', 'forms', 'analytics', 'cookies', 'vendors', 'demos',
  'retention', 'transfer', 'security', 'rights', 'updates'];
const PRIVACY_FACTS = ['恩傳有限公司', '83037685', 'clinicos@clinicos.com.tw', '02-2268-8833', 'lin.ee/sp5MbgH',
  'Google Analytics', 'Microsoft Clarity', 'Cookie', '十二個月', '分別管理', '新加坡'];
const NOTICE_FACTS = ['Google Analytics', 'Microsoft Clarity', '十二個月', '分別管理'];
const NOTICE_PAGES = ['contact.html', 'intro/index.html', 'clinic-checkup.html'];
const collapse = (s) => s.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim();
const fp16 = (s) => createHash('sha256').update(s, 'utf8').digest('hex').slice(0, 16).toUpperCase();
function noticeBlock(root, f) {
  const p = join(root, f);
  if (!existsSync(p)) return null;
  const m = readFileSync(p, 'utf8').match(/<ul data-privacy-notice="c19">[\s\S]*?<\/ul>/);
  return m ? collapse(m[0]) : null;
}
function privacyMain(root) {
  const p = join(root, 'privacy.html');
  if (!existsSync(p)) return null;
  const m = readFileSync(p, 'utf8').match(/<main[\s\S]*?<\/main>/);
  return m ? collapse(m[0]) : null;
}
/** 人工證據要綁定的內容指紋：告知內容或政策內容一改，舊的核准就失效。 */
export function fingerprints(root = ROOT) {
  const notice = noticeBlock(root, NOTICE_PAGES[0]);
  const privacy = privacyMain(root);
  // 視覺指紋（ADDENDUM-03 REV-02 起）：全部頁面樣式（assets/css/*.css，字型宣告 fonts.css 除外，依檔名排序）；
  // 任一樣式變更，舊的視覺核准即失效
  const cssDir = join(root, 'assets', 'css');
  const vis = existsSync(cssDir) ? readdirSync(cssDir).filter((f) => f.endsWith('.css') && f !== 'fonts.css').sort().map((f) => join(cssDir, f)) : [];
  const visual = vis.length ? fp16(vis.map((p) => collapse(readFileSync(p, 'utf8'))).join('\n')) : null;
  // Cookie 同意與來源追溯制度指紋（ADDENDUM-04 起）：同意元件、GA4／Clarity 載入器、伺服器端來源清冊，以及 site.js 的來源追溯段落
  // ADDENDUM-05 起另含網址資料保護模組 url-guard.js（OD-A4-01；R8 Cookie／分析服務證據綁定此指紋）
  const consentParts = [['assets', 'js', 'consent.js'], ['assets', 'js', 'url-guard.js'], ['assets', 'js', 'ga4.js'], ['assets', 'js', 'clarity.js'], ['lib', 'attribution-policy.js']].map((p) => join(root, ...p));
  const sitePath = join(root, 'assets', 'js', 'site.js');
  let consent = null;
  if (consentParts.every((p) => existsSync(p)) && existsSync(sitePath)) {
    const site = readFileSync(sitePath, 'utf8');
    const attr = site.slice(site.indexOf('var V2_ATTR_FIRST'), site.indexOf("var lastSig = ''"));
    consent = fp16(consentParts.map((p) => collapse(readFileSync(p, 'utf8'))).concat(collapse(attr)).join('\n'));
  }
  return { notice: notice ? fp16(notice) : null, privacy: privacy ? fp16(privacy) : null, visual, consent };
}
export function loadEvidence(file) {
  return JSON.parse(readFileSync(file, 'utf8')).items || [];
}
const ACCEPTED = new Set(['PASS', 'NOT_APPLICABLE']);
/** 一筆人工證據是否足以放行；回傳 null 代表可放行，否則回傳原因。 */
export function evidenceProblem(item, prints) {
  if (!item) return '清冊缺少此項目';
  if (!ACCEPTED.has(item.status)) return `狀態 ${item.status || '未填'}`;
  if (item.approvedBy !== 'Owner') return '缺少 Owner 核准';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(item.date || ''))) return '缺少證據日期';
  if (!item.ref) return '缺少證據引用';
  if (!item.appliesTo) return '缺少適用版本';
  if (item.bind && item.appliesTo !== prints[item.bind]) return `核准的版本（${item.appliesTo}）不是目前內容（${prints[item.bind]}），需重新核准`;
  return null;
}
/* C24 ADDENDUM-01：Clarity 發布開關（assets/js/clarity.js）。只有 CLARITY_LAUNCH === true 且守門判斷存在時才算啟用；
   讀不到檔案或格式不對 → 視為 enabled=null（fail-closed：Clarity 服務商證據仍然必要）。 */
/* C24 ADDENDUM-02：GA4 發布開關（assets/js/ga4.js），規則同 clarityLaunch。 */
export function ga4Launch(root) {
  const p = join(root, 'assets', 'js', 'ga4.js');
  if (!existsSync(p)) return { enabled: null, guarded: false };
  const src = readFileSync(p, 'utf8');
  const m = src.match(/\bvar GA4_LAUNCH = (true|false);/);
  const guarded = !!m && /if \(GA4_LAUNCH !== true \|\| started/.test(src);
  return { enabled: m && guarded ? m[1] === 'true' : null, guarded };
}
export function clarityLaunch(root) {
  const p = join(root, 'assets', 'js', 'clarity.js');
  if (!existsSync(p)) return { enabled: null, guarded: false };
  const src = readFileSync(p, 'utf8');
  const m = src.match(/\bvar CLARITY_LAUNCH = (true|false);/);
  const guardAt = src.indexOf('if (CLARITY_LAUNCH !== true) return;');
  const guarded = !!m && guardAt > src.indexOf(m[0]) && guardAt < src.indexOf('PROJECT_ID');
  return { enabled: m && guarded ? m[1] === 'true' : null, guarded };
}
/* requiredWhen：'clarity-enabled' 的項目只有在 Clarity 開啟（或無法確認關閉）時才是發布必要條件。 */
function evidenceErrors(items, gate, prints, ctx = {}) {
  const list = items.filter((i) => i.gate === gate).filter((i) => !(i.requiredWhen === 'clarity-enabled' && ctx.clarityEnabled === false) && !(i.requiredWhen === 'ga4-enabled' && ctx.ga4Enabled === false));
  if (!list.length) return [`release-evidence.json 沒有 ${gate} 項目`];
  return list.flatMap((i) => { const p = evidenceProblem(i, prints); return p ? [`${i.id} ${i.title}：${p}`] : []; });
}
function gatePrivacyTech(root, files) {
  const errors = [];
  const main = privacyMain(root);
  if (!main) {
    errors.push('privacy.html 不存在或沒有 <main>');
  } else {
    for (const s of PRIVACY_SECTIONS) if (!main.includes(`data-pp="${s}"`)) errors.push(`privacy.html 缺少段落 ${s}`);
    for (const t of PRIVACY_FACTS) if (!main.includes(t)) errors.push(`privacy.html 缺少必要內容「${t}」`);
  }
  for (const f of servedPages(files)) {
    const src = readFileSync(join(root, f), 'utf8');
    const footer = (src.match(/<footer[\s\S]*?<\/footer>/) || [''])[0];
    const n = (footer.match(/href="(?:\.\.\/)?privacy\.html"/g) || []).length;
    if (n !== 1) errors.push(`${f}：頁尾「隱私權政策」連結應為 1 個（目前 ${n}）`);
  }
  const blocks = NOTICE_PAGES.map((f) => [f, noticeBlock(root, f)]);
  for (const [f, b] of blocks) {
    if (!b) { errors.push(`${f}：找不到個資告知`); continue; }
    for (const t of NOTICE_FACTS) if (!b.includes(t)) errors.push(`${f}：個資告知缺少「${t}」`);
    if (b !== blocks[0][1]) errors.push(`${f}：個資告知與 ${blocks[0][0]} 不一致`);
  }
  return { id: 'G12', name: '全站隱私權政策與三張表單告知（技術條件：頁面、必要內容、全站頁尾入口、告知一致）', errors };
}
/* ---- G13（C23）：Cookie 事前同意、字型自行託管、視覺密度檔的技術條件（preview 也擋） ---- */
function gateConsentTech(root, files) {
  const errors = [];
  for (const f of servedPages(files)) {
    const src = readFileSync(join(root, f), 'utf8');
    const head = src.slice(0, src.indexOf('</head>'));
    const pos = (re) => { const m = head.match(re); return m ? m.index : -1; };
    const consent = pos(/<script src="(?:\.\.\/)?assets\/js\/consent\.js"><\/script>/);
    const n = (head.match(/assets\/js\/consent\.js/g) || []).length;
    if (n !== 1) errors.push(`${f}：consent.js 應載入 1 次（目前 ${n}）`);
    const ga = pos(/<script src="(?:\.\.\/)?assets\/js\/ga4\.js">/);
    const cl = pos(/<script src="(?:\.\.\/)?assets\/js\/clarity\.js">/);
    if (consent < 0 || ga < 0 || cl < 0 || consent > ga || consent > cl) errors.push(`${f}：consent.js 必須在 ga4.js 與 clarity.js 之前`);
    // C23 ADDENDUM-05（OD-A4-01）：url-guard.js 一次、同步（不得 async／defer），位於 consent.js 之後、ga4.js 與 clarity.js 之前
    const guard = pos(/<script src="(?:\.\.\/)?assets\/js\/url-guard\.js"><\/script>/);
    const ng = (src.match(/assets\/js\/url-guard\.js/g) || []).length;
    if (ng !== 1 || guard < 0 || guard < consent || guard > ga || guard > cl) errors.push(`${f}：url-guard.js 應同步載入 1 次，且位於 consent.js 之後、ga4.js 與 clarity.js 之前`);
    if (/fonts\.(googleapis|gstatic)\.com/.test(src)) errors.push(`${f}：仍連線 Google Fonts`);
    for (const css of ['fonts.css', 'density.css', 'typography.css', 'consent.css']) if (!head.includes(`assets/css/${css}`)) errors.push(`${f}：沒有載入 ${css}`);
    const sheets = [...head.matchAll(/<link rel="stylesheet" href="(?:\.\.\/)?assets\/css\/([a-z0-9-]+)\.css/g)].map((m) => m[1]);
    if (sheets.slice(-3).join(',') !== 'density,typography,consent') errors.push(`${f}：最後三個樣式應為 density、typography、consent（目前 ${sheets.slice(-3).join('、')}）`);
    if (!/<main id="main" data-layout="(brand|product|task|read)"/.test(src)) errors.push(`${f}：<main> 沒有指定版型 data-layout`);
    const footer = (src.match(/<footer[\s\S]*?<\/footer>/) || [''])[0];
    if ((footer.match(/data-consent-open/g) || []).length !== 1) errors.push(`${f}：頁尾「Cookie 設定」應為 1 個`);
  }
  for (const js of ['ga4.js', 'clarity.js']) {
    const src = readFileSync(join(root, 'assets', 'js', js), 'utf8');
    /* Owner 2026-12-29（FB 廣告量測）：GA4 改為告知型（進站即載入），但訪客關閉網站分析（state() === 'denied'）時必須不載入；
       Clarity 仍為事前同意（state() === 'granted'）。 */
    if (js === 'ga4.js') {
      if (!/ClinicOSConsent\.state\(\) !== 'denied'/.test(src) || !/!analyticsAllowed\(\)/.test(src)) errors.push(`${js}：沒有以「訪客未關閉網站分析」作為載入條件`);
    } else if (!/ClinicOSConsent\.state\(\) === 'granted'/.test(src)) errors.push(`${js}：沒有以 Cookie 同意作為載入條件`);
    if (!/ClinicOSUrlGuard/.test(src) || !/!urlSafe\(\)/.test(src)) errors.push(`${js}：沒有以網址清理完成（url-guard.js）作為載入條件`);
  }
  if (!existsSync(join(root, 'assets', 'js', 'url-guard.js'))) errors.push('assets/js/url-guard.js：網址資料保護模組不存在');
  const density = readFileSync(join(root, 'assets', 'css', 'density.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  if (/\bzoom\s*:|transform\s*:\s*scale\(/.test(density)) errors.push('density.css：不得使用 zoom 或 transform: scale()');
  const tPath = join(root, 'assets', 'css', 'typography.css');
  if (!existsSync(tPath)) errors.push('assets/css/typography.css：全域排版標準不存在');
  else {
    const typo = readFileSync(tPath, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    if (/\bzoom\s*:|transform\s*:\s*scale\(/.test(typo)) errors.push('typography.css：不得使用 zoom 或 transform: scale()');
    if (/!important/.test(typo)) errors.push('typography.css：不得使用 !important');
    if (/(word-break\s*:\s*keep-all|white-space\s*:\s*nowrap)/.test(typo.replace(/\.pp-tag[^}]*\}/g, '').replace(/\.pp-table thead[^}]*\}/g, ''))) errors.push('typography.css：不得使用全域 keep-all／nowrap');
  }
  for (const dir of ['noto-serif-tc', 'inter']) if (!existsSync(join(root, 'assets', 'fonts', 'v1', dir, 'OFL.txt'))) errors.push(`assets/fonts/v1/${dir}：缺少 OFL 授權檔`);
  /* C23 ADDENDUM-04（OD-A3-04）：版本化字型使用一年長期快取，同一個網址的內容不得改變 → 逐檔比對 SHA-256 清冊 */
  const fmPath = join(root, 'lib', 'font-manifest.json');
  if (!existsSync(fmPath)) errors.push('lib/font-manifest.json：版本化字型清冊不存在');
  else {
    const fm = JSON.parse(readFileSync(fmPath, 'utf8')).files || {};
    for (const [rel, meta] of Object.entries(fm)) {
      const fp = join(root, ...rel.split('/'));
      if (!existsSync(fp)) { errors.push(`${rel}：清冊列出的字型檔不存在`); continue; }
      if (createHash('sha256').update(readFileSync(fp)).digest('hex') !== meta.sha256) errors.push(`${rel}：內容與清冊不符（版本化字型不得覆寫，請改用新版本目錄）`);
    }
    const css = readFileSync(join(root, 'assets', 'css', 'fonts.css'), 'utf8');
    for (const m of css.matchAll(/url\(\.\.\/(fonts\/[^)]+)\)/g)) if (!fm[`assets/${m[1]}`]) errors.push(`fonts.css：${m[1]} 不在版本化字型清冊內`);
  }
  for (const f of NOTICE_PAGES) {
    const b = noticeBlock(root, f) || '';
    if (!b.includes('href="/privacy.html"')) errors.push(`${f}：個資告知沒有隱私權政策連結`);
  }
  return { id: 'G13', name: 'Cookie 事前同意、字型自行託管與全域排版標準（技術條件：載入順序、頁尾設定入口、無 Google Fonts、無 zoom／scale、版型屬性、告知含政策連結）', errors };
}

function ga4LaunchErrors(root) {
  return ga4Launch(root).enabled === null ? ['assets/js/ga4.js：找不到 GA4 發布開關（var GA4_LAUNCH = true|false; 與 start() 的 fail-closed 守門），無法確認 GA4 首發狀態'] : [];
}
function clarityLaunchErrors(root) {
  const c = clarityLaunch(root);
  return c.enabled === null ? ['assets/js/clarity.js：找不到 Clarity 發布開關（var CLARITY_LAUNCH = true|false; 與其後的 fail-closed 守門），無法確認 Clarity 是否停用'] : [];
}
function gatePrivacyEvidence(root, files, items, prints) {
  const r2 = evidenceErrors(items, 'R2', prints, { ga4Enabled: ga4Launch(root).enabled });
  const r7 = [];
  const p = join(root, 'privacy.html');
  if (existsSync(p) && /data-pending-legal/.test(readFileSync(p, 'utf8'))) r7.push('privacy.html：生效日期仍待確認（data-pending-legal）');
  r7.push(...appIntegrationErrors(root, files));
  r7.push(...evidenceErrors(items, 'R7', prints));
  return [
    { id: 'R2E', name: 'R2 個資人工證據（Owner 核准；缺證據不算通過）', releaseOnly: true, errors: r2 },
    { id: 'R7', name: '全站隱私權政策可正式發布（生效日期、GAME／3D 入口、Owner 核准最終版本）', releaseOnly: true, errors: r7 },
    { id: 'R8', name: 'Cookie 同意制度（技術條件見 G13；服務商整合證據、法律適用性、Owner 最終核准）', releaseOnly: true, errors: [...ga4LaunchErrors(root), ...clarityLaunchErrors(root), ...evidenceErrors(items, 'R8', prints, { clarityEnabled: clarityLaunch(root).enabled, ga4Enabled: ga4Launch(root).enabled })] },
    { id: 'R9', name: 'C23 Owner 視覺與 Cookie 驗收（綁視覺密度檔指紋）、正式安全 Hotfix 整合證據', releaseOnly: true, errors: evidenceErrors(items, 'R9', prints) },
  ];
}

/** R7 的 GAME／3D 技術條件（C22 隱私權入口、C23 共用 consent／url-guard、C24 載入順序與 Cookie 設定入口）。files = 相對路徑清單。 */
export function appIntegrationErrors(root, files) {
  const r7 = [];
  for (const app of ['game', 'clinic']) {
    const has = files.some((f) => f.startsWith(`${app}/`) && ['.html', '.js'].includes(extname(f)) && readFileSync(join(root, f), 'utf8').includes('privacy.html'));
    if (!has) r7.push(`${app === 'game' ? 'ClinicOS GAME（/game/）' : '互動式診所（/clinic/）'}：尚無隱私權政策入口（須在其原始碼加入後重新建置）`);
    // C23 §7.8：GAME／3D 若整合 GA4，必須共用網站的 Cookie 同意（consent.js），不得另建不一致的同意制度
    const appHtml = files.filter((f) => f.startsWith(`${app}/`) && extname(f) === '.html').map((f) => readFileSync(join(root, f), 'utf8')).join('\n');
    if (/ga4\.js|googletagmanager|clarity\.ms/.test(appHtml) && !/consent\.js/.test(appHtml)) r7.push(`${app}/：已載入分析服務但未共用 consent.js`);
    // C23 ADDENDUM-05（OD-A4-01）：同理，必須共用網址資料保護 url-guard.js（分析服務初始化前清理網址）
    if (/ga4\.js|googletagmanager|clarity\.ms/.test(appHtml) && !/url-guard\.js/.test(appHtml)) r7.push(`${app}/：已載入分析服務但未共用 url-guard.js`);
    // C24 GI-A5-02／07：載入順序 consent.js → url-guard.js → ga4.js（同步、在應用程式主程式之前），且應用程式內有 Cookie 設定入口
    if (/ga4\.js/.test(appHtml)) {
      const at = ['consent.js', 'url-guard.js', 'ga4.js', 'type="module"'].map((n) => appHtml.indexOf(n === 'type="module"' ? n : `assets/js/${n}`));
      if (!(at[0] > -1 && at[0] < at[1] && at[1] < at[2] && (at[3] === -1 || at[2] < at[3]))) r7.push(`${app}/：consent.js → url-guard.js → ga4.js 載入順序不正確（必須同步、在應用程式主程式之前）`);
    }
    if (/<script/.test(appHtml) && /\b(async|defer)\b[^>]*assets\/js\/(consent|url-guard|ga4)\.js|assets\/js\/(consent|url-guard|ga4)\.js[^>]*\b(async|defer)\b/.test(appHtml)) r7.push(`${app}/：共用同意與網址保護程式不得使用 async／defer`);
    const cookie = files.some((f) => f.startsWith(`${app}/`) && extname(f) === '.js' && readFileSync(join(root, f), 'utf8').includes('data-consent-open'));
    if (has && !cookie) r7.push(`${app === 'game' ? 'ClinicOS GAME（/game/）' : '互動式診所（/clinic/）'}：尚無 Cookie 設定入口（data-consent-open；須在其原始碼加入後重新建置）`);
  }
  return r7;
}

export function runGate(root = ROOT, opts = {}) {
  const cfg = loadStatus(root);
  const files = publicFiles(root);
  const prints = fingerprints(root);
  let items = [];
  let evidenceLoadError = null;
  try { items = loadEvidence(opts.evidence || join(root, 'scripts', 'release-evidence.json')); } catch (e) { evidenceLoadError = '讀不到 scripts/release-evidence.json'; }
  const evidence = gatePrivacyEvidence(root, files, items, prints);
  if (evidenceLoadError) for (const r of evidence) r.errors.unshift(evidenceLoadError);
  const results = [
    gatePrice(root, files), gateFree(root, files), gateBadges(root), gateTablet14(root, cfg), gateProse(root),
    gateGame(cfg, opts.game), gateClinic(cfg, opts.clinic), gateProgress(root, files), gateZoom(root),
    gateRetired(root, files), gateGa4(root, files), gatePrivacyTech(root, files), gateConsentTech(root, files), ...gateReferences(root, files),
    ...gateReleaseOnly(root, files), gateUnreleased(root, cfg, opts), gateBundles(root, files), gateRetiredFiles(root),
    ...evidence,
  ];
  const mode = opts.mode || 'preview';
  for (const r of results) r.fail = r.errors.length > 0 && (!r.releaseOnly || mode === 'release');
  return { mode, results, ok: results.every((r) => !r.fail), fileCount: files.length };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  if (args[0] === 'fingerprints') {
    // Owner 核准 R2-UAT-VISUAL／R7-OWNER-APPROVAL 時，appliesTo 填這裡顯示的值
    console.log(JSON.stringify(fingerprints(ROOT), null, 2));
    process.exit(0);
  }
  const mode = ['release', 'production'].includes(args[0]) ? 'release' : 'preview';
  const gateName = mode === 'release' ? 'PRODUCTION_RELEASE_GATE' : 'PREVIEW_GATE';
  const out = runGate(ROOT, { mode, game: opt('--game'), clinic: opt('--clinic') });
  console.log(`${gateName}（${mode} 模式），掃描 ${out.fileCount} 個公開檔案`);
  if (mode === 'preview') console.log('注意：PREVIEW_GATE 通過不代表 PRODUCTION_RELEASE_GATE 通過。');
  for (const r of out.results) {
    const tag = r.skipped ? 'SKIP' : r.fail ? 'FAIL' : r.errors.length ? 'TODO' : 'PASS';
    console.log(`${tag}  ${r.id} ${r.name}${r.skipped ? `（${r.skipped}）` : ''}`);
    for (const e of r.errors) console.log(`      - ${e}`);
  }
  console.log(`${gateName} 結果：${out.ok ? '通過' : '未通過'}`);
  process.exitCode = out.ok ? 0 : 1;
}
