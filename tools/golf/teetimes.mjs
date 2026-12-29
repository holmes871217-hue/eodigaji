// 해외 골프장 공식 예약 시스템의 날짜별 티타임·가격을 모아 app/data/golf-teetimes.json 으로 저장한다.
// 예약 시스템별 공통 수집 모듈: SYSTEMS[sys](src, today) → { cur, url, caddie, cart, days: { 날짜: [칸...] }, stat: { 날짜: [열림, 마감] } }
// 같은 시스템을 쓰는 골프장은 SOURCES 에 한 줄 더하면 된다.
//  - gooddrive: 예약 화면이 쓰는 공개 자료 주소(/booking.data)를 날짜마다 한 번(robots.txt: User-agent * Allow, search=yes)
//  - softcom(Thailand Golf Booking): 골프장이 홈페이지에 걸어 둔 공개 예약 화면(로그인 없이 보이는 시간표·요금표)을 날짜마다 한 번
// 값은 그 시스템이 주는 그대로 쓴다. 모르는 값(카트비 등)은 만들지 않고 비워 둔다.
import fs from 'node:fs';

const OUT = new URL('../../app/data/golf-teetimes.json', import.meta.url);
const UA = 'Mozilla/5.0 (compatible; NolpickTeeTimes/1.0; +https://holmes871217-hue.github.io/eodigaji/)';
// 골프장 id(골픽 자료의 해외 골프장 id) → 예약 시스템
const SOURCES = [
  { id: 'mt-1076738197', sys: 'gooddrive', host: 'royalhills.gooddrive.golf', name: 'Royal Hills Golf Resort & Spa',
    cancel: '온라인 변경·취소 불가. 48시간 전 취소 시 결제 금액만큼 쿠폰(현금 환불 없음).' },
  { id: 'mt-992653204', sys: 'gooddrive', host: 'laemchabanggolf.gooddrive.golf', name: 'Laem Chabang International Country Club', cancel: '' },
  // 판야 인드라: 요금표 https://www.panyagolf.com/rate-en/ (캐디 500฿, 카트 1,000฿/대, 환불 불가, 7일 전까지 1회 변경)
  { id: 'mt-992653132', sys: 'softcom', base: 'https://www.thailandgolfbooking.com/panya/', entry: 'customer-pny.html', code: 'PNYGF', name: 'Panya Indra Golf Club',
    caddie: 500, cart: 1000, cartUnit: '대', days: 150,
    cancel: '환불 불가(대회 등 골프장 사정 시 10일 전 안내 후 변경·환불). 티타임 7일 전까지 1회 변경 가능. 티타임 30분 전 도착, 예약 확인서 출력 지참.' },
  // 같은 SOFTCOM 예약 사이트(thailandgolfbooking.com 첫 화면)에 걸린 골프장. 캐디·카트비는 확인 전이라 비워 둔다.
  // Lam Luk Ka(lamlukka/customer-llk.html)는 다른 형식의 새 예약 화면이라 아직 못 붙임
  { id: 'mt-992654433', sys: 'softcom', base: 'https://thailandgolfbooking.com/gwg/', entry: 'customer-gwg.html', code: 'GWGGF', name: 'Greenwood Golf Club', days: 150, cancel: '' },
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 리액트 라우터 turbo-stream 풀기: 첫 줄은 값 배열, 다음 줄 "P번호:[...]"은 나중에 온 값 */
export function decodeTurbo(text) {
  const lines = text.split('\n').filter(Boolean);
  const arr = JSON.parse(lines[0]);
  for (const l of lines.slice(1)) {
    const m = /^P(\d+):(.*)$/s.exec(l);
    if (!m) continue;
    const base = arr.length;
    arr.push(...JSON.parse(m[2]));
    arr[Number(m[1])] = ['__R', base];
  }
  const memo = new Map();
  const dec = (i) => {
    if (typeof i !== 'number') return i;
    if (i < 0) return i === -7 ? null : undefined;
    if (memo.has(i)) return memo.get(i);
    const v = arr[i];
    if (Array.isArray(v)) {
      if (v[0] === '__R') { const o = dec(v[1]); memo.set(i, o); return o; }
      if (v.length === 2 && typeof v[0] === 'string' && v[0].length === 1 && 'PDYRSZ'.includes(v[0])) { memo.set(i, v[1]); return v[1]; }
      const out = []; memo.set(i, out); for (const x of v) out.push(dec(x)); return out;
    }
    if (v && typeof v === 'object') { const o = {}; memo.set(i, o); for (const [k, x] of Object.entries(v)) o[arr[Number(k.slice(1))]] = dec(x); return o; }
    memo.set(i, v); return v;
  };
  return dec(0);
}


const nextISO = (d) => new Date(Date.parse(`${d}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);
const hhmm = (t) => t.padStart(5, '0');

async function goodDriveDay(host, date) {
  const r = await fetch(`https://${host}/booking.data?date=${date}&hour=all`, { headers: { 'User-Agent': UA, Accept: '*/*' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`${host} ${date} ${r.status}`);
  const d = decodeTurbo(await r.text());
  const lay = d['routes/_public/layout']?.data || {};
  const day = d['routes/_public/booking']?.data?.day || {};
  if (day.date !== date) throw new Error(`요청 날짜 ${date} ≠ 응답 날짜 ${day.date}`); // 요청·응답 날짜가 다르면 버린다
  return { lay, day };
}

async function gooddrive(src, today) {
  const first = await goodDriveDay(src.host, today);
  const lay = first.lay;
  const last = first.day.lastDate || (first.day.dates || []).at(-1) || today;
  const days = {}, stat = {};
  let n = 0;
  for (let date = today; date <= last && n < (src.days || 150); date = nextISO(date), n++) {
    let day;
    try { day = date === today ? first.day : (await goodDriveDay(src.host, date)).day; } catch (e) { console.log('  건너뜀', e.message); continue; }
    const all = day.slots || [];
    const open = all.filter((s) => s.state === 'available' && s.seatsLeft > 0);
    // 값은 1/100 단위(사땅). 관광객 가격 = originalPrice(거주자 할인 전, 없으면 표시가), 거주자 가격 = price
    // 한 칸 = [시각, 남은 자리, 관광객 가격, 거주자 가격, 최소 인원, 캐디 포함(1/0), 코스]
    days[date] = open.map((s) => [s.time, s.seatsLeft, (s.originalPrice ?? s.price) / 100, s.originalPrice != null ? s.price / 100 : null, s.minPlayers || 1, s.caddieIncluded ? 1 : 0, '']);
    stat[date] = [open.length, all.length - open.length];
    await sleep(800); // 상대 서버에 부담 주지 않게 천천히
  }
  const anyLocal = Object.values(days).some((x) => x.some((s) => s[3] != null));
  return {
    cur: lay.currency || null,
    url: `https://${src.host}/booking`, dateParam: 'date',
    caddie: Number.isFinite(lay.caddieFee) ? lay.caddieFee / 100 : null, // 1인 캐디피(현장 결제), 모르면 null
    cart: Number.isFinite(lay.cartFee) ? lay.cartFee / 100 : null, // 모르면 null(현장 결제, 금액 확인 필요)
    maxAdvanceDays: lay.maxAdvanceDays ?? null,
    localRateNote: anyLocal || lay.localRateProof ? '표시가 외에 현지 거주자 가격이 따로 있어요. 태국 거주 증빙이 없으면 관광객 가격을 내요.' : '',
    priceBasis: anyLocal ? '관광객 가격' : '예약 화면 표시가(관광객 적용 여부 확인 필요)',
    days, stat,
  };
}

/** SOFTCOM(Thailand Golf Booking): 공개 예약 화면 → 세션 쿠키 → 날짜별 시간표(초록 칸 = 예약 가능) + 그날 요금표 */
async function softcom(src, today) {
  const jar = new Map();
  const keep = (r) => { for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); } };
  const ck = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const get = async (url, init = {}) => {
    const r = await fetch(url, { ...init, redirect: 'manual', headers: { 'User-Agent': UA, Cookie: ck(), ...(init.headers || {}) }, signal: AbortSignal.timeout(30000) });
    keep(r);
    if (r.status >= 300 && r.status < 400) return get(new URL(r.headers.get('location'), url).href);
    if (!r.ok) throw new Error(`${url} ${r.status}`);
    return r.text();
  };
  // 1) 골프장이 링크한 예약 시작 화면의 숨은 입력값으로 공개 예약 세션을 연다(로그인 아님)
  const entry = await get(src.base + src.entry);
  const form = Object.fromEntries([...entry.matchAll(/name="([^"]+)"\s+value="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  const action = /action="([^"]+)"/.exec(entry)?.[1];
  if (!action || !form.cbcode) throw new Error('예약 시작 화면 형식이 바뀜');
  await get(src.base + action, { method: 'POST', body: new URLSearchParams(form).toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  const days = {}, stat = {};
  let date = today;
  for (let i = 0; i < (src.days || 150); i++, date = nextISO(date)) {
    const [y, m, d] = date.split('-');
    let html;
    try { html = await get(`${src.base}individualbooking/TeetimesResults2.aspx?show_covid=show&date=${d}/${m}/${y}`); } catch (e) { console.log('  건너뜀', e.message); continue; }
    const text = html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    // 요청 날짜 확인: 화면 제목 "Saturday, December 19, 2026"
    const want = new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
    if (!text.includes(want)) { console.log('  날짜 불일치', date); continue; }
    // 요금표: [Night Golf 앞] 시간대들 + Visitor 줄 값 / [Night Golf 뒤] 시간대 + 패키지(그린피+캐디+카트)
    const [dayPart, nightPart = ''] = text.split('Night Golf');
    const bands = [...dayPart.matchAll(/(\d{2}:\d{2}) - (\d{2}:\d{2})/g)].map((x) => [x[1], x[2]]);
    const num = (x) => Number(x.replace(/,/g, ''));
    // 판야형: 시간대들을 먼저 쓰고 "Visitor 4,800 ฿ 1,600 ฿" 한 줄 / 그린우드형: 시간대마다 "Guest 1,800 ฿"(Visitor 줄 없음)
    let vis = /Visitor((?:\s*[\d,]+\s*฿)+)/.exec(dayPart)?.[1].match(/[\d,]+/g)?.map(num) || [];
    if (!vis.length) {
      const ms = [...dayPart.matchAll(/(\d{2}:\d{2}) - (\d{2}:\d{2})/g)];
      vis = ms.map((x, k) => { const seg = dayPart.slice(x.index, ms[k + 1]?.index ?? dayPart.length); const g = /Guest\s*([\d,]+)\s*฿/.exec(seg); return g ? num(g[1]) : 0; });
    }
    const nb = /(\d{2}:\d{2}) - (\d{2}:\d{2})/.exec(nightPart);
    const pack = /Package Greenfee\+Caddie\+Cart\s*([\d,]+)/.exec(nightPart)?.[1];
    const priceAt = (t) => {
      const k = bands.findIndex(([a, b]) => t >= a && t <= b);
      if (k >= 0 && vis[k]) return [vis[k], 0];
      if (nb && pack && t >= nb[1] && t <= nb[2]) return [Number(pack.replace(/,/g, '')), 1];
      return [null, 0];
    };
    const open = new Map(); let closed = 0;
    for (const x of html.matchAll(new RegExp(`id='${src.code}([A-Z])(\\d{8})(\\d{4})\\d'\\s+class='(\\w+)'`, 'g'))) {
      if (x[2] !== date.replace(/-/g, '')) continue;
      if (x[4] !== 'tTimeCells') { closed++; continue; }
      const t = `${x[3].slice(0, 2)}:${x[3].slice(2)}`;
      open.set(t, (open.get(t) || '') + x[1]);
    }
    days[date] = [...open].sort().map(([t, courses]) => { const [p, inc] = priceAt(t); return [hhmm(t), null, p, null, null, inc, courses]; }).filter((s) => s[2] != null);
    stat[date] = [days[date].length, closed];
    await sleep(1000);
  }
  return {
    cur: 'THB', url: src.base + src.entry, dateParam: '',
    caddie: src.caddie ?? null, cart: src.cart ?? null, cartUnit: src.cartUnit || '',
    maxAdvanceDays: null,
    localRateNote: '',
    priceBasis: '관광객(Visitor) 온라인 요금',
    days, stat,
  };
}

const SYSTEMS = { gooddrive, softcom };

const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10); // 태국 날짜 기준
const out = { v: 2, at: new Date().toISOString(), courses: {} };
let prev = null;
try { prev = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { /* 처음 */ }
const only = process.argv[2];
for (const src of SOURCES) {
  if (only && src.id !== only) { if (prev?.courses?.[src.id]) out.courses[src.id] = prev.courses[src.id]; continue; }
  try {
    console.log('티타임', src.name, `(${src.sys})`);
    const r = await SYSTEMS[src.sys](src, today);
    const n = Object.values(r.days).reduce((s, x) => s + x.length, 0);
    const c = Object.values(r.stat).reduce((s, x) => s + x[1], 0);
    console.log(`  ${Object.keys(r.days).length}일 · 열린 티타임 ${n}개 · 마감 ${c}칸`);
    if (!Object.keys(r.days).length) throw new Error('하루도 못 받음');
    out.courses[src.id] = { sys: src.sys, name: src.name, cancel: src.cancel || '', ...r, at: out.at };
  } catch (e) {
    console.log('  실패', e.message);
    if (prev?.courses?.[src.id]) out.courses[src.id] = { ...prev.courses[src.id], stale: true }; // 실패하면 지난 자료(수집 시각 그대로, 오래됨 표시)
  }
}
fs.writeFileSync(OUT, JSON.stringify(out));
console.log('저장', OUT.pathname);
