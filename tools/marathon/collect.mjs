// 마라톤 대회 일정 수집 → app/data/marathon.json (놀픽 축제 탭 "마라톤")
// 출처: 로드런 일정표(roadrun.co.kr/schedule/list.php, EUC-KR, 마라톤온라인과 같은 자료) + 보조 출처(마라톤Go·마이레이스42, tools/marathon/sources.mjs)로 빠진 대회를 채운다.
//  - 지역(서울·경기…)마다, 올해와 내년 목록을 받는다(지역을 알아야 지도·거리 계산을 할 수 있어서).
//  - 바로 받다가 막히면(해외 접속 차단 등) 서울 서버(KR_BROWSER_TOKEN)로 대신 받는다.
//  - 장소는 카카오 장소 검색(KAKAO_REST_KEY)으로 좌표를 찾고, 못 찾으면 지역 가운데 좌표를 쓴다(geo: 'region').
//  - 오늘 이후 1년 안 대회만, "취소" 대회는 뺀다.
// 실행: node tools/marathon/collect.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchMarathongo, fetchMyrace42, extrasNotIn, regionOf } from './sources.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'app/data/marathon.json');
const GEO_CACHE = path.join(ROOT, 'tools/marathon/data/geo.json');
const LIST = 'http://www.roadrun.co.kr/schedule/list.php';
const VIEW = 'http://www.roadrun.co.kr/schedule/view.php?no=';
const KR = process.env.KR_BROWSER_URL || 'https://golfmon-collector-351935360699.asia-northeast3.run.app';
const log = (...a) => console.log(...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 지역 가운데 좌표(시·도청 근처). 장소 좌표를 못 찾았을 때만 쓴다.
const REGION = {
  서울: [37.5665, 126.978], 경기: [37.275, 127.009], 인천: [37.456, 126.705], 강원: [37.885, 127.73], 충북: [36.635, 127.491],
  충남: [36.659, 126.673], 대전: [36.351, 127.385], 전북: [35.82, 127.109], 전남: [34.816, 126.463], 광주: [35.16, 126.852],
  경북: [36.576, 128.506], 대구: [35.871, 128.601], 경남: [35.238, 128.692], 부산: [35.18, 129.075], 울산: [35.539, 129.311],
  제주: [33.489, 126.498], 세종: [36.48, 127.289],
};

const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const limit = new Date(Date.now() + 9 * 3600e3 + 365 * 864e5).toISOString().slice(0, 10);
const thisYear = Number(today.slice(0, 4));

// 한글 → EUC-KR 퍼센트 인코딩(이 사이트는 EUC-KR 로 받는다)
const eucKr = new TextDecoder('euc-kr');
let encMap = null;
function encodeEucKr(str) {
  if (!encMap) {
    // EUC-KR 한글 영역(0xB0A1~0xC8FE)을 거꾸로 표로 만든다
    encMap = new Map();
    for (let a = 0xb0; a <= 0xc8; a++) for (let b = 0xa1; b <= 0xfe; b++) {
      const ch = eucKr.decode(new Uint8Array([a, b]));
      if (ch.length === 1) encMap.set(ch, `%${a.toString(16).toUpperCase()}%${b.toString(16).toUpperCase()}`);
    }
  }
  return [...str].map((c) => encMap.get(c) || encodeURIComponent(c)).join('');
}

async function fetchList(area, year) {
  const body = `area_key=${encodeEucKr(area)}&syear_key=${year}`;
  try {
    const r = await fetch(LIST, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Mozilla/5.0' }, body, signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return eucKr.decode(new Uint8Array(await r.arrayBuffer()));
  } catch (e) {
    // 바로 못 받으면 서울 서버로(GET 주소로 같은 조건을 넘긴다)
    if (!process.env.KR_BROWSER_TOKEN) throw e;
    const url = `${LIST}?${body}`;
    const r = await fetch(`${KR}/browse`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.KR_BROWSER_TOKEN}` }, body: JSON.stringify({ url, want: ['html'] }), signal: AbortSignal.timeout(90000) });
    const j = await r.json();
    if (!j.html) throw new Error(`서울 서버도 실패: ${j.error || r.status}`);
    log('  (서울 서버로 받음)', area, year);
    return j.html;
  }
}

const strip = (s) => String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').trim();

/** 목록 HTML → 대회들 */
export function parseList(html, year, area) {
  const out = [];
  const rows = html.split('<!--리스트 시작-->')[1]?.split(/<tr>\s*<td width="594"/i) || [];
  for (const chunk of html.split(/<tr>\s*\n?\s*<td width="18%">/i).slice(1)) {
    const md = /size="4" face="Arial, Helvetica, sans-serif">(\d{1,2})\/(\d{1,2})<\/font>/.exec(chunk);
    const nm = /view\.php\?no=(\d+)', 0, 0, 550, 700[^>]*>([^<]+)<\/a><br><font size="2" color="#990000">([^<]*)<\/font>/.exec(chunk);
    if (!md || !nm) continue;
    const tds = chunk.split(/<td width="(?:19|30)%">/i);
    const place = strip(tds[1]?.split('</td>')[0]).replace(/\s*\n+\s*/g, ' · ');
    const right = tds[2]?.split('</td>')[0] || '';
    const orgLines = strip(right).split('\n').map((x) => x.trim()).filter(Boolean);
    const home = /<a href="(https?:\/\/[^"]+)" target="_new">/i.exec(right)?.[1] || '';
    const date = `${year}-${md[1].padStart(2, '0')}-${md[2].padStart(2, '0')}`;
    const title = strip(nm[2]);
    const distText = strip(nm[3]);
    out.push({
      no: Number(nm[1]), title, date, area, place,
      org: orgLines.find((l) => !/^☎/.test(l)) || '',
      tel: (orgLines.find((l) => /^☎/.test(l)) || '').replace(/^☎\s*/, ''),
      home, distText, dist: distKinds(distText),
    });
  }
  void rows;
  return out;
}

/** 종목 글자 → 거를 때 쓰는 종류(풀·하프·10km·5km·울트라·트레일 등) */
export function distKinds(t) {
  const s = String(t);
  const k = new Set();
  if (/풀|full|42(\.195)?\s*k/i.test(s)) k.add('full');
  if (/하프|half|21(\.0975?)?\s*k/i.test(s)) k.add('half');
  if (/(^|[^0-9])10\s*k(m)?/i.test(s)) k.add('10k');
  if (/(^|[^0-9.])5\s*k(m)?/i.test(s)) k.add('5k');
  if (/100\s*k|울트라|50\s*k|60\s*k/i.test(s)) k.add('ultra');
  return [...k];
}


// ── 원문 상세(view.php): 정확한 출발 좌표·주소·출발 시간·접수 기간·소개 ─────────────────────
async function fetchText(url, euc) {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const buf = new Uint8Array(await r.arrayBuffer());
  if (euc) return eucKr.decode(buf);
  const head = new TextDecoder('utf-8').decode(buf.slice(0, 3000));
  return /charset=["']?euc-kr/i.test(head) ? eucKr.decode(buf) : new TextDecoder('utf-8').decode(buf);
}
export function parseView(html) {
  const ll = /naver\.maps\.LatLng\(\s*([\d.]+)\s*,\s*([\d.]+)\s*\)/.exec(html);
  const t = strip(html);
  const field = (k) => new RegExp(`${k}\\s*\\n+\\s*([^\\n]+)`).exec(t)?.[1]?.trim() || '';
  const addr = /'\s*([^'<]*(?:시|군|구|도)\s[^'<]+)'/.exec(html.split('contentString')[1] || '')?.[1]?.trim() || '';
  return {
    lat: ll ? Number(ll[1]) : null, lng: ll ? Number(ll[2]) : null, addr,
    time: /출발시간\s*:?\s*(\d{1,2}:\d{2})/.exec(t)?.[1] || '',
    apply: field('접수기간').replace(/\s+/g, ' '),
    intro: field('기타소개').replace(/&nbsp;/g, ' ').slice(0, 200),
  };
}

// ── 코스 그림: 대회 홈페이지에서 "코스" 메뉴·그림을 찾는다(홈페이지마다 달라 못 찾을 수 있다) ──────────
const absUrl = (u, base) => { try { return new URL(u, base).href; } catch { return ''; } };
const BAD_IMG = /logo|icon|btn|banner|sns|kakao|naver|facebook|insta|youtube|blank|spacer|arrow|top\.|bullet/i;
function courseImgIn(html, base) {
  for (const m of html.matchAll(/<img[^>]+>/gi)) {
    const tag = m[0];
    const src = /\ssrc=["']([^"']+)["']/i.exec(tag)?.[1] || /data-src=["']([^"']+)["']/i.exec(tag)?.[1] || '';
    const alt = /\salt=["']([^"']*)["']/i.exec(tag)?.[1] || '';
    if (!src || BAD_IMG.test(src)) continue;
    if (/코스|course|약도|(^|[^a-z])map([^a-z]|$)/i.test(`${src} ${alt}`) && !/hero|poster|main_|visual/i.test(src)) return absUrl(src, base);
  }
  return '';
}
async function findCourse(home, cache) {
  if (!home) return null;
  if (home in cache) return cache[home] || null;
  let out = null;
  try {
    const html = await fetchText(home);
    let courseUrl = '';
    for (const m of html.matchAll(/<a[^>]+href=["']([^"'#][^"']*)["'][^>]*>([\s\S]{0,80}?)<\/a>/gi)) {
      if (/코스|course/i.test(strip(m[2])) || /course/i.test(m[1])) { courseUrl = absUrl(m[1], home); break; }
    }
    let img = courseImgIn(html, home);
    if (!img && courseUrl && /^https?:/.test(courseUrl)) { try { img = courseImgIn(await fetchText(courseUrl), courseUrl); } catch { /* 코스 페이지 못 읽음 */ } }
    if (courseUrl || img) out = { courseUrl, courseImg: img };
  } catch { /* 홈페이지 못 읽음 */ }
  cache[home] = out || 0;
  await sleep(300);
  return out;
}

// ── 장소 좌표·랜드마크 사진: 앱이 가진 명소 목록(app/data/spots.json, 사진 1,600여 곳)을 쓴다 ──────────
// 1) 대회 장소 글자에 명소 이름이 들어 있으면(같은 시·도) 그 명소 좌표를 쓴다(예: "상암 월드컵공원 평화광장" → 월드컵공원)
// 2) 사진: 그 명소 사진, 없으면 대회 장소 5km 안에서 가장 가까운 사진 있는 명소(카드 썸네일 = "근처 랜드마크")
const norm = (t) => String(t || '').replace(/\s+/g, '').replace(/[()·.,]/g, '');
function loadLandmarks() {
  try {
    const { spots = [] } = JSON.parse(fs.readFileSync(path.join(ROOT, 'app/data/spots.json'), 'utf8'));
    return spots.filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lng) && x.name)
      .map((x) => ({ name: x.name, key: norm(x.name), area: String(x.region || '').split(' ')[0], lat: x.lat, lng: x.lng, photo: x.photo || '', cat: x.cat }));
  } catch { return []; }
}
const sameArea = (a, spotArea) => spotArea === a || (spotArea === '전남광주' && (a === '전남' || a === '광주'));
function matchSpot(r, marks) {
  const v = norm(r.place);
  if (!v) return null;
  let best = null;
  for (const m of marks) {
    if (m.key.length < 3 || !sameArea(r.area, m.area)) continue;
    if (v.includes(m.key) && (!best || m.key.length > best.key.length || (m.key.length === best.key.length && m.photo && !best.photo))) best = m;
  }
  return best;
}
function km(a, b) {
  const R = 6371, d = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * d) / 2) ** 2 + Math.cos(a.lat * d) * Math.cos(b.lat * d) * Math.sin(((b.lng - a.lng) * d) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
// 랜드마크로 볼 만한 명소 종류(시장·가게·카페·숙소는 빼서 엉뚱한 사진이 안 나오게)
const LANDMARK_CAT = new Set(['nature', 'culture', 'museum', 'sea', 'theme', 'walk', 'zoo', 'gallery']);
function nearestPhoto(pt, marks, maxKm = 3) {
  return nearPhotos(pt, marks, maxKm, 1)[0] || null;
}
/** 대회 장소 둘레(기본 3km) 사진 있는 랜드마크·사진 명소, 가까운 순 n곳 */
function nearPhotos(pt, marks, maxKm = 3, n = 6) {
  return marks.filter((m) => m.photo && LANDMARK_CAT.has(m.cat)).map((m) => ({ m, k: km(pt, m) })).filter((x) => x.k <= maxKm)
    .sort((a, b) => a.k - b.k).slice(0, n).map((x) => ({ photo: x.m.photo, name: x.m.name, km: Math.round(x.k * 10) / 10 }));
}

// 한국관광공사 TourAPI(공공데이터포털 열쇠 DATA_GO_KR_KEY, 매일 수집 작업에만 있음)
//  - 명소 이름으로 찾기(searchKeyword2) → 그 명소 대표 사진
//  - 대회 장소 3km 안에서 가장 가까운 "사진 있는 관광지"(locationBasedList2, 관광지 12, 거리순·사진 필수 S)
async function tour(op, params) {
  const q = new URLSearchParams({ serviceKey: process.env.DATA_GO_KR_KEY, MobileOS: 'ETC', MobileApp: 'eodigaji', _type: 'json', ...params });
  const r = await fetch(`https://apis.data.go.kr/B551011/KorService2/${op}?${q}`, { signal: AbortSignal.timeout(15000) });
  const j = JSON.parse(await r.text());
  const it = j?.response?.body?.items?.item;
  return Array.isArray(it) ? it : it ? [it] : [];
}
const https = (u) => String(u || '').replace(/^http:\/\//, 'https://');
async function tourPhoto(r, lat, lng, spotName, cache) {
  if (!process.env.DATA_GO_KR_KEY) return null;
  const ck = `${spotName || ''}|${lat.toFixed(3)},${lng.toFixed(3)}`;
  if (ck in cache && cache[ck] && 'list' in cache[ck]) return cache[ck];
  let hit = null;
  try {
    if (spotName) {
      const items = await tour('searchKeyword2', { keyword: spotName, arrange: 'O', numOfRows: '5', pageNo: '1' });
      const m = items.find((x) => x.firstimage && x.mapy && km({ lat, lng }, { lat: Number(x.mapy), lng: Number(x.mapx) }) < 2);
      if (m) hit = { photo: https(m.firstimage), name: m.title };
    }
    const near = await tour('locationBasedList2', { mapX: String(lng), mapY: String(lat), radius: '3000', contentTypeId: '12', arrange: 'S', numOfRows: '8', pageNo: '1' });
    const list = near.filter((x) => x.firstimage).map((x) => ({ photo: https(x.firstimage), name: x.title, km: Math.round((Number(x.dist) || 0) / 100) / 10 }));
    hit = { first: hit, list };
  } catch (e) { log('관광공사 사진 실패', r.title, e.message); return null; }
  cache[ck] = hit;
  await sleep(150);
  return hit;
}

async function geocode(r, cache, key) {
  const ck = `${r.area}|${r.place}`;
  if (cache[ck]) return cache[ck];
  if (!key || !r.place) return null;
  try {
    const q = `${r.area} ${r.place}`.slice(0, 80);
    const res = await fetch(`https://dapi.kakao.com/v2/local/search/keyword.json?query=${encodeURIComponent(q)}&size=1`, { headers: { Authorization: `KakaoAK ${key}` }, signal: AbortSignal.timeout(10000) });
    const j = await res.json();
    const d = j.documents?.[0];
    if (d) cache[ck] = [Math.round(Number(d.y) * 1e5) / 1e5, Math.round(Number(d.x) * 1e5) / 1e5];
    else cache[ck] = 0; // 못 찾음(다시 찾지 않는다)
    await sleep(120);
    return cache[ck];
  } catch { return null; }
}

/** 보조 출처 대회: 지역이 틀린 경우가 있어 장소 이름만으로 찾고, 주소에서 지역을 다시 읽는다 */
async function geocodeExtra(r, cache, key) {
  const ck = `x|${r.place}`;
  if (cache[ck] !== undefined) return cache[ck] || null;
  if (!key || !r.place) return null;
  try {
    const q = r.place.replace(/\(.*$/, '').slice(0, 60);
    const res = await fetch(`https://dapi.kakao.com/v2/local/search/keyword.json?query=${encodeURIComponent(q)}&size=1`, { headers: { Authorization: `KakaoAK ${key}` }, signal: AbortSignal.timeout(10000) });
    const d = (await res.json()).documents?.[0];
    cache[ck] = d ? { lat: Math.round(Number(d.y) * 1e5) / 1e5, lng: Math.round(Number(d.x) * 1e5) / 1e5, area: regionOf(d.address_name), addr: d.road_address_name || d.address_name || '' } : 0;
    await sleep(120);
    return cache[ck] || null;
  } catch { return null; }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const byNo = new Map();
  let fails = 0;
  for (const year of [thisYear, thisYear + 1]) {
    for (const area of Object.keys(REGION)) {
      try {
        const rows = parseList(await fetchList(area, year), year, area);
        for (const r of rows) if (!byNo.has(r.no)) byNo.set(r.no, r);
        log(`${year} ${area}: ${rows.length}개`);
      } catch (e) { fails++; log(`${year} ${area}: 실패 ${e.message}`); }
      await sleep(400);
    }
  }
  // 로드런에 없는 대회를 보조 출처에서 채운다(출처가 막혀도 로드런 결과는 그대로 쓴다)
  const inRange = (r) => r.date >= today && r.date <= limit;
  const sub = [];
  for (const [name, fn] of [['마라톤Go', fetchMarathongo], ['마이레이스42', fetchMyrace42]]) {
    try { const l = (await fn()).filter(inRange); sub.push(l); log(`보조 출처 ${name}: 기간 안 ${l.length}건`); } catch (e) { log(`보조 출처 ${name}: 실패 ${e.message}`); }
  }
  const extras = extrasNotIn([...byNo.values()], ...sub);
  log(`로드런에 없어 보조 출처에서 추가: ${extras.length}건`);
  for (const x of extras) byNo.set(x.id, { no: x.id, title: x.title, date: x.date, area: x.area, place: x.place, org: x.org, tel: x.tel, home: x.home, distText: x.distText, dist: distKinds(x.distText), extra: x });
  const cache = fs.existsSync(GEO_CACHE) ? JSON.parse(fs.readFileSync(GEO_CACHE, 'utf8')) : {};
  const key = process.env.KAKAO_REST_KEY;
  const marks = loadLandmarks();
  const PHOTO_CACHE = path.join(ROOT, 'tools/marathon/data/photo.json');
  const photoCache = fs.existsSync(PHOTO_CACHE) ? JSON.parse(fs.readFileSync(PHOTO_CACHE, 'utf8')) : {};
  const VIEW_CACHE = path.join(ROOT, 'tools/marathon/data/view.json');
  const COURSE_CACHE = path.join(ROOT, 'tools/marathon/data/course.json');
  const viewCache = fs.existsSync(VIEW_CACHE) ? JSON.parse(fs.readFileSync(VIEW_CACHE, 'utf8')) : {};
  const courseCache = fs.existsSync(COURSE_CACHE) ? JSON.parse(fs.readFileSync(COURSE_CACHE, 'utf8')) : {};
  const races = [];
  for (const r of [...byNo.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.no - b.no))) {
    if (r.date < today || r.date > limit) continue;
    if (/취소/.test(r.title)) continue;
    // 1) 원문 상세: 정확한 출발 좌표·주소·출발 시간·접수 기간(한 번 받으면 저장)
    let v = r.extra ? { time: r.extra.time, apply: r.extra.apply, intro: r.extra.intro } : viewCache[r.no];
    if (!v) { try { v = parseView(await fetchText(`${VIEW}${r.no}`, true)); viewCache[r.no] = v; await sleep(250); } catch { v = {}; } }
    if (r.extra) { const g = await geocodeExtra(r, cache, key); if (g) { if (g.area) r.area = g.area; v.addr = g.addr; v.lat = g.lat; v.lng = g.lng; v.kakao = true; } }
    if (!REGION[r.area]) { log(`지역을 모르는 대회 건너뜀: ${r.title}`); continue; }
    const spot = matchSpot(r, marks);
    let lat, lng, geo;
    if (v.kakao) { lat = v.lat; lng = v.lng; geo = 'kakao'; }
    else if (Number.isFinite(v.lat) && v.lat > 30 && v.lat < 39) { lat = v.lat; lng = v.lng; geo = 'exact'; }
    else if (spot) { lat = spot.lat; lng = spot.lng; geo = 'spot'; }
    else { const g = await geocode(r, cache, key); [lat, lng] = g || REGION[r.area]; geo = g ? 'kakao' : 'region'; }
    // 2) 사진: 랜드마크 + 코스 둘레 사진 명소 최대 6장(관광공사 → 앱 명소 목록). 지역 가운데 좌표면 넣지 않는다
    let photos = [];
    if (geo !== 'region') {
      const seen = new Set();
      const add = (p) => { if (p?.photo && !seen.has(p.photo) && photos.length < 6) { seen.add(p.photo); photos.push({ photo: p.photo, name: p.name, km: p.km }); } };
      if (spot?.photo) add({ photo: spot.photo, name: spot.name, km: 0 });
      const t = await tourPhoto(r, lat, lng, spot?.name, photoCache);
      if (t?.first) add(t.first);
      for (const p of t?.list || []) add(p);
      for (const p of nearPhotos({ lat, lng }, marks, 3, 8)) add(p);
    }
    // 3) 코스: 대회 홈페이지의 코스 안내 그림·주소
    const course = await findCourse(r.home, courseCache);
    const { extra: _x, ...rr } = r;
    races.push({ ...rr, lat, lng, geo, url: r.extra ? r.extra.url : `${VIEW}${r.no}`, src: r.extra ? r.extra.src : 'roadrun', addr: v.addr || '', time: v.time || '', apply: v.apply || '', intro: v.intro || '',
      ...(photos.length ? { photo: photos[0].photo, photoName: photos[0].name, photos } : {}),
      ...(course ? { courseUrl: course.courseUrl || '', courseImg: course.courseImg || '' } : {}) });
  }
  fs.mkdirSync(path.dirname(GEO_CACHE), { recursive: true });
  fs.writeFileSync(GEO_CACHE, JSON.stringify(cache));
  fs.writeFileSync(PHOTO_CACHE, JSON.stringify(photoCache));
  fs.writeFileSync(VIEW_CACHE, JSON.stringify(viewCache));
  fs.writeFileSync(COURSE_CACHE, JSON.stringify(courseCache));
  if (!races.length && fails) { log('받은 대회가 없어 저장하지 않음(이전 파일 유지)'); process.exit(1); }
  fs.writeFileSync(OUT, JSON.stringify({ updatedAt: new Date().toISOString(), source: '로드런·마라톤Go·마이레이스42 대회일정', races }));
  const n = (g) => races.filter((r) => r.geo === g).length;
  log(`저장: 대회 ${races.length}개(오늘~1년), 좌표 원문 ${n('exact')}·명소 ${n('spot')}·카카오 ${n('kakao')}·지역 가운데 ${n('region')}, 사진 있는 대회 ${races.filter((r) => r.photo).length}개(사진 5장 이상 ${races.filter((r) => (r.photos || []).length >= 5).length}개), 코스 그림 ${races.filter((r) => r.courseImg).length}개·코스 안내 주소 ${races.filter((r) => r.courseUrl).length}개, 실패 ${fails} → app/data/marathon.json`);
}
