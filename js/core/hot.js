// 핫플 점수 합치기(앱·수집기 공용). 2026-12-12 운영자 "핫플 추천 시스템 고도화 개발 지시서" 3항 가중치.
// 신호별 백분위(0~100)는 수집기(tools/hot/collect-hot.mjs)가 만들어 data/hot.json 에 넣고,
// 서울시 실시간 인구 백분위는 1시간마다 data/hot-pop.json 에 들어온다. 여기서는 그 둘을 가중 평균만 한다.
// 없는 신호는 지어내지 않는다: 빼고 남은 가중치로 나누고, 확보율(cov)을 낮춰 점수에 반영한다.

export const HOT_WEIGHTS = { s7: 0.30, g7: 0.30, t30: 0.10, buzz: 0.10, pop: 0.10, ev: 0.05, y1: 0.05 };
export const HOT_LABELS = {
  s7: '최근 7일 검색 인기', g7: '최근 7일 검색 증가율', t30: '최근 30일 검색 추세', buzz: '블로그·뉴스 화제성',
  pop: '실시간 인구 증가', ev: '팝업·축제·행사', y1: '1년 누적 검색 인기',
};

const num = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * p: 신호별 백분위 { s7, g7, t30, buzz, pop, ev, y1 } (없으면 빠짐)
 * popApplies: 실시간 인구를 비교할 수 있는 곳인지(서울시 도시데이터 장소 + 평소 기록이 쌓인 경우)
 * s7Floor: 최근 7일 검색량이 바닥값 이상인지(신뢰도 판정용)
 * 반환 { h: 0~100 또는 null, cov: 0~1, q: 'h'|'m'|'l', p: 보정 후 백분위 }
 */
export function combineHot(pIn, { popApplies = false, s7Floor = false } = {}) {
  const p = { ...pIn };
  // 작은 검색량의 증가율 과대평가 방지: 최근 7일 인기 백분위 40 미만이면 "오름"을 그만큼 줄인다.
  if (num(p.g7) && p.g7 > 50) p.g7 = 50 + (p.g7 - 50) * (num(p.s7) ? Math.min(1, Math.max(0, p.s7 / 40)) : 0);
  // 출퇴근 인파 걸러내기: 검색 인기·화제성 중 큰 쪽이 40 미만이면 인구 증가를 보통(50) 이상으로 치지 않는다.
  if (num(p.pop)) {
    const intent = Math.max(num(p.s7) ? p.s7 : 0, num(p.buzz) ? p.buzz : 0);
    if (intent < 40) p.pop = Math.min(p.pop, 50);
  }
  let sum = 0, wHave = 0, wApply = 0;
  for (const [k, w] of Object.entries(HOT_WEIGHTS)) {
    if (k === 'pop' && !popApplies) continue; // 서울시 도시데이터가 없는 곳은 "해당 없음"
    wApply += w;
    if (num(p[k])) { sum += w * p[k]; wHave += w; }
  }
  if (!wHave) return { h: null, cov: 0, q: 'l', p };
  const cov = wHave / wApply;
  const h = Math.round((sum / wHave) * (0.6 + 0.4 * cov) * 10) / 10;
  const q = cov >= 0.85 && s7Floor ? 'h' : cov >= 0.6 ? 'm' : 'l';
  return { h, cov: Math.round(cov * 100) / 100, q, p };
}

export const HOT_Q_LABEL = { h: '근거 충분', m: '근거 보통', l: '자료 적음' };
