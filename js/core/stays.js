// 해외 골프 숙소 추천: 공항과 골프장(여러 곳이면 모두)에 "비슷한 차 시간으로" 닿는 숙소 중 평점 높은 곳.
//  1) 후보 고르기: 숙소마다 공항·골프장까지 직선거리 중 가장 먼 값이 작은(= 가운데쯤인) 숙소 40곳 → 평점 높은 15곳
//  2) 길찾기: 후보 15곳 × (공항 + 골프장) 차 이동 시간을 한 번에 조회
//     - 구글 길찾기(서울 서버 /route-matrix, 구글 Routes API)를 먼저 쓰고,
//     - 서버가 아직 준비 안 됐거나 실패하면 오픈스트리트맵 길찾기(OSRM 공개 서버)로 대신 계산한다.
//  3) 고르기: "가장 오래 걸리는 곳까지의 시간"이 가장 짧은 숙소 기준 +15분 안쪽 숙소들 중 평점 높은 순 3곳
//     (어느 한 곳만 멀지 않게 = 넷 다 비슷한 시간)

const ROUTE_API = 'https://golfmon-collector-351935360699.asia-northeast3.run.app/route-matrix';
const OSRM = 'https://router.project-osrm.org/table/v1/driving/';

let data = null;
let loading = null;
const results = new Map(); // key → { state: 'loading'|'ok'|'fail', list, src }
let notify = () => {};
/** 계산이 끝나면 화면을 다시 그리게 main.js 가 알려 준다 */
export const onStaysChange = (fn) => { notify = fn; };

/** 숙소 이름을 한글 또는 영어로만. 태국어·일본어·중국어 등이 섞이면 영어 부분만, 없으면 부킹닷컴 주소 이름(예: amari-pattaya → Amari Pattaya) */
// 숙소가 아닌 곳(구글 장소 검색에 섞여 들어온 카페·식당·마사지 등)
const NOT_LODGING = /cafe|café|coffee|restaurant|kitchen|bistro|bar\b|massage|spa\s*only|market|shop|คาเฟ่|ร้านอาหาร|กาแฟ|카페|식당|レストラン|カフェ/i;
const FOREIGN = /[\u0E00-\u0E7F\u3040-\u30FF\u4E00-\u9FFF\u0600-\u06FF\u0400-\u04FF\u1000-\u109F\u1780-\u17FF\u0E80-\u0EFF]/;
export function nameKoEn(n, path = '') {
  const name = String(n || '').trim();
  if (!FOREIGN.test(name)) return name;
  const latin = name.split(/\s+/).filter((w) => !FOREIGN.test(w)).join(' ').replace(/^[\s\-–·|,()]+|[\s\-–·|,(]+$/g, '').trim();
  if (/[A-Za-z]{3,}/.test(latin)) return latin;
  const slug = String(path).split('/').pop() || '';
  return slug ? slug.split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') : '';
}

/** 숙소 예약 링크. 실시간 가격(트리바고)이 있으면 사용자 날짜·인원으로 여러 사이트 가격 비교 화면, 없으면 부킹닷컴/구글 지도 */
export function stayLink(h, dep, out, pax = 2, rooms = 1) {
  const ymd = (iso) => String(iso || '').replace(/-/g, '');
  if (h.live && dep && out) return `https://www.trivago.co.kr/ko-KR/srl?search=${h.live.id};dr-${ymd(dep)}-${ymd(out)};rc-1-${Math.max(1, Math.ceil(pax / Math.max(1, rooms)))}`;
  if (h.src === 'g') return h.url;
  return dep && out ? `${h.url}?checkin=${dep}&checkout=${out}&group_adults=${pax}&no_rooms=${rooms}` : h.url;
}

const LIVE_MAX_AGE = 4 * 24 * 3600; // 4일 넘은 가격은 쓰지 않는다
// 실시간 가격 줄 → { id, deals:[{v 사이트, n 1박, f 무료취소, b 조식}], s, c, ph, t }
const liveOf = (r, base = '') => ({ id: r[0], s: r[4], c: r[5], st: r[6], ph: r[7] && !/^https?:/.test(r[7]) ? base + r[7] : r[7], t: r[9], deals: (r[10] || []).map(([v, n, fl]) => ({ v, n, f: /f/.test(fl || ''), b: /b/.test(fl || '') })) });

export function loadStays() {
  if (data) return Promise.resolve(data);
  if (!loading) {
    const liveP = fetch('data/golf-stays-live.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
    loading = fetch('data/golf-stays.json')
      .then((r) => r.json())
      .then(async (j) => {
        const all = j.hotels.map(([id, n, lat, lng, s, c, st, p, path, ph, loc, src]) => ({ id, n: nameKoEn(n, src === 'g' ? '' : path), lat, lng, s, c, st, p, url: src === 'g' ? path : `https://www.booking.com/hotel/${path}.ko.html`, ph, loc, src: src || 'bk' }));
        // 실시간 가격(하루 3번, 트리바고 = 여러 예약 사이트 가격 비교) 덧붙이기
        const lv = await liveP;
        let live = null;
        if (lv?.hotels?.length) {
          const now = Date.now() / 1000;
          const byId = new Map(all.map((h) => [String(h.id), h]));
          for (const r of lv.hotels) {
            if (!r[10]?.length || now - r[9] > LIVE_MAX_AGE) continue;
            const L = liveOf(r, lv.phBase || '');
            const base = r[8] ? byId.get(String(r[8])) : null;
            if (base) {
              base.live = L; base.p = L.deals[0].n; // 가격은 실시간 값으로
              if (!base.ph && L.ph) base.ph = L.ph;
              if (base.src === 'g' && L.c > base.c) { base.s = L.s; base.c = L.c; base.src = 'tv'; base.url = ''; } // 구글 숙소는 사진·가격이 없었다 → 트리바고 값으로
            } else if (L.c >= 20 && L.s >= 6 && L.ph) {
              // 앱 목록에 없던 숙소(후기 20개 이상만)
              all.push({ id: `tv:${L.id}`, n: nameKoEn(r[1]), lat: r[2], lng: r[3], s: L.s, c: L.c, st: L.st, p: L.deals[0].n, url: '', ph: L.ph, loc: '', src: 'tv', live: L });
            }
          }
          live = { at: lv.at, checkin: lv.checkin, checkout: lv.checkout, nights: lv.nights };
        }
        data = {
          ...j,
          live,
          // 추천에는 사진·1박 가격·한글/영어 이름이 모두 있는 숙소만 쓴다(구글 숙소는 사진·가격이 없어 뺀다)
          hotels: all.filter((h) => h.ph && h.p > 0 && h.n),
          // 라운딩 플래너(골프장 가까운 숙소): 1박 가격이 있는 숙소만 추천한다(운영자 지시 2026-12-05: 금액 없는 곳은 추천 제외)
          //  사진은 없어도 된다. 카페·식당 등 숙소가 아닌 곳은 뺀다
          lodging: all.filter((h) => h.n && h.p > 0 && !NOT_LODGING.test(h.n)),
        };
        return data;
      })
      .catch((e) => { loading = null; throw e; });
  }
  return loading;
}

/** 공항 좌표를 아직 안 불렀으면 불러 두고, 다 되면 화면을 다시 그린다 */
export function ensureAirports() {
  if (data) return true;
  loadStays().then(() => notify()).catch(() => {});
  return false;
}

export const airportPoint = (iata) => {
  const a = data?.airports?.[iata];
  return a ? { kind: 'air', label: `${a[0]} 공항`, short: '공항', iata, lat: a[1], lng: a[2] } : null;
};

function km(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** 골프장 가까운 숙소 후보: 골프장마다 가장 가까운 숙소 8곳 + 골프장들 가운데쯤 숙소(공항은 보지 않는다) */
function nearCourses(courses, hotels) {
  const pick = new Map();
  for (const c of courses) {
    const near = hotels.map((h) => ({ h, d: km(h, c) })).filter((x) => x.d <= 60).sort((a, b) => a.d - b.d).slice(0, 8);
    for (const x of near) pick.set(x.h.id, x.h);
  }
  if (courses.length > 1) for (const h of candidates(courses, hotels).slice(0, 6)) pick.set(h.id, h);
  return [...pick.values()];
}

function candidates(points, hotels) {
  const scored = [];
  for (const h of hotels) {
    let far = 0;
    for (const p of points) { const d = km(h, p); if (d > far) far = d; if (far > 250) break; }
    if (far <= 250) scored.push({ h, far });
  }
  scored.sort((a, b) => a.far - b.far);
  const near = scored.slice(0, 40);
  if (!near.length) return [];
  const lim = near[0].far * 1.3 + 10; // 가운데에서 너무 벗어난 숙소는 뺀다
  const ok = near.filter((x) => x.far <= lim);
  // 가운데에 가장 가까운 12곳 + 그 범위 안에서 평점 가장 높은 4곳(겹치면 하나로)
  const pick = new Map();
  for (const x of ok.slice(0, 12)) pick.set(x.h.id, x.h);
  for (const x of [...ok].sort((a, b) => b.h.s - a.h.s).slice(0, 4)) pick.set(x.h.id, x.h);
  return [...pick.values()];
}

const withTimeout = (ms) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };

async function matrixGoogle(origins, dests) {
  const r = await fetch(ROUTE_API, {
    method: 'POST', headers: { 'Content-Type': 'text/plain' }, signal: withTimeout(15000),
    body: JSON.stringify({ origins: origins.map((p) => [p.lat, p.lng]), dests: dests.map((p) => [p.lat, p.lng]) }),
  });
  if (!r.ok) throw new Error(`route ${r.status}`);
  const j = await r.json();
  if (!Array.isArray(j.sec)) throw new Error('route empty');
  return { sec: j.sec, src: 'google' };
}

async function matrixOsrm(origins, dests) {
  const all = [...origins, ...dests];
  const coords = all.map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(';');
  const src = origins.map((_, i) => i).join(';');
  const dst = dests.map((_, i) => origins.length + i).join(';');
  const r = await fetch(`${OSRM}${coords}?sources=${src}&destinations=${dst}&annotations=duration`, { signal: withTimeout(20000) });
  const j = await r.json();
  if (j.code !== 'Ok') throw new Error(j.code || 'osrm');
  return { sec: j.durations, src: 'osrm' };
}

// 섬(코란 등) 숙소인데 골프장·공항이 모두 15km 넘게 떨어져 있으면 배를 타야 하는 곳으로 보고 뺀다
// (오픈스트리트맵 길찾기는 배 길을 차 길처럼 계산하는 경우가 있어서)
const ISLAND = /(^|[\s(])(ko|koh)\s?[a-z]|kohlarn|코란|꼬란|코사멧|꼬사멧/i;
function islandAway(h, pts) {
  return ISLAND.test(`${h.loc} ${h.n}`) && pts.every((p) => km(h, p) > 15);
}

async function needsFerry(a, b) {
  try {
    const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?steps=true&overview=false`, { signal: withTimeout(10000) });
    const j = await r.json();
    return (j.routes?.[0]?.legs || []).some((l) => l.steps.some((st) => st.mode === 'ferry'));
  } catch { return false; }
}

/** iata: 공항 코드, places: [{ lat, lng, label, short }] 골프장들. withAir=false 면 공항은 빼고 골프장들의 가운데만 본다(찜 목록).
 *  처음이면 계산을 시작하고 끝나면 onChange() */
export function staysFor(iata, places, onChange, { withAir = true, nearGolf = false } = {}) {
  const ps = places.filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng));
  if ((withAir && !iata) || !ps.length) return { state: 'none' };
  const key = `${nearGolf ? 'golf|' : ''}${withAir ? iata : 'noair'}|${ps.map((p) => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`).sort().join('|')}`;
  if (results.has(key)) return results.get(key);
  const res = { state: 'loading' };
  results.set(key, res);
  (async () => {
    const d = await loadStays();
    const air = withAir ? airportPoint(iata) : null;
    if (withAir && !air) { Object.assign(res, { state: 'empty' }); return; }
    const pts = air ? [air, ...ps] : ps;
    // 서로 250km 넘게 떨어진 곳이 섞여 있으면 "가운데 숙소"가 의미 없어 고르지 않는다
    if (!nearGolf && pts.some((a) => pts.some((b) => km(a, b) > 250))) { Object.assign(res, { state: 'far' }); return; }
    const cand = nearGolf ? nearCourses(ps, d.lodging) : candidates(pts, d.hotels);
    if (!cand.length) { Object.assign(res, { state: 'empty' }); return; }
    let m;
    try { m = await matrixGoogle(cand, pts); } catch { m = await matrixOsrm(cand, pts); }
    const rows = cand.map((h, i) => {
      const mins = pts.map((_, k) => { const s = m.sec?.[i]?.[k]; return Number.isFinite(s) ? Math.round(s / 60) : null; });
      if (mins.some((x) => x == null)) return null;
      const cm = air && nearGolf ? mins.slice(1) : mins; // 골프장 가까운 숙소: 공항 시간은 순위에 안 쓴다
      const max = Math.max(...cm), min = Math.min(...cm);
      return { h, mins, max, spread: max - min, avg: cm.reduce((a, b) => a + b, 0) / cm.length };
    }).filter(Boolean);
    if (nearGolf) {
      // 골프장까지 평균 차 시간이 짧은 순(같으면 평점) 8곳: 화면에서 일정(라운딩 횟수)에 맞춰 다시 줄 세운다
      const ordered = rows.sort((a, b) => a.avg - b.avg || b.h.s - a.h.s);
      const pick = [];
      for (const r of ordered) {
        if (pick.length >= 8) break;
        if (m.src === 'osrm' && islandAway(r.h, ps)) continue;
        pick.push(r);
      }
      if (!pick.length) { Object.assign(res, { state: 'empty' }); return; }
      Object.assign(res, { state: 'ok', list: pick, src: m.src, points: pts, at: d.at, checkin: d.checkin, live: d.live });
      return;
    }
    if (!rows.length) { Object.assign(res, { state: 'empty' }); return; }
    const best = Math.min(...rows.map((r) => r.max));
    // 가장 먼 곳까지 시간이 가장 짧은 숙소 기준 +15분 안을 평점 순으로 먼저, 5곳이 안 되면 +30분, +45분 안에서 평점 순으로 채운다
    const band = (r) => Math.max(1, Math.ceil((r.max - best) / 15)); // 1: +15분 안, 2: +30분 안, 3: +45분 안
    const ordered = rows.filter((r) => r.max <= best + 45).sort((a, b) => band(a) - band(b) || b.h.s - a.h.s || a.max - b.max);
    // 배를 타야 닿는 섬 숙소는 뺀다(구글은 서버에서 배 없는 길로 계산, 오픈스트리트맵은 숙소→공항 길에 배가 있는지 확인)
    const pick = [];
    for (const r of ordered) {
      if (pick.length >= 5) break;
      if (m.src === 'osrm' && (islandAway(r.h, pts) || await needsFerry(r.h, air || ps[0]))) continue;
      pick.push(r);
    }
    if (!pick.length) { Object.assign(res, { state: 'empty' }); return; }
    Object.assign(res, { state: 'ok', list: pick, src: m.src, points: pts, at: d.at, checkin: d.checkin, live: d.live });
  })().catch(() => Object.assign(res, { state: 'fail' })).finally(() => (onChange || notify)());
  return res;
}

export const STAY_SRC = { google: '구글 지도 길찾기', osrm: '오픈스트리트맵 길찾기' };
