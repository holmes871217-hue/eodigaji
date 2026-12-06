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

/** 응답 → 시각별 가장 싼 1인 가격 [{t, pp, band, plan, inc}] (수집기와 같은 규칙: 대행료만 받는 상품·1만 원 미만은 뺀다) */
export function mtSlots(j) {
  const by = new Map();
  for (const d of j?.data || []) {
    const e = d.etc || {};
    const n = Number(d.reservationData?.adultCount || 0);
    const total = Number(e.breakdownDisplay?.totalPrice ?? e.price);
    if (!(n > 0) || !(total > 0) || e.currency !== 'KRW') continue;
    if (/예약\s*대행/.test(e.promotionInfoString || '') && /직접\s*지불|현장/.test(e.promotionInfoString || '')) continue;
    const pp = Math.round(total / n);
    if (pp < 10000) continue;
    const inc = incText(String(e.includeExclude?.include || ''));
    for (const t of d.timeData || []) {
      if (t.status !== 1 || !/^\d{2}:\d{2}$/.test(t.time || '')) continue;
      const o = by.get(t.time);
      if (!o || pp < o.pp) by.set(t.time, { t: t.time, pp, band: BAND[t.golfTimeOfDay] || '', plan: e.promotionName || '', inc });
    }
  }
  return [...by.values()].sort((a, b) => a.t.localeCompare(b.t));
}

/** 골프장(c.id 가 mt-상품번호)·날짜·인원 → 실시간 티업 시각. 처음 부르면 'loading' 을 돌려주고, 받으면 화면을 다시 그린다 */
export function mtTimesOf(c, date, pax) {
  const pid = /^mt-(\d+)$/.exec(c?.id || '')?.[1];
  if (!pid || !date) return null;
  const n = Math.max(1, Math.min(8, Number(pax) || 2));
  const key = `${pid}|${date}|${n}`;
  const hit = cache.get(key);
  if (hit && !(hit.state === 'fail' && Date.now() - hit.at > 60e3)) return hit; // 실패는 1분 뒤 다시
  const rec = { state: 'loading', slots: [], low: 0, at: Date.now() };
  cache.set(key, rec);
  const body = { checkInDate: date, authToken: null, memberSaleCurrency: 'KRW', memberCodePayCurrency: 'KRW', priceSite: 'monkey', adultCount: String(n), translateLang: 'ko', nationality: 'KR', hole: '18H', product_id: pid };
  fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify(body), signal: AbortSignal.timeout?.(20000) })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((j) => {
      const slots = mtSlots(j);
      Object.assign(rec, { state: slots.length ? 'ok' : 'none', slots, low: slots.length ? Math.min(...slots.map((x) => x.pp)) : 0, at: Date.now() });
    })
    .catch(() => Object.assign(rec, { state: 'fail', at: Date.now() }))
    .finally(() => notify());
  return rec;
}
