// 학생용 링크: 선생님이 정한 설정을 Firebase에 저장하고, 학생은 ?c=링크ID 주소로 들어온다
//
// links/{링크ID}            : name, settings{csvUrl, sheetGid, sheetName, rounds, negotiation, light, solo, online,
//                             study{mode, seconds, once}}, createdAt, updatedAt
//                             누구나 읽을 수 있다(링크ID를 아는 사람만 찾을 수 있음). 목록은 볼 수 없다.
// teachers/{관리코드}/links/{링크ID} : true   ← 이 관리 코드로 만든 링크 목록
// tsess/{uid}              : 관리코드          ← 지금 탭이 어느 선생님인지(보안 규칙이 확인)
//
// 관리 코드는 선생님 컴퓨터(localStorage)에만 저장된다. 다른 컴퓨터에서 관리하려면 관리 코드를 입력한다.

import { firebaseConfig } from '../firebase-config.js';
import { getFirebase } from './room.js';
import { ECONOMY } from '../data/board.js';
import { normalizeStudy, describeStudy } from '../data/study.js';

export const LINK_PARAM = 'c';
const KEY_STORE = 'spaceBluemarble.teacherKey';
const CACHE_PREFIX = 'spaceBluemarble.link.';
const KEY_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 헷갈리는 0·O·1·I·L 뺌
const ID_CHARS = 'abcdefghijkmnpqrstuvwxyz23456789';

function randomString(chars, n) {
  const buf = new Uint32Array(n);
  crypto.getRandomValues(buf);
  let s = '';
  for (let i = 0; i < n; i++) s += chars[buf[i] % chars.length];
  return s;
}

// ───────────── 링크 설정 다듬기 ─────────────

export function normalizeLinkSettings(s) {
  s = s || {};
  const csvUrl = typeof s.csvUrl === 'string' ? s.csvUrl.trim().slice(0, 500) : '';
  return {
    csvUrl,
    sheetGid: csvUrl && /^\d{1,12}$/.test(String(s.sheetGid || '')) ? String(s.sheetGid) : '',
    sheetName: csvUrl && typeof s.sheetName === 'string' ? s.sheetName.slice(0, 100) : '',
    study: normalizeStudy(s.study),
    rounds: ECONOMY.roundOptions.includes(s.rounds) ? s.rounds : ECONOMY.defaultRounds,
    negotiation: s.negotiation !== false,
    light: !!s.light,
    solo: s.solo !== false,
    online: s.online !== false,
  };
}

function toDb(settings) {
  const s = normalizeLinkSettings(settings);
  const out = { rounds: s.rounds, negotiation: s.negotiation, light: s.light, solo: s.solo, online: s.online, study: s.study };
  if (s.csvUrl) out.csvUrl = s.csvUrl;
  if (s.sheetGid) out.sheetGid = s.sheetGid;
  if (s.sheetName) out.sheetName = s.sheetName;
  return out;
}

export function describeLink(s) {
  const n = normalizeLinkSettings(s);
  const modes = [n.solo && '혼자 하기', n.online && '온라인 방'].filter(Boolean).join('·') || '없음';
  return [
    `${n.rounds}라운드`,
    n.csvUrl ? `구글 시트 문제${n.sheetName ? `(${n.sheetName})` : ''}` : '기본 문제',
    describeStudy(n.study),
    `협상 퀴즈 ${n.negotiation ? '켬' : '끔'}`,
    modes,
    n.light ? '가벼운 모드' : null,
  ].filter(Boolean).join(' · ');
}

// ───────────── 학생 쪽 ─────────────

// 주소에 ?c= 가 있으면 학생용 링크로 들어온 것(값이 틀려도 학생 화면으로 연다)
export function linkParam() {
  const id = new URLSearchParams(location.search).get(LINK_PARAM);
  return id === null ? null : id.trim();
}

export function isValidLinkId(id) {
  return typeof id === 'string' && /^[a-z0-9]{8,24}$/.test(id);
}

export function studentUrl(id) {
  return `${location.origin}${location.pathname}?${LINK_PARAM}=${id}`;
}

// 로그인 없이 바로 읽는다(빠르고, Firebase 프로그램을 받지 않아도 됨)
// 반환: 설정 객체 / null(없거나 삭제됨). 인터넷 문제면 오류를 던진다
export async function fetchLink(id) {
  const base = (firebaseConfig.databaseURL || '').replace(/\/$/, '');
  if (!base) throw new Error('Firebase 설정이 없어요');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  let res;
  try {
    res = await fetch(`${base}/links/${id}.json`, { cache: 'no-store', signal: ctrl.signal });
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? '선생님 설정을 불러오는 데 시간이 너무 오래 걸려요' : '선생님 설정을 불러오지 못했어요. 인터넷 연결을 확인해 주세요');
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 401 || res.status === 403) throw new Error('Firebase 보안 규칙이 예전 것이에요. 선생님께 알려 주세요');
  if (!res.ok) throw new Error(`선생님 설정을 불러오지 못했어요 (오류 ${res.status})`);
  const data = await res.json();
  if (!data || !data.settings) return null;
  const link = { id, name: String(data.name || ''), settings: normalizeLinkSettings(data.settings) };
  try { localStorage.setItem(CACHE_PREFIX + id, JSON.stringify(link)); } catch (e) { /* 저장 못 해도 괜찮음 */ }
  return link;
}

export function cachedLink(id) {
  try {
    const v = JSON.parse(localStorage.getItem(CACHE_PREFIX + id) || 'null');
    return v && v.settings ? { ...v, settings: normalizeLinkSettings(v.settings) } : null;
  } catch (e) {
    return null;
  }
}

export function forgetLink(id) {
  try { localStorage.removeItem(CACHE_PREFIX + id); } catch (e) { /* 괜찮음 */ }
}

// ───────────── 선생님 쪽 ─────────────

function friendlyError(e) {
  const msg = String((e && (e.code || e.message)) || e);
  if (/permission/i.test(msg)) return new Error('Firebase 보안 규칙이 예전 것이에요. README 5단계의 새 규칙(database.rules.json)을 붙여 넣고 게시해 주세요.');
  if (e && e.message && /[가-힣]/.test(e.message)) return e;
  return new Error('Firebase에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.');
}

export function formatKey(k) {
  return (k || '').replace(/(.{4})(?=.)/g, '$1-');
}

export function cleanKey(v) {
  return (v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export const teacher = {
  key() {
    try { return localStorage.getItem(KEY_STORE) || null; } catch (e) { return null; }
  },

  // 이 탭이 이 관리 코드의 선생님임을 알린다(보안 규칙이 tsess로 확인)
  async claim(FB, key) {
    const ref = FB.ref(FB.db, `tsess/${FB.uid}`);
    await FB.set(ref, key);
    FB.onDisconnect(ref).remove().catch(() => {});
  },

  async ready(create = false) {
    let FB;
    try { FB = await getFirebase(); } catch (e) { throw friendlyError(e); }
    let key = this.key();
    try {
      if (!key) {
        if (!create) return { FB, key: null };
        key = randomString(KEY_CHARS, 24);
        await FB.set(FB.ref(FB.db, `teachers/${key}`), { createdAt: FB.serverTimestamp() });
        localStorage.setItem(KEY_STORE, key);
      }
      try {
        await this.claim(FB, key);
      } catch (e) {
        // 관리 코드 기록이 사라졌으면(데이터베이스를 비운 경우 등) 다시 만든다
        const snap = await FB.get(FB.ref(FB.db, `teachers/${key}/createdAt`));
        if (snap.exists()) throw e;
        await FB.set(FB.ref(FB.db, `teachers/${key}`), { createdAt: FB.serverTimestamp() });
        await this.claim(FB, key);
      }
    } catch (e) {
      throw friendlyError(e);
    }
    return { FB, key };
  },

  async list() {
    if (!this.key()) return [];
    const { FB, key } = await this.ready(false);
    try {
      const idsSnap = await FB.get(FB.ref(FB.db, `teachers/${key}/links`));
      const ids = Object.keys(idsSnap.val() || {});
      const snaps = await Promise.all(ids.map((id) => FB.get(FB.ref(FB.db, `links/${id}`))));
      const out = [];
      snaps.forEach((snap, i) => {
        const v = snap.val();
        if (!v) return;
        out.push({ id: ids[i], name: String(v.name || ''), settings: normalizeLinkSettings(v.settings), createdAt: v.createdAt || 0, updatedAt: v.updatedAt || 0 });
      });
      out.sort((a, b) => a.createdAt - b.createdAt);
      return out;
    } catch (e) {
      throw friendlyError(e);
    }
  },

  async create(name, settings) {
    const { FB, key } = await this.ready(true);
    const id = randomString(ID_CHARS, 12);
    try {
      await FB.update(FB.ref(FB.db), {
        [`teachers/${key}/links/${id}`]: true,
        [`links/${id}`]: { name, settings: toDb(settings), createdAt: FB.serverTimestamp(), updatedAt: FB.serverTimestamp() },
      });
    } catch (e) {
      throw friendlyError(e);
    }
    return id;
  },

  async save(id, name, settings) {
    const { FB } = await this.ready(false);
    try {
      await FB.update(FB.ref(FB.db, `links/${id}`), { name, settings: toDb(settings), updatedAt: FB.serverTimestamp() });
    } catch (e) {
      throw friendlyError(e);
    }
  },

  async remove(id) {
    const { FB, key } = await this.ready(false);
    try {
      await FB.update(FB.ref(FB.db), { [`teachers/${key}/links/${id}`]: null, [`links/${id}`]: null });
    } catch (e) {
      throw friendlyError(e);
    }
  },

  // 다른 컴퓨터에서 만든 관리 코드를 이 컴퓨터에서 쓰기
  async useKey(input) {
    const key = cleanKey(input);
    if (key.length !== 24) throw new Error('관리 코드는 24자리예요 (하이픈은 빼도 돼요)');
    let FB;
    try { FB = await getFirebase(); } catch (e) { throw friendlyError(e); }
    let snap;
    try { snap = await FB.get(FB.ref(FB.db, `teachers/${key}/createdAt`)); } catch (e) { throw friendlyError(e); }
    if (!snap.exists()) throw new Error('이 관리 코드를 찾을 수 없어요. 다시 확인해 주세요');
    localStorage.setItem(KEY_STORE, key);
    return key;
  },
};
