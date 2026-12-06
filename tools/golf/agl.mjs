// AGL OTA API(TIGER GDS, 문서 https://api-doc.tigergds.com/reference · https://agl-ota-api-v2.apidocumentation.com/reference)로
// 해외 골프장 목록·상세·날짜별 티타임 4인 가격을 모아 tools/golf/data/agl.json 으로 저장한다.
// 2026-12-06 운영자가 OpenAPI 명세(v2.0)를 줌. 제휴로 받는 열쇠 두 개가 있어야 한다(없으면 아무것도 안 하고 끝남):
//   AGL_API_KEY   → 머리글 Authorization (값 그대로 보냄. "Bearer …" 형식인지는 열쇠를 받을 때 확인 — 확실하지 않음)
//   AGL_CLIENT_ID → 머리글 clientId
//   AGL_BASE      → 기본 https://gw-ota.tigergds.com (운영). 시험 서버는 https://ac-gw-ota.tigergds.com
// 읽기만 한다(코드·골프장·티타임). 예약·결제(/v2/reservation*)는 운영자 승인 전에는 부르지 않는다.
// 열쇠 값은 출력하지 않는다.
// 실행: node tools/golf/agl.mjs [--countries=Thailand,Vietnam] [--max=50]
import fs from 'node:fs';
import { refDates } from './gora.mjs';

const OUT = new URL('./data/agl.json', import.meta.url);
const BASE = process.env.AGL_BASE || 'https://gw-ota.tigergds.com';
const KEY = process.env.AGL_API_KEY || '';
const CID = process.env.AGL_CLIENT_ID || '';
const TTL = 7 * 864e5; // 골프장 상세는 7일마다
const BUDGET_MS = 30 * 60e3;
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
// 놀픽 해외 골프 나라(영어 이름으로 AGL 나라 코드를 찾는다). 미국 본토는 제외(기획서), 괌은 포함
const WANT = (arg('countries') || 'Thailand,Vietnam,Philippines,Malaysia,Indonesia,Japan,Taiwan,Guam,Singapore,Brunei,Australia,New Zealand,Cambodia,Laos,China').split(',').map((s) => s.trim().toLowerCase());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);

async function api(path, q = {}) {
  const u = new URL(path, BASE);
  for (const [k, v] of Object.entries(q)) if (v != null && v !== '') u.searchParams.set(k, v);
  for (let k = 0; k < 3; k++) {
    try {
      const r = await fetch(u, { headers: { Authorization: KEY, clientId: CID, Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
      const j = await r.json().catch(() => null);
      if (r.ok && j?.status === 'ok') return j.data || {};
      if (r.status === 401 || r.status === 403) throw Object.assign(new Error(`인증 거절(${r.status}) — 열쇠·clientId 확인 필요`), { fatal: true });
      if (j?.status && j.status !== 'ok') throw Object.assign(new Error(`AGL ${j.status} ${j.statusDescription || ''}`.trim()), { fatal: r.status === 400 });
    } catch (e) { if (e.fatal) throw e; }
    await sleep(1500 * (k + 1));
  }
  throw new Error(`AGL 응답 없음 ${path}`);
}
const txt = (m) => (m && typeof m === 'object' ? m.ko || m.en || Object.values(m).find(Boolean) || '' : String(m || ''));
const plain = (h) => String(h || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').trim();

/**
 * 티타임 하나의 4인 1인 가격(원). amountType 이 teeTimeSumAmount 면 4인 합계로 보고 4로 나누고, teeTimeAmount 면 1인 값으로 본다.
 * (명세에 두 값의 뜻이 적혀 있지 않아 이름으로 판단 — 열쇠를 받으면 실제 예약 화면 값과 한 번 맞춰 볼 것. 확실하지 않음)
 */
export function perPerson4(t, cur = 'KRW') {
  const a = (t.amounts || []).find((x) => Number(x.groupSize) === 4) || null;
  const m = a?.amount;
  if (!m || m.currency !== cur) return null;
  const v = Number.isFinite(m.amountCents) ? m.amountCents / 100 : Number(m.amount);
  if (!(v > 0)) return null;
  return Math.round(m.amountType === 'teeTimeSumAmount' ? v / 4 : v);
}
const band = (hhmm) => { const h = Number(String(hhmm).slice(0, 2)); return h < 11 ? '오전' : h < 15 ? '오후' : h < 18 ? '트와일라잇' : '야간'; };

/** 하루치 openTeeTimes → { pp(최저 1인), n(4인 가능 티타임 수), bands:[[대, 처음, 끝, 최저, 개수]], now(즉시 확정 있음) } */
export function daySummary(data) {
  const by = new Map();
  let n = 0, now = false;
  for (const c of data?.courses || []) for (const t of c.teeTimes || []) {
    if (Array.isArray(t.acceptedGroupSizes) && t.acceptedGroupSizes.length && !t.acceptedGroupSizes.includes(4)) continue;
    const pp = perPerson4(t);
    const at = String(t.teeTimeAt || '').slice(0, 5);
    if (!pp || !/^\d\d:\d\d$/.test(at)) continue;
    n++; if (t.confirmationType === 'immediate') now = true;
    const b = band(at), o = by.get(b);
    if (!o) by.set(b, [b, at, at, pp, 1]);
    else { o[1] = at < o[1] ? at : o[1]; o[2] = at > o[2] ? at : o[2]; o[3] = Math.min(o[3], pp); o[4]++; }
  }
  const bands = ['오전', '오후', '트와일라잇', '야간'].map((b) => by.get(b)).filter(Boolean);
  return bands.length ? { pp: Math.min(...bands.map((b) => b[3])), n, bands, now } : null;
}

async function main() {
  if (!KEY || !CID) { log('AGL 열쇠(AGL_API_KEY·AGL_CLIENT_ID)가 없어 건너뜀 — 저장본 유지'); return; }
  const cache = (() => { try { return JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { return { clubs: {}, tee: {} }; } })();
  const t0 = Date.now();
  // 1) 나라 코드
  const { countries = [] } = await api('/v2/codes/countries');
  const cc = countries.filter((c) => WANT.includes(String(c.name?.en || '').toLowerCase()));
  log(`AGL 나라 ${countries.length}개 중 대상 ${cc.length}개: ${cc.map((c) => c.name?.en).join(', ')}`);
  if (!cc.length) return;
  // 2) 골프장 목록(최저가·통화·인원)
  const { golfClubs = [] } = await api('/v2/golfClubs', { language: 'ko', currency: 'KRW', codeType: 'country', codeValues: cc.map((c) => c.id).join(',') });
  const clubs = golfClubs.filter((g) => g.category !== 'package').slice(0, Number(arg('max')) || Infinity);
  log(`AGL 골프장 ${golfClubs.length}곳(패키지 빼고 ${clubs.length}곳)`);
  // 3) 상세(좌표·포함 항목) — 7일 지난 것만
  let fresh = 0;
  for (const g of clubs) {
    const old = cache.clubs[g.id];
    if (old && Date.now() - old.at < TTL) { Object.assign(old, { minPrice: g.minPrice, minPriceDate: g.minPriceDate }); continue; }
    if (Date.now() - t0 > BUDGET_MS / 2) break;
    try {
      const { golfClub: d = {} } = await api('/v2/golfClub', { language: 'ko', currency: 'KRW', golfClubId: g.id });
      const det = d.informationDetails || {}, inf = d.information || {};
      cache.clubs[g.id] = {
        at: Date.now(), id: g.id, ko: d.name?.ko || g.name?.ko || '', en: d.name?.en || g.name?.en || '',
        img: (d.thumbnailImages || g.thumbnailImages || []).slice(0, 4), cur: g.currency || 'KRW',
        minPrice: g.minPrice ?? null, minPriceDate: g.minPriceDate || '', tz: g.timezone || '',
        lat: Number(det.latitude) || null, lng: Number(det.longitude) || null,
        holes: det.cntHoles || null, par: det.par || null, tel: det.telephone || '', web: det.homepageURL || '',
        addr: txt(det.address), inc: plain(txt(inf.includedItems)).slice(0, 400), exc: plain(txt(inf.excludedItems)).slice(0, 400),
        cancel: plain(txt(inf.cancellationPolicy)).slice(0, 400), sizes: g.acceptedGroupSizes || [],
      };
      fresh++;
    } catch (e) { if (e.fatal) throw e; log('  상세 실패', g.id, e.message); }
    await sleep(300);
  }
  // 4) 기준일 2개(teeprices 와 같은 날)의 티타임 — 매번 새로
  const dates = refDates();
  let days = 0;
  const live = new Set(clubs.map((g) => g.id));
  for (const id of Object.keys(cache.clubs)) if (!live.has(id)) { delete cache.clubs[id]; delete cache.tee[id]; }
  for (const g of clubs) {
    if (Date.now() - t0 > BUDGET_MS) { log('시간 한도 — 나머지는 다음 실행 때'); break; }
    const row = {};
    for (const d of dates) {
      try { const s = daySummary(await api('/v2/teeTime/openTeeTimes', { golfClubId: g.id, openDate: d, language: 'ko', currency: 'KRW' })); if (s) { row[d] = s; days++; } } catch (e) { if (e.fatal) throw e; }
      await sleep(300);
    }
    cache.tee[g.id] = { at: new Date().toISOString(), days: row };
  }
  cache.at = new Date().toISOString(); cache.base = BASE; cache.dates = dates;
  cache.src = 'AGL OTA API v2(TIGER GDS)';
  fs.mkdirSync(new URL('./data/', import.meta.url), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(cache));
  log(`AGL 상세 새로 ${fresh}곳 · 기준일 ${dates.join(', ')} 티타임 있는 날 ${days}건 · 좌표 있는 골프장 ${Object.values(cache.clubs).filter((c) => c.lat).length}곳`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try { await main(); } catch (e) { console.log('AGL 수집 멈춤:', e.message, '— 저장본 유지'); }
}
