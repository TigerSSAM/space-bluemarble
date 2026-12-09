// 구글 시트 불러오기
// 열 형식(첫 줄의 제목 줄은 건너뜀): 순번, 문제, 보기1, 보기2, 보기3, 보기4, 정답
//   정답: 1∼4 번호(① 이나 '2번'도 됨) 또는 맞는 보기의 글자 그대로
// 예전 형식(번호, 난이도, 단원, 문제, 보기1(정답), 보기2∼4, 해설, 쪽)도 그대로 읽는다.
// 주소: 공유 주소(…/spreadsheets/d/ID/edit), 웹에 게시 주소(…/d/e/2PACX-…/pubhtml), CSV 주소 모두 된다.

const DOCS = 'https://docs.google.com/spreadsheets/d/';

export function parseCSV(text) {
  const t = text.replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let f = '';
  let q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') {
        if (t[i + 1] === '"') { f += '"'; i++; } else q = false;
      } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows;
}

// 주소 종류 알아내기 → { kind: 'shared'|'published'|'csv', id?, url, gid }
export function parseSheetUrl(raw) {
  const url = String(raw || '').trim();
  if (!url) return null;
  if (!/^https:\/\//.test(url)) throw new Error('https:// 로 시작하는 주소를 넣어 주세요');
  const g = url.match(/[#?&]gid=(\d+)/);
  const gid = g ? g[1] : '';
  let m = url.match(/docs\.google\.com\/spreadsheets\/d\/e\/(2PACX-[\w-]+)/);
  if (m) return { kind: 'published', id: m[1], url, gid };
  m = url.match(/docs\.google\.com\/spreadsheets\/d\/([\w-]{20,})/);
  if (m) return { kind: 'shared', id: m[1], url, gid };
  return { kind: 'csv', url, gid };
}

function csvUrlOf(src, gid) {
  const g = gid != null && gid !== '' ? String(gid) : src.gid;
  if (src.kind === 'shared') return `${DOCS}${src.id}/export?format=csv${g ? `&gid=${g}` : ''}`;
  if (src.kind === 'published') return `${DOCS}e/${src.id}/pub?${g ? `gid=${g}&single=true&` : ''}output=csv`;
  return src.url;
}

async function fetchText(url, what) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    let res;
    try {
      res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    } catch (e) {
      if (e && e.name === 'AbortError') throw new Error('15초 안에 응답이 없어요. 인터넷 연결을 확인해 주세요');
      throw new Error(`${what}에 연결하지 못했어요. 주소가 맞는지, 시트를 '링크가 있는 모든 사용자'에게 공유(또는 웹에 게시)했는지 확인해 주세요`);
    }
    if (!res.ok) throw new Error(`불러오기 실패(${res.status}). 시트를 '링크가 있는 모든 사용자'에게 공유(또는 웹에 게시)했는지 확인해 주세요`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

// 자바스크립트 문자열 안의 \uXXXX, \xXX, \" 같은 표기를 글자로
function unescapeJs(s) {
  try {
    return JSON.parse(`"${s.replace(/\\x([0-9a-fA-F]{2})/g, '\\u00$1').replace(/\\'/g, "'")}"`);
  } catch {
    return s;
  }
}

// 시트(탭) 목록 → [{ name, gid }]. 알 수 없으면 빈 목록
export async function listSheetTabs(raw) {
  const src = parseSheetUrl(raw);
  if (!src || src.kind === 'csv') return [];
  const page = src.kind === 'shared' ? `${DOCS}${src.id}/htmlview` : `${DOCS}e/${src.id}/pubhtml`;
  const html = await fetchText(page, '시트');
  const tabs = [];
  const re = /items\.push\(\{name:\s*"((?:[^"\\]|\\.)*)"[^}]*?gid:\s*"(\d+)"/g;
  let m;
  while ((m = re.exec(html))) {
    if (!tabs.some((t) => t.gid === m[2])) tabs.push({ name: unescapeJs(m[1]), gid: m[2] });
  }
  return tabs;
}

const HEADER_WORDS = /순번|번호|문제|보기|정답|난이도|단원|해설/;
const CIRCLED = { '①': 1, '②': 2, '③': 3, '④': 4, '❶': 1, '❷': 2, '❸': 3, '❹': 4 };

function answerIndex(raw, choices) {
  let a = String(raw || '').trim();
  if (!a) return -1;
  if (CIRCLED[a[0]] && a.length <= 2) return CIRCLED[a[0]] - 1;
  const n = a.replace(/\s|번|보기/g, '');
  if (/^[1-4]$/.test(n)) return Number(n) - 1;
  a = a.replace(/\s+/g, ' ').toLowerCase();
  return choices.findIndex((c) => c.replace(/\s+/g, ' ').toLowerCase() === a);
}

// 문제 목록으로 바꾼다. 형식이 맞지 않으면 오류를 던진다.
// 문제 하나: { id, level(0=난이도 없음), unit, text, choices(0번이 정답), explain, page }
export function rowsToQuestions(rows) {
  const data = rows.map((r, i) => ({ r: r.map((c) => String(c ?? '')), line: i + 1 }))
    .filter(({ r }) => r.some((c) => c.trim() !== ''));
  if (!data.length) throw new Error('빈 시트예요');
  const head = data[0].r;
  const isHeader = head.some((c) => HEADER_WORDS.test(c)) || (isNaN(Number(head[0])) && answerIndex(head[6], head.slice(2, 6)) < 0);
  // 예전 형식인지: 제목 줄에 난이도가 있거나, 둘째·셋째 칸이 난이도(1∼3)·단원(7-1/7-2)
  const body = isHeader ? data.slice(1) : data;
  const old = isHeader
    ? /난이도/.test(head[1] || '') && /단원/.test(head[2] || '')
    : body.length > 0 && body.every(({ r }) => r.length >= 10 && ['1', '2', '3'].includes(r[1].trim()) && /^7-[12]$/.test(r[2].trim()));
  if (!body.length) throw new Error('제목 줄만 있고 문제가 없어요');
  const out = old ? oldFormat(body) : newFormat(body);
  if (out.length < 4) throw new Error(`문제가 너무 적어요(지금 ${out.length}문항, 4문항 이상 필요)`);
  return out;
}

function newFormat(body) {
  const out = [];
  const seen = new Set();
  let auto = 100000;
  for (const { r, line } of body) {
    if (r.length < 7) throw new Error(`${line}번째 줄의 열이 7개(순번, 문제, 보기1∼4, 정답)보다 적어요`);
    const text = r[1].trim();
    const choices = r.slice(2, 6).map((x) => x.trim());
    if (!text) throw new Error(`${line}번째 줄의 문제 칸이 비어 있어요`);
    if (choices.some((x) => !x)) throw new Error(`${line}번째 줄의 보기 4개를 모두 채워 주세요`);
    const ans = answerIndex(r[6], choices);
    if (ans < 0) throw new Error(`${line}번째 줄의 정답 '${r[6].trim()}'을(를) 알 수 없어요. 1∼4 번호나 보기 글자 그대로 적어 주세요`);
    let id = Number(r[0].trim());
    if (!r[0].trim() || !Number.isFinite(id) || seen.has(id)) {
      while (seen.has(auto)) auto += 1;
      id = auto;
    }
    seen.add(id);
    const ordered = [choices[ans], ...choices.filter((_, k) => k !== ans)];
    out.push({ id, level: 0, unit: '', text, choices: ordered, explain: '', page: '' });
  }
  return out;
}

function oldFormat(body) {
  const out = [];
  const seen = new Set();
  for (const { r, line } of body) {
    if (r.length < 10) throw new Error(`${line}번째 줄의 열이 10개보다 적어요`);
    const id = Number(r[0]);
    const level = Number(r[1]);
    const unit = r[2].trim();
    if (!Number.isFinite(id) || seen.has(id)) throw new Error(`${line}번째 줄의 번호가 잘못됐어요`);
    if (![1, 2, 3].includes(level)) throw new Error(`${line}번째 줄의 난이도는 1∼3이어야 해요`);
    if (!['7-1', '7-2'].includes(unit)) throw new Error(`${line}번째 줄의 단원은 7-1 또는 7-2여야 해요`);
    const choices = [r[4], r[5], r[6], r[7]].map((x) => x.trim());
    if (!r[3].trim() || choices.some((x) => !x)) throw new Error(`${line}번째 줄에 빈 문제나 보기가 있어요`);
    seen.add(id);
    out.push({ id, level, unit, text: r[3].trim(), choices, explain: r[8].trim(), page: r[9].trim() });
  }
  return out;
}

// 시트 하나를 불러와 문제 목록으로. gid를 주면 그 시트(탭)를 읽는다
export async function loadSheet(raw, gid = '') {
  const src = parseSheetUrl(raw);
  if (!src) throw new Error('주소가 비어 있어요');
  let g = gid;
  // 웹에 게시 주소는 시트를 정하지 않으면 읽히지 않을 때가 있어 첫 시트를 찾아 쓴다
  if (src.kind === 'published' && !g && !src.gid) {
    const tabs = await listSheetTabs(raw).catch(() => []);
    if (tabs.length) g = tabs[0].gid;
  }
  const text = await fetchText(csvUrlOf(src, g), '시트');
  if (/<html|<!doctype/i.test(text.slice(0, 500))) {
    throw new Error("문제 대신 웹 페이지가 왔어요. 시트를 '링크가 있는 모든 사용자'에게 공유하거나 '웹에 게시'해 주세요");
  }
  return rowsToQuestions(parseCSV(text));
}

// 주소를 넣고 '불러오기'를 눌렀을 때: 시트 목록과 고른 시트의 문제
// → { tabs, gid, name, questions, error }
//   시트 목록은 읽었는데 고른 시트가 형식에 맞지 않으면 error에 담아(다른 시트를 고를 수 있게) 돌려준다
export async function inspectSheet(raw, gid = '') {
  const src = parseSheetUrl(raw);
  if (!src) throw new Error('주소가 비어 있어요');
  let tabs = [];
  if (src.kind !== 'csv') {
    try { tabs = await listSheetTabs(raw); } catch { tabs = []; }
  }
  let g = gid || src.gid || '';
  if (tabs.length && !tabs.some((t) => t.gid === g)) g = tabs[0].gid;
  let questions = null;
  let error = null;
  try {
    questions = await loadSheet(raw, g);
  } catch (e) {
    if (tabs.length < 2) throw e;
    error = e;
  }
  const tab = tabs.find((t) => t.gid === g);
  return { tabs, gid: g, name: tab ? tab.name : '', questions, error };
}
