// 핫플 점수(0~100) 계산 — 2026-12-12 운영자 "핫플 추천 시스템 고도화 개발 지시서" 3항의 가중치.
// 신호(signals)는 tools/hot/collect-hot.mjs 가 모은 실제 값만 쓴다. 없는 신호는 지어내지 않고 "없음"으로 둔다.
//
//   신호              가중치  뜻(값의 단위)
//   s7   최근 7일 검색 인기    30%  최근 7일 검색 지수 합 ÷ 기준 검색어(남이섬) 1년 주평균 — 네이버 데이터랩 상대값(검색 건수 아님)
//   g7   최근 7일 검색 증가율  30%  (최근 7일 + k) ÷ (직전 7일 + k), 작년 같은 주의 증감으로 계절 보정. k 는 작은 검색량 과대평가 방지 바닥값
//   t30  최근 30일 검색 추세   10%  최근 30일 하루 평균 ÷ 그 앞 1년 하루 평균
//   buzz 블로그·뉴스 화제성    10%  최근 7일 네이버 블로그 글 + 뉴스 기사 수(검색 결과의 작성일 기준)
//   pop  실시간 인구 증가     10%  서울시 실시간 인구(가운데 값) ÷ 평소 같은 요일·시간대 가운데 값 — 서울시 도시데이터가 있는 곳만
//   ev   팝업·축제·행사       5%  지금~14일 안에 1.5km 안에서 열리는 행사·팝업 수
//   y1   1년 누적 검색 인기    5%  최근 1년 검색 지수 합 ÷ 기준 검색어 1년 합
//
// 계산: 신호마다 "비교 대상 전체 안의 백분위(0~100)"로 바꾼 뒤 가중 평균.
//   - 없는 신호는 빼고 남은 가중치로 나눈다(지어내지 않음). 대신 확보율(cov) = 있는 신호 가중치 ÷ 적용되는 신호 가중치.
//   - 실시간 인구는 서울시 120곳에만 있으므로, 그 밖의 장소에는 "해당 없음"(확보율 계산에서 제외)이다.
//   - 최종 점수 = 가중 평균 × (0.6 + 0.4 × 확보율): 근거가 적은 곳이 근거 많은 곳을 이기지 못하게.
//   - 증가율은 검색 규모가 작을수록 50(보통) 쪽으로 당긴다: 최근 7일 인기 백분위가 40 미만이면 그만큼 줄인다.
//   - 실시간 인구 증가는 검색 인기·화제성 중 큰 쪽이 40백분위 미만이면 50(보통)보다 높게 치지 않는다
//     (출퇴근 인파만 많은 업무 지역이 핫플로 뽑히지 않게 하는 교차 검증).
//   - 신뢰도(q): h 확보율 0.85 이상이고 최근 7일 검색이 바닥값 이상 · m 확보율 0.6 이상 · l 그 밖.

import { HOT_WEIGHTS as WEIGHTS, HOT_LABELS as LABELS, combineHot } from '../../app/js/core/hot.js';
export { WEIGHTS, LABELS };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const num = (v) => typeof v === 'number' && Number.isFinite(v);

/** 값 배열 → 백분위 함수(같은 값은 같은 점수, 0~100) */
export function percentileOf(values) {
  const sorted = values.filter(num).sort((a, b) => a - b);
  const n = sorted.length;
  return (v) => {
    if (!num(v) || !n) return null;
    if (n === 1) return 50;
    let lo = 0, hi = n;
    while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < v) lo = m + 1; else hi = m; }
    const first = lo;
    lo = first; hi = n;
    while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] <= v) lo = m + 1; else hi = m; }
    const last = lo - 1;
    const rank = first <= last ? (first + last) / 2 : first - 0.5;
    return clamp((100 * rank) / (n - 1), 0, 100);
  };
}

/**
 * rows: [{ id, sig: { s7, g7, t30, buzz, pop, ev, y1 }, popApplies, s7Floor }] — sig 값이 없으면 "없음".
 * ref: 백분위 기준 모집단(기본 rows). 반환 { id: { h, cov, q, p } } (p 는 combineHot 보정 전 백분위, 반올림)
 */
export function percentilesAll(rows, ref = rows) {
  const pct = {};
  for (const k of Object.keys(WEIGHTS)) pct[k] = percentileOf(ref.map((r) => r.sig?.[k]));
  const out = {};
  for (const r of rows) {
    const p = {};
    for (const k of Object.keys(WEIGHTS)) { const v = r.sig?.[k]; if (num(v)) p[k] = Math.round(pct[k](v)); }
    out[r.id] = p;
  }
  return out;
}
export function scoreAll(rows, ref = rows) {
  const P = percentilesAll(rows, ref);
  const out = {};
  for (const r of rows) out[r.id] = combineHot(P[r.id], { popApplies: r.popApplies, s7Floor: r.s7Floor });
  return out;
}

/** 데이터랩 하루 단위 값(기준 검색어로 나눈 값) 배열 → 신호. series 는 오래된 순, 마지막 값이 어제. */
export function searchSignals(series, { k = 0.05, yearly = null } = {}) {
  if (!Array.isArray(series) || series.length < 60) return {};
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const n = series.length;
  const r7 = sum(series.slice(n - 7));
  const p7 = sum(series.slice(n - 14, n - 7));
  let g = (r7 + k) / (p7 + k);
  // 계절 보정: 작년 같은 요일 맞춘 두 주(364일 전)의 증감으로 나눈다(작년 자료가 있을 때만, 영향은 절반만)
  let season = null;
  if (n >= 364 + 14) {
    const lr = sum(series.slice(n - 364 - 7, n - 364));
    const lp = sum(series.slice(n - 364 - 14, n - 364 - 7));
    season = (lr + k) / (lp + k);
    g = g / Math.sqrt(clamp(season, 0.5, 2));
  }
  const last30 = series.slice(n - 30), before = series.slice(Math.max(0, n - 395), n - 30);
  const t30 = sum(before) > 0 ? (sum(last30) / 30) / (sum(before) / before.length) : null;
  const yr = sum(series.slice(Math.max(0, n - 365)));
  return {
    s7: r7, g7: g, t30, y1: yearly ?? yr,
    raw: { r7: round(r7), p7: round(p7), season: season == null ? null : round(season) },
    s7Floor: r7 >= k * 2,
  };
}
const round = (v) => Math.round(v * 1000) / 1000;

/** 화면에 보여 줄 "최근 인기 상승 이유"(실제 값만). 최대 3개, 중요한 순. */
export function reasonsOf(sig, raw, p, pop) {
  const out = [];
  if (num(sig.g7) && num(p.g7) && p.g7 >= 60) {
    const pc = Math.round((sig.g7 - 1) * 100);
    if (pc >= 10) out.push(['g', `최근 7일 검색 +${pc >= 300 ? '300% 이상' : pc + '%'}`]);
  }
  if (num(p.s7) && p.s7 >= 85) out.push(['s', `최근 7일 검색 상위 ${Math.max(1, Math.round(100 - p.s7))}%`]);
  if (num(sig.buzz) && num(p.buzz) && p.buzz >= 70) out.push(['b', `최근 7일 블로그·뉴스 ${sig.buzz >= 300 ? '300건 이상' : sig.buzz + '건'}`]);
  if (pop && num(pop.inc) && pop.inc >= 1.15 && num(p.pop) && p.pop > 50) out.push(['p', `평소보다 사람 ${Math.round((pop.inc - 1) * 100)}% 많음`]);
  if (num(sig.ev) && sig.ev > 0 && num(p.ev) && p.ev >= 70) out.push(['e', `근처 행사·팝업 ${sig.ev}곳`]);
  if (num(sig.t30) && sig.t30 >= 1.3 && out.length < 2) out.push(['t', `최근 30일 검색 ${Math.round((sig.t30 - 1) * 100)}% 늘어남`]);
  return out.slice(0, 3).map(([, t]) => t);
}

/** 자체 점검 */
export function selfTest() {
  const fails = [];
  const ok = (c, m) => { if (!c) fails.push(m); };
  const W = Object.values(WEIGHTS).reduce((a, b) => a + b, 0);
  ok(Math.abs(W - 1) < 1e-9, '가중치 합이 100%여야 해요');
  ok(Math.abs(WEIGHTS.s7 + WEIGHTS.g7 - 0.6) < 1e-9, '최근 검색 인기+증가율은 60%여야 해요');
  const rows = [
    { id: 'big', sig: { s7: 10, g7: 1.1, t30: 1.0, buzz: 200, ev: 1, y1: 100 }, popApplies: false, s7Floor: true },
    { id: 'tiny', sig: { s7: 0.01, g7: 5, t30: 3, buzz: 2, ev: 0, y1: 0.2 }, popApplies: false, s7Floor: false },
    { id: 'mid', sig: { s7: 3, g7: 1.6, t30: 1.4, buzz: 120, ev: 2, y1: 30 }, popApplies: false, s7Floor: true },
    { id: 'office', sig: { s7: 0.05, g7: 1.0, t30: 1.0, buzz: 5, pop: 2.0, ev: 0, y1: 1 }, popApplies: true, s7Floor: true },
    { id: 'none', sig: {}, popApplies: false, s7Floor: false },
    { id: 'half', sig: { y1: 100 }, popApplies: false, s7Floor: false },
  ];
  const s = scoreAll(rows);
  ok(s.mid.h > s.tiny.h, '검색 규모가 아주 작은 곳의 증가율이 과대평가되면 안 돼요');
  ok(s.office.p.pop <= 50, '검색·화제성이 낮은 곳의 인구 증가는 보통 이하로 쳐야 해요(출퇴근 지역)');
  ok(s.none.h === null && s.none.cov === 0, '신호가 하나도 없으면 점수를 만들면 안 돼요');
  ok(s.half.cov < 0.1 && s.half.h < s.big.h, '근거가 1년 인기 하나뿐인 곳은 확보율이 낮고 점수도 낮아야 해요');
  const series = Array.from({ length: 400 }, (_, i) => (i >= 393 ? 2 : 1));
  const g = searchSignals(series);
  ok(g.g7 > 1.5 && g.raw.r7 > g.raw.p7, '최근 7일이 늘면 증가율이 1보다 커야 해요');
  const flat = searchSignals(Array.from({ length: 400 }, () => 1));
  ok(Math.abs(flat.g7 - 1) < 1e-9 && Math.abs(flat.t30 - 1) < 1e-9, '변화 없으면 증가율·추세 1');
  const seasonal = Array.from({ length: 400 }, (_, i) => ((i >= 393) || (i >= 29 && i < 36) ? 2 : 1));
  ok(searchSignals(seasonal).g7 < g.g7, '작년 같은 주에도 늘었으면(계절) 증가율을 낮춰야 해요');
  if (fails.length) { console.log('❌ 핫플 점수 자체 점검 실패\n - ' + fails.join('\n - ')); return false; }
  console.log('✅ 핫플 점수 자체 점검 통과');
  return true;
}
