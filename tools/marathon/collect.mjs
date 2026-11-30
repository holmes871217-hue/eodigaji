// 마라톤 대회 일정 수집 → app/data/marathon.json (놀픽 축제 탭 "마라톤")
// 출처: 마라톤온라인(marathon.pe.kr) 대회일정. 실제 목록은 로드런 일정표(roadrun.co.kr/schedule/list.php, EUC-KR).
//  - 지역(서울·경기…)마다, 올해와 내년 목록을 받는다(지역을 알아야 지도·거리 계산을 할 수 있어서).
//  - 바로 받다가 막히면(해외 접속 차단 등) 서울 서버(KR_BROWSER_TOKEN)로 대신 받는다.
//  - 장소는 카카오 장소 검색(KAKAO_REST_KEY)으로 좌표를 찾고, 못 찾으면 지역 가운데 좌표를 쓴다(geo: 'region').
//  - 오늘 이후 1년 안 대회만, "취소" 대회는 뺀다.
// 실행: node tools/marathon/collect.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
    const place = strip(tds[1]?.split('</td>')[0]);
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
  const cache = fs.existsSync(GEO_CACHE) ? JSON.parse(fs.readFileSync(GEO_CACHE, 'utf8')) : {};
  const key = process.env.KAKAO_REST_KEY;
  const races = [];
  for (const r of [...byNo.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.no - b.no))) {
    if (r.date < today || r.date > limit) continue;
    if (/취소/.test(r.title)) continue;
    const g = await geocode(r, cache, key);
    const [lat, lng] = g || REGION[r.area];
    races.push({ ...r, lat, lng, geo: g ? 'kakao' : 'region', url: `${VIEW}${r.no}` });
  }
  fs.mkdirSync(path.dirname(GEO_CACHE), { recursive: true });
  fs.writeFileSync(GEO_CACHE, JSON.stringify(cache));
  if (!races.length && fails) { log('받은 대회가 없어 저장하지 않음(이전 파일 유지)'); process.exit(1); }
  fs.writeFileSync(OUT, JSON.stringify({ updatedAt: new Date().toISOString(), source: '마라톤온라인(marathon.pe.kr) 대회일정', races }));
  const geoN = races.filter((r) => r.geo === 'kakao').length;
  log(`저장: 대회 ${races.length}개(오늘~1년), 장소 좌표 ${geoN}개·지역 가운데 ${races.length - geoN}개, 실패 ${fails} → app/data/marathon.json`);
}
