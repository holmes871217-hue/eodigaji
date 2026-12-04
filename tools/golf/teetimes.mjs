// 해외 골프장 공식 예약 시스템의 날짜별 티타임·가격을 모아 app/data/golf-teetimes.json 으로 저장한다.
// 지금은 Good Drive(로열 힐스) 한 곳. 같은 시스템 골프장은 SOURCES 에 한 줄 더하면 된다.
// 예약 화면이 쓰는 공개 자료 주소(/booking.data)를 날짜마다 한 번씩만 부른다(robots.txt: User-agent * Allow, search=yes).
// 값은 그 시스템이 주는 그대로 쓴다. 모르는 값(카트비 등)은 만들지 않고 비워 둔다.
import fs from 'node:fs';

const OUT = new URL('../../app/data/golf-teetimes.json', import.meta.url);
const UA = 'Mozilla/5.0 (compatible; NolpickTeeTimes/1.0; +https://holmes871217-hue.github.io/eodigaji/)';
// 골프장 id(골픽 자료의 해외 골프장 id) → 예약 시스템
const SOURCES = [
  { id: 'mt-1076738197', sys: 'gooddrive', host: 'royalhills.gooddrive.golf', name: 'Royal Hills Golf Resort & Spa' },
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

async function goodDriveDay(host, date) {
  const r = await fetch(`https://${host}/booking.data?date=${date}&hour=all`, { headers: { 'User-Agent': UA, Accept: '*/*' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`${host} ${date} ${r.status}`);
  const d = decodeTurbo(await r.text());
  const lay = d['routes/_public/layout']?.data || {};
  const day = d['routes/_public/booking']?.data?.day || {};
  if (day.date !== date) throw new Error(`요청 날짜 ${date} ≠ 응답 날짜 ${day.date}`); // 요청·응답 날짜가 다르면 버린다
  return { lay, day };
}

async function goodDrive(src, today) {
  const first = await goodDriveDay(src.host, today);
  const cur = first.lay.currency || null;
  // 예약 가능한 마지막 날(lastDate)까지 하루씩
  const dates = [];
  const last = first.day.lastDate || (first.day.dates || []).at(-1) || today;
  for (let d = today; d <= last; d = new Date(Date.parse(`${d}T00:00:00Z`) + 864e5).toISOString().slice(0, 10)) dates.push(d);
  const days = {};
  for (const date of dates) {
    let day;
    try { day = date === today ? first.day : (await goodDriveDay(src.host, date)).day; } catch (e) { console.log('  건너뜀', e.message); continue; }
    // 값은 1/100 단위(사땅). 관광객 가격 = originalPrice(현지 거주자 할인 전), 거주자 가격 = price
    // 한 칸 = [시각, 남은 자리, 관광객 가격, 거주자 가격, 최소 인원, 캐디 포함(1/0)]
    days[date] = (day.slots || []).filter((s) => s.state === 'available' && s.seatsLeft > 0).map((s) => [
      s.time, s.seatsLeft, (s.originalPrice ?? s.price) / 100, s.price / 100, s.minPlayers || 1, s.caddieIncluded ? 1 : 0,
    ]);
    await sleep(800); // 상대 서버에 부담 주지 않게 천천히
  }
  return {
    sys: 'gooddrive', name: src.name, cur,
    url: `https://${src.host}/booking`,
    caddie: Number.isFinite(first.lay.caddieFee) ? first.lay.caddieFee / 100 : null, // 1인 캐디피(현장 결제)
    cart: Number.isFinite(first.lay.cartFee) ? first.lay.cartFee / 100 : null, // 모르면 null(현장 결제, 금액 확인 필요)
    maxAdvanceDays: first.lay.maxAdvanceDays ?? null,
    localRateNote: '현지 거주자 가격은 태국 거주 증빙이 있어야 적용돼요(없으면 관광객 가격).',
    cancel: '온라인 변경·취소 불가. 48시간 전 취소 시 결제 금액만큼 쿠폰(현금 환불 없음).',
    days,
  };
}

const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10); // 태국 날짜 기준
const out = { v: 1, at: new Date().toISOString(), courses: {} };
let prev = null;
try { prev = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { /* 처음 */ }
for (const src of SOURCES) {
  try {
    console.log('티타임', src.name);
    const r = await goodDrive(src, today);
    const n = Object.values(r.days).reduce((s, x) => s + x.length, 0);
    console.log(`  ${Object.keys(r.days).length}일 · 티타임 ${n}개`);
    out.courses[src.id] = { ...r, at: out.at };
  } catch (e) {
    console.log('  실패', e.message);
    if (prev?.courses?.[src.id]) out.courses[src.id] = prev.courses[src.id]; // 실패하면 지난 자료를 그대로(수집 시각도 그대로)
  }
}
fs.writeFileSync(OUT, JSON.stringify(out));
console.log('저장', OUT.pathname);
