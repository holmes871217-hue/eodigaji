// 해외 골프 숙소 실시간 가격·사진·평점 모으기(트리바고 공개 서버, 로그인 없음)
//  - 트리바고는 부킹닷컴·아고다·Trip.com·에어비앤비 등 여러 예약 사이트 가격을 한 번에 보여 준다 → 사이트끼리 서로 비교해 이상한 값은 뺀다.
//  - 트리바고 좌표 검색은 반경 약 2.5km 만 본다. 그래서 "골프장마다 가장 가까운 숙소 5곳"(golf-stays.json) 자리를 2km 칸으로 묶어 칸마다 한 번씩 찾는다.
//  - 기준 날짜: 오늘(한국)부터 14일 뒤 이후 첫 목요일 체크인, 3박(목~일), 어른 2명, 방 1개. 앱은 1박 값 × 사용자 박수로 계산하고,
//    예약 링크에는 사용자 날짜·인원을 넣어 그 날짜 가격을 다시 보게 한다.
//  - 하루 3번(.github/workflows/stays-live.yml). 40분 넘게 걸리면 멈추고, 다음 번에는 오래된 칸부터 찾는다.
// 실행: node tools/golf/stays-trivago.mjs [--limit N]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CACHE = path.join(ROOT, 'tools/golf/data/stays-trivago.json');
const OUT = path.join(ROOT, 'app/data/golf-stays-live.json');
const MCP = 'https://mcp.trivago.com/mcp';
const PH_BASE = 'https://imgcy.trivago.com/c_fill,d_dummy.jpeg,e_sharpen:60,f_auto,h_267,q_40,w_400/'; // 사진 주소 공통 앞부분(파일 크기 줄이기)
const TIME_CAP = 40 * 60 * 1000;
const WORKERS = 3;
const KEEP_H = 72; // 이번에 못 찾은 숙소도 72시간까지는 지난 값을 쓴다(그 뒤엔 뺀다)
const args = process.argv.slice(2);
const LIMIT = args.includes('--limit') ? Number(args[args.indexOf('--limit') + 1]) : Infinity;
const t0 = Date.now();
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const read = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const km = (a, b) => { const R = 6371, r = Math.PI / 180; const dLa = (b.lat - a.lat) * r, dLo = (b.lng - a.lng) * r; const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };

// ── 기준 날짜
function refDates() {
  const now = new Date(Date.now() + 9 * 3600e3); // 한국 날짜
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 14));
  while (d.getUTCDay() !== 4) d.setUTCDate(d.getUTCDate() + 1);
  const out = new Date(d); out.setUTCDate(out.getUTCDate() + 3);
  const f = (x) => x.toISOString().slice(0, 10);
  return { checkin: f(d), checkout: f(out), nights: 3, adults: 2, rooms: 1 };
}

// ── 찾을 칸 만들기
const NOT_LODGING = /cafe|café|coffee|restaurant|kitchen|bistro|bar\b|massage|market|shop|คาเฟ่|ร้านอาหาร|กาแฟ|카페|식당/i;
export function buildCells() {
  const golf = read(path.join(ROOT, 'app/data/golf.json'), {});
  const st = read(path.join(ROOT, 'app/data/golf-stays.json'), { hotels: [] });
  const hotels = st.hotels.map(([id, n, lat, lng]) => ({ id, n, lat, lng })).filter((h) => h.n && !NOT_LODGING.test(h.n));
  const courses = (golf.courses || []).filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lng));
  const pick = new Map();
  for (const c of courses) {
    const near = hotels.map((h) => ({ h, d: km(h, c) })).filter((x) => x.d <= 60).sort((a, b) => a.d - b.d).slice(0, 5);
    for (const x of near) pick.set(x.h.id, x.h);
    // 골프장 바로 옆(트리바고에만 있는 리조트)도 찾도록 골프장 자리도 넣는다
    pick.set(`c:${c.id}`, { id: `c:${c.id}`, lat: c.lat, lng: c.lng });
  }
  const cells = [];
  for (const h of pick.values()) {
    if (cells.some((c) => km(c, h) < 2)) continue;
    cells.push({ key: `${h.lat.toFixed(3)},${h.lng.toFixed(3)}`, lat: h.lat, lng: h.lng });
  }
  return cells;
}

// ── 트리바고 서버 부르기(MCP: JSON-RPC)
let sid = null;
async function rpc(body, retry = true) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'User-Agent': 'nolpick-golf/1.0 (informational, non-commercial)' };
  if (sid) headers['mcp-session-id'] = sid;
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 30000);
  try {
    const r = await fetch(MCP, { method: 'POST', headers, body: JSON.stringify(body), signal: ctl.signal });
    if (r.headers.get('mcp-session-id')) sid = r.headers.get('mcp-session-id');
    const txt = await r.text();
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    if (!txt) return null;
    if (txt.startsWith('{')) return JSON.parse(txt);
    const last = txt.split('\n').filter((l) => l.startsWith('data: ')).pop();
    return last ? JSON.parse(last.slice(6)) : null;
  } catch (e) {
    if (!retry) throw e;
    await new Promise((s) => setTimeout(s, 3000));
    if (/HTTP 4/.test(e.message)) { sid = null; await init(); }
    return rpc(body, false);
  } finally { clearTimeout(tm); }
}
async function init() {
  sid = null;
  await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'nolpick', version: '1' } } }, false);
  await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, false).catch(() => {});
}
let rid = 10;
async function search(cell, ref) {
  const j = await rpc({ jsonrpc: '2.0', id: rid++, method: 'tools/call', params: { name: 'trivago-accommodation-radius-search', arguments: { latitude: cell.lat, longitude: cell.lng, arrival: ref.checkin, departure: ref.checkout, adults: ref.adults, rooms: ref.rooms, currency: 'KRW', country: 'KR', language: 'KO_KR' } } });
  if (j?.error) throw new Error(j.error.message || 'rpc error');
  const sc = j?.result?.structuredContent;
  if (sc?.error) return []; // "No accommodations found" 등: 그 칸엔 숙소 없음
  return sc?.accommodations || [];
}

// ── 결과 정리 + 가격 서로 비교
const num = (s) => { const n = Number(String(s ?? '').replace(/[^\d.]/g, '')); return Number.isFinite(n) ? n : 0; };
const ATTR = { freeCancellation: 'f', breakfastIncluded: 'b', payAtProperty: 'p' };
export function cleanAcc(a, nights) {
  const deals = (a.deals || []).map((d) => ({
    v: String(d.advertiser || '').trim(),
    n: Math.round(num(d.price_per_stay) / nights) || num(d.price_per_night),
    fl: (d.price_attributes || []).map((x) => ATTR[x.id]).filter(Boolean).join(''),
  })).filter((d) => d.v && d.n > 0);
  // 같은 사이트가 여러 번 나오면 싼 것 하나만
  const byV = new Map(); for (const d of deals) if (!byV.has(d.v) || byV.get(d.v).n > d.n) byV.set(d.v, d);
  let list = [...byV.values()].sort((x, y) => x.n - y.n);
  // 서로 비교: 사이트가 2곳 이상인데 가장 싼 값이 나머지 가운데값의 절반도 안 되면 잘못된 값일 수 있어 뺀다
  let dropped = 0;
  if (list.length >= 2) {
    const rest = list.slice(1).map((d) => d.n); const mid = rest[Math.floor(rest.length / 2)];
    while (list.length >= 2 && list[0].n < mid * 0.5) { list.shift(); dropped++; }
  }
  const lat = Number(a.latitude), lng = Number(a.longitude);
  if (!a.accommodation_id || !a.accommodation_name || !Number.isFinite(lat) || !Number.isFinite(lng) || !list.length) return null;
  return {
    id: String(a.accommodation_id), n: String(a.accommodation_name).trim(), lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5,
    st: Number(a.hotel_rating) || 0, s: num(a.review_rating) || 0, c: num(a.review_count) || 0,
    ph: String(a.main_image || ''), deals: list.slice(0, 5), dropped,
  };
}

// ── 앱 숙소(부킹닷컴·구글)와 같은 곳 짝짓기: 150m 안 + 이름 낱말 겹침, 또는 60m 안
const words = (s) => new Set(String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 3 && !/^(hotel|resort|the|and|bangkok|airport|suvarnabhumi|residence|boutique|spa)$/.test(w)));
function matchBase(items) {
  const st = read(path.join(ROOT, 'app/data/golf-stays.json'), { hotels: [] });
  const base = st.hotels.map(([id, n, lat, lng]) => ({ id, n, lat, lng }));
  const grid = new Map(); const gk = (la, ln) => `${Math.round(la * 100)},${Math.round(ln * 100)}`;
  for (const b of base) { const k = gk(b.lat, b.lng); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(b); }
  const used = new Set();
  for (const it of items) {
    const near = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) near.push(...(grid.get(gk(it.lat + i / 100, it.lng + j / 100)) || []));
    const w = words(it.n);
    let best = null, bd = Infinity;
    for (const b of near) {
      if (used.has(b.id)) continue;
      const d = km(it, b) * 1000; const same = [...words(b.n)].some((x) => w.has(x));
      if ((d <= 150 && same) || d <= 60) if (d < bd) { bd = d; best = b; }
    }
    it.bid = best ? best.id : '';
    if (best) used.add(best.id);
  }
}

async function main() {
  const ref = refDates();
  const cache = read(CACHE, { cells: {}, items: {} });
  // 기준 날짜가 바뀌면 지난 가격은 날짜가 달라 버린다(숙소 정보는 다음 수집에서 다시 채운다)
  if (cache.checkin && cache.checkin !== ref.checkin) { log(`기준 날짜 바뀜 ${cache.checkin} → ${ref.checkin}: 지난 가격 비움`); cache.items = {}; cache.cells = {}; }
  cache.checkin = ref.checkin; cache.checkout = ref.checkout;
  const cells = buildCells().sort((a, b) => (cache.cells[a.key] || 0) - (cache.cells[b.key] || 0)).slice(0, LIMIT);
  log(`기준 ${ref.checkin}~${ref.checkout} ${ref.nights}박 · 칸 ${cells.length}곳`);
  await init();
  let done = 0, got = 0, fail = 0, empty = 0, dropped = 0; let stop = false;
  const queue = [...cells];
  async function worker() {
    while (queue.length && !stop) {
      if (Date.now() - t0 > TIME_CAP) { stop = true; break; }
      const cell = queue.shift();
      try {
        const list = await search(cell, ref);
        if (!list.length) empty++;
        for (const a of list) { const it = cleanAcc(a, ref.nights); if (!it) continue; dropped += it.dropped; cache.items[it.id] = { ...it, t: Date.now() }; got++; }
        cache.cells[cell.key] = Date.now();
      } catch (e) { fail++; if (fail <= 5) log('실패', cell.key, e.message); }
      done++;
      if (done % 50 === 0) log(`${done}/${cells.length} · 숙소 ${got} · 빈 칸 ${empty} · 실패 ${fail}`);
      await new Promise((s) => setTimeout(s, 300));
    }
  }
  await Promise.all(Array.from({ length: WORKERS }, worker));
  // 오래된 값 정리
  const now = Date.now();
  for (const [k, v] of Object.entries(cache.items)) if (now - v.t > KEEP_H * 3600e3) delete cache.items[k];
  cache.at = new Date().toISOString();
  cache.stat = { cells: cells.length, done, got, empty, fail, dropped, min: Math.round((now - t0) / 60000) };
  fs.writeFileSync(CACHE, JSON.stringify(cache));
  // 앱용
  const items = Object.values(cache.items);
  matchBase(items);
  const out = {
    v: 1, at: cache.at, src: 'trivago', checkin: ref.checkin, checkout: ref.checkout, nights: ref.nights, adults: ref.adults, rooms: ref.rooms,
    // [트리바고 id, 이름, 위도, 경도, 평점(10점), 후기 수, 성급, 사진, 같은 앱 숙소 id, 확인 시각(초), [[사이트, 1박 원, 조건(f 무료취소·b 조식·p 현장결제)]...]]
    phBase: PH_BASE,
    hotels: items.map((x) => [x.id, x.n, x.lat, x.lng, x.s, x.c, x.st, x.ph.startsWith(PH_BASE) ? x.ph.slice(PH_BASE.length) : x.ph, x.bid, Math.round(x.t / 1000), x.deals.map((d) => [d.v, d.n, d.fl])]),
  };
  fs.writeFileSync(OUT, JSON.stringify(out));
  log(`끝: 칸 ${done}/${cells.length} · 숙소 ${items.length}곳(앱 숙소와 짝 ${items.filter((x) => x.bid).length}) · 빈 칸 ${empty} · 실패 ${fail} · 이상값 뺌 ${dropped} · ${cache.stat.min}분`);
  if (done && fail / done > 0.5) { console.error('실패가 절반 넘음 — 트리바고 서버 응답 확인 필요'); process.exitCode = 1; }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
