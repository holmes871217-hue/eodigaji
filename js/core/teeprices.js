// 골프장별 최저가 예약처와 티업 시간대 가격(tools/golf/teeprices.mjs 가 매일 모음). 처음 필요할 때 한 번만 받는다.
// 몽키트래블·골프티온·골프장 공식 예약 중 포함 조건(캐디·카트)이 같은 것끼리 비교해 가장 싼 한 곳만 들어 있다.
let data = null;
let loading = null;
let notify = () => {};
export const onTeePricesChange = (fn) => { notify = fn; };

function load() {
  if (!loading) {
    loading = fetch('data/golf-teeprices.json')
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((j) => { data = j && j.courses ? j : { courses: {}, dates: [], names: {} }; notify(); });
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
  const want = round ? isWeekend(round) : false;
  const date = dates.find((d) => isWeekend(d) === want) || dates[0];
  const e = byDate[date];
  if (!(e?.pp > 0)) return null;
  return {
    date,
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
