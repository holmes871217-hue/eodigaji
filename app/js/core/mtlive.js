// 몽키트래블 실시간 티업 시각: 고른 라운딩 날짜로 몽키트래블 상품 화면의 "티타임 검색"과 같은 주소에 묻는다.
// (/api/search/golfTeeoffPrice.php — 로그인 없이 누구나 보는 값, robots.txt 에서 막지 않음, 수집기 tools/golf/teeprices.mjs 와 같은 곳)
// 2026-12-06 운영자 "티업시간을 몽키트래블에서 읽어와"
// 브라우저에서 바로 부르기 위해 본문 형식을 text/plain 으로 보낸다(사전 확인 요청 없이 보내는 방식, 응답에 모든 주소 허용 표시가 있음).
const API = 'https://www.monkeytravel.com/api/search/golfTeeoffPrice.php';
const cache = new Map(); // 열쇠 → { state: 'loading'|'ok'|'none'|'fail', slots, low, at }
let notify = () => {};
export const onMtLiveChange = (fn) => { notify = fn; };
const BAND = { Morning: '오전', Afternoon: '오후', Twilight: '트와일라잇', Night: '야간' };
const incText = (inc) => ['그린피', /Caddy/i.test(inc) && '캐디', /1\/2\s*Cart/i.test(inc) ? '카트(2인 1대)' : /Cart/i.test(inc) && '카트', /Meal|Lunch/i.test(inc) && '식사'].filter(Boolean).join('·');

/**
 * 응답 → 시각별 1인 가격 [{t, pp, band, plan, inc, now, onsite}]
 * 시간 상태(status)는 몽키트래블 화면처럼 모두 보여 준다(4·5 = 즉시 확정, 1·3 = 예약 요청 뒤 확정). 몽키트래블 iveBookGolf.js 의 timeStatus 기준.
 * 가격: 대행료만 받는 상품(그린피 등 현장 결제)·가격 0원 상품은 시간만 보여 주고 가격은 넣지 않는다(pp = 0, onsite 표시).
 */
export function mtSlots(j) {
  const by = new Map();
  for (const d of j?.data || []) {
    const e = d.etc || {};
    const n = Number(d.reservationData?.adultCount || 0);
    const total = Number(e.breakdownDisplay?.totalPrice ?? e.price);
    const agency = /예약\s*대행/.test(e.promotionInfoString || '') && /직접\s*지불|현장/.test(e.promotionInfoString || '');
    let pp = n > 0 && total > 0 && e.currency === 'KRW' ? Math.round(total / n) : 0;
    if (agency || pp < 10000) pp = 0; // 그린피로 볼 수 없는 값(대행료·보증금 등)
    const inc = pp ? incText(String(e.includeExclude?.include || '')) : '';
    for (const t of d.timeData || []) {
      if (!/^\d{2}:\d{2}$/.test(t.time || '')) continue;
      const now = t.status === 4 || t.status === 5;
      const o = by.get(t.time);
      const x = { t: t.time, pp, band: BAND[t.golfTimeOfDay] || '', plan: e.promotionName || '', inc, now, onsite: agency };
      if (!o || (pp && (!o.pp || pp < o.pp))) by.set(t.time, x);
      else if (now) o.now = true;
    }
  }
  return [...by.values()].sort((a, b) => a.t.localeCompare(b.t));
}

const ask = (pid, date, n) => fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify({ checkInDate: date, authToken: null, memberSaleCurrency: 'KRW', memberCodePayCurrency: 'KRW', priceSite: 'monkey', adultCount: String(n), translateLang: 'ko', nationality: 'KR', hole: '18H', product_id: pid }), signal: AbortSignal.timeout?.(20000) })
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));

/** 골프장(c.id 가 mt-상품번호)·날짜·인원 → 실시간 티업 시각. 처음 부르면 'loading' 을 돌려주고, 받으면 화면을 다시 그린다 */
export function mtTimesOf(c, date, pax) {
  const pid = /^mt-(\d+)$/.exec(c?.id || '')?.[1];
  if (!pid || !date) return null;
  const n = Math.max(1, Math.min(8, Number(pax) || 2));
  const key = `${pid}|${date}|${n}`;
  const hit = cache.get(key);
  if (hit && !(hit.state === 'fail' && Date.now() - hit.at > 60e3)) return hit; // 실패는 1분 뒤 다시
  const rec = { state: 'loading', slots: [], low: 0, minPax: 0, at: Date.now() };
  cache.set(key, rec);
  // 최소 인원이 일행보다 많은 상품은 비어서 온다 → 최소 인원으로 다시 물어 시간·1인 가격을 받는다(minPax 로 알려 줌)
  ask(pid, date, n)
    .then((j) => (!(j?.data || []).length && Number(j?.checkMinPax) > n ? ask(pid, date, Number(j.checkMinPax)).then((k) => ({ j: k, minPax: Number(j.checkMinPax) })) : { j, minPax: 0 }))
    .then(({ j, minPax }) => {
      const slots = mtSlots(j);
      const priced = slots.filter((x) => x.pp > 0);
      Object.assign(rec, { state: slots.length ? 'ok' : 'none', slots, low: priced.length ? Math.min(...priced.map((x) => x.pp)) : 0, minPax, at: Date.now() });
    })
    .catch(() => Object.assign(rec, { state: 'fail', at: Date.now() }))
    .finally(() => notify());
  return rec;
}
