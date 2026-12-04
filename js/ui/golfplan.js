// 해외 골프 여행 계획(찜 → 여행 계획 창)
// 처음 계획하는 사람의 생각 순서대로:
//  ① 지역·골프장(지도와 공항↔골프장 차 시간) ② 라운딩 일정(날짜·티타임) ③ 항공권(출국·귀국)
//  ④ 숙소(공항·골프장 이동 기준, 이유 표시) ⑤ 비용·예약 ⑥ 최종 일정(날짜별 경로 지도)
// 칸마다 고른 결과를 한 줄 요약으로 보여 주고, 누를 때만 펼친다. 어느 칸이든 언제든 바꿀 수 있다.
// 결제는 앱 안에서 하지 않는다. 확인 안 된 값은 만들지 않고 "확인 필요"로 둔다.
import { esc, datePill } from './util.js';
import { won, fareOf } from '../core/golf.js';
import { formatMin } from '../core/geo.js';
import { staysFor, airportPoint } from '../core/stays.js';
import { teeTimesOf, slotOf } from '../core/teetimes.js';
import { routeOf, legMin, tableOf } from '../core/route.js';
import { abroadTrip, pickPlan, mdw, flightSig, courseTitle, AIRLINES, nextDay, arrDate, flyLinks, LETTERS, addDays } from './golf.js';
import { todayISO } from '../core/dates.js';

const ROUND_MIN = 300; // 18홀 라운딩 + 식사·샤워 예상(5시간)
const BEFORE_TEE = 40; // 티타임 전 골프장 도착 여유
const AIRPORT_BEFORE = 180; // 국제선 출발 3시간 전 공항 도착
const ARRIVAL_MIN = 90; // 입국 심사·짐 찾기
const MODES = [['value', '가성비'], ['cheap', '최저가'], ['easy', '편의성']];
const DOW = '일월화수목금토';
const toMin = (hm) => { const [h, m] = String(hm || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
const hmOf = (min) => { const m = ((Math.round(min) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const dayDiff = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 864e5);
/** '2026-12-18' → '12월 18일(금)' */
const kd = (iso) => { const d = new Date(`${iso}T00:00:00Z`); return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일(${DOW[d.getUTCDay()]})`; };
/** '2026-12-18' → '2026년 12월 18일(금)' */
const kdy = (iso) => `${iso.slice(0, 4)}년 ${kd(iso)}`;

/** 여행 계획 값(앱을 닫아도 남는다: store.js 가 저장) */
export function planOf(state) {
  const g = state.ui.golf;
  g.plan ||= {};
  const P = g.plan;
  P.tt ||= {}; P.when ||= {}; P.book ||= {}; P.open ||= {}; P.skip ||= {};
  if (!MODES.some(([k]) => k === P.mode)) P.mode = 'value';
  if (!(P.pax >= 1 && P.pax <= 8)) P.pax = 2;
  return P;
}

/** 찜한 골프장 중 이번 여행에 넣은 곳(빼 둔 곳은 찜에는 남는다) */
function planRows(state, data) {
  const P = planOf(state);
  const { trip, rows } = pickPlan(state, data);
  return { trip, all: rows, rows: rows.filter((r) => !P.skip[r.c.id] && r.n > 0) };
}

/** 라운딩 목록: 골프장마다 횟수만큼, 날짜는 출국 다음 날부터 자동 배분(사용자가 바꾼 날짜가 있으면 그 날) */
function schedule(state, rows, trip) {
  const P = planOf(state);
  const days = [];
  for (let d = trip.dep; d <= trip.ret; d = nextDay(d)) days.push(d);
  const auto = days.slice(1).length ? days.slice(1) : days;
  const out = [];
  let i = 0;
  for (const { c, n } of rows) {
    for (let k = 0; k < n; k++, i++) {
      const key = `${c.id}#${k}`;
      const date = days.includes(P.when[key]) ? P.when[key] : auto[i % auto.length];
      out.push({ c, k, key, date });
    }
  }
  return { days, rounds: out };
}

/** 공식 티타임: 그날 열린 시간, 고른 시간(없으면 기준에 맞춘 추천), 1인 비용(원) */
function teeOf(state, data, r, mode, notBefore = null) {
  const P = planOf(state);
  const tt = teeTimesOf(r.c.id);
  const rate = tt ? data?.fx?.perUnit?.[tt.cur] || null : null;
  const krw = (v) => (rate && Number.isFinite(v) ? Math.round(v * rate) : null);
  const base = { tt, rate, krw, slots: [], slot: null, auto: false, perKrw: null, per: null, status: tt ? 'none' : 'noapi' };
  if (!tt) return base;
  const stat = tt.stat?.[r.date];
  const slots = (tt.days?.[r.date] || []).map(slotOf);
  if (!(r.date in (tt.days || {}))) return { ...base, status: 'notopen' }; // 아직 예약이 안 열린 날(또는 못 받은 날)
  if (!slots.length) return { ...base, status: stat && stat[1] ? 'full' : 'none' }; // 모두 마감
  const usable = notBefore == null ? slots : slots.filter((x) => toMin(x.t) >= notBefore);
  const sel = slots.find((x) => x.t === P.tt[r.key]) || null;
  let slot = sel, auto = false;
  if (!slot && usable.length) {
    auto = true;
    const cost = (x) => x.visitor + (x.caddieIn ? 0 : tt.caddie || 0);
    const near = (x) => Math.abs(toMin(x.t) - 510); // 값이 같으면 8시 반에 가까운 시간(너무 이른 새벽 출발을 피함)
    const low = (arr) => arr.reduce((a, b) => (cost(b) < cost(a) || (cost(b) === cost(a) && near(b) < near(a)) ? b : a));
    if (mode === 'cheap') slot = low(usable);
    else if (mode === 'easy') slot = usable.reduce((a, b) => (near(b) < near(a) ? b : a));
    else { const morning = usable.filter((x) => toMin(x.t) >= 420 && toMin(x.t) <= 630); slot = low(morning.length ? morning : usable); } // 가성비: 7시~10시 반 중 가장 싼 시간
  }
  const per = slot ? slot.visitor + (slot.caddieIn ? 0 : tt.caddie || 0) : null;
  return { ...base, slots, slot, auto, per, perKrw: per != null ? krw(per) : null, status: 'ok' };
}

/** 숙소 점수: 라운딩 이동시간 30% · 가장 먼 골프장 20% · 가격 20% · 평점·리뷰 수 20% · 공항 10% + 이유 */
function rankStays(list, roundsByPoint) {
  if (!list?.length) return [];
  const rows = list.map(({ h, mins }) => {
    const air = mins[0];
    const cm = mins.slice(1);
    const w = roundsByPoint.reduce((s, x) => s + x, 0) || 1;
    const travel = Math.round(cm.reduce((s, m, i) => s + m * (roundsByPoint[i] || 0), 0) / w);
    const far = Math.max(...cm);
    const trust = (h.s || 0) * ((h.c || 0) / ((h.c || 0) + 50)); // 리뷰가 적으면 평점을 덜 믿는다
    return { h, mins, air, cm, travel, far, trust, why: [] };
  });
  const span = (k) => { const v = rows.map((r) => r[k]); const lo = Math.min(...v), hi = Math.max(...v); return (x) => (hi === lo ? 0.5 : (x - lo) / (hi - lo)); };
  const nT = span('travel'), nF = span('far'), nTr = span('trust'), nA = span('air');
  const nP = (() => { const v = rows.map((r) => r.h.p); const lo = Math.min(...v), hi = Math.max(...v); return (x) => (hi === lo ? 0.5 : (x - lo) / (hi - lo)); })();
  for (const r of rows) r.score = 0.3 * (1 - nT(r.travel)) + 0.2 * (1 - nF(r.far)) + 0.2 * (1 - nP(r.h.p)) + 0.2 * nTr(r.trust) + 0.1 * (1 - nA(r.air));
  // 이유: 실제로 비교해서 가장 나은 항목만 적는다
  const best = (fn, label, ok = () => true) => { const c = rows.filter(ok); if (c.length < 2) return; const b = c.reduce((a, x) => (fn(x) < fn(a) ? x : a)); b.why.push(label); };
  best((r) => r.travel, '골프장 이동 가장 짧음');
  best((r) => r.air, '공항 가장 가까움');
  best((r) => r.h.p, '가장 저렴');
  best((r) => -r.h.s, '평점 가장 높음', (r) => r.h.c >= 50);
  return rows;
}

/** 항공편 평가: 일정 충돌(못 탐) · 주의(빠듯함) */
function flightCheck(x, trip, ctx) {
  const issues = [], warns = [];
  const arrD = arrDate(trip.dep, x.outDep, x.outArr);
  const arrive = dayDiff(arrD, trip.dep) * 1440 + toMin(x.outArr);
  if (ctx.first?.tee != null) {
    const need = arrive + ARRIVAL_MIN + (ctx.airToFirst ?? 0) + BEFORE_TEE;
    if (need > ctx.first.tee) issues.push(`도착 후 첫 라운딩(${kd(ctx.first.date)} ${hmOf(ctx.first.tee)})까지 시간 부족`);
    else if (ctx.first.tee - arrive < 6 * 60) warns.push(`도착 후 첫 라운딩까지 ${Math.floor((ctx.first.tee - arrive) / 60)}시간`);
  }
  const depAbs = dayDiff(trip.ret, trip.dep) * 1440 + toMin(x.backDep);
  if (ctx.last?.tee != null) {
    const need = ctx.last.tee + ROUND_MIN + (ctx.lastToAir ?? 0) + AIRPORT_BEFORE;
    if (depAbs < need) issues.push(`마지막 라운딩(${kd(ctx.last.date)} ${hmOf(ctx.last.tee)}) 후 공항까지 시간 부족`);
  }
  if (toMin(x.outArr) != null && (toMin(x.outArr) >= 23 * 60 || toMin(x.outArr) < 5 * 60)) warns.push('밤늦게 도착');
  return { issues, warns, dur: (x.outMin || 0) + (x.backMin || 0) };
}

/** 항공권 목록: 거르기(항공사) · 정렬 · 기준별 자동 선택 */
function flightsOf(state, iata, trip, ctx, mode) {
  const P = planOf(state);
  const air = AIRLINES.some(([k]) => k === P.fAir) ? P.fAir || '' : '';
  const f = fareOf(iata, trip, air);
  const all = f?.state === 'ok' ? (f.list?.length ? f.list : [f.pick]) : [];
  const rows = all.filter((x) => !air || String(x.out).startsWith(air)).map((x) => ({ x, ...flightCheck(x, trip, ctx) }));
  const ok = rows.filter((r) => !r.issues.length);
  const pool = ok.length ? ok : rows;
  const val = (r) => r.x.price + 30000 * r.warns.length;
  const ease = (r) => r.warns.length * 100000 + r.dur * 300 + r.x.price * 0.3;
  const best = (fn) => pool.reduce((a, b) => (fn(b) < fn(a) ? b : a), pool[0]);
  const autoPick = !pool.length ? null : mode === 'cheap' ? best((r) => r.x.price) : mode === 'easy' ? best(ease) : best(val);
  const sorted = [...rows].sort((a, b) => (a.issues.length > 0) - (b.issues.length > 0)
    || (P.fSort === 'price' ? a.x.price - b.x.price : P.fSort === 'fast' ? a.dur - b.dur || a.x.price - b.x.price : val(a) - val(b)));
  const sel = rows.find((r) => flightSig(r.x) === P.fSel) || null;
  return { f, air, rows: sorted, chosen: sel || autoPick, auto: !sel && Boolean(autoPick) };
}

/** 계획 전체 계산(화면·절감 비교·저장에 같이 씀) */
export function computePlan(state, data, modeOverride, { lite = false } = {}) {
  const P = planOf(state);
  const mode = modeOverride || P.mode;
  const { trip, all, rows } = planRows(state, data);
  const sch = schedule(state, rows, trip);
  // 같은 날 두 번이면 두 번째는 앞 라운딩 끝난 뒤 시간만
  const byDay = new Map();
  const rounds = sch.rounds.map((r) => ({ ...r }));
  for (const r of [...rounds].sort((a, b) => a.date.localeCompare(b.date))) {
    const prev = byDay.get(r.date);
    const tp = teeOf(state, data, r, mode, prev?.tee != null ? prev.tee + ROUND_MIN + 60 : null);
    r.tp = tp;
    r.tee = tp.slot ? toMin(tp.slot.t) : null;
    r.unit = tp.perKrw || r.c.price || 0;
    r.unitSrc = tp.perKrw ? 'official' : r.c.price ? 'monkey' : 'none';
    if (r.tee != null) byDay.set(r.date, r);
  }
  rounds.sort((a, b) => a.date.localeCompare(b.date) || (a.tee ?? 9999) - (b.tee ?? 9999));
  // 도착 공항: 라운딩이 가장 많은 골프장의 공항
  const byAir = new Map();
  for (const r of rounds) if (r.c.air?.iata) byAir.set(r.c.air.iata, (byAir.get(r.c.air.iata) || 0) + 1);
  const iata = [...byAir.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || all.map((r) => r.c.air?.iata).find(Boolean) || null;
  const airC = rounds.find((r) => r.c.air?.iata === iata)?.c || rows[0]?.c || all[0]?.c;
  const airPt = iata ? airportPoint(iata) : null;
  // 숙소: 도착 공항 + 고른 골프장 전부 기준
  const uniq = rows.map((r) => r.c);
  const places = uniq.map((c) => ({ lat: c.lat, lng: c.lng, label: courseTitle(c), short: LETTERS[all.findIndex((x) => x.c.id === c.id)] }));
  const sr = uniq.length ? staysFor(iata, places, undefined, { withAir: true }) : { state: 'none' };
  const roundsByPoint = uniq.map((c) => rounds.filter((r) => r.c.id === c.id).length);
  const stays = sr.state === 'ok' ? rankStays(sr.list, roundsByPoint) : [];
  const stayAuto = !stays.length ? null : mode === 'cheap' ? stays.reduce((a, b) => (b.h.p < a.h.p ? b : a)) : mode === 'easy' ? stays.reduce((a, b) => (b.far + b.travel < a.far + a.travel ? b : a)) : stays.reduce((a, b) => (b.score > a.score ? b : a));
  const staySel = stays.find((s) => s.h.n === P.stay) || null;
  const stay = staySel || stayAuto;
  const nightsN = Math.max(1, dayDiff(trip.out, trip.dep));
  const rooms = Math.ceil(P.pax / 2);
  const stayAll = stay ? stay.h.p * nightsN * rooms : 0;
  const stayPer = stay ? Math.round(stayAll / P.pax) : 0;
  // 길: 공항 → 숙소 → 골프장 → 숙소 … → 공항
  const S = stay ? { lat: stay.h.lat, lng: stay.h.lng } : null;
  const pts = [];
  const at = {};
  if (airPt) { at.air0 = pts.length; pts.push(airPt); }
  if (S) { at.stay0 = pts.length; pts.push(S); }
  rounds.forEach((r, i) => {
    r.from = pts.length - 1;
    r.at = pts.length; pts.push({ lat: r.c.lat, lng: r.c.lng });
    const lastOnRetDay = i === rounds.length - 1 && r.date === trip.ret;
    if (!lastOnRetDay && S) { r.back = pts.length; pts.push(S); }
  });
  if (airPt) { at.air1 = pts.length; pts.push(airPt); }
  const route = airPt && rounds.length && !lite ? routeOf(pts) : null;
  const leg = (a, b) => (a == null || b == null || a < 0 ? null : legMin(route, a, b));
  for (const r of rounds) r.drive = leg(r.from, r.at);
  const firstR = rounds[0], lastR = rounds.at(-1);
  const ctx = {
    first: firstR?.tee != null ? { date: firstR.date, tee: dayDiff(firstR.date, trip.dep) * 1440 + firstR.tee } : null,
    last: lastR?.tee != null ? { date: lastR.date, tee: dayDiff(lastR.date, trip.dep) * 1440 + lastR.tee } : null,
    airToFirst: firstR ? leg(at.air0, firstR.at) : null,
    lastToAir: lastR ? leg(lastR.at, at.air1) : null,
  };
  const fl = iata ? flightsOf(state, iata, trip, ctx, mode) : { rows: [], chosen: null };
  const fare = fl.chosen ? fl.chosen.x.price : airC?.air?.fare || 0;
  const golf = rounds.reduce((s, r) => s + r.unit, 0);
  const per = golf + fare + stayPer;
  const unknown = [];
  if (rounds.some((r) => r.unitSrc === 'official' && r.tp.tt?.cart == null && !r.tp.slot?.caddieIn)) unknown.push('카트비');
  unknown.push('현지 이동비', '골프백 운송비');
  return { P, mode, trip, all, rows, sch, rounds, iata, airC, airPt, sr, stays, stay, staySel, nightsN, rooms, stayAll, stayPer, route, at, ctx, fl, fare, golf, per, unknown };
}

/** 여행 계획이 조회할 항공권(같은 날짜 + 날짜 비교를 켰으면 앞뒤 하루 옮긴 날짜) */
export function planFareNeeds(state, data) {
  const P = planOf(state);
  const { trip, rows, all } = planRows(state, data);
  const iata = (rows.length ? rows : all).map((r) => r.c.air?.iata).find(Boolean);
  if (!iata) return [];
  const out = [{ iata, trip, air: P.fAir || '' }];
  if (P.cmpDates) for (const t of altTrips(state)) out.push({ iata, trip: t, air: '' });
  return out;
}
function altTrips(state) {
  const cur = abroadTrip(state);
  const min = addDays(todayISO(), 1);
  const res = [];
  for (const [d, r] of [[-1, 0], [0, 1], [1, 0], [0, -1]]) {
    const dep = addDays(cur.dep, d), ret = addDays(cur.ret, r);
    if (dep < min || ret <= dep) continue;
    res.push({ ...cur, dep, ret, out: ret, last: ret, shift: [d, r] });
  }
  return res;
}

/** 지도에 그릴 점·선(칸 id 별) */
const maps = {};
export function planMapPoints(id) { return maps[id] || null; }
const sigOf = (m) => { const s = JSON.stringify([m.points.map((p) => [p.lat.toFixed(4), p.lng.toFixed(4), p.short || '']), m.hotels.map((h) => h.n), (m.others || []).length, m.line ? m.line.length : 0]); let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return String(h); };
const mapDiv = (id, m, label) => { maps[id] = m; return `<div class="golf-stay-map" id="${id}" data-keep="${sigOf(m)}" aria-label="${esc(label)}"></div>`; };

const chip = (act, v, label, on, extra = '') => `<button type="button" class="chip ${on ? 'is-on' : ''}" data-action="${act}" data-v="${esc(v)}" aria-pressed="${on}"${extra}>${esc(label)}</button>`;
const sec = (P, k, title, status, body, def = false) => {
  const open = P.open[k] ?? def;
  return `<section class="pl-sec ${open ? 'is-open' : ''}" id="pl-${k}">
    <button type="button" class="pl-head" data-action="plan-sec" data-v="${k}" data-def="${def ? 1 : 0}" aria-expanded="${open}"><span class="pl-title">${title}</span><span class="pl-status">${status}</span><span class="pl-arrow" aria-hidden="true">${open ? '▴' : '▾'}</span></button>
    ${open ? `<div class="pl-body">${body}</div>` : ''}
  </section>`;
};
const photo = (src, alt = '') => `<span class="pl-ph">${src ? `<img src="${esc(src)}" alt="${esc(alt)}" referrerpolicy="no-referrer" loading="lazy" onerror="this.remove()">` : ''}</span>`;

/** 라운딩 하나의 티타임 고르기(펼쳤을 때만) */
function teePicker(r, days) {
  const { tp } = r;
  const tt = tp.tt;
  const dayChips = `<div class="chips tee-days" role="group" aria-label="라운딩 날짜">${days.map((d) => `<button type="button" class="chip ${d === r.date ? 'is-on' : ''}" data-action="plan-when" data-id="${esc(r.key)}" data-v="${d}" aria-pressed="${d === r.date}">${mdw(d)}</button>`).join('')}</div>`;
  if (!tt) return `${dayChips}<p class="pl-note">실시간 티타임 없음 · 시간은 예약할 때 정해요 <a href="${esc(r.c.url)}" target="_blank" rel="noopener noreferrer">몽키트래블 ›</a></p>`;
  const cur = tt.cur === 'THB' ? '฿' : ` ${tt.cur}`;
  const n = (v) => `${Number(v).toLocaleString('ko-KR')}${cur}`;
  const link = tt.dateParam ? `${tt.url}?${tt.dateParam}=${r.date}&hour=all` : tt.url;
  if (tp.status !== 'ok') {
    const why = tp.status === 'full' ? '이날 온라인 예약 마감' : tp.status === 'notopen' ? `이날은 아직 예약 전${tt.maxAdvanceDays ? `(${tt.maxAdvanceDays}일 전 오픈)` : ''}` : '이날 열린 시간 없음';
    return `${dayChips}<p class="pl-note">${why} · 몽키트래블 가격으로 계산 <a href="${esc(link)}" target="_blank" rel="noopener noreferrer">공식 예약 ›</a></p>`;
  }
  const slots = tp.slots;
  const prices = [...new Set(slots.map((x) => x.visitor))];
  const low = Math.min(...slots.map((x) => x.visitor));
  const shown = r.showAll ? slots : slots.slice(0, 12);
  if (tp.slot && !shown.includes(tp.slot)) shown.push(tp.slot);
  const s = tp.slot;
  return `${dayChips}
    <div class="tee-grid" role="group" aria-label="티타임">
      ${shown.map((x) => `<button type="button" class="tee-slot ${s && s.t === x.t ? 'is-on' : ''}" data-action="plan-tee" data-id="${esc(r.key)}" data-v="${x.t}" aria-pressed="${Boolean(s && s.t === x.t)}"><b>${x.t}</b><small>${prices.length > 1 ? `${n(x.visitor)}${x.visitor === low ? ' 최저' : ''}` : x.left != null ? `${x.left}자리` : x.course ? `${esc(x.course)}코스` : ''}</small></button>`).join('')}
    </div>
    ${slots.length > 12 ? `<button type="button" class="link-btn tee-more" data-action="plan-tee-all" data-id="${esc(r.key)}">${r.showAll ? '접기' : `시간 더 보기 (${slots.length}개)`}</button>` : ''}
    <details class="pl-more"><summary>가격·취소 조건</summary>
      <p>${esc(tt.priceBasis || '관광객 가격')} ${prices.length === 1 ? n(prices[0]) : ''}. 캐디 ${tt.caddie ? n(tt.caddie) : '확인 필요'} · 카트 ${tt.cart ? `${n(tt.cart)}${tt.cartUnit ? `/${esc(tt.cartUnit)}` : ''}(선택)` : '확인 필요'}${slots[0].min ? ` · 최소 ${slots[0].min}명` : ''}</p>
      ${tt.localRateNote ? `<p>${esc(tt.localRateNote)}</p>` : ''}
      ${tt.cancel ? `<p>${esc(tt.cancel)}</p>` : ''}
      <p>수집 ${esc(new Date(tt.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }))}${tt.stale ? ' (최근 수집 실패)' : ''} · 몽키트래블 1회 ${r.c.price ? won(r.c.price) : '없음'}(포함 내역 다름)</p>
    </details>
    <a class="tee-link" href="${esc(link)}" target="_blank" rel="noopener noreferrer">공식 예약 화면 ›</a>`;
}

/** 여행 계획 창 */
export function golfPicksSheet(state, data) {
  const g = state.ui.golf;
  const pl = computePlan(state, data);
  const { P, trip, all, rows, rounds, sch, stays, stay, fl, iata, airC, airPt } = pl;
  const country = airC?.country || '해외';
  const saved = Array.isArray(g.plans) ? g.plans : [];
  const minDep = addDays(todayISO(), 1);
  const head = `
    <div class="sheet-head">
      <div>
        <h2 class="sheet-title" id="sheet-title">${esc(country)} 골프 여행</h2>
      </div>
    </div>
    <div class="pl-trip">
      <div class="pl-trip-d"><em class="fl-kind is-out">출국</em>${datePill(trip.dep, { min: minDep, field: 'golf-ab-dep', label: '출국 날짜', year: true })}</div>
      <div class="pl-trip-d"><em class="fl-kind is-back">귀국</em>${datePill(trip.ret, { min: addDays(trip.dep, 1), field: 'golf-ab-ret', label: '귀국 날짜', year: true })}</div>
      <p class="pl-trip-sum"><b>${trip.nights}박 ${trip.days}일</b> · <span class="pl-pax"><button type="button" class="chip" data-action="plan-pax" data-v="-1" aria-label="인원 줄이기">−</button><b>${P.pax}명</b><button type="button" class="chip" data-action="plan-pax" data-v="1" aria-label="인원 늘리기">+</button></span></p>
    </div>
    ${saved.length ? `<details class="pl-saved"><summary>저장한 여행 ${saved.length}개</summary>${saved.map((s) => `<span class="pl-saved-row"><button type="button" class="link-btn" data-action="plan-load" data-v="${esc(s.id)}">${esc(s.name)}</button><small>${esc(s.sub || '')}</small><button type="button" class="link-btn pl-del" data-action="plan-del" data-v="${esc(s.id)}" aria-label="${esc(s.name)} 지우기">지우기</button></span>`).join('')}</details>` : ''}`;
  if (!all.length) return `${head}<div class="empty"><b>찜한 골프장이 없어요.</b><span>골프장 카드의 하트를 누르면 여기서 여행을 짤 수 있어요.</span></div>`;
  for (const r of rounds) r.showAll = P.teeAll?.[r.key];
  const letter = (c) => LETTERS[all.findIndex((x) => x.c.id === c.id)] || '';

  // ── ① 지역·골프장: 공항과 골프장 위치, 차 시간
  const tbl = airPt ? tableOf([airPt, ...all.map((r) => ({ lat: r.c.lat, lng: r.c.lng }))]) : null;
  const tmin = (i, k) => (tbl?.state === 'ok' ? tbl.min[i]?.[k] : null);
  const farPairs = [];
  if (tbl?.state === 'ok') for (let i = 0; i < all.length; i++) for (let k = i + 1; k < all.length; k++) { const m = tmin(i + 1, k + 1); if (m != null && m >= 150 && !P.skip[all[i].c.id] && !P.skip[all[k].c.id]) farPairs.push(`${letter(all[i].c)}↔${letter(all[k].c)} 차 ${formatMin(m)}`); }
  const areaMap = mapDiv('plan-map', {
    points: [...(airPt ? [{ ...airPt, kind: 'air', label: airPt.label }] : []), ...all.map(({ c }) => ({ lat: c.lat, lng: c.lng, kind: 'course', short: letter(c), label: courseTitle(c) }))],
    hotels: stay ? [stay.h] : [],
    others: stays.filter((s) => !stay || s.h.n !== stay.h.n).map((s) => s.h),
    line: null,
  }, '도착 공항, 찜한 골프장, 추천 숙소 위치 지도');
  const areaBody = `
    ${areaMap}
    <p class="pl-legend"><span class="pin pin-air">✈</span> ${esc(airPt?.label || '공항 확인 필요')} <span class="pin pin-course">A</span> 골프장 <span class="pin pin-stay">🏨</span> 숙소</p>
    ${farPairs.length ? `<p class="pl-alert">⚠ 골프장끼리 멀어요: ${farPairs.map(esc).join(', ')}</p>` : ''}
    <ul class="pl-courses">${all.map(({ c, n }, i) => { const on = !P.skip[c.id]; const m = tmin(0, i + 1); return `<li class="${on ? '' : 'is-off'}">
      ${photo(c.photo)}
      <span class="pl-c-body"><button type="button" class="pl-c-name" data-action="golf-course" data-id="${esc(c.id)}"><span class="golf-pick-letter">${letter(c)}</span>${esc(courseTitle(c))}</button>
        <small>✈ 공항에서 ${m != null ? `차 ${formatMin(m)}` : tbl?.state === 'loading' ? '계산 중' : '확인 필요'}${teeTimesOf(c.id) ? ' · 실시간 티타임' : ''}</small>
        <span class="pl-c-ctl">${on ? `<button type="button" class="chip" data-action="golf-pick-n" data-id="${esc(c.id)}" data-v="-1" aria-label="횟수 줄이기">−</button><b>${n}회</b><button type="button" class="chip" data-action="golf-pick-n" data-id="${esc(c.id)}" data-v="1" aria-label="횟수 늘리기">+</button>` : '<small>이번 여행에서 뺌</small>'}
          <button type="button" class="chip pl-inc ${on ? 'is-on' : ''}" data-action="plan-skip" data-id="${esc(c.id)}" aria-pressed="${on}">${on ? '✓ 포함' : '넣기'}</button></span>
      </span></li>`; }).join('')}</ul>
    <button type="button" class="link-btn golf-picks-clear" data-action="golf-picks-clear">찜 전부 삭제</button>`;
  const areaStatus = `${esc(airC?.air?.name || '')}${iata ? `(${iata})` : ''} · 골프장 ${rows.length}곳`;

  // ── ② 라운딩 일정: 요약 카드 + [날짜·티타임 변경]
  const roundBody = rounds.length ? `<ul class="pl-cards">${rounds.map((r) => {
    const open = P.edit === r.key;
    return `<li class="pl-card">
      <div class="pl-card-row">${photo(r.c.photo)}
        <span class="pl-card-body"><b class="pl-card-name">${esc(courseTitle(r.c))}</b>
          <span class="pl-card-meta"><b>${kd(r.date)}</b> | ${r.tp.slot ? `<b>${r.tp.slot.t}</b>${r.tp.auto ? '<small>추천</small>' : ''}` : '시간 미정'} | ${P.pax}명</span>
          <span class="pl-card-price">${r.unit ? `1인 ${won(r.unit)}` : '가격 확인 필요'} <small>${r.unitSrc === 'official' ? '공식' : r.unitSrc === 'monkey' ? '몽키트래블' : ''}</small></span></span>
      </div>
      <button type="button" class="pl-edit ${open ? 'is-on' : ''}" data-action="plan-edit" data-v="${esc(r.key)}" aria-expanded="${open}">${open ? '닫기' : '날짜·티타임 변경'}</button>
      ${open ? `<div class="pl-edit-body">${teePicker(r, sch.days)}</div>` : ''}
    </li>`; }).join('')}</ul>` : '<p class="pl-note">① 에서 골프장을 넣어 주세요.</p>';
  const timed = rounds.filter((r) => r.tp.slot && !r.tp.auto).length;
  const roundStatus = rounds.length ? `${rounds.length}회${rounds.some((r) => r.tp.status === 'ok') ? ` · 시간 ${timed}/${rounds.filter((r) => r.tp.status === 'ok').length} 고름` : ''}` : '골프장 없음';

  // ── ③ 항공권: 고른 편 요약 + [항공편 변경]
  const city = esc(airC?.air?.name || iata || '현지');
  const leg = (kind, date, from, to, dep, arr, no) => { const ad = arrDate(date, dep, arr); return `<span class="fl-leg"><em class="fl-kind ${kind === '출국' ? 'is-out' : 'is-back'}">${kind}</em><b class="fl-date">${mdw(date)}</b> ${from} <b>${esc(dep)}</b> → ${to} <b>${esc(arr)}</b>${ad !== date ? ` <span class="fl-next">${mdw(ad)} 도착</span>` : ''} <small>${esc(no)}</small></span>`; };
  const fLegs = (x) => leg('출국', trip.dep, '인천', city, x.outDep, x.outArr, x.out) + leg('귀국', trip.ret, city, '인천', x.backDep, x.backArr, x.back);
  const fRow = (r) => { const x = r.x; const on = fl.chosen && flightSig(x) === flightSig(fl.chosen.x); return `<li><button type="button" class="fl-row ${on ? 'is-on' : ''}" data-action="golf-f-sel" data-v="${esc(flightSig(x))}" aria-pressed="${on}">${fLegs(x)}${r.issues.map((t) => `<span class="fl-warn">⚠ ${esc(t)}</span>`).join('')}${r.warns.map((t) => `<span class="fl-note">· ${esc(t)}</span>`).join('')}<b class="fl-price">${won(x.price)}</b></button></li>`; };
  const ch = fl.chosen;
  const fOpen = Boolean(P.fOpen);
  const altRows = P.cmpDates ? altTrips(state).map((t) => { const f = fareOf(iata, t, ''); const b = f?.state === 'ok' ? [...(f.list || [f.pick])].sort((a, c) => a.price - c.price)[0] : null; return { t, f, b }; }) : [];
  const flyBody = `
    ${fl.f?.state === 'loading' ? '<p class="pl-note">항공권 조회 중… (10초쯤)</p>'
      : !ch ? `<p class="pl-note">이 날짜 항공권을 못 찾았어요${airC?.air?.fare ? ` · 예상값 약 ${won(airC.air.fare)}로 계산` : ''}</p>`
      : `<div class="pl-card pl-fl-card ${ch.issues.length ? 'has-issue' : ''}">${fLegs(ch.x)}${ch.issues.map((t) => `<span class="fl-warn">⚠ ${esc(t)}</span>`).join('')}<span class="pl-card-price">1인 왕복 <b>${won(ch.x.price)}</b>${fl.auto ? ' <small>자동 선택</small>' : ''}</span></div>`}
    <button type="button" class="pl-edit ${fOpen ? 'is-on' : ''}" data-action="plan-f-open" aria-expanded="${fOpen}">${fOpen ? '닫기' : '항공편 변경'}</button>
    ${fOpen ? `<div class="pl-edit-body">
      <div class="chips" role="group" aria-label="항공권 정렬">${chip('plan-f-sort', '', '추천순', !P.fSort)}${chip('plan-f-sort', 'price', '최저가순', P.fSort === 'price')}${chip('plan-f-sort', 'fast', '짧은 비행', P.fSort === 'fast')}</div>
      <div class="chips chips-wrap" role="group" aria-label="항공사">${AIRLINES.map(([k, l]) => chip('golf-f-air', k, l, (fl.air || '') === k)).join('')}</div>
      ${fl.rows.length ? `<ul class="fl-list">${fl.rows.slice(0, P.fAll ? 30 : 6).map(fRow).join('')}</ul>${fl.rows.length > 6 ? `<button type="button" class="link-btn" data-action="plan-f-all">${P.fAll ? '접기' : `더 보기 (${fl.rows.length}개)`}</button>` : ''}` : ''}
      ${P.cmpDates ? `<div class="pl-alt"><b>하루 옮기면</b>${altRows.map(({ t, f, b }) => `<p><span>출국 ${mdw(t.dep)} · 귀국 ${mdw(t.ret)}</span> ${b ? `<b>${won(b.price)}</b>${ch ? `<small>${b.price < ch.x.price ? `−${won(ch.x.price - b.price)}` : `+${won(b.price - ch.x.price)}`}</small>` : ''} ${chip('plan-dates', `${t.dep},${t.ret}`, '이 날짜로', false)}` : f?.state === 'loading' ? '조회 중…' : '없음'}</p>`).join('')}</div>`
        : '<button type="button" class="link-btn" data-action="plan-cmp-dates">출국·귀국 하루 옮기면 얼마? ›</button>'}
      <details class="pl-more"><summary>확인할 것</summary><p>직항 여부·수하물·골프백 운송비·취소 조건은 네이버 항공권 결과에 없어 예약 화면에서 확인해요. 충돌 확인: 도착 후 ${ARRIVAL_MIN}분(입국·짐) + 차 시간, 라운딩 ${ROUND_MIN / 60}시간, 공항 ${AIRPORT_BEFORE / 60}시간 전 도착.</p></details>
      ${iata ? `<a class="tee-link" href="${esc(flyLinks({ iata }, trip)[0][1])}" target="_blank" rel="noopener noreferrer">네이버 항공권에서 보기 ›</a>` : ''}
    </div>` : ''}`;
  const flyStatus = ch ? `${ch.x.out} · ${won(ch.x.price)}${ch.issues.length ? ' ⚠' : ''}` : fl.f?.state === 'loading' ? '조회 중' : '선택 필요';

  // ── ④ 숙소: 사진·이름·날짜 가격·평점·차 시간 + 이유
  const sorted = [...stays].sort((a, b) => (P.staySort === 'price' ? a.h.p - b.h.p : P.staySort === 'score' ? b.h.s - a.h.s : P.staySort === 'time' ? a.travel - b.travel : b.score - a.score));
  const ptNames = rows.map((r) => letter(r.c));
  const sOpen = Boolean(P.sOpen) || !stay;
  const stayCard = (s, pick) => { const h = s.h; const on = stay && stay.h.n === h.n; return `<li class="pl-stay ${on ? 'is-chosen' : ''}">
      <a class="pl-stay-a" href="${esc(`${h.url}?checkin=${trip.dep}&checkout=${trip.out}&group_adults=${P.pax}&no_rooms=${pl.rooms}`)}" target="_blank" rel="noopener noreferrer">${photo(h.ph, `${h.n} 사진`)}
      <span class="pl-stay-body"><b>${esc(h.n)}</b>
        <small>★ ${h.s}/10 · 리뷰 ${Number(h.c).toLocaleString('ko-KR')}${h.st ? ` · ${h.st}성급` : ''}</small>
        <small class="pl-times">✈ ${formatMin(s.air)}${s.cm.map((m, k) => ` · ${esc(ptNames[k] || '')} ${formatMin(m)}`).join('')}</small>
        <span class="pl-card-price">${pl.nightsN}박 약 ${won(h.p * pl.nightsN * pl.rooms)} <small>1박 ${won(h.p)}~</small></span>
        ${s.why.length ? `<span class="pl-why">${s.why.map((w) => `<em>${esc(w)}</em>`).join('')}</span>` : ''}</span></a>
      ${pick ? `<button type="button" class="golf-stay-pick" data-action="golf-stay-pick" data-v="${esc(h.n)}" aria-pressed="${Boolean(pl.staySel && on)}">${pl.staySel && on ? '✓ 고름' : on ? '자동 선택됨 · 이 숙소로' : '이 숙소로'}</button>` : ''}
    </li>`; };
  const stayBody = pl.sr.state === 'loading' ? '<p class="pl-note">공항·골프장까지 차 시간 계산 중…</p>'
    : pl.sr.state !== 'ok' ? `<p class="pl-note">${pl.sr.state === 'far' ? '공항·골프장이 250km 넘게 떨어져 한 숙소로 다니기 어려워요. 지역별로 나눠 계획해 보세요.' : pl.sr.state === 'empty' ? '이 지역은 아직 확인된 숙소가 없어요.' : pl.sr.state === 'none' ? '골프장을 먼저 넣어 주세요.' : '숙소를 못 불러왔어요.'}</p>`
    : `${stay && !P.sOpen ? `<ul class="pl-stays">${stayCard(stays.find((s) => s.h.n === stay.h.n), false)}</ul>` : ''}
      <button type="button" class="pl-edit ${sOpen ? 'is-on' : ''}" data-action="plan-s-open" aria-expanded="${sOpen}">${P.sOpen ? '닫기' : stay ? `다른 숙소 보기 (${stays.length}곳)` : '숙소 고르기'}</button>
      ${sOpen ? `<div class="pl-edit-body">
        <div class="chips" role="group" aria-label="숙소 정렬">${chip('plan-stay-sort', '', '추천순', !P.staySort)}${chip('plan-stay-sort', 'price', '최저가순', P.staySort === 'price')}${chip('plan-stay-sort', 'time', '이동시간순', P.staySort === 'time')}${chip('plan-stay-sort', 'score', '평점순', P.staySort === 'score')}</div>
        <ul class="pl-stays">${sorted.map((s) => stayCard(s, true)).join('')}</ul>
      </div>` : ''}
      <details class="pl-more"><summary>숙소는 어떻게 골랐나요?</summary><p>부킹닷컴 숙박시설 중 사진·가격이 있는 곳만, 도착 공항과 고른 골프장 모두에 차로 비슷하게 닿는 곳을 실제 길찾기로 비교했어요(최대 5곳, 모자라면 억지로 채우지 않음). 추천순 = 라운딩 이동시간 30% · 가장 먼 골프장 20% · 가격 20% · 평점·리뷰 수 20% · 공항 10%.</p><p>가격은 ${esc(pl.sr.checkin ? kd(pl.sr.checkin) : '')} 1박 조회값이라 여행 날짜 값·예약 가능 여부는 예약 화면에서 확인해야 해요. ${P.pax}명 ${pl.rooms}실 기준.</p></details>`;
  const stayStatus = stay ? `${esc(stay.h.n)}${pl.staySel ? '' : ' (자동)'}` : pl.sr.state === 'loading' ? '계산 중' : '선택 필요';

  // ── ⑤ 비용·예약
  const items = [
    ...rounds.map((r) => {
      const tt = r.tp.tt;
      const url = r.unitSrc === 'official' && tt ? (tt.dateParam ? `${tt.url}?${tt.dateParam}=${r.date}&hour=all` : tt.url) : r.c.url;
      return { key: `r:${r.key}`, title: courseTitle(r.c), sub: `${kd(r.date)}${r.tp.slot ? ` ${r.tp.slot.t}` : ''} · ${P.pax}명`, price: r.unit ? `1인 ${won(r.unit)}` : '가격 확인 필요', who: r.unitSrc === 'official' ? '골프장 공식 예약' : '몽키트래블', pay: r.unitSrc === 'official' ? `${tt.cur} 결제 · 캐디·카트 현장 결제` : '원화 결제', cancel: r.unitSrc === 'official' ? tt.cancel || '확인 필요' : '상품 취소 규정 확인', url };
    }),
    stay ? { key: 'stay', title: stay.h.n, sub: `${kd(trip.dep)}~${kd(trip.out)} · ${pl.nightsN}박 ${pl.rooms}실`, price: `약 ${won(pl.stayAll)}`, who: '부킹닷컴', pay: '결제 방식·무료 취소는 예약 화면에서', cancel: '객실마다 다름', url: `${stay.h.url}?checkin=${trip.dep}&checkout=${trip.out}&group_adults=${P.pax}&no_rooms=${pl.rooms}` } : null,
    iata ? { key: 'flight', title: '왕복 항공권', sub: `${kd(trip.dep)} 출국 · ${kd(trip.ret)} 귀국`, price: `1인 ${won(pl.fare)}`, who: '네이버 항공권(판매처별)', pay: '판매처 화면에서', cancel: '운임 규정 확인', url: flyLinks({ iata }, trip)[0][1] } : null,
  ].filter(Boolean);
  const done = items.filter((it) => P.book[it.key]?.done).length;
  const paid = items.reduce((s, it) => s + (Number(P.book[it.key]?.paid) || 0), 0);
  const alt = computePlanLite(state, data, 'cheap');
  const allSave = alt && alt.per < pl.per ? pl.per - alt.per : 0;
  const costBody = `
    <div class="pl-cost">
      <p class="pl-cost-cap"><small>1인 기준</small></p>
      <p><span>골프 ${rounds.length}회</span>${rounds.some((r) => !r.unit) ? `<b class="pl-unk">${pl.golf ? `${won(pl.golf)} + 일부 모름` : '모름'}</b>` : `<b>${won(pl.golf)}</b>`}</p>
      <p><span>왕복 항공권</span>${pl.fare ? `<b>${ch ? '' : '약 '}${won(pl.fare)}</b>` : '<b class="pl-unk">조회 중</b>'}</p>
      <p><span>숙박 ${pl.nightsN}박${stay && pl.rooms ? ` <small>(방 ${pl.rooms}개 ÷ ${P.pax}명)</small>` : ''}</span><b>${stay ? `약 ${won(pl.stayPer)}` : '미정'}</b></p>
      <p><span>현지 이동비</span><b class="pl-unk">확인 필요</b></p>
      <p class="pl-cost-sum"><span>1인 예상${pl.fare ? '' : ' <small>(항공권 빼고)</small>'}</span><b>${won(pl.per)}</b></p>
      <p class="pl-cost-all"><span>${P.pax}명 예상</span><b>${won(pl.per * P.pax)}</b></p>
      <p class="pl-note">${pl.unknown.map(esc).join('·')} 제외 · 확정 금액 아님</p>
    </div>
    <div class="chips pl-modes" role="group" aria-label="자동 선택 기준">${MODES.map(([k, l]) => chip('plan-mode', k, l, P.mode === k)).join('')}</div>
    ${allSave > 0 ? `<p class="pl-save-box">최저가로 고르면 1인 <b>−${won(allSave)}</b> ${chip('plan-mode', 'cheap', '최저가로 바꾸기', false)}</p>` : ''}
    <h4 class="pl-h4">예약 ${done}/${items.length}</h4>
    <ul class="pl-book">${items.map((it) => { const b = P.book[it.key] || {}; return `<li class="${b.done ? 'is-done' : ''}">
      <p class="pl-book-head"><b>${esc(it.title)}</b><span class="pl-book-state">${b.done ? '✓ 예약 완료' : '미예약'}</span></p>
      <p class="pl-book-sub">${esc(it.sub)} · ${esc(it.price)}</p>
      <p class="pl-book-ctl"><a class="btn-mini" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">예약하기 ›</a><button type="button" class="btn-mini" data-action="plan-book" data-v="${esc(it.key)}" aria-pressed="${Boolean(b.done)}">${b.done ? '완료 취소' : '완료 표시'}</button></p>
      <details class="pl-more"><summary>예약 정보</summary><p>${esc(it.who)} · ${esc(it.pay)} · 취소: ${esc(it.cancel)}</p></details>
      ${b.done ? `<p class="pl-book-in"><label>예약번호 <input type="text" maxlength="40" data-field="plan-book-no" data-id="${esc(it.key)}" value="${esc(b.no || '')}"></label><label>실제 결제(원) <input type="number" inputmode="numeric" min="0" data-field="plan-book-paid" data-id="${esc(it.key)}" value="${b.paid ?? ''}"></label></p>` : ''}
    </li>`; }).join('')}</ul>
    ${paid ? `<p class="pl-note">입력한 실제 결제 합계 ${won(paid)}</p>` : ''}
    <p class="pl-actions"><button type="button" class="btn-mini" data-action="plan-save">이 여행 계획 저장</button></p>`;

  // ── ⑥ 최종 일정: 날짜별 시간표 + 그날 경로 지도
  const route = pl.route;
  const drive = (m) => (m == null ? '' : ` · 차 ${formatMin(m)}`);
  const days = new Map();
  const add = (date, t, text, sure = false) => {
    while (t < 0) { date = nextDay(date, -1); t += 1440; }
    while (t >= 1440) { date = nextDay(date); t -= 1440; }
    if (!days.has(date)) days.set(date, []);
    days.get(date).push({ t, text, sure });
  };
  const fc = ch?.x;
  const fDone = P.book.flight?.done;
  const stayName = stay ? esc(stay.h.n) : '숙소 미정';
  if (fc) {
    add(trip.dep, toMin(fc.outDep), `${fc.outDep} 인천 출발 ${esc(fc.out)}`, fDone);
    const ad = arrDate(trip.dep, fc.outDep, fc.outArr);
    add(ad, toMin(fc.outArr), `${fc.outArr} ${city} 도착`, fDone);
    add(ad, toMin(fc.outArr) + ARRIVAL_MIN, `→ ${stayName} 체크인${drive(legMin(route, pl.at.air0, pl.at.stay0))}`, P.book.stay?.done);
  } else add(trip.dep, 0, '출국 · 항공편 미정');
  for (const r of rounds) {
    const ok = P.book[`r:${r.key}`]?.done;
    if (r.tee != null) {
      if (r.drive != null) add(r.date, r.tee - BEFORE_TEE - r.drive, `${hmOf(r.tee - BEFORE_TEE - r.drive)} 숙소 출발${drive(r.drive)}`, ok);
      add(r.date, r.tee, `${hmOf(r.tee)} ${esc(courseTitle(r.c))} 티오프 → ${hmOf(r.tee + ROUND_MIN)}쯤 끝`, ok);
    } else add(r.date, 480, `${esc(courseTitle(r.c))} 라운딩 · 시간 미정`, ok);
  }
  if (fc) {
    add(trip.ret, toMin(fc.backDep) - AIRPORT_BEFORE, `${hmOf(toMin(fc.backDep) - AIRPORT_BEFORE)}까지 공항${pl.ctx.lastToAir != null && rounds.at(-1)?.date === trip.ret ? drive(pl.ctx.lastToAir) : ''}`, fDone);
    add(trip.ret, toMin(fc.backDep), `${fc.backDep} ${city} 출발 ${esc(fc.back)}`, fDone);
    add(arrDate(trip.ret, fc.backDep, fc.backArr), toMin(fc.backArr), `${fc.backArr} 인천 도착`, fDone);
  }
  const dayList = [...days.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const mapDay = dayList.some(([d]) => d === P.mapDay) ? P.mapDay : dayList.find(([d]) => rounds.some((r) => r.date === d))?.[0] || dayList[0]?.[0];
  // 그날 경로: 출국일 공항→숙소 / 라운딩 날 숙소→골프장→숙소(마지막 날은 →공항) / 귀국일 숙소→공항
  const S = stay ? { lat: stay.h.lat, lng: stay.h.lng } : null;
  const dayPts = [];
  const dRounds = rounds.filter((r) => r.date === mapDay);
  if (mapDay === trip.dep && airPt && S) dayPts.push(airPt, S);
  if (dRounds.length) { if (S) dayPts.push(S); for (const r of dRounds) dayPts.push({ lat: r.c.lat, lng: r.c.lng }); if (mapDay === trip.ret && airPt) dayPts.push(airPt); else if (S) dayPts.push(S); }
  else if (mapDay === trip.ret && airPt && S && !dayPts.length) dayPts.push(S, airPt);
  const dr = dayPts.length >= 2 ? routeOf(dayPts) : null;
  const dayMap = mapDiv('day-map', {
    points: [...(airPt && dayPts.includes(airPt) ? [{ ...airPt, kind: 'air', label: airPt.label }] : []), ...dRounds.map((r) => ({ lat: r.c.lat, lng: r.c.lng, kind: 'course', short: letter(r.c), label: courseTitle(r.c) }))],
    hotels: stay && dayPts.includes(S) ? [stay.h] : [],
    line: dr?.state === 'ok' ? dr.line : null,
  }, `${kd(mapDay || trip.dep)} 이동 경로 지도`);
  const itinBody = `
    <div class="chips chips-wrap pl-daychips" role="group" aria-label="지도에 볼 날짜">${dayList.map(([d]) => chip('plan-map-day', d, mdw(d), d === mapDay)).join('')}</div>
    ${dayPts.length >= 2 ? `${dayMap}<p class="pl-note">${dr?.state === 'ok' ? `${kd(mapDay)} 이동 약 ${dr.km}km · ${formatMin(dr.min)}` : dr?.state === 'loading' ? '경로 계산 중…' : '경로 확인 필요'}</p>` : '<p class="pl-note">이날은 차로 이동할 일정이 없어요.</p>'}
    <ol class="pl-itin">${dayList.map(([d, list]) => `<li class="${d === mapDay ? 'is-on' : ''}"><b>${kd(d)}</b><ul>${list.sort((a, b) => a.t - b.t).map((x) => `<li class="${x.sure ? 'is-sure' : ''}">${x.text}${x.sure ? ' ✓' : ''}</li>`).join('')}</ul></li>`).join('')}</ol>
    <p class="pl-note">✓ = 예약 완료 · 나머지는 예상 일정</p>`;

  const openDefault = true; // 처음엔 ①·② 만 펼친다
  return `${head}
    <div class="pl-list">
      ${sec(P, 'area', '① 지역·골프장', areaStatus, areaBody, openDefault)}
      ${sec(P, 'round', '② 라운딩 일정', roundStatus, roundBody, openDefault)}
      ${sec(P, 'fly', '③ 항공권', flyStatus, flyBody)}
      ${sec(P, 'stay', '④ 숙소', stayStatus, stayBody)}
      ${sec(P, 'cost', '⑤ 비용·예약', `예약 ${done}/${items.length}`, costBody)}
      ${sec(P, 'itin', '⑥ 최종 일정', `${dayList.length}일`, itinBody)}
    </div>
    <div class="pl-bottom"><span>1인 예상${pl.fare ? '' : ' <small>항공 빼고</small>'}</span><b>${won(pl.per)}</b><small>${P.pax}명 ${won(pl.per * P.pax)}</small></div>`;
}

/** 절감 비교용: 직접 고른 값은 그대로, 나머지를 다른 기준으로(값만) */
function computePlanLite(state, data, mode) {
  try { const p = computePlan(state, data, mode, { lite: true }); return { per: p.per }; } catch { return null; }
}

/** 저장할 계획 한 벌 */
export function snapshotPlan(state, data) {
  const g = state.ui.golf;
  const pl = computePlan(state, data);
  return {
    id: `p${Date.now().toString(36)}`,
    name: `${pl.airC?.country || '해외'} 골프 ${mdw(pl.trip.dep)}`,
    sub: `${pl.P.pax}명 · ${pl.trip.nights}박 · 라운딩 ${pl.rounds.length}회 · 1인 ${won(pl.per)}`,
    at: new Date().toISOString(),
    picks: [...(g.picks || [])], pickN: { ...(g.pickN || {}) }, abDep: pl.trip.dep, abRet: pl.trip.ret,
    plan: JSON.parse(JSON.stringify({ ...pl.P, open: {}, edit: '' })),
  };
}
