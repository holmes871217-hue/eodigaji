// 가수별 공연: 이름 맞추기·공연 묶기·개최 시기 분석. 앱과 수집기(tools/concert)가 같이 쓴다.
// 원칙(2026-12-12 운영자 지시서 "가수별 공연 정보 통합"):
//  - 가수 이름은 "낱말 그대로" 맞춘다: '캔'이 '스캔들'·'캔터빌'에 걸리지 않고, '유다빈'이 '유다빈밴드'에 걸리지 않게(그룹·개인 구분).
//  - 공연 제목에 이름이 없어도 출연진(KOPIS prfcast)에 있으면 찾는다.
//  - 반복 개최는 서로 다른 해에 같은 달 공연이 있을 때만 말하고, 근거가 모자라면 "분석 불가"로 둔다.
//  - 같은 투어의 여러 회차(지역·앵콜)는 하나로 묶어 따로 세지 않는다.

/** 영문·한글 표기가 다른 가수(검색 편의용, 모르면 비워 둔다) */
export const ALIASES = {
  아이유: ['IU'], 캔: ['CAN'], 적재: ['Jukjae'], 오존: ['O3ohn', 'OZONE'], 최유리: ['Choi Yu Ree'],
  안예은: ['Ahn Ye Eun'], 권진아: ['Kwon Jin Ah'], 김사월: ['Kim Sawol'], 성시경: ['Sung Si Kyung'],
};
const REV = Object.fromEntries(Object.entries(ALIASES).flatMap(([k, v]) => v.map((a) => [a.toLowerCase(), k])));

/** 검색어를 대표 이름으로(별칭이면 대표 이름, 아니면 그대로) */
export function canonName(q) {
  const s = String(q || '').replace(/\s+/g, ' ').trim();
  return REV[s.toLowerCase()] || s;
}
/** 이름과 별칭 모두 */
export function namesOf(name) {
  const c = canonName(name);
  return [c, ...(ALIASES[c] || [])];
}

const WORD = /[가-힣A-Za-z0-9]/;
const PARTICLE = /^(의|와|과|랑|하고)(?![가-힣])/;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 글 속에 이름이 "낱말 그대로" 있는지 */
export function hasWord(text, name) {
  if (!text || !name) return false;
  const re = new RegExp(esc(name), /[A-Za-z]/.test(name) ? 'gi' : 'g');
  let m;
  while ((m = re.exec(text))) {
    const before = text[m.index - 1], after = text.slice(m.index + m[0].length);
    if (before && WORD.test(before)) continue;
    if (after && WORD.test(after[0]) && !PARTICLE.test(after)) continue;
    return true;
  }
  return false;
}
/** 출연진 문자열 → 이름 목록("최유리, 홍길동 등") */
export const castList = (cast) => String(cast || '').split(/\s*[,，]\s*/).map((s) => s.replace(/\s*등\s*$/, '').trim()).filter((s) => s && s !== '-');

/** 공연 하나가 이 가수의 공연인지. via: 'title' | 'cast' | null */
export function matchShow(name, show) {
  for (const n of namesOf(name)) {
    if (hasWord(show.t, n)) return 'title';
    const nn = n.replace(/\s+/g, '').toLowerCase();
    if (castList(show.cast).some((c) => c.replace(/\s+/g, '').toLowerCase() === nn)) return 'cast';
  }
  return null;
}

/** 같은 투어·같은 공연의 회차를 하나로 묶는 열쇠: 제목에서 [지역]·(앵콜) 같은 꼬리를 뗀다 */
export function runKey(title) {
  return String(title || '').replace(/\[[^\]]*\]/g, '').replace(/\([^)]*\)/g, '').replace(/(앵콜|앙코르|encore)/gi, '').replace(/[\s:,.\-–—'"]+/g, '').toLowerCase();
}
/** 공연 목록(같은 가수) → 묶음 목록 [{key, title, from, to, shows}] (같은 열쇠이고 앞 묶음 끝에서 150일 안이면 같은 묶음) */
export function groupRuns(shows) {
  const sorted = [...shows].sort((a, b) => (a.from < b.from ? -1 : 1));
  const runs = [];
  for (const s of sorted) {
    const k = runKey(s.t);
    const r = runs.find((x) => x.key === k && daysBetween(x.to, s.from) <= 150);
    if (r) { r.shows.push(s); if (s.to > r.to) r.to = s.to; } else runs.push({ key: k, title: s.t, from: s.from, to: s.to, shows: [s] });
  }
  return runs;
}
function daysBetween(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 864e5); }

/**
 * 개최 시기 분석. shows: 이 가수의 지난 공연(대중음악). 오늘 기준 최근 years 해만 본다. name 을 주면 단독 공연 간격도 잰다.
 * @returns {{ok:boolean, years:number[], byYear:Object, months:Array<{m:number, years:number[]}>, endOfYear:number[], gapDays:number|null, note:string}}
 */
export function patternOf(shows, today, years = 3, name = '') {
  const y0 = Number(today.slice(0, 4)) - years + 1;
  const recent = shows.filter((s) => Number(s.from.slice(0, 4)) >= y0 - 1 && s.from <= today);
  const runs = groupRuns(recent);
  if (name) markSolo(runs, name);
  const byYear = {};
  for (const r of runs) { const y = Number(r.from.slice(0, 4)); (byYear[y] ||= []).push(r); }
  const monthYears = {};
  for (const r of runs) {
    const y = Number(r.from.slice(0, 4)), m = Number(r.from.slice(5, 7));
    if (y < y0) continue;
    (monthYears[m] ||= new Set()).add(y);
  }
  const months = Object.entries(monthYears).map(([m, ys]) => ({ m: Number(m), years: [...ys].sort() })).filter((x) => x.years.length >= 2).sort((a, b) => b.years.length - a.years.length || a.m - b.m);
  // 연말·연초(12월 중순~1월 초)에 공연한 해
  const endOfYear = [...new Set(runs.filter((r) => /-12-(1[5-9]|2\d|3[01])$/.test(r.from) || /-01-0[1-5]$/.test(r.from)).map((r) => Number(r.from.slice(0, 4)) + (r.from.slice(5, 7) === '01' ? -1 : 0)))].filter((y) => y >= y0 - 1).sort();
  // 단독 공연(제목이 가수 이름으로 시작하는 묶음) 사이 간격의 중간값
  const solo = runs.filter((r) => r.solo).map((r) => r.from);
  let gapDays = null;
  if (solo.length >= 3) { const g = solo.slice(1).map((d, i) => daysBetween(solo[i], d)).sort((a, b) => a - b); gapDays = g[Math.floor(g.length / 2)]; }
  const yearsSeen = Object.keys(byYear).map(Number).filter((y) => y >= y0);
  const ok = months.length > 0 || endOfYear.length >= 2;
  return { ok, years: yearsSeen.sort(), byYear, months, endOfYear, gapDays, note: ok ? '' : runs.length ? '해마다 겹치는 시기가 아직 없어요(근거 부족)' : '지난 공연 기록이 없어요' };
}

/** 묶음마다 "단독" 표시: 제목이 가수 이름으로 시작하거나 '단독'이 들어간 경우 */
export function markSolo(runs, name) {
  const ns = namesOf(name);
  for (const r of runs) r.solo = ns.some((n) => r.title.replace(/^\s*\d{4}\s*/, '').toLowerCase().startsWith(n.toLowerCase())) || /단독/.test(r.title);
  return runs;
}
