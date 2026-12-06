// 해외 골프장별 다른 판매처 가격(지금은 Golfdigg 공개 요금표, tools/golf/sellers.mjs 가 만듦). 상세 창을 처음 열 때 한 번만 받는다.
// 2026-12-06 운영자 기획서 "해외골프 최저가 검색 확장" Phase 1: 한 골프장에 여러 판매처 가격을 붙여 비교
let data = null;
let loading = null;
let notify = () => {};
export const onSellersChange = (fn) => { notify = fn; };

function load() {
  if (!loading) {
    loading = fetch('data/golf-sellers.json')
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((j) => { data = j && j.courses ? j : { courses: {}, names: {} }; notify(); });
  }
}

/** 골프장 id → 'loading' | [{ s, name, url, cur, green, caddie, cart, cartUnit, pp(현지), krw(원), weekend, at }] */
export function sellersOf(id, round) {
  if (!data) { load(); return 'loading'; }
  const we = round ? [0, 6].includes(new Date(`${round}T00:00:00Z`).getUTCDay()) : false;
  return (data.courses[id] || []).map((x) => ({
    s: x.s, name: data.names?.[x.s] || x.s, url: x.url, cur: x.cur,
    green: we ? x.we : x.wd, caddie: x.caddie, cart: x.cart, cartUnit: x.cartUnit,
    pp: we ? x.ppWe : x.ppWd, krw: we ? x.krwWe : x.krwWd, weekend: we, at: x.at,
  }));
}
export const sellersAt = () => data?.at || '';
