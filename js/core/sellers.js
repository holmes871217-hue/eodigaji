// 해외 골프장별 다른 판매처 가격(Golfdigg·Deemples 공개 요금표, Golfscape 공개 시작가, tools/golf/sellers.mjs 가 만듦). 상세 창을 처음 열 때 한 번만 받는다.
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

/** 골프장 id → 'loading' | [{ s, name, url, cur, green, caddie, cart, cartUnit, pp(현지), krw(원), weekend, at }] · 날짜별 티타임이면 { live:true, date, n, now, bands, inc, exc } */
export function sellersOf(id, round) {
  if (!data) { load(); return 'loading'; }
  const we = round ? [0, 6].includes(new Date(`${round}T00:00:00Z`).getUTCDay()) : false;
  const isWe = (d) => [0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay());
  return (data.courses[id] || []).map((x) => {
    // 중국: 날짜별 게시가(골프예약망, 예약 확인 B등급 — 빈자리는 모름). 라운딩 날 값, 없으면 같은 요일 종류(평일/주말)의 가장 가까운 날
    if (x.kind === 'date') {
      const ds = Object.keys(x.days || {}).sort();
      const d = (round && x.days[round] != null ? round : '') || ds.find((k) => k >= (round || '') && isWe(k) === we) || ds.find((k) => isWe(k) === we) || ds[0];
      return { s: x.s, name: data.names?.[x.s] || x.s, url: x.url, cur: x.cur, dated: true, date: d || '', exact: d === round, local: d ? x.days[d] : null, krw: d && x.krwDays ? x.krwDays[d] || null : null, full: x.full, inc: x.inc || '', incDate: x.incDate || '', terms: x.terms || '', grade: x.grade, weekend: d ? isWe(d) : we, at: x.at };
    }
    // 링크만(타이거부킹: 가격은 받지 않음, 예약 확인 D등급)
    if (x.kind === 'link') return { s: x.s, name: data.names?.[x.s] || x.s, url: x.url, linkOnly: true, grade: x.grade };
    if (x.days) {
      // 날짜별 티타임(AGL): 라운딩 날이 주말이면 토요일 기준일, 평일이면 수요일 기준일 값
      const ds = Object.keys(x.days).sort();
      const d = ds.find((k) => isWe(k) === we) || ds[0];
      const v = x.days[d] || {};
      return { s: x.s, name: data.names?.[x.s] || x.s, url: x.url, cur: 'KRW', krw: v.pp || null, date: d, weekend: d ? isWe(d) : we, n: v.n || 0, now: Boolean(v.now), bands: v.bands || [], inc: x.inc, exc: x.exc, at: x.at, live: true };
    }
    // 공개 시작가(Golfscape): 포함 항목을 몰라 합계·비교 없이 금액만
    if (x.from && x.wd == null) return { s: x.s, name: data.names?.[x.s] || x.s, url: x.url, cur: x.cur, from: x.from, krwFrom: x.krwFrom || null, weekend: we, at: x.at, fromOnly: true };
    return {
    s: x.s, name: data.names?.[x.s] || x.s, url: x.url, cur: x.cur,
    green: we ? x.we : x.wd, time: (we ? x.weTime : x.wdTime) || '', inc: x.inc || '', minPax: x.minPax || '',
    caddie: x.caddie, cart: x.cart, cartUnit: x.cartUnit,
    pp: we ? x.ppWe : x.ppWd, krw: we ? x.krwWe : x.krwWd, weekend: we, at: x.at,
    ...(x.kind === 'rack' ? { cn: true, local: we ? x.we : x.wd, full: x.full, grade: x.grade, pname: we ? x.weName : x.wdName, until: x.until || '', pay: x.pay || '', notice: x.notice || '' } : {}),
  };
  });
}
export const sellersAt = () => data?.at || '';
