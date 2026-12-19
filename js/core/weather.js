// 날씨 반영 — 비·눈 오는 날에는 실내 장소를 위로, 야외 장소를 아래로 조금 옮긴다.
//  - 예보 출처: Open-Meteo(open-meteo.com, 키 없이 쓰는 무료 일기예보). 오늘부터 16일 뒤까지만 받을 수 있다.
//  - 사용자 브라우저에서 직접 받는다(서버 없음). 장소마다 부르지 않고 위·경도를 0.5도 칸으로 묶어 한 번에 받는다.
//  - 예보 범위 밖 날짜이거나 받지 못하면 날씨는 점수에 아무 영향도 주지 않는다(1배).
//  - 맑은 날(비 올 확률이 낮은 날)에는 실내·야외 점수 차이가 없다.
import { addDays, todayISO } from './dates.js';

export const FORECAST_DAYS = 16;
const TTL_MS = 3 * 3600e3;
const KEY = 'eodigaji.weather.v2';

/** 실내(in) / 둘 다(mix) / 야외(out).
 *  순서: ① 장소가 직접 정한 env → ② 이름 말 → ③ 카카오 세부분류(sub) → ④ 소개글(overview)의 실내·야외 단어 → ⑤ 분류(cat) 기본값. */
const BY_CAT = {
  museum: 'in', gallery: 'in', stage: 'in', kids: 'in', expo: 'in',
  cafe: 'mix', market: 'mix', shop: 'mix', zoo: 'mix', trend: 'mix', resort: 'mix',
  theme: 'out', nature: 'out', walk: 'out', sea: 'out', culture: 'out', activity: 'out',
};
const IN_NAME = /아쿠아|수족관|박물관|미술관|과학관|전시|도서관|키즈|동굴|롯데월드|스파비스|찜질|극장|공연장|뮤지컬|아트센터|갤러리|성심당|티뮤지엄|책의|지혜의숲|실내|한지|공방|체험관|문화관|문화센터|기념관|홍보관|전시관|스튜디오/;
const MIX_NAME = /창작촌|오션월드|워터파크|리조트|민속촌|영상테마파크|드라마촬영장|예스파크|헤이리|프로방스|시장|거리|골목/;
const OUT_NAME = /목장|족욕|케이블카|루지|스카이워크|출렁다리|레일바이크|레일파크|해변|오름|수목원|숲|공원|폭포|계곡|해안/;
// 카카오 세부분류: 실내 / 둘 다 / 야외
const IN_SUB = /박물관|미술관|전시관|과학관|아쿠아리움|실내동물원|키즈카페|방탈출|테마카페|마스터키|복합쇼핑몰|팝업|도서관|공연|영화|온천|찜질/;
const MIX_SUB = /시장|먹자골목|특화거리|테마거리|콘도|리조트|호텔|정보화|체험마을|워터테마파크|워터파크|수목원,식물원|동물원|문화유적|촬영지|불교|문화시설/;
const OUT_SUB = /공원|자연휴양림|해수욕장|해변|^섬|산$|^산|계곡|호수|저수지|하천|도보여행|케이블카|전망대|놀이터/;
// 소개글에서 센다: 실내 단어와 야외 단어
const IN_WORDS = /전시|박물관|미술관|체험관|체험 프로그램|교육|실내|공방|관람|공연|도서관|아쿠아|수족관|만들기|클래스|상영|복합문화|문화공간|문화관|체험장|테마관/g;
const OUT_WORDS = /산책|공원|트레킹|등산|해변|야외|정원|숲|계곡|전망|일출|일몰|캠핑|둘레길|탐방|잔디|호수|바다|꽃|단풍|놀이기구/g;
const count = (re, t) => (t.match(re) || []).length;
export function placeEnv(p) {
  if (p.env) return p.env;
  const n = `${p.name || ''}`;
  if (OUT_NAME.test(n) && !IN_NAME.test(n)) return 'out';
  if (IN_NAME.test(n)) return 'in';
  if (MIX_NAME.test(n)) return 'mix';
  const sub = p.sub || '';
  if (IN_SUB.test(sub)) return 'in';
  if (MIX_SUB.test(sub)) return 'mix';
  // 소개글: 실내 단어가 더 많거나 야외 단어가 없으면 실내 쪽으로 옮긴다(예: 원주한지테마파크 "전시·교육·체험 프로그램")
  const txt = `${p.overview || ''} ${p.stdOverview || ''}`;
  if (txt.length > 20) {
    const i = count(IN_WORDS, txt), o = count(OUT_WORDS, txt);
    if (i >= 2 && o === 0) return 'in';
    if (i >= 2 && i >= o) return 'mix';
    if (i >= 1 && o === 0 && BY_CAT[p.cat] !== 'out') return 'in';
  }
  if (OUT_SUB.test(sub)) return 'out';
  return BY_CAT[p.cat] || 'mix';
}
export const ENV_LABEL = { in: '실내', mix: '실내·야외', out: '야외' };

/** 위·경도 → 0.5도 칸 */
export const cellOf = (lat, lng) => ({ lat: Math.round(lat * 2) / 2, lng: Math.round(lng * 2) / 2 });
export const cellKey = (lat, lng) => { const c = cellOf(lat, lng); return `${c.lat},${c.lng}`; };

const SNOW = new Set([71, 73, 75, 77, 85, 86]);
const RAIN = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99]);
/** 하루 예보 → 나쁜 날씨 정도 0~1. 비 올 확률 20%부터 늘어 70%면 최대, 강수량 6mm면 최대. 눈은 강수량이 적어도 야외엔 나쁘다. */
export function badness(d) {
  if (!d) return 0;
  const byProb = Math.max(0, Math.min(1, ((d.pop ?? 0) - 20) / 50));
  const byMm = Math.max(0, Math.min(1, (d.mm ?? 0) / 6));
  let b = Math.max(byProb * 0.9, byMm);
  if (SNOW.has(d.code)) b = Math.max(b, 0.7);
  if (!RAIN.has(d.code) && !SNOW.has(d.code) && (d.mm ?? 0) < 1) b = Math.min(b, 0.35); // 흐림만이면 약하게
  return Math.round(b * 100) / 100;
}
export const kindOf = (d) => (SNOW.has(d?.code) ? 'snow' : 'rain');

/** 점수 배율: 야외는 최대 −75%, 실내는 최대 +40%, 둘 다 가능한 곳은 −20%. 맑으면(bad=0) 모두 1배. */
export function weatherFactor(env, bad) {
  if (!bad) return 1;
  return env === 'out' ? 1 - 0.75 * bad : env === 'in' ? 1 + 0.4 * bad : 1 - 0.2 * bad;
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

/** 예보를 받아 { cells: {칸: {날짜: {pop,mm,code,tmax,tmin}}}, at } 로 돌려준다. 이미 받은 칸은 다시 받지 않고, 없는 칸만 더 받는다. 실패하면 null. */
export async function loadWeather(points, fetchFn = fetch, have = null) {
  const keys = [...new Set(points.map((p) => cellKey(p.lat, p.lng)))].sort();
  if (!keys.length) return null;
  let base = have && have.day === todayISO() ? have : null;
  if (!base) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(KEY) || 'null');
      if (saved && Date.now() - saved.at < TTL_MS && saved.day === todayISO()) base = saved;
    } catch { /* 저장소를 못 쓰면 매번 받는다 */ }
  }
  const cells = { ...(base?.cells || {}) };
  const need = keys.filter((k) => !cells[k]);
  if (!need.length) return base || { cells, at: Date.now(), day: todayISO() };
  for (let i = 0; i < need.length; i += 40) { // 한 번에 40칸씩
    const part = need.slice(i, i + 40);
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${part.map((k) => k.split(',')[0]).join(',')}&longitude=${part.map((k) => k.split(',')[1]).join(',')}`
      + `&daily=weather_code,precipitation_probability_max,precipitation_sum,temperature_2m_max,temperature_2m_min&timezone=Asia%2FSeoul&forecast_days=${FORECAST_DAYS}`;
    const res = await fetchFn(url);
    if (!res.ok) return base || null;
    const j = await res.json();
    const arr = Array.isArray(j) ? j : [j];
    arr.forEach((o, n) => {
      const t = o?.daily?.time || [];
      const day = {};
      t.forEach((date, k) => { day[date] = { pop: o.daily.precipitation_probability_max?.[k] ?? null, mm: o.daily.precipitation_sum?.[k] ?? 0, code: o.daily.weather_code?.[k], tmax: o.daily.temperature_2m_max?.[k], tmin: o.daily.temperature_2m_min?.[k] }; });
      cells[part[n]] = day;
    });
  }
  const out = { cells, at: base?.at || Date.now(), day: todayISO() };
  try { sessionStorage.setItem(KEY, JSON.stringify(out)); } catch { /* 무시 */ }
  return out;
}

/** WMO 날씨 코드 → 그림·한글 이름 */
export function codeInfo(code) {
  const c = Number(code);
  if (c === 0) return { icon: '☀️', text: '맑음' };
  if (c === 1 || c === 2) return { icon: '🌤️', text: '구름 조금' };
  if (c === 3) return { icon: '☁️', text: '흐림' };
  if (c === 45 || c === 48) return { icon: '🌫️', text: '안개' };
  if (c >= 51 && c <= 57) return { icon: '🌦️', text: '이슬비' };
  if (c >= 61 && c <= 67) return { icon: '🌧️', text: '비' };
  if (c >= 71 && c <= 77) return { icon: '❄️', text: '눈' };
  if (c >= 80 && c <= 82) return { icon: '🌧️', text: '소나기' };
  if (c === 85 || c === 86) return { icon: '❄️', text: '눈 소나기' };
  if (c >= 95) return { icon: '⛈️', text: '천둥·번개' };
  return { icon: '🌡️', text: '—' };
}
/** 장소가 있는 칸의 16일 예보를 날짜 순으로 */
export function forecastDays(cells, place) {
  const c = cells?.[cellKey(place.lat, place.lng)];
  if (!c) return [];
  return Object.keys(c).sort().map((date) => ({ date, ...c[date] }));
}
