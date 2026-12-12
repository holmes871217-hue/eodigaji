// 핫플 신호 매일 수집 → app/data/hot.json  (2026-12-12 운영자 "핫플 추천 시스템 고도화 개발 지시서")
// 대상: 직접 고른 장소 전부 + 동네·상권 씨앗(tools/hot/areas.mjs SEED) + 자동 발굴 상권(동네 장소 중 상권 이름·검색 근거 있는 곳).
// 신호(모두 실제 호출 값, 없으면 비움):
//   - 네이버 데이터랩 하루 단위 검색 지수(약 400일): 최근 7일 인기, 직전 7일 대비 증가율(작년 같은 주로 계절 보정), 최근 30일 추세
//   - 네이버 블로그·뉴스 검색(작성일 순): 최근 7일 글 수
//   - 행사(app/data/events.json)·팝업(app/data/spots.json popup): 지금~14일 안, 1.5km 안
//   - 1년 누적 인기: 기존 수집값(places.json yearly, spots.json yearly 0~100)
//   - 서울시 실시간 인구는 1시간마다 tools/hot/pop.mjs 가 따로 넣는다(app/data/hot-pop.json)
// 새 상권 좌표는 카카오 장소 검색으로 확인한 값만, 사진은 한국관광공사 TourAPI 에서 이름·거리(1.5km)가 맞을 때만 쓴다.
// 사용: node tools/hot/collect-hot.mjs [--dry] [--limit-auto 숫자]
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SEED, autoAreas, SEOUL_POI } from './areas.mjs';
import { searchSignals, percentilesAll, reasonsOf, selfTest } from './score.mjs';
import { combineHot } from '../../app/js/core/hot.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const APP = `${ROOT}app/`;
const env = { ...process.env };
try { for (const l of readFileSync(`${ROOT}.env`, 'utf8').split(/\r?\n/)) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/); if (m && m[2] && !env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, ''); } } catch {}
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const DRY = process.argv.includes('--dry');
const AUTO_MAX = Number(arg('--limit-auto', 100));
if (!selfTest()) process.exit(1);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ymd = (d) => d.toISOString().slice(0, 10);
const kstNow = new Date(Date.now() + 9 * 3600e3);
const yesterday = new Date(Date.UTC(kstNow.getUTCFullYear(), kstNow.getUTCMonth(), kstNow.getUTCDate() - 1));
const START = new Date(yesterday.getTime() - 399 * 86400000);
const NAVER = 'https://naverapihub.apigw.ntruss.com';
const NH = { 'X-NCP-APIGW-API-KEY-ID': env.NAVER_API_KEY_ID, 'X-NCP-APIGW-API-KEY': env.NAVER_API_KEY };
const ANCHOR = '남이섬';
const calls = { datalab: 0, blog: 0, news: 0, kakao: 0, tour: 0, fail: 0 };
const km = (a, b) => { const R = 6371, d = Math.PI / 180; const x = (b.lng - a.lng) * d * Math.cos(((a.lat + b.lat) / 2) * d), y = (b.lat - a.lat) * d; return Math.sqrt(x * x + y * y) * R; };
const readJson = (p, d) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return d; } };

async function getJson(url, opt = {}, kind = 'naver', tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, opt);
      if (r.status === 429 || r.status >= 500) { await sleep(700 * (i + 1)); continue; }
      const t = await r.text();
      if (!r.ok) throw new Error(`${kind} ${r.status} ${t.slice(0, 120)}`);
      return JSON.parse(t);
    } catch (e) { if (i === tries - 1) { calls.fail++; throw e; } await sleep(500); }
  }
  calls.fail++;
  throw new Error(`${kind} 응답 없음`);
}

// ── 1) 앱 장소 목록(앱과 똑같이 합친 결과) ─────────────────────────
const realFetch = globalThis.fetch;
globalThis.fetch = async (p, o) => (typeof p === 'string' && !/^https?:/.test(p)
  ? { ok: true, json: async () => JSON.parse(readFileSync(APP + p, 'utf8')) }
  : realFetch(p, o));
const { loadLive } = await import(`${APP}js/data/live.js`);
const { PLACES } = await import(`${APP}js/data/places.js`);
await loadLive({ skipHot: true });
globalThis.fetch = realFetch;
const byId = new Map(PLACES.map((p) => [p.id, p]));
const placesRows = readJson(`${APP}data/places.json`, { places: {} }).places;
const spots = readJson(`${APP}data/spots.json`, { spots: [] }).spots;
const prev = readJson(`${APP}data/hot.json`, { areas: [], s: {} });
const prevAreas = new Map((prev.areas || []).map((a) => [a.id, a]));

// ── 2) 새 상권 좌표·사진 확인 ─────────────────────────────────────
const CITY = /^(서울|부산|대구|인천|대전|광주|울산|전주|제주|수원|경주)$/;
async function kakaoGeo(a) {
  if (!env.KAKAO_REST_KEY) return null;
  const tokens = a.name.replace(/[()·]/g, ' ').split(/\s+/).filter((w) => w.length >= 2 && !CITY.test(w));
  const city = (a.region || '').split(' ')[0];
  for (const q of [].concat(a.geo)) {
    calls.kakao++;
    const j = await getJson(`https://dapi.kakao.com/v2/local/search/keyword.json?query=${encodeURIComponent(q)}&size=15`, { headers: { Authorization: `KakaoAK ${env.KAKAO_REST_KEY}` } }, 'kakao');
    // 이름 조각이 장소 이름·지번·도로명 주소에 들어 있고, 지역(시·도 첫 글자)이 맞는 곳만
    const hit = (j.documents || []).find((d) => (!city || d.address_name.startsWith(city.slice(0, 2))) &&
      tokens.some((t) => d.place_name.includes(t.replace(/동$/, '')) || d.address_name.includes(t) || (d.road_address_name || '').includes(t)));
    if (hit) return { lat: +hit.y, lng: +hit.x, via: hit.place_name, addr: hit.address_name };
  }
  return null;
}
async function tourPhoto(a) {
  if (!env.DATA_GO_KR_KEY) return null;
  calls.tour++;
  const q = new URLSearchParams({ serviceKey: env.DATA_GO_KR_KEY, MobileOS: 'ETC', MobileApp: 'eodigaji', _type: 'json', keyword: a.name.replace(/^(서울|부산|대구|인천|대전|전주|제주|수원|경주)\s+/, ''), numOfRows: '10', pageNo: '1', arrange: 'A' });
  try {
    const j = await getJson(`https://apis.data.go.kr/B551011/KorService2/searchKeyword2?${q}`, {}, 'tour');
    let items = j?.response?.body?.items?.item || [];
    if (!Array.isArray(items)) items = [items];
    const tokens = [a.name, ...(a.alias || [])].flatMap((n) => n.replace(/[()·]/g, ' ').split(/\s+/)).filter((w) => w.length >= 2 && !/^(서울|부산|대구|인천|대전|전주|제주|수원|경주|카페|맛집)$/.test(w));
    // 음식점(39)·숙박(32) 등 가게 사진은 동네 사진이 아니므로 관광지(12)·문화시설(14)·쇼핑(38) 중 지점 이름(…점)이 아닌 것만
    const ok = items.find((it) => it.firstimage && ['12', '14', '38'].includes(String(it.contenttypeid)) && !/점$/.test(it.title.trim()) &&
      tokens.some((t) => it.title.includes(t)) && km(a, { lat: +it.mapy, lng: +it.mapx }) <= 1.5);
    return ok ? { src: ok.firstimage.replace(/^http:/, 'https:'), label: '한국관광공사', title: ok.title, cid: ok.contentid, v: 2 } : null;
  } catch (e) { console.log(`  사진 실패 ${a.name}: ${e.message.slice(0, 80)}`); return null; }
}

const areaPlaces = []; // 앱에 새로 넣을 상권(이미 있는 장소에 붙는 것은 제외)
const seedPlaceOf = {};
for (const a of SEED) {
  if (a.attach) {
    const p = byId.get(a.attach);
    if (p) { seedPlaceOf[a.id] = p; continue; }
    console.log(`  ⚠ 붙일 장소가 앱에 없어요: ${a.name} → ${a.attach}`);
    continue;
  }
  const old = prevAreas.get(a.id);
  let geo = old ? { lat: old.lat, lng: old.lng, via: old.via, addr: old.addr } : null;
  if (!geo) { try { geo = await kakaoGeo(a); } catch (e) { console.log(`  위치 확인 실패 ${a.name}: ${e.message.slice(0, 80)}`); } }
  if (!geo) { console.log(`  ⚠ 위치를 확인하지 못해 넣지 않아요: ${a.name}`); continue; }
  const place = { id: a.id, name: a.name, region: a.region, lat: geo.lat, lng: geo.lng, via: geo.via, addr: geo.addr, alias: a.alias, photo: old?.photo?.v === 2 ? old.photo : null };
  if (!place.photo) place.photo = await tourPhoto({ ...place, region: a.region });
  areaPlaces.push(place);
  seedPlaceOf[a.id] = place;
}

// ── 3) 수집 대상 ───────────────────────────────────────────────────
const { picked: autos, merged } = autoAreas(spots, seedPlaceOf, { max: AUTO_MAX });
const targets = new Map(); // placeId → { id, name, kw, blog, area }
const kwOf = (p) => { const r = placesRows[p.id]; return [r?.keyword || p.name.replace(/\s*\(.*?\)\s*/g, '').split('·')[0].trim()]; };
for (const p of PLACES) if (!p.spot) targets.set(p.id, { id: p.id, name: p.name, kw: kwOf(p), blog: kwOf(p) });
for (const a of autos) if (byId.has(a.id)) targets.set(a.id, { id: a.id, name: a.name, kw: a.kw, blog: a.blog, area: 'auto' });
for (const a of SEED) { const p = seedPlaceOf[a.id]; if (p) targets.set(p.id, { id: p.id, name: a.name, kw: a.kw, blog: a.blog, area: 'seed', seed: a.id }); }
const prevAuto = new Set(Object.entries(prev.s || {}).filter(([, v]) => v.a === 'auto').map(([k]) => k));
const newAuto = autos.filter((a) => !prevAuto.has(a.id)).length;
console.log(`· 대상 ${targets.size}곳 (직접 고른 곳 ${PLACES.filter((p) => !p.spot).length} · 상권 씨앗 ${Object.keys(seedPlaceOf).length} · 자동 발굴 상권 ${autos.length}, 그중 이번에 새로 ${newAuto} · 같은 상권으로 합친 이름 ${merged.length})`);
if (!DRY) for (const k of ['NAVER_API_KEY_ID', 'NAVER_API_KEY']) if (!env[k]) { console.log(`키가 없어요: ${k}`); process.exit(1); }
if (DRY) { console.log(autos.slice(0, 30).map((a) => `${a.name}(${a.region})`).join(', ')); console.log('합침:', merged.slice(0, 20).map((m) => `${m.name}→${m.into}`).join(', ')); process.exit(0); }

// ── 4) 데이터랩 하루 단위 ─────────────────────────────────────────
const days = []; for (let t = START.getTime(); t <= yesterday.getTime(); t += 86400000) days.push(ymd(new Date(t)));
const series = {};
const list = [...targets.values()];
for (let i = 0; i < list.length; i += 4) {
  const group = list.slice(i, i + 4);
  const body = { startDate: ymd(START), endDate: ymd(yesterday), timeUnit: 'date',
    keywordGroups: [{ groupName: '__a', keywords: [ANCHOR] }, ...group.map((t) => ({ groupName: t.id, keywords: t.kw.slice(0, 20) }))] };
  calls.datalab++;
  try {
    const j = await getJson(`${NAVER}/search-trend/v1/search`, { method: 'POST', headers: { ...NH, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, 'datalab');
    const full = (r) => { const m = new Map((r?.data || []).map((d) => [d.period, d.ratio])); return days.map((d) => m.get(d) || 0); };
    const a = full(j.results.find((r) => r.title === '__a'));
    const aMean = a.reduce((x, y) => x + y, 0) / a.length || 1e-6;
    for (const r of j.results) if (r.title !== '__a') series[r.title] = full(r).map((v) => v / aMean);
  } catch (e) { console.log(`  데이터랩 실패(${group.map((t) => t.id).join(',')}): ${e.message.slice(0, 100)}`); }
  await sleep(120);
}

// ── 5) 블로그·뉴스 최근 7일 ───────────────────────────────────────
const cut = new Date(yesterday.getTime() - 6 * 86400000); // 어제 포함 7일
const cutStr = ymd(cut).replace(/-/g, '');
async function recentCount(kind, q, seen) {
  let n = 0;
  for (let start = 1; start <= 201; start += 100) {
    calls[kind]++;
    // 뉴스는 클라우드 허브 키에서 막혀 있어, 네이버 개발자센터 키(NAVER_CLIENT_ID/SECRET)가 있으면 그쪽 주소로 부른다
    const dev = kind === 'news' && env.NAVER_CLIENT_ID && env.NAVER_CLIENT_SECRET;
    const j = dev
      ? await getJson(`https://openapi.naver.com/v1/search/news.json?query=${encodeURIComponent(q)}&display=100&start=${start}&sort=date`, { headers: { 'X-Naver-Client-Id': env.NAVER_CLIENT_ID, 'X-Naver-Client-Secret': env.NAVER_CLIENT_SECRET } }, kind)
      : await getJson(`${NAVER}/search/v1/${kind}?query=${encodeURIComponent(q)}&display=100&start=${start}&sort=date`, { headers: NH }, kind);
    const items = j.items || [];
    let older = false;
    for (const it of items) {
      const d = kind === 'blog' ? it.postdate : ymd(new Date(Date.parse(it.pubDate) + 9 * 3600e3)).replace(/-/g, '');
      if (d < cutStr) { older = true; continue; }
      if (seen.has(it.link)) continue;
      seen.add(it.link); n++;
    }
    if (older || items.length < 100) break;
    await sleep(60);
  }
  return n;
}
const buzz = {};
let k = 0, newsOff = '';
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const x = items[i++]; await fn(x); } })); }
await pool(list, 5, async (t) => {
  const seen = new Set();
  let b = 0, nw = 0, bOk = true, nOk = !newsOff;
  for (const q of t.blog.slice(0, 3)) {
    try { b += await recentCount('blog', q, seen); } catch (e) { bOk = false; console.log(`  블로그 실패 ${t.name}: ${e.message.slice(0, 80)}`); break; }
    if (nOk && !newsOff) {
      try { nw += await recentCount('news', q, seen); } catch (e) {
        nOk = false;
        // 이 키에서 뉴스 검색이 켜져 있지 않으면(401·403) 남은 장소도 뉴스는 건너뛴다(블로그 수는 그대로 쓴다)
        if (/\b(401|403)\b|활성화/.test(e.message) && !newsOff) { newsOff = e.message.slice(0, 120); console.log(`  ⚠ 뉴스 검색을 쓸 수 없어 건너뜀: ${newsOff}`); }
      }
    }
    await sleep(40);
  }
  if (bOk) buzz[t.id] = { b, n: nOk && !newsOff ? nw : 0, ...(nOk && !newsOff ? {} : { noNews: 1 }) };
  if (++k % 50 === 0) console.log(`  블로그·뉴스 ${k}/${list.length}`);
});

// ── 6) 행사·팝업 ─────────────────────────────────────────────────
const events = readJson(`${APP}data/events.json`, { events: [] }).events || [];
const today = ymd(kstNow), until = ymd(new Date(kstNow.getTime() + 14 * 86400000));
const liveEv = events.filter((e) => typeof e.lat === 'number' && e.end >= today && e.start <= until);
const popups = spots.filter((s) => s.popup && typeof s.lat === 'number' && !/종료/.test(s.name));
const evCount = (p) => liveEv.filter((e) => km(p, e) <= 1.5).length + popups.filter((s) => s.id !== p.id && km(p, s) <= 1.0).length;

// ── 7) 신호 → 백분위 ─────────────────────────────────────────────
const yearlyOf = (id) => { const p = byId.get(id); return typeof p?.yearly === 'number' ? p.yearly : null; };
const rows = [], raws = {};
for (const t of list) {
  const p = byId.get(t.id) || seedPlaceOf[t.seed] || areaPlaces.find((a) => a.id === t.id);
  const ss = searchSignals(series[t.id]);
  const b = buzz[t.id];
  const sig = { s7: ss.s7, g7: ss.g7, t30: ss.t30, buzz: b ? b.b + (b.n || 0) : undefined, ev: p ? evCount(p) : undefined, y1: yearlyOf(t.id) ?? undefined };
  raws[t.id] = { ss, b, sig };
  rows.push({ id: t.id, sig, popApplies: false, s7Floor: !!ss.s7Floor });
}
const P = percentilesAll(rows);
// 대상이 아닌 동네 장소: 있는 값(1년 인기·최근 4주 추세)만, 동네 장소끼리 백분위
const others = PLACES.filter((p) => p.spot && !targets.has(p.id)).map((p) => ({ id: p.id, sig: { y1: p.naver ? p.yearly : undefined, t30: p.naver && p.trend > 0 ? p.trend : undefined } }));
const PO = percentilesAll(others);

const s = {};
for (const t of list) {
  const r = raws[t.id];
  const pop = Object.entries(SEOUL_POI).find(([, id]) => id === t.id)?.[0];
  const reasons = reasonsOf(r.sig, r.ss.raw, P[t.id], null);
  s[t.id] = { p: P[t.id], ...(r.ss.s7Floor ? { f: 1 } : {}), ...(t.area ? { a: t.area } : {}), ...(pop ? { poi: pop } : {}),
    ...(typeof r.sig.g7 === 'number' ? { g: Math.round((r.sig.g7 - 1) * 1000) / 10 } : {}),
    ...(r.b ? { b: r.b.b, ...(r.b.noNews ? {} : { n: r.b.n }) } : {}), ...(r.sig.ev ? { e: r.sig.ev } : {}), ...(reasons.length ? { r: reasons } : {}) };
}
for (const o of others) if (Object.keys(PO[o.id]).length) s[o.id] = { p: PO[o.id], o: 1 };

// ── 8) 기록·저장 ────────────────────────────────────────────────
const out = { at: new Date().toISOString(), basis: { from: ymd(START), to: ymd(yesterday), anchor: ANCHOR, recent7: `${ymd(cut)}~${ymd(yesterday)}` },
  areas: areaPlaces, merged, calls, ...(newsOff ? { newsOff } : {}), s };
writeFileSync(`${APP}data/hot.json`, JSON.stringify(out));
mkdirSync(`${ROOT}tools/hot/data`, { recursive: true });
const HIST = `${ROOT}tools/hot/data/hot-history.json`;
const hist = readJson(HIST, {});
const scored = list.map((t) => [t.id, combineHot(P[t.id], { s7Floor: !!raws[t.id].ss.s7Floor }).h]).filter(([, h]) => h != null).sort((a, b) => b[1] - a[1]);
hist[today] = Object.fromEntries(scored.map(([id, h], i) => [id, [h, i + 1]]));
for (const d of Object.keys(hist).sort().slice(0, -45)) delete hist[d];
writeFileSync(HIST, JSON.stringify(hist));
const cov = (id) => combineHot(P[id], {}).cov;
const full = list.filter((t) => cov(t.id) >= 0.85).length;
console.log(`· 완료: 대상 ${list.length}곳, 신호 확보율 85% 이상 ${full}곳, 새 상권 ${areaPlaces.length}곳(사진 ${areaPlaces.filter((a) => a.photo).length})`);
console.log(`· 호출: 데이터랩 ${calls.datalab} · 블로그 ${calls.blog} · 뉴스 ${calls.news} · 카카오 ${calls.kakao} · 관광공사 ${calls.tour} · 실패 ${calls.fail}`);
console.log('· 핫플 점수 상위 20(실시간 인구 제외):');
scored.slice(0, 20).forEach(([id, h], i) => console.log(`  ${i + 1}. ${targets.get(id).name} ${h} ${s[id].r ? '— ' + s[id].r.join(', ') : ''}`));
