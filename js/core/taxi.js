// 해외 골프 현지 이동비: 택시 미터 요금으로 추정. 캐디백이 있어 택시 1대에 2명까지(3명이면 2대).
// 요금표는 2026-12-05 웹 검색으로 확인한 값(출처 src). 통행료·막힐 때 대기 요금·심야 할증은 넣지 않았다.
// 나라마다 미터 요금 구조가 달라 fare(km) 로 계산한다. 값은 현지 통화.

// 태국(방콕 기준): 첫 1km 40바트, 이후 거리 구간별 1km당 6.5~10.5바트. 공항 택시 승강장에서 타면 50바트 추가
const thai = (km) => {
  const tiers = [[10, 6.5], [20, 7], [40, 8], [60, 8.5], [80, 9], [Infinity, 10.5]];
  let f = 40, from = 1;
  for (const [to, r] of tiers) { if (km <= from) break; f += (Math.min(km, to) - from) * r; from = to; }
  return f;
};
const meter = (flag, flagKm, perKm) => (km) => flag + Math.max(0, km - flagKm) * perKm;

export const TAXI = {
  태국: { cur: 'THB', fare: thai, airport: 50, basis: '첫 1km 40바트, 이후 1km당 6.5~10.5바트(거리 구간별), 공항 승강장 50바트 추가', src: 'https://www.thailand.go.th/issue-focus-detail/001_08_001?hl=en' },
  베트남: { cur: 'VND', fare: meter(12000, 0, 16000), basis: '기본 12,000동 + 1km당 16,000동(호찌민 4인승 미터 기준, 회사마다 다름)', src: 'https://www.taxibambino.com/single-post/taxi-vietnam-a-price-and-booking-guide' },
  필리핀: { cur: 'PHP', fare: meter(50, 0, 13.5), basis: '기본 50페소 + 1km당 13.5페소(기본요금은 2024년 인상분, 1km 요금은 2017년 고시라 지금은 다를 수 있음)', src: 'https://www.sunstar.com.ph/davao/taxi-flag-down-rate-now-p50' },
  대만: { cur: 'TWD', fare: meter(85, 1.25, 25), basis: '첫 1.25km 85대만달러, 이후 200m당 5대만달러(타이베이 기준)', src: 'https://www.taiwannews.com.tw/en/news/4850028' },
  괌: { cur: 'USD', fare: meter(4, 1.609, 0.8 / 0.4023), basis: '첫 1마일 4달러, 이후 1/4마일당 0.8달러(괌 법령 택시 요금표)', src: 'https://law.justia.com/codes/guam/title-16/chapter-11/' },
  // 일본은 지역마다 요금이 다르다. 오키나와 본섬은 1km당 약 250엔, 그 밖은 후쿠오카(약 348엔)·오사카(약 433엔) 사이 400엔으로 잡았다(추정)
  일본: { cur: 'JPY', fare: meter(600, 1.2, 400), basis: '기본 600엔 + 1km당 약 400엔(지역마다 다름, 후쿠오카·오사카 요금 사이로 잡은 추정값)', src: 'https://www.sompo-direct.co.jp/otona/oshiete/car/taxi.html' },
  일본_오키나와: { cur: 'JPY', fare: meter(600, 1.75, 250), basis: '첫 1.75km 600엔, 이후 400m당 100엔(오키나와 본섬)', src: 'https://go.goinc.jp/en/search/okinawa' },
};

/** 나라·지역 → 요금표(없으면 null) */
export function taxiRule(country, place = '') {
  if (country === '일본' && /오키나와|沖縄|okinawa/i.test(place)) return TAXI.일본_오키나와;
  return TAXI[country] || null;
}

const kmOf = (a, b) => {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

/**
 * 이동 구간마다 택시 요금 → 일행 전체 원화.
 * pts: 공항 → 숙소 → 골프장 → 숙소 … → 공항 순서의 점, route: 도로 경로(routeOf, 구간별 km). 경로가 없으면 직선거리 × 1.3 으로 잡는다.
 * fromAir: 각 구간 출발점이 공항인지(태국 공항 승강장 추가 요금)
 * → { taxis, legs:[{km, fare(현지), est}], local(현지 합계, 택시 1대), all(원화, 일행 전체), per(원화, 1인), rule, roadKm }
 */
export function taxiEstimate({ pts, route, isAir, country, place, pax, fx }) {
  const rule = taxiRule(country, place);
  const rate = rule ? (rule.cur === 'KRW' ? 1 : fx?.perUnit?.[rule.cur]) : null;
  if (!rule || !rate || !pts || pts.length < 2) return null;
  const taxis = Math.max(1, Math.ceil(pax / 2)); // 캐디백 때문에 택시 1대에 2명까지
  const legs = [];
  const roadOk = route?.state === 'ok';
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    if (Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lng - b.lng) < 1e-4) continue; // 같은 곳
    let km = null, min = null, est = false;
    if (roadOk) {
      const x = route.idx[i], y = route.idx[i + 1];
      if (x !== y) { km = route.legs[Math.min(x, y)]?.km ?? null; min = route.legs[Math.min(x, y)]?.min ?? null; }
    }
    if (km == null) { km = Math.round(kmOf(a, b) * 1.3); est = true; } // 도로가 직선보다 약 30% 길다고 봄(추정)
    if (min == null) { min = Math.round((km / 40) * 60); est = true; } // 차 시간을 못 받으면 평균 시속 40km로 잡음(추정)
    let fare = rule.fare(Math.max(km, 1));
    if (rule.airport && isAir?.[i]) fare += rule.airport;
    legs.push({ km, min, fare, krw: Math.round((fare * rate) / 10) * 10, est, from: i, to: i + 1 });
  }
  const local = legs.reduce((s, l) => s + l.fare, 0);
  const all = Math.round(local * rate * taxis / 100) * 100;
  return { taxis, legs, local, rate, all, per: Math.round(all / pax), rule, roadKm: legs.reduce((s, l) => s + l.km, 0), est: legs.some((l) => l.est) };
}
