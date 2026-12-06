// 12개 나라 골프장 목록: 오픈스트리트맵(OSM, 누구나 쓰는 공개 지도 · ODbL 라이선스, 출처 표시 필요)에서
// leisure=golf_course 로 표시된 곳의 이름·위치·홈페이지·전화를 모은다.
//  - 공개 Overpass 서버를 차례로 쓰고, 바쁘면 쉬었다가 다시 묻는다(한 번 실행에 나라당 1번 질문).
//  - 연습장·미니골프·이름 없는 곳은 뺀다(이름을 지어내지 않는다).
//  - 기존 몽키트래블 골프장(golf.json courses)과 1.5km 안이면 같은 곳으로 묶는다(mt 값).
//  - 받기에 실패한 나라는 이전 값을 그대로 둔다.
// 실행: node tools/golf/courses-osm.mjs [나라코드...]   → tools/golf/data/courses-osm.json
import fs from 'node:fs';
import { haversineKm } from './lib.mjs';

export const COUNTRIES = {
  TH: '태국', PH: '필리핀', VN: '베트남', TW: '대만', JP: '일본', GU: '괌',
  MY: '말레이시아', ID: '인도네시아', CN: '중국', KH: '캄보디아', LA: '라오스', SG: '싱가포르',
};
const OUT = new URL('./data/courses-osm.json', import.meta.url);
const GOLF = new URL('../../app/data/golf.json', import.meta.url);
const SERVERS = process.env.OVERPASS_URL ? process.env.OVERPASS_URL.split(',') : [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const UA = 'NolpickGolfDirectory/1.0 (+https://holmes871217-hue.github.io/eodigaji/)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);
const SKIP = /driving\s*range|mini\s*golf|minigolf|putt|practice|연습장|练习场|打ち?っ?放し|ゴルフ練習|インドア|ไดร์ฟ|footgolf|disc\s*golf|pitch\s*&?\s*putt/i;

// 이미 받아 둔 Overpass 응답 파일을 쓸 때: OSM_FILES="MY=/경로/g_MY.json,ID=…"
const FILES = Object.fromEntries((process.env.OSM_FILES || '').split(',').filter(Boolean).map((x) => x.split('=')));
async function ask(cc) {
  if (FILES[cc]) { const j = JSON.parse(fs.readFileSync(FILES[cc], 'utf8')); return j.elements || null; }
  const q = `[out:json][timeout:280];area["ISO3166-1"="${cc}"]->.a;nwr["leisure"="golf_course"](area.a);out center tags;`;
  for (let t = 0; t < 8; t++) {
    const url = SERVERS[t % SERVERS.length];
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA }, body: 'data=' + encodeURIComponent(q), signal: AbortSignal.timeout(300000) });
      const text = await r.text();
      if (r.ok && text.startsWith('{')) {
        const j = JSON.parse(text);
        if (j.remark && /error|timeout/i.test(j.remark)) throw new Error(j.remark.slice(0, 120));
        return j.elements || [];
      }
      throw new Error(`${r.status} ${text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').slice(0, 120)}`);
    } catch (e) { log(`  ${cc} ${new URL(url).host} 실패(${t + 1}):`, e.message); await sleep(20000 + t * 10000); }
  }
  return null;
}

const clean = (u) => {
  if (!u) return '';
  u = String(u).split(/[;\s]/)[0].trim();
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u.replace(/^\/+/, '');
  try { return new URL(u).href; } catch { return ''; }
};

export function toCourse(e, cc) {
  const t = e.tags || {};
  const lat = e.center?.lat ?? e.lat, lng = e.center?.lon ?? e.lon;
  const en = t['name:en'] || '';
  const ko = t['name:ko'] || '';
  const local = t.name || '';
  const name = en || local;
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (t.golf === 'driving_range' || t.golf === 'miniature' || t.leisure === 'miniature_golf' || SKIP.test(`${name} ${local}`)) return null;
  return {
    id: `osm-${e.type[0]}${e.id}`, cc, country: COUNTRIES[cc], name, ko, local: local !== name ? local : '',
    lat: +lat.toFixed(6), lng: +lng.toFixed(6),
    web: clean(t.website || t['contact:website'] || t.url),
    phone: (t.phone || t['contact:phone'] || '').split(';')[0].trim(),
    holes: Number(t.holes) || null,
    city: t['addr:city'] || t['addr:province'] || t['addr:state'] || '',
  };
}

async function main() {
  const want = process.argv.slice(2).map((s) => s.toUpperCase()).filter((s) => COUNTRIES[s]);
  const list = want.length ? want : Object.keys(COUNTRIES);
  const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { countries: {} };
  const golf = JSON.parse(fs.readFileSync(GOLF, 'utf8'));
  const mt = (golf.courses || []).filter((c) => /^mt-/.test(c.id) && Number.isFinite(c.lat)); // 몽키트래블 골프장만(판매처에서 더한 gd-… 빼고)
  let failed = 0;
  for (const cc of list) {
    const els = await ask(cc);
    if (!els) { failed++; log(`${cc} ${COUNTRIES[cc]}: 받기 실패 → 이전 값 유지`); continue; }
    const seen = new Map();
    for (const e of els) {
      const c = toCourse(e, cc);
      if (!c) continue;
      // 같은 골프장이 점·면으로 두 번 그려진 경우(같은 이름 2km 안) 하나만
      const dupe = [...seen.values()].find((x) => x.name === c.name && haversineKm(x, c) < 2);
      if (dupe) { if (!dupe.web && c.web) dupe.web = c.web; continue; }
      let best = null, bd = 1.5;
      for (const m of mt) { const d = haversineKm(m, c); if (d < bd) { bd = d; best = m; } }
      if (best) c.mt = best.id;
      seen.set(c.id, c);
    }
    const courses = [...seen.values()].sort((a, b) => a.lat - b.lat);
    prev.countries[cc] = { at: new Date().toISOString(), raw: els.length, courses };
    log(`${cc} ${COUNTRIES[cc]}: 지도 ${els.length}곳 → 이름 있는 골프장 ${courses.length}곳 (홈페이지 ${courses.filter((c) => c.web).length}, 몽키트래블과 같은 곳 ${courses.filter((c) => c.mt).length})`);
    fs.writeFileSync(OUT, JSON.stringify(prev, null, 0));
    await sleep(8000);
  }
  prev.source = '오픈스트리트맵(© OpenStreetMap contributors, ODbL) leisure=golf_course';
  prev.at = new Date().toISOString();
  fs.writeFileSync(OUT, JSON.stringify(prev, null, 0));
  if (failed > list.length / 2) { log(`실패한 나라가 많음(${failed}/${list.length})`); process.exit(1); }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
