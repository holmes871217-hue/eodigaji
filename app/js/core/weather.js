// 날씨 반영 — 비·눈 오는 날에는 실내 장소를 위로, 야외 장소를 아래로 조금 옮긴다.
//  - 예보 출처: Open-Meteo(open-meteo.com, 키 없이 쓰는 무료 일기예보). 오늘부터 16일 뒤까지만 받을 수 있다.
//  - 사용자 브라우저에서 직접 받는다(서버 없음). 장소마다 부르지 않고 위·경도를 0.5도 칸으로 묶어 한 번에 받는다.
//  - 예보 범위 밖 날짜이거나 받지 못하면 날씨는 점수에 아무 영향도 주지 않는다(1배).
//  - 맑은 날(비 올 확률이 낮은 날)에는 실내·야외 점수 차이가 없다.
import { addDays, todayISO } from './dates.js';

export const FORECAST_DAYS = 16;
const TTL_MS = 3 * 3600e3;
const KEY = 'eodigaji.weather.v1';

/** 실내(in) / 둘 다(mix) / 야외(out). 분류별 기본값 + 이름에 든 말로 보정. */
const BY_CAT = {
  museum: 'in', gallery: 'in', stage: 'in', kids: 'in', expo: 'in',
  cafe: 'mix', market: 'mix', shop: 'mix', zoo: 'mix', trend: 'mix', resort: 'mix',
  theme: 'out', nature: 'out', walk: 'out', sea: 'out', culture: 'out', activity: 'out',
};
const IN_NAME = /아쿠아|수족관|박물관|미술관|과학관|전시|도서관|키즈|동굴|롯데월드|스파비스|찜질|극장|공연장|뮤지컬|아트센터|갤러리|성심당|티뮤지엄|책의|지혜의숲|실내/;
const MIX_NAME = /창작촌|오션월드|워터파크|리조트|민속촌|영상테마파크|드라마촬영장|예스파크|헤이리|프로방스|시장|거리|골목/;
const OUT_NAME = /목장|족욕|케이블카|루지|스카이워크|출렁다리|레일바이크|레일파크|해변|오름|수목원|숲|공원|폭포|계곡|해안/;
export function placeEnv(p) {
  const n = `${p.name || ''}`;
  if (p.env) return p.env;
  if (/실내/.test(p.blurb || p.desc || '') && !/야외/.test(p.blurb || p.desc || '')) return 'in';
  if (OUT_NAME.test(n)) return 'out';
  if (IN_NAME.test(n)) return 'in';
  if (MIX_NAME.test(n)) return 'mix';
  return BY_CAT[p.cat] || 'mix';
}
export const ENV_LABEL = { in: '실내', mix: '실내·야외', out: '야외' };

/** 위·경도 → 0.5도 칸 */
export const cellOf = (lat, lng) => ({ lat: Math.round(lat * 2) / 2, lng: Math.round(lng * 2) / 2 });
export const cellKey = (lat, lng) => { const c = cellOf(lat, lng); return `${c.lat},${c.lng}`; };

const SNOW = new Set([71, 73, 75, 77, 85, 86]);
const RAIN = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99]);
/** 하루 예보 → 나쁜 날씨 정도 0~1. 비 올 확률 30%부터 늘고, 강수량 8mm면 최대. 눈은 강수량이 적어도 야외엔 나쁘다. */
export function badness(d) {
  if (!d) return 0;
  const byProb = Math.max(0, Math.min(1, ((d.pop ?? 0) - 30) / 50));
  const byMm = Math.max(0, Math.min(1, (d.mm ?? 0) / 8));
  let b = Math.max(byProb * 0.9, byMm);
  if (SNOW.has(d.code)) b = Math.max(b, 0.7);
  if (!RAIN.has(d.code) && !SNOW.has(d.code) && (d.mm ?? 0) < 1) b = Math.min(b, 0.35); // 흐림만이면 약하게
  return Math.round(b * 100) / 100;
}
export const kindOf = (d) => (SNOW.has(d?.code) ? 'snow' : 'rain');

/** 점수 배율: 야외는 최대 −45%, 실내는 최대 +25%, 둘 다 가능한 곳은 −10%. 맑으면(bad=0) 모두 1배. */
export function weatherFactor(env, bad) {
  if (!bad) return 1;
  return env === 'out' ? 1 - 0.45 * bad : env === 'in' ? 1 + 0.25 * bad : 1 - 0.1 * bad;
}

/** 여행 날짜 중 예보가 있는 날들의 평균 나쁨 정도(없으면 null) */
export function tripBad(cells, place, start, end) {
  const c = cells?.[cellKey(place.lat, place.lng)];
  if (!c) return null;
  const days = [];
  for (let d = start; d <= end; d = addDays(d, 1)) if (c[d]) days.push({ date: d, ...c[d] });
  if (!days.length) return null;
  const bad = days.reduce((s, x) => s + badness(x), 0) / days.length;
  return { bad: Math.round(bad * 100) / 100, days, pop: Math.max(...days.map((x) => x.pop ?? 0)), mm: days.reduce((s, x) => s + (x.mm ?? 0), 0), snow: days.some((x) => SNOW.has(x.code)) };
}

/** 예보를 받아 { cells: {칸: {날짜: {pop,mm,code,tmax,tmin}}}, at } 로 돌려준다. 실패하면 null. */
export async function loadWeather(points, fetchFn = fetch) {
  const keys = [...new Set(points.map((p) => cellKey(p.lat, p.lng)))].sort();
  if (!keys.length) return null;
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (saved && Date.now() - saved.at < TTL_MS && keys.every((k) => saved.cells[k]) && saved.day === todayISO()) return saved;
  } catch { /* 저장소를 못 쓰면 매번 받는다 */ }
  const cells = {};
  for (let i = 0; i < keys.length; i += 40) { // 한 번에 40칸씩
    const part = keys.slice(i, i + 40);
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${part.map((k) => k.split(',')[0]).join(',')}&longitude=${part.map((k) => k.split(',')[1]).join(',')}`
      + `&daily=weather_code,precipitation_probability_max,precipitation_sum,temperature_2m_max,temperature_2m_min&timezone=Asia%2FSeoul&forecast_days=${FORECAST_DAYS}`;
    const res = await fetchFn(url);
    if (!res.ok) return null;
    const j = await res.json();
    const arr = Array.isArray(j) ? j : [j];
    arr.forEach((o, n) => {
      const t = o?.daily?.time || [];
      const day = {};
      t.forEach((date, k) => { day[date] = { pop: o.daily.precipitation_probability_max?.[k] ?? 0, mm: o.daily.precipitation_sum?.[k] ?? 0, code: o.daily.weather_code?.[k], tmax: o.daily.temperature_2m_max?.[k], tmin: o.daily.temperature_2m_min?.[k] }; });
      cells[part[n]] = day;
    });
  }
  const out = { cells, at: Date.now(), day: todayISO() };
  try { sessionStorage.setItem(KEY, JSON.stringify(out)); } catch { /* 무시 */ }
  return out;
}
