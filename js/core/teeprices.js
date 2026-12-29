// 골프장별 최저가 예약처와 티업 시간대 가격(tools/golf/teeprices.mjs 가 매일 모음). 처음 필요할 때 한 번만 받는다.
// 몽키트래블·골프티온·골프장 공식 예약 중 포함 조건(캐디·카트)이 같은 것끼리 비교해 가장 싼 한 곳만 들어 있다.
// 그날 가격이 없는 일본 골프장은 라쿠텐 GORA(tools/golf/gora.mjs) 값으로 채운다.
import { loadGolf } from './golf.js';
let data = null;
let loading = null;
let notify = () => {};
export const onTeePricesChange = (fn) => { notify = fn; };

const getJson = (u) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
function load() {
  if (!loading) {
    loading = Promise.all([getJson('data/golf-teeprices.json'), getJson('data/golf-gora.json'), loadGolf().catch(() => null)])
      .then(([j, gora, g]) => {
        data = j && j.courses ? j : { courses: {}, dates: [], names: {} };
        mergeGora(data, gora, g?.fx?.perUnit?.JPY);
        notify();
      });
  }
}

/**
 * 라쿠텐 GORA(일본) 날짜별 최저 플랜 요금을 같은 골프장(몽키트래블 번호로 묶음)의 빈 날짜에 채운다.
 * 몽키트래블 등과 포함 조건(캐디·카트)을 맞춰 비교할 수 없어서, 그 날짜에 다른 가격이 없을 때만 쓴다.
 * GORA 한 날 = [바로 예약 최저가(엔), 바로 예약 플랜 수, 요청 예약 플랜 수, [[플랜명, 가격, 시간대, 상태, 예약 주소, 점심, 카트, 캐디]…]]
 */
function mergeGora(d, gora, jpy) {
  if (!gora?.courses || !(jpy > 0)) return;
  (d.names ||= {}).gora = '라쿠텐 GORA';
  for (const c of Object.values(gora.courses)) {
    if (!c.mt) continue;
    for (const [day, s] of Object.entries(c.days || {})) {
      if (!(s?.[0] > 0) || d.courses?.[c.mt]?.[day]?.pp > 0) continue;
      const top = (s[3] || [])[0] || [];
      ((d.courses ||= {})[c.mt] ||= {})[day] = { src: 'gora', url: top[4] || c.url || '', pp: Math.round(s[0] * jpy), cur: 'JPY', inc: '', plan: top[0] || '', bands: [] };
    }
  }
}
export const teePricesReady = () => { if (!data) load(); return Boolean(data); };

const dow = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const isWeekend = (iso) => [0, 6].includes(dow(iso));

/**
 * 골프장 id 의 최저가 자료. 라운딩 날이 주말이면 토요일 기준일, 평일이면 수요일 기준일 값을 쓴다.
 * 그 기준일 값이 없으면 다른 기준일 값을 쓴다(date 로 어느 날 값인지 알려 줌). 없으면 null.
 * → { date, weekend, src, name, url, pp, cur, inc, plan, bands: [{band, from, to, pp, n, local}] }
 */
export function teePriceOf(id, round) {
  if (!data) { load(); return null; }
  const byDate = data.courses?.[id];
  if (!byDate) return null;
  const dates = Object.keys(byDate).sort();
  if (!dates.length) return null;
  // 라운딩 날과 가장 가까운 기준일(같은 평일/주말 종류 먼저). 기준일은 5개월까지 달마다 있다(2026-12-29)
  const want = round ? isWeekend(round) : false;
  const gap = (d) => (round ? Math.abs(Date.parse(`${d}T00:00:00Z`) - Date.parse(`${round}T00:00:00Z`)) : Date.parse(`${d}T00:00:00Z`));
  const near = (arr) => arr.reduce((a, b) => (gap(b) < gap(a) ? b : a), arr[0]);
  const same = dates.filter((d) => isWeekend(d) === want && byDate[d]?.pp > 0);
  const date = same.length ? near(same) : near(dates);
  const e = byDate[date];
  if (!(e?.pp > 0)) return null;
  // 라운딩 날과 기준일이 3주 넘게 떨어지면 = 그 근처 기준일에 가격이 없다(예: 몽키트래블이 시간만 열고 가격은 0원) → 화면에 "참고"로 알린다
  const gapDays = round ? Math.round(Math.abs(Date.parse(`${date}T00:00:00Z`) - Date.parse(`${round}T00:00:00Z`)) / 864e5) : 0;
  return {
    date,
    round: round || '',
    far: gapDays > 21,
    weekend: isWeekend(date),
    src: e.src,
    name: data.names?.[e.src] || e.src,
    url: e.url,
    pp: e.pp,
    cur: e.cur,
    inc: e.inc || '',
    plan: e.plan || '',
    bands: (e.bands || []).filter((b) => b[3] > 0).map(([band, from, to, pp, n, local]) => ({ band, from, to, pp, n, local })),
  };
}
export const teePricesAt = () => data?.at || '';
