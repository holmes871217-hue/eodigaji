// 여러 지점을 차로 잇는 실제 도로 경로(오픈스트리트맵 길찾기 OSRM 공개 서버).
// 해외 골프 여행 일정표: 공항 → 숙소 → 골프장 → 숙소 … → 공항 구간마다 차 시간·거리와 지도에 그릴 선.
const OSRM = 'https://router.project-osrm.org/route/v1/driving/';
const cache = new Map();
let notify = () => {};
export const onRouteChange = (fn) => { notify = fn; };

/** pts: [{lat,lng}] 순서대로. 붙어 있는 같은 점은 하나로. → { state, legs:[{min,km}], line:[[lat,lng]], min, km, idx } */
export function routeOf(pts) {
  const ps = [];
  const idx = []; // 원래 점 i → 줄인 점 번호
  for (const p of pts) {
    if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return null;
    const prev = ps.at(-1);
    if (!prev || Math.abs(prev.lat - p.lat) > 1e-4 || Math.abs(prev.lng - p.lng) > 1e-4) ps.push(p);
    idx.push(ps.length - 1);
  }
  if (ps.length < 2) return null;
  const key = ps.map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(';');
  if (cache.has(key)) return { ...cache.get(key), idx };
  const r = { state: 'loading' };
  cache.set(key, r);
  const ctl = new AbortController();
  setTimeout(() => ctl.abort(), 20000);
  fetch(`${OSRM}${key}?overview=simplified&geometries=geojson`, { signal: ctl.signal })
    .then((x) => x.json())
    .then((j) => {
      const rt = j.code === 'Ok' && j.routes?.[0];
      if (!rt) throw new Error('no route');
      Object.assign(r, {
        state: 'ok',
        legs: rt.legs.map((l) => ({ min: Math.round(l.duration / 60), km: Math.round(l.distance / 1000) })),
        line: rt.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
        min: Math.round(rt.duration / 60),
        km: Math.round(rt.distance / 1000),
      });
    })
    .catch(() => Object.assign(r, { state: 'fail' }))
    .finally(() => notify());
  return { ...r, idx };
}

/** 원래 점 a → b 사이 차 시간(분). 줄인 점이 같으면 0, 모르면 null */
export function legMin(route, a, b) {
  if (!route || route.state !== 'ok') return null;
  const i = route.idx[a], k = route.idx[b];
  if (i === k) return 0;
  let s = 0;
  for (let x = Math.min(i, k); x < Math.max(i, k); x++) s += route.legs[x]?.min ?? NaN;
  return Number.isFinite(s) ? s : null;
}

/** 여러 지점 사이 차 시간표(분): 처음 여행 지역 확인용(공항↔골프장, 골프장↔골프장). → { state, min: [[분]] } */
const tables = new Map();
export function tableOf(pts) {
  if (pts.length < 2 || pts.some((p) => !p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng))) return null;
  const key = pts.map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(';');
  if (tables.has(key)) return tables.get(key);
  const r = { state: 'loading' };
  tables.set(key, r);
  const ctl = new AbortController();
  setTimeout(() => ctl.abort(), 20000);
  fetch(`https://router.project-osrm.org/table/v1/driving/${key}?annotations=duration,distance`, { signal: ctl.signal })
    .then((x) => x.json())
    .then((j) => {
      if (j.code !== 'Ok') throw new Error('no table');
      Object.assign(r, { state: 'ok', min: j.durations.map((row) => row.map((s) => (s == null ? null : Math.round(s / 60)))), km: (j.distances || []).map((row) => row.map((m) => (m == null ? null : Math.round(m / 1000)))) });
    })
    .catch(() => Object.assign(r, { state: 'fail' }))
    .finally(() => notify());
  return r;
}
