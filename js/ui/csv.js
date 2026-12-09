// 구글 시트 CSV 불러오기
// 형식: 번호, 난이도(1∼3), 단원(7-1 또는 7-2), 문제, 보기1(정답), 보기2, 보기3, 보기4, 해설, 쪽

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

// 문제 목록으로 바꾼다. 형식이 맞지 않으면 오류를 던진다
export function rowsToQuestions(rows) {
  const data = rows.filter((r) => r.some((c) => c.trim() !== ''));
  if (!data.length) throw new Error('빈 시트예요');
  // 첫 줄이 제목 줄이면 건너뛴다
  if (isNaN(Number(data[0][0])) || isNaN(Number(data[0][1]))) data.shift();
  const out = [];
  const seen = new Set();
  data.forEach((r, i) => {
    if (r.length < 10) throw new Error(`${i + 2}번째 줄의 열이 10개보다 적어요`);
    const id = Number(r[0]);
    const level = Number(r[1]);
    const unit = r[2].trim();
    if (!Number.isFinite(id) || seen.has(id)) throw new Error(`${i + 2}번째 줄의 번호가 잘못됐어요`);
    if (![1, 2, 3].includes(level)) throw new Error(`${i + 2}번째 줄의 난이도는 1∼3이어야 해요`);
    if (!['7-1', '7-2'].includes(unit)) throw new Error(`${i + 2}번째 줄의 단원은 7-1 또는 7-2여야 해요`);
    const choices = [r[4], r[5], r[6], r[7]].map((x) => x.trim());
    if (!r[3].trim() || choices.some((x) => !x)) throw new Error(`${i + 2}번째 줄에 빈 문제나 보기가 있어요`);
    seen.add(id);
    out.push({ id, level, unit, text: r[3].trim(), choices, explain: r[8].trim(), page: r[9].trim() });
  });
  if (out.length < 4) throw new Error('문제가 너무 적어요(4문항 이상)');
  return out;
}

export async function loadSheet(url) {
  if (!/^https:\/\//.test(url)) throw new Error('https:// 로 시작하는 주소를 넣어 주세요');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    let res;
    try {
      res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    } catch (e) {
      if (e && e.name === 'AbortError') throw new Error('10초 안에 응답이 없어요. 인터넷 연결을 확인해 주세요');
      throw new Error('주소에 연결하지 못했어요. 주소가 맞는지, 시트가 웹에 게시됐는지, 학교 인터넷이 막고 있지 않은지 확인해 주세요');
    }
    if (!res.ok) throw new Error(`불러오기 실패(${res.status}). 시트가 웹에 게시됐는지 확인해 주세요`);
    const text = await res.text();
    if (/<html/i.test(text.slice(0, 500))) throw new Error('CSV가 아니라 웹 페이지가 왔어요. "웹에 게시 → CSV" 주소인지 확인해 주세요');
    return rowsToQuestions(parseCSV(text));
  } finally {
    clearTimeout(timer);
  }
}
