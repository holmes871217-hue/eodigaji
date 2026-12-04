// 골프장 홈페이지 첫 화면을 한 번 열어, 어떤 온라인 예약 시스템으로 연결되는지 찾는다.
//  - 로그인·보안문자(CAPTCHA)·차단은 넘지 않는다. 열리지 않으면 "확인 못 함"으로 남긴다.
//  - 찾은 결과는 30일 동안 다시 보지 않는다(새 골프장·오래된 것부터).
// 실행: node tools/golf/booking-scan.mjs   → tools/golf/data/booking-scan.json
import fs from 'node:fs';

const OSM = new URL('./data/courses-osm.json', import.meta.url);
const OUT = new URL('./data/booking-scan.json', import.meta.url);
const UA = 'Mozilla/5.0 (compatible; NolpickGolfDirectory/1.0; +https://holmes871217-hue.github.io/eodigaji/)';
const KEEP_DAYS = 30;
const TIME_CAP = Number(process.env.SCAN_MINUTES || 25) * 60e3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 예약 시스템 흔적(주소·스크립트에 들어 있는 글자) → 이름. 앞에 있을수록 먼저 맞춘다.
export const SYSTEMS = [
  { sys: 'gooddrive', name: 'Good Drive', re: /[\w-]+\.gooddrive\.golf/i },
  { sys: 'softcom', name: 'SOFTCOM(Thailand Golf Booking)', re: /thailandgolfbooking\.com\/[\w-]+/i },
  { sys: 'golfdigg', name: 'Golfdigg', re: /golfdigg\.com[^"'\s<]*/i },
  { sys: 'govigo', name: 'GOVIGO', re: /govigo\.[a-z.]+[^"'\s<]*/i },
  { sys: 'chronogolf', name: 'Lightspeed Golf(Chronogolf)', re: /chronogolf\.com\/club\/[\w-]+|chronogolf\.com[^"'\s<]*/i },
  { sys: 'golfnow', name: 'GolfNow', re: /golfnow\.(?:com|co\.uk)[^"'\s<]*/i },
  { sys: 'gora', name: '라쿠텐 GORA', re: /gora\.golf\.rakuten\.co\.jp[^"'\s<]*/i },
  { sys: 'accordia', name: 'アコーディア(자체 예약)', re: /accordiagolf\.com[^"'\s<]*/i },
  { sys: 'pgm', name: 'PGM(자체 예약)', re: /pacificgolf\.co\.jp[^"'\s<]*/i },
  { sys: 'teeitup', name: 'TeeItUp', re: /[\w-]+\.book\.teeitup\.com|teeitup\.com[^"'\s<]*/i },
  { sys: 'foreup', name: 'foreUP', re: /foreupsoftware\.com[^"'\s<]*/i },
  { sys: 'golfgenius', name: 'Golf Genius', re: /golfgenius\.com[^"'\s<]*/i },
  { sys: 'agl', name: 'AGL', re: /\bagl(?:golf)?\.[a-z.]+\/[^"'\s<]*book/i },
];
// 종류는 모르지만 홈페이지 안에 예약 화면으로 가는 링크가 있는 경우
const GENERIC = /href=["']([^"']*(?:tee[-_ ]?time|book[-_ ]?(?:now|online|a[-_ ]?tee)|online[-_ ]?booking|reservation|booking|予約|预订|預約|จองออนไลน์|đặt[-_ ]?sân)[^"']*)["']/i;

export function detect(html, base) {
  for (const s of SYSTEMS) {
    const m = s.re.exec(html);
    if (m) return { sys: s.sys, name: s.name, book: /^https?:/i.test(m[0]) ? m[0] : `https://${m[0].replace(/^\/+/, '')}` };
  }
  const g = GENERIC.exec(html);
  if (g) {
    try {
      const u = new URL(g[1].replace(/&amp;/g, '&'), base);
      if (/^https?:$/.test(u.protocol)) return { sys: 'own', name: '자체 온라인 예약(종류 모름)', book: u.href };
    } catch { /* 링크 모양이 이상하면 넘어감 */ }
  }
  return { sys: '', name: '', book: '' };
}

async function scanOne(url) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,*/*', 'Accept-Language': 'en,ko;q=0.8' }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
    const ct = r.headers.get('content-type') || '';
    if (!r.ok) return { ok: 0, err: `HTTP ${r.status}` };
    if (!/html/i.test(ct)) return { ok: 0, err: `html 아님(${ct.split(';')[0]})` };
    const html = (await r.text()).slice(0, 600000);
    if (/captcha|cf-challenge|challenge-platform|Just a moment\.\.\./i.test(html) && html.length < 30000) return { ok: 0, err: '보안 확인 화면(넘지 않음)' };
    return { ok: 1, final: r.url, ...detect(html, r.url) };
  } catch (e) { return { ok: 0, err: e.name === 'TimeoutError' ? '15초 안에 응답 없음' : e.message.slice(0, 80) }; }
}

async function main() {
  const osm = JSON.parse(fs.readFileSync(OSM, 'utf8'));
  const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { sites: {} };
  const now = Date.now();
  const todo = [];
  for (const v of Object.values(osm.countries)) for (const c of v.courses) {
    if (!c.web) continue;
    const p = prev.sites[c.web];
    if (p && now - Date.parse(p.at) < KEEP_DAYS * 864e5) continue;
    todo.push([c.web, p ? Date.parse(p.at) : 0]);
  }
  const uniq = [...new Map(todo.map((t) => [t[0], t])).values()].sort((a, b) => a[1] - b[1]);
  console.log(`홈페이지 ${uniq.length}곳 확인 시작`);
  const start = Date.now();
  let i = 0, done = 0;
  async function worker() {
    while (i < uniq.length && Date.now() - start < TIME_CAP) {
      const [url] = uniq[i++];
      const r = await scanOne(url);
      prev.sites[url] = { at: new Date().toISOString(), ...r };
      done++;
      if (done % 50 === 0) { console.log(`  ${done}/${uniq.length}`); fs.writeFileSync(OUT, JSON.stringify(prev)); }
      await sleep(300);
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  prev.at = new Date().toISOString();
  fs.writeFileSync(OUT, JSON.stringify(prev));
  const all = Object.values(prev.sites);
  const by = {};
  for (const s of all) by[s.ok ? (s.sys || '예약 흔적 없음') : '열리지 않음'] = (by[s.ok ? (s.sys || '예약 흔적 없음') : '열리지 않음'] || 0) + 1;
  console.log(`이번에 ${done}곳 확인, 전체 ${all.length}곳:`, JSON.stringify(by));
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
