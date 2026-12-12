// C 항목: 개인 취향 프로필과 행동 데이터(조회·찜·관심 없음·방문 완료·평가).
// 저장: localStorage 의 새 키 "eodigaji.taste.v1" 하나. 기존 설정 키(eodigaji.v1)는 읽지도 쓰지도 않는다.
// 원칙: 성별·나이로 취향을 단정하지 않는다. 사용자가 직접 고른 취향과 실제 행동만 쓴다.
//   직접 고른 취향(함께 가는 사람마다 따로, 사람의 가중치로 평균) → 취향에 맞는 장소 최대 +90%
//   행동(찜·좋은 평가·방문 → 그 분류에 대한 호감 / 관심 없음·나쁜 평가 → 비호감) → 분류별 ±25%
//   관심 없음으로 숨긴 장소는 추천 목록에서 뺀다(마이 탭에서 되돌릴 수 있다)
//   다녀온 장소는 같은 곳이 또 위에 오지 않게 조금 낮춘다(좋게 평가한 곳은 덜 낮춤)

export const TASTE_KEY = 'eodigaji.taste.v1';

export const TASTES = [
  { v: 'nature', label: '자연', icon: '🌳' },
  { v: 'healing', label: '힐링', icon: '🧘' },
  { v: 'food', label: '미식', icon: '🍜' },
  { v: 'activity', label: '체험', icon: '🎢' },
  { v: 'culture', label: '문화', icon: '🎭' },
  { v: 'shopping', label: '쇼핑', icon: '🛍️' },
  { v: 'photo', label: '사진', icon: '📷' },
  { v: 'night', label: '야경', icon: '🌃' },
];

// 분류(cat)가 어떤 취향에 해당하는지
const CAT_TASTES = {
  nature: ['nature', 'healing', 'photo'], sea: ['nature', 'healing', 'photo'], zoo: ['activity', 'nature'], theme: ['activity'],
  museum: ['culture', 'activity'], gallery: ['culture', 'photo'], culture: ['culture', 'photo'], stage: ['culture'], expo: ['culture'],
  market: ['food', 'shopping'], cafe: ['food', 'photo'], shop: ['shopping'], activity: ['activity'], kids: ['activity'],
  walk: ['nature', 'healing'], resort: ['healing', 'activity'], trend: ['photo', 'shopping', 'food'],
};
// 이름으로 더 맞추는 것
const NAME_TASTES = [
  [/전망대|타워|야경|케이블카|빛|조명|한강|불꽃|루미나|스카이/, 'night'],
  [/온천|스파|휴양림|숲|힐링|템플|산책|호수|수목원/, 'healing'],
  [/포토|정원|꽃|은행나무|벚꽃|단풍|전망|미디어|뮤지엄|갤러리/, 'photo'],
  [/먹자|맛집|떡볶이|시장|막걸리|치킨|카페|베이커리|빵/, 'food'],
  [/몰$|백화점|아울렛|스타필드|쇼핑|소품|스트리트/, 'shopping'],
];

export function tastesOf(place) {
  const set = new Set(CAT_TASTES[place.cat] || []);
  const t = `${place.name || ''} ${place.sub || ''}`;
  for (const [re, k] of NAME_TASTES) if (re.test(t)) set.add(k);
  return [...set];
}

const empty = () => ({ prefs: [], mp: {}, places: {}, v: 1 }); // prefs: 예전 방식(전체 공통), mp: 함께 가는 사람(id)별 취향

let storage = (typeof localStorage !== 'undefined' ? localStorage : null);
export function _setStorage(s) { storage = s; } // 시험용

export function loadTaste() {
  try {
    const raw = storage && storage.getItem(TASTE_KEY);
    const d = raw ? JSON.parse(raw) : null;
    if (d && Array.isArray(d.prefs) && d.places && typeof d.places === 'object') return { ...empty(), ...d };
  } catch (e) { /* 저장소를 못 읽으면 빈 취향으로 시작 */ }
  return empty();
}

export function saveTaste(t) {
  try { storage && storage.setItem(TASTE_KEY, JSON.stringify(t)); } catch (e) { /* 저장 실패해도 앱은 계속 */ }
}

const rec = (t, id) => (t.places[id] ||= {});
const trim = (t) => { // 기록이 끝없이 커지지 않게: 조회만 한 오래된 기록부터 버린다(최대 600곳)
  const ids = Object.keys(t.places);
  if (ids.length <= 600) return;
  const viewOnly = ids.filter((id) => { const r = t.places[id]; return !r.h && !r.d && !r.r; }).sort((x, y) => (t.places[x].t || 0) - (t.places[y].t || 0));
  for (const id of viewOnly.slice(0, ids.length - 600)) delete t.places[id];
};

export function togglePref(t, v, memberId) {
  const list = memberId ? ((t.mp ||= {})[memberId] ||= []) : t.prefs;
  const i = list.indexOf(v);
  if (i >= 0) list.splice(i, 1); else list.push(v);
  if (memberId && !list.length) delete t.mp[memberId];
}
export const prefsOf = (t, memberId) => (memberId ? t.mp?.[memberId] : t.prefs) || [];
/** 예전에 전체 공통으로 골라 둔 취향은 첫 번째 사람(나)의 취향으로 옮긴다. 옮겼으면 true */
export function migratePrefs(t, firstMemberId) {
  if (!t.prefs?.length || !firstMemberId || t.mp?.[firstMemberId]?.length) return false;
  (t.mp ||= {})[firstMemberId] = t.prefs.slice(); t.prefs = []; return true;
}
export function recordView(t, id) { const r = rec(t, id); r.v = (r.v || 0) + 1; r.t = Date.now(); trim(t); }
export function setHidden(t, id, on) { const r = rec(t, id); if (on) r.h = 1; else delete r.h; }
export function setVisited(t, id, on) { const r = rec(t, id); if (on) r.d = new Date().toISOString().slice(0, 10); else { delete r.d; delete r.r; } }
export function setRating(t, id, n) { const r = rec(t, id); r.r = Math.max(1, Math.min(5, Math.round(n))); if (!r.d) r.d = new Date().toISOString().slice(0, 10); }
export const hiddenCount = (t) => Object.values(t.places).filter((r) => r.h).length;
export function clearHidden(t) { for (const r of Object.values(t.places)) delete r.h; }

/**
 * 분류별 호감(-1~1): 찜·좋은 평가(4~5점)·방문은 +, 관심 없음·나쁜 평가(1~2점)는 −.
 * places: 지금 앱의 장소 목록(분류를 알기 위해), favIds: 찜한 장소 id 목록
 */
export function categoryAffinity(t, places, favIds = []) {
  const byId = new Map(places.map((p) => [p.id, p]));
  const sum = {}, cnt = {};
  const add = (id, w) => { const p = byId.get(id); if (!p) return; sum[p.cat] = (sum[p.cat] || 0) + w; cnt[p.cat] = (cnt[p.cat] || 0) + 1; };
  for (const id of favIds) add(id, 1);
  for (const [id, r] of Object.entries(t.places)) {
    if (r.h) add(id, -1);
    if (r.r) add(id, r.r >= 4 ? 1.5 : r.r <= 2 ? -1.5 : 0);
    else if (r.d) add(id, 0.5);
  }
  const out = {};
  for (const [cat, s] of Object.entries(sum)) out[cat] = Math.max(-1, Math.min(1, s / Math.max(2, cnt[cat] + 1))); // 기록이 적을 때 너무 쏠리지 않게 분모에 여유
  return out;
}

/** 추천 점수에 곱할 취향 보정기를 만든다. rankPlaces 의 opts.taste 로 넘긴다. */
export function makeTasteScorer(t, places, favIds = [], members = []) {
  const aff = categoryAffinity(t, places, favIds);
  // 사람마다 취향이 다르다: 사람별 보정값을 구해 가중치(1~5)로 평균낸다. 취향을 고르지 않은 사람은 1배(중립)로 센다.
  const groups = members.length ? members.map((m) => ({ w: Math.max(1, m.weight || 1), set: new Set(t.mp?.[m.id] || []) })) : [{ w: 1, set: new Set(t.prefs) }];
  const anyPref = groups.some((g) => g.set.size) || (members.length > 0 && t.prefs.length > 0);
  if (members.length && t.prefs.length) groups.push({ w: 1, set: new Set(t.prefs) }); // 아직 옮기지 않은 예전 공통 취향
  const wsum = groups.reduce((a, g) => a + g.w, 0);
  const one = (set, mine) => { // 취향 하나 묶음에 대한 배수
    if (!set.size) return 1;
    if (!mine.length) return 0.92;
    const hit = mine.filter((k) => set.has(k)).length;
    return 1 + (hit >= 2 ? 0.9 : hit === 1 ? 0.6 : 0); // 고른 취향 1개에 맞으면 +60%, 2개 이상 +90%
  };
  return {
    hidden: (p) => Boolean(t.places[p.id]?.h),
    factor(p) {
      let f = 1;
      if (anyPref) {
        const mine = tastesOf(p);
        f *= groups.reduce((a, g) => a + g.w * one(g.set, mine), 0) / wsum;
      }
      if (aff[p.cat]) f *= 1 + 0.25 * aff[p.cat];
      const r = t.places[p.id];
      if (r?.d) f *= r.r >= 4 ? 0.9 : r.r && r.r <= 2 ? 0.5 : 0.8; // 다녀온 곳은 조금 낮춤(좋게 평가했으면 덜), 나쁘게 평가했으면 크게
      return f;
    },
    active: anyPref || Object.keys(aff).length > 0 || Object.values(t.places).some((r) => r.h || r.d),
  };
}

// ── 가수(콘서트) 취향 ───────────────────────────────────────
// 2026-12-12 공연 지시서: 같은 키(eodigaji.taste.v1) 안에 가수 기록을 둔다. 폰에만 저장되고 GitHub 자료 파일에는 절대 들어가지 않는다.
//   ar[가수] = { l: 관심 가수(좋아요), r: 평가 1~5, x: 관심 없음, n: 알림 받기, t: 마지막으로 바꾼 시각 }
//   rq = 최근 검색어(편의 기능일 뿐, 추천 순위에는 쓰지 않는다)
//   nt = 이미 알린 소식 id(같은 알림을 두 번 보내지 않게), cs = 새 소식을 마지막으로 확인한 날
const arRec = (t, name) => ((t.ar ||= {})[name] ||= {});
const arTidy = (t, name) => { const r = t.ar?.[name]; if (r && !r.l && !r.r && !r.x && !r.n) delete t.ar[name]; else if (r) r.t = Date.now(); };
/** 관심 가수(좋아요) 켜기/끄기. 끄면 우선순위 보정이 바로 사라진다. 알림 동의는 건드리지 않는다. */
export function setArtistLike(t, name, on) { const r = arRec(t, name); if (on) { r.l = 1; delete r.x; } else delete r.l; arTidy(t, name); }
/** 평가 1~5(0이면 지움) */
export function setArtistRating(t, name, n) { const r = arRec(t, name); if (n >= 1 && n <= 5) { r.r = Math.round(n); if (r.r >= 3) delete r.x; } else delete r.r; arTidy(t, name); }
/** 관심 없음: 추천에서 뺀다. 켜면 좋아요·알림은 꺼진다 */
export function setArtistHidden(t, name, on) { const r = arRec(t, name); if (on) { r.x = 1; delete r.l; delete r.n; } else delete r.x; arTidy(t, name); }
/** 알림 받기(좋아요와 따로) */
export function setArtistAlert(t, name, on) { const r = arRec(t, name); if (on) { r.n = 1; delete r.x; } else delete r.n; arTidy(t, name); }
export const artistOf = (t, name) => t.ar?.[name] || {};
export const likedArtists = (t) => Object.entries(t.ar || {}).filter(([, r]) => r.l).map(([n]) => n);
export const ratedArtists = (t) => Object.entries(t.ar || {}).filter(([, r]) => r.r).map(([n, r]) => [n, r.r]);
export const hiddenArtists = (t) => Object.entries(t.ar || {}).filter(([, r]) => r.x).map(([n]) => n);
export const alertArtists = (t) => Object.entries(t.ar || {}).filter(([, r]) => r.n).map(([n]) => n);
export function addRecentSearch(t, q) { q = String(q || '').trim().slice(0, 30); if (!q) return; t.rq = [q, ...(t.rq || []).filter((x) => x !== q)].slice(0, 10); }
export function removeRecentSearch(t, q) { t.rq = (t.rq || []).filter((x) => x !== q); }
export function clearRecentSearch(t) { t.rq = []; }
/**
 * 가수 취향으로 공연 하나의 보정 점수를 낸다. 검색·조회 횟수는 쓰지 않는다.
 * @param match (name, show) => 'title'|'cast'|null
 * @returns {{hide:boolean, boost:number, who:string[]}} hide: 관심 없음 가수의 공연, boost: 관심(120) + 평가(5점 80, 4점 50, 3점 15)
 *   일반 추천 점수는 최대 55라, 관심 가수는 거리·날짜와 상관없이 항상 평가만 한 가수보다 위에 온다
 */
export function artistBoost(t, show, match) {
  let boost = 0, hide = false; const who = [];
  for (const [name, r] of Object.entries(t.ar || {})) {
    if (!(r.l || r.r || r.x)) continue;
    if (!match(name, show)) continue;
    if (r.x) { hide = true; continue; }
    const b = (r.l ? 120 : 0) + (r.r === 5 ? 80 : r.r === 4 ? 50 : r.r === 3 ? 15 : 0);
    if (b > 0) { boost = Math.max(boost, b); who.push(name); }
  }
  return { hide: hide && !who.length, boost, who };
}
