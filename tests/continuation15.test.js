/* =====================================================================
   ClinicOS 官網 — CONTINUATION-15 UI-WEBSITE-HERO-LINEBREAK-001（只讀靜態檔案）
   一天頁主標題依中文語意斷句：「一天，」換行，其後兩個片語各自不拆開
   （寬度足夠時兩行，不足時只在「從還沒開門的／時候開始。」之間換行）。
   字級沿用 CONTINUATION-14 的共用 token；圖片欄位與尺寸不變。
   ===================================================================== */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('LB-01 一天頁 H1：文字不變，只依語意換行', () => {
  const html = read('day.html');
  const h1 = html.match(/<h1 class="day-h1 day-hero__title"[^>]*>([\s\S]*?)<\/h1>/)[1];
  assert.equal(h1, '一天，<br><span class="v2-keep">從還沒開門的</span><span class="v2-keep">時候開始。</span>');
  assert.equal(h1.replace(/<[^>]+>/g, ''), '一天，從還沒開門的時候開始。', '完整標題文字不變');
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
});

test('LB-02 片語不拆開的規則存在，且一天頁有載入', () => {
  assert.match(read('assets/css/v2.css'), /\.v2-keep \{ display: inline-block; \}/);
  assert.match(read('day.html'), /<link rel="stylesheet" href="assets\/css\/v2\.css">/);
});

test('LB-03 電腦版文字欄使用原本空著的第 7 欄；圖片欄與比例不變', () => {
  const css = read('assets/css/day.css');
  const desk = css.slice(css.indexOf('@media (min-width: 1000px)', css.indexOf('.day-hero__grid')));
  assert.match(desk, /\.day-hero__copy \{ grid-column: 1 \/ 8; \}/);
  assert.match(desk, /\.day-hero__figure \{ grid-column: 8 \/ 13; \}/);
  assert.match(desk, /\.day-hero__figure \.media \{ aspect-ratio: 3 \/ 4; \}/);
});

test('LB-05 CONTINUATION-16 UI-WEBSITE-HERO-LINEBREAK-002：信任頁「遺漏」不拆開，文字不變', () => {
  const html = read('trust.html');
  const h1 = html.match(/<h1 class="tr-hero__claim"[^>]*>([\s\S]*?)<\/h1>/)[1];
  assert.equal(h1, '信任，<br>來自每一天都沒有<span class="v2-keep">遺漏。</span>');
  assert.equal(h1.replace(/<[^>]+>/g, ''), '信任，來自每一天都沒有遺漏。');
  assert.match(html, /<link rel="stylesheet" href="assets\/css\/v2\.css">/);
});

test('LB-04 字級仍由共用 token 決定（沒有為了塞入一行而縮小）', () => {
  assert.match(read('assets/css/chapter-system.css'), /--fs-hero: clamp\(2rem, 1\.3rem \+ 2\.6vw, 3\.5rem\);/);
  assert.doesNotMatch(read('assets/css/day.css'), /day-hero__title[^}]*font-size/);
});
